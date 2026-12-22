import io
from datetime import date
import os
import secrets
import shutil
import sqlite3
import subprocess
import time
from pathlib import Path
from threading import Lock
from uuid import uuid4

import pymupdf as fitz
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageOps

from Back_end.app.documents.extract import InputError, MAX_PIXELS
from Back_end.app.api.auth import password_digest, password_matches
from database.db.training import dump
from Back_end.app.training.package import package
from Back_end.app.training import retention
from Back_end.app.documents.manuals import ROOT, upload as register_manual
from Back_end.app.reviews.manuals import review as review_manual
from Back_end.app.documents.analysis_files import approved_analysis_path
from Back_end.schemas.training import (Account, Answers, Forgot, Generate, Login, ManualQuestion, MailSettings,
                                      PasswordChange, PasswordCheck, PasswordReset, Review)
from ai.llm.local import LocalModelError
from ai.llm.pdf_retrieval import answer_pdf_question_pages, describe_citation
from Back_end.app.messaging import mail
import hashlib
from threading import Thread
from Back_end.app.agents.video.resources import LIBRARY
from Back_end.app.routers.media import list_media, media_file

routes = APIRouter()
COOKIE = 'wisync_session'
TTL = 8 * 3600
MAX_FILE = 50 * 1024 * 1024
MAX_PHOTO = 16 * 1024 * 1024


class SessionBook:
    def __init__(self):
        self.tokens, self.attempts = {}, {}
        self.lock = Lock()
        self.dummy_digest = password_digest(secrets.token_hex(24))

    def start(self, username, role):
        with self.lock:
            now = time.monotonic()
            self.tokens = {key: value for key, value in self.tokens.items() if value[2] > now}
            key = secrets.token_urlsafe(32)
            self.tokens[key] = (username, role, now + TTL)
            return key

    def identify(self, token):
        with self.lock:
            user = self.tokens.get(token)
        return user[:2] if user and user[2] > time.monotonic() else None

    def close_user(self, username, keep=None):
        # 비밀번호를 바꾸거나 탈퇴하면 그 계정의 다른 로그인을 모두 끝낸다.
        with self.lock:
            self.tokens = {key: value for key, value in self.tokens.items() if value[0] != username or key == keep}

    def close(self, token):
        with self.lock:
            self.tokens.pop(token, None)

    def check_rate(self, ip):
        with self.lock:
            now = time.monotonic()
            self.attempts = {key: value for key, value in self.attempts.items() if value[0] > now}
            expiry, count = self.attempts.get(ip, (now + 60, 0))
            if count >= 12:
                raise HTTPException(429, '로그인 요청이 많습니다. 1분 후 다시 시도해 주세요.')
            self.attempts[ip] = expiry, count + 1


def service(request: Request):
    return request.app.state.training


def identity(request: Request):
    user = request.app.state.sessions.identify(request.cookies.get(COOKIE))
    if not user:
        raise HTTPException(401, '로그인해 주세요.')
    return user


def admin(user=Depends(identity)):
    if user[1] != 'admin':
        raise HTTPException(403, '관리자 권한이 필요합니다.')
    return user


def require_manual(training, key):
    document = training.repo.manual(key)
    if not document:
        raise HTTPException(404, '지침서를 찾을 수 없습니다.')
    return document


def require_course(training, key, user):
    course = training.repo.course(key)
    if not course or (user[1] != 'admin' and course['status'] != 'published'):
        raise HTTPException(404, '이용할 수 있는 강좌를 찾을 수 없습니다.')
    return course


def public_manual(document, files):
    result = {key: value for key, value in document.items() if key != 'source'}
    path = approved_analysis_path(files, document['id'], document['revision'])
    result['analysis_available'] = document['status'] == 'approved' and path.is_file() and not path.is_symlink()
    result.update(retention.describe(document))
    return result


def public_course(course, is_admin):
    if is_admin:
        return course
    value = {key: course[key] for key in ('id', 'process', 'version', 'status', 'mode')}
    body = course['body']
    value['body'] = {
        'format': body['format'], 'voice': body['voice'],
        'scenes': [{k: scene[k] for k in ('id', 'title', 'detail', 'locator')}
                   for scene in body['scenes']],
        'study_steps': body.get('study_steps', []),
        'quiz': [{k: q[k] for k in ('prompt', 'choices')} for q in body['quiz']],
        'cards': body['cards'],
    }
    return value


