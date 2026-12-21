import io
from datetime import date
import os
import secrets
import sqlite3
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
from Back_end.app.documents.manuals import ROOT, upload as register_manual
from Back_end.app.reviews.manuals import review as review_manual
from Back_end.app.documents.analysis_files import approved_analysis_path
from Back_end.schemas.training import Account, Answers, Generate, Login, Review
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


@routes.post('/learners', status_code=201)
def add_learner(payload: Account, user=Depends(admin), training=Depends(service)):
    if len(payload.password) < 12:
        raise InputError('학습자 암호는 12자 이상이어야 합니다.')
    try:
        training.repo.execute('INSERT INTO users VALUES (?,?,?)',
                              (payload.username, password_digest(payload.password), payload.role))
    except sqlite3.IntegrityError as exc:
        raise InputError('이미 사용 중인 아이디입니다.') from exc
    return {'username': payload.username}


@routes.get('/manuals')
def manuals(user=Depends(admin), training=Depends(service)):
    return training.repo.many('SELECT id, family, process, version, filename, status, mode, created, revision_date FROM manuals ORDER BY created DESC')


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
    return public_manual(require_manual(training, key), training.files)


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
    return package(course, video_path, manual['revision_date'])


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
