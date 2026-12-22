import json
import time
import logging
from shutil import rmtree
from uuid import uuid4

from Back_end.app.documents.extract import InputError
from Back_end.app.documents.analysis_files import load_approved_analysis
from database.db.training import dump
from Back_end.app.agents.video import encoding as codec
from Back_end.app.agents.video.render import render_video
from Back_end.app.agents.video.resources import LIBRARY, resolve_media
from Back_end.app.agents.quiz import question_text
from Back_end.app.reviews.manuals import ground
from Back_end.schemas.training import GameContent, QuizContent, Step, VideoContent
from Back_end.app.messaging import mail

LOGGER = logging.getLogger(__name__)
KINDS = {'video': VideoContent, 'quiz': QuizContent, 'game': GameContent}
CONTENT_FIELDS = {'video': ('scenes', 'format', 'voice', 'video_asset'),
                  'quiz': ('quiz',), 'game': ('cards', 'order')}


def verified_payload(kind, payload, ids, steps):
    clean = KINDS[kind].model_validate(payload).model_dump(mode='json')
    if ids != sorted(set(ids)) or any(not 1 <= i <= len(steps) for i in ids):
        raise InputError('승인된 작업 단계 참조가 올바르지 않습니다.')
    if kind == 'video':
        valid = clean['scenes'] == [{'id': i, **steps[i-1]} for i in ids]
    elif kind == 'game':
        valid = (ids == clean['order'] and all(
            steps[card['id']-1]['ordered'] and
            all(card[field] == steps[card['id']-1][field] for field in ('title', 'detail'))
            for card in clean['cards']))
    else:
        titles = {step['title'] for step in steps if step['ordered']}
        valid = ids == [q['step'] for q in clean['quiz']] and all(
            i > 1 and steps[i-2]['ordered'] and steps[i-1]['ordered'] and
            question['prompt'] == question_text(steps[i-2]) and
            question['choices'][question['correct']] == steps[i-1]['title'] and
            set(question['choices']) <= titles and
            question['explanation'] == steps[i-1]['detail'] and
            question['locator'] == steps[i-1]['locator']
            for i, question in zip(ids, clean['quiz'])
        )
    if not valid:
        raise InputError('콘텐츠가 승인된 작업 정보와 일치하지 않습니다.')
    return clean


def approved_outline(db, manual_id, revision):
    """게시 직전, 같은 트랜잭션에서 승인본이 현재 지침서 단계와 같고 원문 근거 검사를 다시 통과하는지 확인한다."""
    row = db.execute(
        """SELECT s.outline, m.outline AS current_outline, m.sections, m.assets
           FROM approved_snapshots s JOIN manuals m ON m.id=s.manual AND m.revision=s.revision
           WHERE s.manual=? AND s.revision=? AND m.status='approved'""",
        (manual_id, revision)).fetchone()
    error = '승인본과 원문을 확인한 뒤 다시 검수해 주세요.'
    if not row:
        raise InputError(error)
    try:
        saved = json.loads(row['outline'])
        checked = ground([Step.model_validate(step) for step in saved],
                         json.loads(row['sections']), json.loads(row['assets']))
        if (saved != json.loads(row['current_outline']) or any(step['issues'] for step in checked)
                or sum(step['ordered'] for step in checked) < 2):
            raise InputError(error)
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise InputError(error) from exc
    # 콘텐츠는 생성할 때 쓴 승인본(저장된 그대로)과 대조한다.
    return saved