@routes.post('/login')
def login(payload: Login, request: Request, response: Response, training=Depends(service)):
    sessions = request.app.state.sessions
    sessions.check_rate(request.client.host if request.client else 'local')
    user = training.repo.one('SELECT * FROM users WHERE username=?', (payload.username,))
    valid = password_matches(payload.password, user['digest'] if user else sessions.dummy_digest)
    if not user or not valid:
        raise HTTPException(401, '계정 또는 암호를 확인해 주세요.')
    sessions.close(request.cookies.get(COOKIE))
    token = sessions.start(user['username'], user['role'])
    response.set_cookie(COOKIE, token, httponly=True, samesite='strict', max_age=TTL,
                        secure=os.getenv('WISYNC_SECURE_COOKIE') == '1')
    return {'username': user['username'], 'role': user['role']}


@routes.post('/logout')
def logout(request: Request, response: Response, user=Depends(identity)):
    request.app.state.sessions.close(request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE, httponly=True, samesite='strict', secure=os.getenv('WISYNC_SECURE_COOKIE') == '1')
    return {'ok': True}


@routes.get('/session')
def whoami(user=Depends(identity), training=Depends(service)):
    return {'username': user[0], 'role': user[1], 'mode': 'local' if training.model else 'demo'}


def check_password(training, username, password):
    user = training.repo.one('SELECT digest FROM users WHERE username=?', (username,))
    if not user or not password_matches(password, user['digest']):
        raise InputError('지금 비밀번호가 맞지 않아요.')


def valid_new_password(password):
    # 팀 서버 기준: 계정 암호는 12자 이상. 화면설계서의 "영문+숫자"도 함께 확인한다.
    if len(password) < 12 or not any(c.isalpha() for c in password) or not any(c.isdigit() for c in password):
        raise InputError('새 비밀번호는 영문과 숫자를 섞어 12자 이상이어야 해요.')


def later(fn, *args):
    # 메일은 느릴 수 있어 화면 응답을 기다리게 하지 않는다.
    Thread(target=fn, args=args, daemon=True).start()


def outbox(training):
    return training.files.parent


def origin(request):
    return os.getenv('WISYNC_ORIGIN') or f'{request.url.scheme}://{request.url.netloc}'


@routes.get('/me')
def me(user=Depends(identity), training=Depends(service)):
    row = training.repo.one('SELECT username, role, email, mail_prefs FROM users WHERE username=?', (user[0],))
    return {'username': row['username'], 'role': row['role'], 'email': row['email'],
            'mail': [flag == '1' for flag in row['mail_prefs']], 'mail_server': mail.configured()}


@routes.put('/me/mail')
def mail_settings(payload: MailSettings, user=Depends(identity), training=Depends(service)):
    taken = training.repo.one('SELECT username FROM users WHERE email=? AND username<>?', (payload.email.lower(), user[0]))
    if payload.email and taken:
        raise InputError('다른 계정이 쓰는 이메일이에요.')
    training.repo.execute('UPDATE users SET email=?, mail_prefs=? WHERE username=?',
                          (payload.email.lower(), ''.join('1' if on else '0' for on in payload.mail), user[0]))
    return me(user, training)


RESET_TTL = 30 * 60


def reset_digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