def verify_for_publication(body, steps, revision, version):
    """저장된 ready 표시만 믿지 않고, 승인본 기준으로 세 콘텐츠의 근거를 다시 확인한다."""
    try:
        if (body.get('schema_version') != 1 or body['outline_revision'] != revision
                or body['document_version'] != version):
            raise InputError('승인 버전이 일치하지 않습니다. 승인본에서 다시 생성하세요.')
        expected = [{'id': i, **{field: step[field] for field in ('title', 'detail', 'locator')}}
                    for i, step in enumerate(steps, 1)]
        if body['study_steps'] != expected:
            raise InputError('학습 단계가 승인본과 일치하지 않습니다.')
        for kind, schema in KINDS.items():
            item = body['items'][kind]
            if item['status'] != 'ready':
                raise InputError('영상, 퀴즈, 미니게임을 모두 생성하고 검수한 뒤 게시해 주세요.')
            payload = {field: body[field] for field in schema.model_fields}
            if verified_payload(kind, payload, item['step_ids'], steps) != payload:
                raise InputError('저장된 교육 콘텐츠 형식을 확인하세요.')
    except InputError:
        raise
    except (KeyError, TypeError, IndexError, AttributeError, ValueError) as exc:
        raise InputError('콘텐츠와 승인 단계의 일치 여부를 확인한 뒤 다시 생성하세요.') from exc