@routes.post('/password/forgot')
def forgot(payload: Forgot, request: Request, training=Depends(service)):
    """재설정 링크(30분, 한 번만)를 메일로 보낸다. 가입 여부를 드러내지 않게 늘 같은 답을 준다."""
    request.app.state.sessions.check_rate(request.client.host if request.client else 'local')
    user = training.repo.one('SELECT username, email FROM users WHERE email=?', (payload.email.lower(),)) if payload.email else None
    if user:
        token = secrets.token_urlsafe(32)
        with training.repo.connect(write=True) as db:
            db.execute('DELETE FROM password_resets WHERE username=? OR expires<?', (user['username'], time.time()))
            db.execute('INSERT INTO password_resets (token, username, expires) VALUES (?,?,?)',
                       (reset_digest(token), user['username'], time.time() + RESET_TTL))
        link = f'{origin(request)}/assets/pages/prototype/index.html?reset={token}#/pwreset'
        later(mail.send, outbox(training), user['email'], '[WI-Sync] 비밀번호 재설정 링크',
              f'{user["username"]} 계정의 비밀번호를 새로 정하려면 30분 안에 아래 링크를 여세요. 링크는 한 번만 쓸 수 있어요.\n\n{link}\n\n'
              '요청하지 않았다면 이 메일은 무시해 주세요.')
    return {'ok': True, 'minutes': RESET_TTL // 60}


def live_reset(db, token):
    row = db.execute('SELECT username, expires, used FROM password_resets WHERE token=?', (reset_digest(token),)).fetchone()
    if not row or row['used'] or row['expires'] < time.time():
        raise HTTPException(410, '링크가 만료됐거나 이미 쓴 링크예요.')
    return row


@routes.get('/password/reset')
def reset_info(token: str, training=Depends(service)):
    with training.repo.connect() as db:
        row = live_reset(db, token[:200])
    return {'username': row['username']}


@routes.post('/password/reset')
def reset_password(payload: PasswordReset, request: Request, training=Depends(service)):
    valid_new_password(payload.new)
    with training.repo.connect(write=True) as db:
        row = live_reset(db, payload.token)
        db.execute('UPDATE password_resets SET used=? WHERE token=?', (time.time(), reset_digest(payload.token)))
        db.execute('UPDATE users SET digest=? WHERE username=?', (password_digest(payload.new), row['username']))
    request.app.state.sessions.close_user(row['username'])
    return {'ok': True}


@routes.post('/me/password')
def change_password(payload: PasswordChange, request: Request, user=Depends(identity), training=Depends(service)):
    check_password(training, user[0], payload.current)
    valid_new_password(payload.new)
    training.repo.execute('UPDATE users SET digest=? WHERE username=?', (password_digest(payload.new), user[0]))
    request.app.state.sessions.close_user(user[0], keep=request.cookies.get(COOKIE))
    return {'ok': True}


@routes.post('/me/leave')
def leave(payload: PasswordCheck, request: Request, response: Response, user=Depends(identity), training=Depends(service)):
    # 회원 탈퇴: 비밀번호를 한 번 더 확인하고 계정과 내 학습 기록·게시 요청을 바로 지운다.
    if user[1] == 'admin':
        raise HTTPException(409, '관리자 계정은 탈퇴할 수 없어요. 다른 관리자에게 계정 정리를 요청해 주세요.')
    check_password(training, user[0], payload.password)
    with training.repo.connect(write=True) as db:
        db.execute('DELETE FROM results WHERE username=?', (user[0],))
        db.execute('DELETE FROM publication_requests WHERE requester=?', (user[0],))
        db.execute('DELETE FROM users WHERE username=?', (user[0],))
    request.app.state.sessions.close_user(user[0])
    response.delete_cookie(COOKIE, httponly=True, samesite='strict', secure=os.getenv('WISYNC_SECURE_COOKIE') == '1')
    return {'ok': True}


@routes.post('/learners', status_code=201)
def add_learner(payload: Account, user=Depends(admin), training=Depends(service)):
    if len(payload.password) < 12:
        raise InputError('학습자 암호는 12자 이상이어야 합니다.')
    try:
        training.repo.execute('INSERT INTO users (username, digest, role, email) VALUES (?,?,?,?)',
                              (payload.username, password_digest(payload.password), payload.role, payload.email.lower()))
    except sqlite3.IntegrityError as exc:
        raise InputError('이미 사용 중인 아이디입니다.') from exc
    return {'username': payload.username}


@routes.get('/manuals')
def manuals(user=Depends(admin), training=Depends(service)):
    rows = training.repo.many('''SELECT id, family, process, version, filename, status, mode, created, revision_date,
                                 kept_from, downloaded, extended FROM manuals ORDER BY created DESC''')
    return [{**row, **retention.describe(row)} for row in rows]


@routes.post('/manuals/sample', status_code=201)
def sample(user=Depends(admin), training=Depends(service)):
    source = ROOT / 'Back_end/app/documents/demo-instruction.txt'
    key = register_manual(training.repo, training.files, training.model, '포장 라벨 확인', 'DEMO', source.name, source.read_bytes())
    return public_manual(require_manual(training, key), training.files)


@routes.post('/manuals', status_code=201)
def upload(process: str = Form(max_length=100), version: str = Form(max_length=60),
           revision_date: date | None = Form(None), previous: str = Form(default='', max_length=32), file: UploadFile = File(),
           user=Depends(admin), training=Depends(service)):
    data = file.file.read(MAX_FILE + 1)
    if not (0 < len(data) <= MAX_FILE and process.strip() and version.strip()):
        raise InputError('공정·개정 번호를 입력하고 50 MB 이하의 지침서 파일을 선택해 주세요.')
    filename = Path((file.filename or 'manual').replace('\\', '/')).name[:180]
    try:
        key = register_manual(training.repo, training.files, training.model, process.strip(), version.strip(), filename, data, previous or None,
                              vision=training.vision, revision_date=revision_date.isoformat() if revision_date else None)
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc
    document = require_manual(training, key)
    issues = sum(len(step['issues']) for step in document['outline'])
    if issues:
        later(mail.notify_admins, training.repo, outbox(training), 'review', f'[WI-Sync] 확인할 항목 {issues}개: {document["process"]}',
              f'"{document["process"]} · {document["version"]}" 변환이 끝났어요. 확인할 항목 {issues}개가 있어요. WI-Sync 홈에서 이어서 확인해 주세요.')
    return public_manual(document, training.files)


@routes.get('/manuals/{key}')
def manual_detail(key: str, user=Depends(admin), training=Depends(service)):
    return public_manual(require_manual(training, key), training.files)


@routes.delete('/manuals/{key}')
def delete_manual(key: str, user=Depends(admin), training=Depends(service)):
    try:
        return training.delete_manual(key)
    except LookupError as exc:
        raise HTTPException(404, '지침서를 찾을 수 없습니다.') from exc
    except InputError as exc:
        raise HTTPException(409, str(exc)) from exc


@routes.post('/manuals/{key}/extend')
def extend_manual(key: str, user=Depends(admin), training=Depends(service)):
    # 확인 중인 작업만 받기 전에 한 번 7일 연장 (spec: screens-spec.js 홈 "기준")
    try:
        retention.extend(training.repo, key)
    except LookupError as exc:
        raise HTTPException(404, '지침서를 찾을 수 없습니다.') from exc
    except InputError as exc:
        raise HTTPException(409, str(exc)) from exc
    return public_manual(require_manual(training, key), training.files)


@routes.get('/manuals/{key}/source')
def source_file(key: str, user=Depends(admin), training=Depends(service)):
    document = require_manual(training, key)
    return Response(document['source'], media_type='application/octet-stream',
                    headers={'Content-Disposition': f'attachment; filename="source{safe_suffix(document["filename"])}"'})


@routes.get('/manuals/{key}/analysis.json')
def manual_analysis(key: str, user=Depends(admin), training=Depends(service)):
    document = require_manual(training, key)
    path = approved_analysis_path(training.files, document['id'], document['revision'])
    if document['status'] != 'approved' or not path.is_file() or path.is_symlink():
        raise HTTPException(404, '저장된 승인본 JSON을 찾을 수 없습니다.')
    return FileResponse(path, media_type='application/json', filename=f'analysis-{document["id"]}.json')


@routes.get('/manuals/{key}/pages/{page}')
def source_page(key: str, page: int, user=Depends(admin), training=Depends(service)):
    document = require_manual(training, key)
    if document['status'] == 'unreadable' or safe_suffix(document['filename']) != '.pdf':
        raise HTTPException(404, '미리볼 수 있는 PDF가 없습니다.')
    try:
        with fitz.open(stream=document['source'], filetype='pdf') as pdf:
            if not 1 <= page <= len(pdf):
                raise HTTPException(404, '원문 페이지를 찾을 수 없습니다.')
            source = pdf[page-1]
            scale = min(2.0, 1300 / max(source.rect.width, source.rect.height, 1))
            preview = source.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
            return Response(preview.tobytes('png'), media_type='image/png')
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(422, '원문 페이지를 표시할 수 없습니다.') from exc


def safe_suffix(name):
    suffix = Path(name).suffix.lower()
    return suffix if suffix in {'.pdf', '.txt', '.md'} else '.bin'


@routes.post('/manuals/{key}/photos', status_code=201)
def add_photo(key: str, file: UploadFile = File(), user=Depends(admin), training=Depends(service)):
    document = require_manual(training, key)
    data = file.file.read(MAX_PHOTO + 1)
    try:
        if not 0 < len(data) <= MAX_PHOTO:
            raise ValueError
        with Image.open(io.BytesIO(data), formats=['PNG', 'JPEG']) as photo:
            if photo.width * photo.height > MAX_PIXELS:
                raise ValueError
            photo = ImageOps.exif_transpose(photo).convert('RGB')
            photo.thumbnail((1600, 1600))
            clean = Image.new('RGB', photo.size)
            clean.paste(photo, (0, 0))
            result = io.BytesIO()
            clean.save(result, format='PNG')
    except (ValueError, OSError, Image.DecompressionBombError) as exc:
        raise InputError('16 MB 이하의 PNG·JPEG 사진을 선택해 주세요.') from exc
    asset = {'name': f'{uuid4().hex}.png', 'locator': '담당자 등록 사진'}
    with training.repo.connect(write=True) as db:
        current = training.repo.decode(db.execute('SELECT assets, status FROM manuals WHERE id=?', (key,)).fetchone(), ('assets',))
        if current['status'] == 'unreadable' or sum(a['locator'] == '담당자 등록 사진' for a in current['assets']) >= 48:
            raise InputError('요청한 지침서에 사진을 더 등록할 수 없습니다.')
        folder = training.files / key
        folder.mkdir(exist_ok=True)
        (folder / asset['name']).write_bytes(result.getvalue())
        db.execute('UPDATE manuals SET assets=? WHERE id=?', (dump(current['assets']+[asset]), key))
    return asset


@routes.get('/manuals/{key}/photos/{name}')
def photo(key: str, name: str, user=Depends(admin), training=Depends(service)):
    document = require_manual(training, key)
    if not any(item['name'] == name for item in document['assets']):
        raise HTTPException(404, '사진을 찾을 수 없습니다.')
    return FileResponse(training.files / key / name, media_type='image/png')


@routes.put('/manuals/{key}/review')
def review(key: str, payload: Review, user=Depends(admin), training=Depends(service)):
    document = require_manual(training, key)
    try:
        review_manual(training.repo, training.files, document, payload)
    except OSError:
        raise HTTPException(503, '승인본 JSON을 저장할 수 없습니다. 로컬 저장 경로를 확인하세요.') from None
    return public_manual(require_manual(training, key), training.files)


QUESTION_BATCHES = 4  # Evidence batches answered per request; next_batch continues the rest.
MODEL_ERRORS = {
    'context': '모델 입력이 길어 잘렸을 수 있어 답을 쓰지 않았습니다. 질문을 좁혀 다시 시도해 주세요.',
    'timeout': '로컬 모델 응답 시간이 초과됐습니다. 잠시 후 다시 시도해 주세요.',
    'connection': '로컬 AI 서버에 연결할 수 없습니다. 모델 서버 상태를 확인해 주세요.',
}


@routes.post('/manuals/{key}/questions')
def ask_manual(key: str, payload: ManualQuestion, user=Depends(admin), training=Depends(service)):
    # 이 지침서에 저장된 원문(sections)과 분석 단계(outline)만 검색한다. 답은 원문 인용뿐이다.
    document = require_manual(training, key)
    if training.model is None:
        raise HTTPException(409, '로컬 모델이 설정되지 않아 질문할 수 없습니다. (demo 모드)')
    if safe_suffix(document['filename']) != '.pdf':
        raise HTTPException(415, 'PDF로 등록한 지침서에만 질문할 수 있습니다.')
    if document['status'] == 'unreadable' or not document['sections']:
        raise HTTPException(409, '원문을 읽지 못한 지침서에는 질문할 수 없습니다.')
    try:
        result = answer_pdf_question_pages(document['sections'], payload.question, training.model,
                                           start=payload.start, max_calls=QUESTION_BATCHES,
                                           outline=document['outline'])
    except LocalModelError as exc:
        # 원문이 섞일 수 있는 모델 오류 내용은 응답에 넣지 않는다.
        raise HTTPException(503, MODEL_ERRORS.get(exc.code, '로컬 모델 응답을 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.')) from None
    except ValueError as exc:
        raise InputError(str(exc)) from None
    if result['next_batch'] is not None:
        status = 'partial'
    elif result['citations']:
        status = 'answered'
    elif result['omitted']:
        status = 'partial'  # 너무 긴 근거만 있어 담당자가 원문을 직접 봐야 한다.
    else:
        status = 'no_evidence'
    return {'status': status, 'question': payload.question,
            'citations': [describe_citation(item) for item in result['citations']],
            'omitted': result['omitted'], 'start': result['start'], 'next_batch': result['next_batch'],
            'batches': result['batches'], 'remaining_batches': result['remaining_batches'],
            'candidates': result['candidates'], 'remaining_candidates': result['remaining_candidates'],
            'calls': result['calls'], 'model_selected': result['model_selected']}


@routes.get('/studio-assets')
def studio_assets(collection: str, user=Depends(admin)):
    return list_media(LIBRARY, collection.strip())


@routes.get('/studio-assets/{name}')
def studio_file(name: str, user=Depends(admin)):
    return media_file(LIBRARY, name)


@routes.post('/manuals/{key}/generate', status_code=202)
def generate(key: str, payload: Generate | None = None, user=Depends(admin), training=Depends(service)):
    return {'id': training.queue(require_manual(training, key), payload or Generate())}


@routes.get('/courses')
def courses(user=Depends(identity), training=Depends(service)):
    condition = '' if user[1] == 'admin' else "WHERE c.status='published'"
    return training.repo.many(f'''SELECT c.id,c.status,c.manual,c.created,c.generated,c.published,
                                  m.process,m.version,m.mode,m.created AS registered,m.reviewed
                                  FROM courses c JOIN manuals m ON m.id=c.manual {condition} ORDER BY c.created DESC''')


@routes.get('/courses/{key}')
def course_detail(key: str, user=Depends(identity), training=Depends(service)):
    return public_course(require_course(training, key, user), user[1] == 'admin')


NUMERIC = ('토크', '규격', '치수', '길이', 'N·m', 'mm', '온도', '압력')


def video_seconds(path):
    # 영상 길이(초). ffprobe가 없으면 None (화면이 영상 정보로 직접 읽는다)
    tool = shutil.which('ffprobe')
    if not tool or not path.is_file():
        return None
    try:
        out = subprocess.run([tool, '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)],
                             capture_output=True, text=True, timeout=20, check=True).stdout
        return round(float(out.strip()), 1)
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


@routes.get('/courses/{key}/checks')
def course_checks(key: str, user=Depends(admin), training=Depends(service)):
    """미리보기 자동 점검 (spec: screens-spec.js 미리보기 "기준"). 모두 통과해야 게시·다운로드로 간다."""
    course = require_course(training, key, user)
    manual = require_manual(training, course['manual'])
    body, outline = course['body'], manual['outline']
    issues = sum(len(step['issues']) for step in outline)
    held = [issue for step in outline for issue in step.get('holds', {})]
    numeric = [issue for issue in held if any(word in issue for word in NUMERIC)]
    items = body.get('items', {})
    missing = [name for kind, name in (('video', '영상'), ('game', '미니게임'), ('quiz', '퀴즈'))
               if items.get(kind, {}).get('status') != 'ready']
    titles = {i: step['title'] for i, step in enumerate(outline, 1)}
    locators = {step['locator'] for step in outline}
    scenes_ok = all(titles.get(scene['id']) == scene['title'] for scene in body.get('scenes', []))
    quiz_ok = all(q['locator'] in locators for q in body.get('quiz', []))
    same_revision = course['revision'] == manual['revision'] and manual['status'] == 'approved'
    checks = [
        {'id': 'issues', 'label': '확인 항목 모두 처리', 'ok': issues == 0, 'detail': f'남은 확인 항목 {issues}개' if issues else ''},
        {'id': 'holds', 'label': '수치 항목 보류 없음', 'ok': not numeric, 'detail': ', '.join(numeric[:3])},
        {'id': 'items', 'label': '영상·미니게임·퀴즈 모두 만듦', 'ok': not missing, 'detail': ('만들지 못함: ' + ', '.join(missing)) if missing else ''},
        {'id': 'scenes', 'label': '영상 장면이 승인한 작업 단계와 맞음', 'ok': scenes_ok, 'detail': ''},
        {'id': 'quiz', 'label': '퀴즈마다 원문 근거 있음', 'ok': quiz_ok, 'detail': ''},
        {'id': 'revision', 'label': '최신 승인본으로 만듦', 'ok': same_revision, 'detail': '' if same_revision else '내용 확인을 다시 승인한 뒤 새로 만들어 주세요.'},
    ]
    path = training.files / body.get('video_asset', course['id']) / 'lesson.mp4'
    return {'passed': all(c['ok'] for c in checks), 'checks': checks,
            'video_seconds': video_seconds(path), 'scenes': len(body.get('scenes', []))}


@routes.get('/courses/{key}/video')
def video(key: str, user=Depends(identity), training=Depends(service)):
    course = require_course(training, key, user)
    path = training.files / course['body'].get('video_asset', course['id']) / 'lesson.mp4'
    if course['status'] not in {'review', 'published', 'stale', 'generating'} or not path.is_file():
        raise HTTPException(404, '재생할 영상이 없습니다.')
    return FileResponse(path, media_type='video/mp4')


@routes.get('/courses/{key}/package')
def download_package(key: str, user=Depends(admin), training=Depends(service)):
    course = require_course(training, key, user)
    manual = require_manual(training, course['manual'])
    video_path = training.files / course['body'].get('video_asset', course['id']) / 'lesson.mp4'
    response = package(course, video_path, manual['revision_date'])
    # 처음 받은 날부터 7일 뒤 자동 삭제. 다시 받아도 날짜는 그대로.
    retention.mark_downloaded(training.repo, manual['id'])
    return response


@routes.post('/courses/{key}/publish')
def publish(key: str, user=Depends(admin), training=Depends(service)):
    training.publish(require_course(training, key, user))
    return {'ok': True}


@routes.post('/courses/{key}/results/{kind}')
def submit(key: str, kind: str, payload: Answers, user=Depends(identity), training=Depends(service)):
    course = require_course(training, key, user)
    if user[1] not in {'learner', 'educator'}:
        raise HTTPException(403, '교육 담당자 또는 학습자 계정이 필요합니다.')
    if kind not in {'quiz', 'game'} or course['status'] != 'published':
        raise HTTPException(404, '제출할 수 있는 퀴즈·게임이 없습니다.')
    return training.score(course, user[0], kind, payload.answers, record=user[1] == 'learner')


@routes.get('/results')
def results(user=Depends(identity), training=Depends(service)):
    condition, args = ('', ()) if user[1] == 'admin' else ('WHERE r.username=?', (user[0],))
    return training.repo.many(f'''SELECT r.*,m.process,m.version FROM results r
                                   JOIN courses c ON c.id=r.course JOIN manuals m ON m.id=c.manual
                                   {condition} ORDER BY r.created DESC LIMIT 100''', args, ('details',))


@routes.get('/catalog')
def catalog(q: str = '', user=Depends(identity), training=Depends(service)):
    if user[1] not in {'admin', 'educator'}:
        raise HTTPException(403, '교육 담당자 권한이 필요합니다.')
    return training.repo.search_manuals(q[:100].strip().casefold())


@routes.post('/publication-requests/{manual}', status_code=201)
def request_publication(manual: str, user=Depends(identity), training=Depends(service)):
    if user[1] != 'educator':
        raise HTTPException(403, '교육 담당자 계정으로 게시를 요청할 수 있습니다.')
    return training.request_publication(manual, user[0])


@routes.get('/publication-requests')
def publication_requests(user=Depends(identity), training=Depends(service)):
    if user[1] not in {'admin', 'educator'}:
        raise HTTPException(403, '교육 담당자 권한이 필요합니다.')
    condition, args = ('', ()) if user[1] == 'admin' else ('WHERE r.requester=?', (user[0],))
    return training.repo.many(f"""SELECT r.*,m.process,m.version FROM publication_requests r
                                  JOIN manuals m ON m.id=r.manual {condition}
                                  ORDER BY r.created DESC LIMIT 100""", args)