class Training:
    def __init__(self, repo, files, model, renderer, executor, generators, *, windows_voice=False, vision=None,
                 encoding=None):
        self.repo, self.files, self.model = repo, files, model
        self.renderer, self.executor = renderer, executor
        self.generators = generators
        self.windows_voice = windows_voice
        self.vision = vision
        self.encoding = encoding or codec.DEFAULT

    def delete_manual(self, manual_id):
        """지침서와 거기서 만든 강좌·학습 기록·게시 요청·파일을 모두 지운다. 생성 중이면 거절한다."""
        with self.repo.connect(write=True) as db:
            if not db.execute('SELECT 1 FROM manuals WHERE id=?', (manual_id,)).fetchone():
                raise LookupError('지침서를 찾을 수 없습니다.')
            if db.execute("SELECT 1 FROM courses WHERE manual=? AND status='generating'", (manual_id,)).fetchone():
                raise InputError('콘텐츠를 만드는 중에는 삭제할 수 없습니다. 생성이 끝난 뒤 다시 시도해 주세요.')
            courses = [row['id'] for row in db.execute('SELECT id FROM courses WHERE manual=?', (manual_id,))]
            db.execute('DELETE FROM results WHERE course IN (SELECT id FROM courses WHERE manual=?)', (manual_id,))
            db.execute('DELETE FROM publication_requests WHERE manual=?', (manual_id,))
            db.execute('DELETE FROM courses WHERE manual=?', (manual_id,))
            db.execute('DELETE FROM approved_snapshots WHERE manual=?', (manual_id,))
            db.execute('DELETE FROM manuals WHERE id=?', (manual_id,))
        for key in (manual_id, *courses):
            rmtree(self.files / key, ignore_errors=True)
        return {'ok': True, 'courses': len(courses)}

    def queue(self, manual, options):
        key = uuid4().hex
        kinds = [options.kind] if options.kind else list(KINDS)
        with self.repo.connect(write=True) as db:
            fresh = db.execute('SELECT status, revision FROM manuals WHERE id=?', (manual['id'],)).fetchone()
            if fresh['status'] != 'approved' or fresh['revision'] != manual['revision']:
                raise InputError('승인된 최신 작업 단계가 필요합니다.')
            if db.execute("SELECT 1 FROM manuals WHERE family=? AND created>? AND status='approved'",
                          (manual['family'], manual['created'])).fetchone():
                raise InputError('이미 승인된 후속 개정본이 있습니다.')
            if db.execute("SELECT 1 FROM courses WHERE manual=? AND status='generating'", (manual['id'],)).fetchone():
                raise InputError('이미 생성 중입니다.')
            snapshot = db.execute('SELECT outline, created AS reviewed FROM approved_snapshots WHERE manual=? AND revision=?',
                                  (manual['id'], manual['revision'])).fetchone()
            if not snapshot:
                raise InputError('현재 리비전의 승인 기록이 없습니다.')
            analysis = load_approved_analysis(self.files, manual, snapshot)
            document = {field: analysis[field] for field in ('analysis_id', 'process', 'version', 'revision')}
            manual = {**manual, 'outline': analysis['outline']}
            selected = {}
            if options.media:
                if (options.steps != sorted(set(options.steps)) or options.steps[0] < 1
                        or options.steps[-1] > len(manual['outline'])):
                    raise InputError('승인된 단계 번호를 원문 순서로 선택해 주세요.')
                for index, choice in zip(options.steps, options.media.choices):
                    selected[index] = resolve_media(LIBRARY, options.media.collection,
                                                    manual['outline'][index-1], choice)
            body = {'schema_version': 1, 'document_version': manual['version'],
                    'outline_revision': manual['revision'], 'mode': manual['mode'], 'items': {},
                    'study_steps': [{'id': i, **{field: step[field] for field in ('title', 'detail', 'locator')}}
                                    for i, step in enumerate(manual['outline'], 1)]}
            if options.base:
                base = self.repo.decode(db.execute(
                    """SELECT body FROM courses WHERE id=? AND manual=? AND revision=?
                       AND status IN ('review','published','failed')""",
                    (options.base, manual['id'], manual['revision'])).fetchone(), ('body',))
                if not base:
                    raise InputError('같은 승인본에서 생성한 콘텐츠만 이어서 편집할 수 있습니다.')
                if 'items' not in base['body']:
                    raise InputError('이전 형식 강좌는 세 콘텐츠를 다시 생성해 주세요.')
                body['items'] = {kind: item for kind, item in base['body']['items'].items() if kind in KINDS}
                for other in KINDS.keys() - set(kinds):
                    for field in CONTENT_FIELDS[other]:
                        if field in base['body']:
                            body[field] = base['body'][field]
            for kind in kinds:
                body['items'][kind] = {'status': 'generating', 'step_ids': options.steps or []}
            if options.media:
                body['items']['video']['media'] = options.media.model_dump()
            db.execute('INSERT INTO courses (id,manual,revision,status,body,created) VALUES (?,?,?,?,?,?)',
                       (key, manual['id'], manual['revision'], 'generating', dump(body), time.time()))
        self.executor.submit(self.produce, key, manual, body, kinds, options.steps, selected, document)
        return key

    def produce(self, key, manual, body, kinds, requested, selected, document):
        for kind in kinds:
            if self.repo.one('SELECT status FROM courses WHERE id=?', (key,))['status'] != 'generating':
                return
            try:
                if not self.model and manual['mode'] == 'local':
                    raise InputError('로컬 LLM 연결을 복구해 주세요.')
                version, generator = self.generators[kind]
                output, ids, prompt_version = generator(
                    manual['outline'], self.model if manual['mode'] == 'local' else None, requested,
                    document=document)
                clean = verified_payload(kind, output, ids, manual['outline'])
                if kind == 'video':
                    voice = render_video(self.files, key, manual, clean['scenes'], self.renderer,
                                         media=selected, windows_voice=self.windows_voice or bool(selected),
                                         encoding=self.encoding)
                    clean.update(format='MP4', voice=voice, video_asset=key)
                body.update(clean)
                body['items'][kind] = {**body['items'][kind], 'status': 'ready', 'generator': version,
                                       'prompt': prompt_version, 'step_ids': ids}
            except Exception as exc:
                if kind == 'video':
                    rmtree(self.files / key, ignore_errors=True)
                LOGGER.warning('Content generation failed: kind=%s error=%s', kind, type(exc).__name__)
                message = str(exc) if isinstance(exc, InputError) else (
                    '콘텐츠 생성에 실패했습니다. 입력 형식과 로컬 연결 설정을 확인해 주세요.')
                body['items'][kind] = {'status': 'failed', 'error': message, 'step_ids': requested or []}
            self.repo.execute("UPDATE courses SET body=? WHERE id=? AND status='generating'", (dump(body), key))
        state = 'review' if any(item['status'] == 'ready' for item in body['items'].values()) else 'failed'
        self.repo.execute("UPDATE courses SET status=?, generated=? WHERE id=? AND status='generating'",
                          (state, time.time(), key))
        if state == 'review':
            mail.notify_admins(self.repo, self.files.parent, 'ready', f'[WI-Sync] 교육 자료를 다 만들었어요: {manual["process"]}',
                               f'"{manual["process"]} · {manual["version"]}"의 영상·미니게임·퀴즈를 만들었어요. 미리보기에서 확인하고 게시해 주세요.')

    def request_publication(self, manual, requester):
        with self.repo.connect(write=True) as db:
            active = db.execute(
                """SELECT revision FROM manuals WHERE id=? AND status='approved' AND NOT EXISTS (
                    SELECT 1 FROM manuals newer WHERE newer.family=manuals.family
                    AND newer.created>manuals.created AND newer.status='approved')""", (manual,)).fetchone()
            if not active:
                raise InputError('현재 승인된 지침서만 요청할 수 있습니다.')
            if db.execute("SELECT 1 FROM courses WHERE manual=? AND status='published'", (manual,)).fetchone():
                raise InputError('이미 게시된 교육 자료가 있습니다.')
            db.execute(
                """INSERT OR IGNORE INTO publication_requests(id,manual,revision,requester,status,created)
                   VALUES (?,?,?,?,'pending',?)""",
                (uuid4().hex, manual, active['revision'], requester, time.time()))
            return dict(db.execute(
                "SELECT * FROM publication_requests WHERE manual=? AND revision=? AND requester=? AND status='pending'",
                (manual, active['revision'], requester)).fetchone())

    def publish(self, course):
        with self.repo.connect(write=True) as db:
            current = db.execute('SELECT c.status,c.revision,c.body,m.version,m.revision AS active_revision,m.status AS manual_status FROM courses c JOIN manuals m ON c.manual=m.id WHERE c.id=?',
                                 (course['id'],)).fetchone()
            if current['status'] != 'review' or current['revision'] != current['active_revision'] or current['manual_status'] != 'approved':
                raise InputError('게시할 수 없는 상태입니다. 작업 단계와 콘텐츠의 승인 상태를 확인하세요.')
            steps = approved_outline(db, course['manual'], current['revision'])
            verify_for_publication(json.loads(current['body']), steps, current['revision'], current['version'])
            db.execute("""UPDATE courses SET status='stale' WHERE status='published' AND manual IN
                          (SELECT id FROM manuals WHERE family=?)""", (course['family'],))
            db.execute("UPDATE courses SET status='published', published=? WHERE id=?", (time.time(), course['id']))
            db.execute("""UPDATE publication_requests SET status='fulfilled', course=?
                          WHERE manual=? AND revision=? AND status='pending'""",
                       (course['id'], course['manual'], course['revision']))

    def score(self, course, user, kind, answers, *, record=True):
        body = course['body']
        if kind == 'quiz':
            if len(answers) != len(body['quiz']) or any(not 0 <= answer < len(q['choices']) for answer, q in zip(answers, body['quiz'])):
                raise InputError('모든 문항에 유효한 선택지를 선택해 주세요.')
            details = [{'step': q['step'], 'correct': answer == q['correct'], 'answer': answer,
                        'expected': q['choices'][q['correct']], 'explanation': q['explanation'], 'locator': q['locator']}
                       for answer, q in zip(answers, body['quiz'])]
        else:
            if sorted(answers) != sorted(body['order']):
                raise InputError('모든 카드를 한 번씩 배열해 주세요.')
            by_id = {c['id']: c for c in body['cards']}
            details = [{'step': expected, 'correct': answer == expected, 'answer': answer,
                        'expected': by_id[expected]['title'], 'explanation': by_id[expected]['detail']}
                       for answer, expected in zip(answers, body['order'])]
        score = sum(row['correct'] for row in details)
        with self.repo.connect(write=record) as db:
            if not db.execute("SELECT 1 FROM courses WHERE id=? AND status='published'", (course['id'],)).fetchone():
                raise InputError('강좌가 재검토 상태입니다. 학습 목록에서 최신 강좌를 확인해 주세요.')
            if record:
                db.execute('INSERT INTO results (username,course,kind,score,total,details,created) VALUES (?,?,?,?,?,?,?)',
                           (user, course['id'], kind, score, len(details), dump(details), time.time()))
        return {'score': score, 'total': len(details), 'details': details}
