import json
import sqlite3
import time
import logging
from shutil import rmtree
from . import scenes
from uuid import uuid4

from Back_end.app.documents.extract import InputError
from Back_end.app.documents.analysis_files import load_approved_analysis
from database.db.training import REQUEST_COLUMNS, dump
from Back_end.app.agents.video import encoding as codec
from Back_end.app.agents.video.render import render_video
from Back_end.app.agents.video.resources import LIBRARY, resolve_media
from Back_end.app.agents.quiz import question_text
from Back_end.app.reviews.manuals import ground
from Back_end.app.reviews import holds
from Back_end.app.documents.manuals import convert
from Back_end.schemas.training import GameContent, QuizContent, ReviewStep, VideoContent
from Back_end.app.messaging import mail

LOGGER = logging.getLogger(__name__)
KINDS = {'video': VideoContent, 'quiz': QuizContent, 'game': GameContent}
CONTENT_FIELDS = {'video': ('scene_file', 'scenes', 'format', 'voice', 'video_asset'),
                  'quiz': ('quiz',), 'game': ('cards', 'order')}


def verified_payload(kind, payload, ids, steps):
    clean = KINDS[kind].model_validate(payload).model_dump(mode='json')
    if ids != sorted(set(ids)) or any(not 1 <= i <= len(steps) for i in ids):
        raise InputError('승인된 작업 단계 참조가 올바르지 않습니다.')
    if any(holds.held(steps[i-1]) for i in ids):
        raise InputError('보류한 작업 단계는 교육 자료에 넣을 수 없습니다.')
    steps = holds.teachable(steps)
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


class PublishError(InputError):
    """게시 거절 사유. code로 원인을, action으로 다음에 할 일을 알린다.

    action: 'reapprove' = 내용 확인을 다시 승인한 뒤 새로 생성, 'regenerate' = 같은 승인본에서 다시 생성,
            'generate' = 빠진 콘텐츠를 생성, 'reload' = 화면을 새로 고쳐 상태 확인
    """

    def __init__(self, code, message, action):
        super().__init__(message)
        self.code, self.action = code, action


def approved_outline(db, manual_id, revision):
    """게시 직전, 같은 트랜잭션에서 승인본이 현재 지침서 단계와 같고 원문 근거 검사를 다시 통과하는지 확인한다."""
    row = db.execute(
        """SELECT s.outline, m.outline AS current_outline, m.sections, m.assets
           FROM approved_snapshots s JOIN manuals m ON m.manual_id=s.manual_id AND m.revision=s.revision
           WHERE s.manual_id=? AND s.revision=? AND m.status='approved'""",
        (manual_id, revision)).fetchone()
    if not row:
        raise PublishError('approval_missing', '현재 리비전의 승인 기록이 없습니다. 내용 확인을 다시 승인한 뒤 새로 만들어 주세요.',
                           'reapprove')
    try:
        saved = json.loads(row['outline'])
        current = json.loads(row['current_outline'])
        sections, assets = json.loads(row['sections']), json.loads(row['assets'])
        steps = [ReviewStep.model_validate(step) for step in saved]
    except (ValueError, TypeError) as exc:
        raise PublishError('approval_invalid', '승인본을 읽을 수 없습니다. 내용 확인을 다시 승인한 뒤 새로 만들어 주세요.',
                           'reapprove') from exc
    if saved != current:
        raise PublishError('approval_changed', '승인 이후 작업 단계가 바뀌었습니다. 다시 승인한 뒤 새로 만들어 주세요.',
                           'reapprove')
    try:
        checked = ground(steps, sections, assets)
    except InputError as exc:
        raise PublishError('source_recheck_failed', f'원문 근거를 다시 대조하지 못했습니다: {exc} 내용 확인에서 고쳐 다시 승인해 주세요.',
                           'reapprove') from exc
    issues = [f"{step['title']} - {issue}" for step in checked if not holds.held(step) for issue in step['issues']]
    if issues:
        # 승인 뒤 검수 규칙이 강화된 경우에도 어떤 단계의 무엇 때문인지 알 수 있게 한다.
        raise PublishError('source_recheck_failed',
                           f'현재 검수 기준으로 원문을 다시 대조하니 확인할 항목이 있습니다: {issues[0]}'
                           + (f' 외 {len(issues) - 1}건' if len(issues) > 1 else '')
                           + '. 내용 확인에서 고쳐 다시 승인한 뒤 새로 만들어 주세요.', 'reapprove')
    numeric = holds.numeric_holds(checked)
    if numeric:
        raise PublishError('numeric_hold', f'수치 항목이 보류로 남아 있어 게시할 수 없습니다: {numeric[0]}. 내용 확인에서 값을 정하고 다시 승인해 주세요.',
                           'reapprove')
    if sum(step['ordered'] and not holds.held(step) for step in checked) < 2:
        raise PublishError('source_recheck_failed', '순서가 확인된 단계가 2개 이상 필요합니다. 내용 확인에서 다시 승인해 주세요.',
                           'reapprove')
    # 콘텐츠는 생성할 때 쓴 승인본(저장된 그대로)과 대조한다.
    return saved


def verify_for_publication(body, steps, revision, version):
    """저장된 ready 표시만 믿지 않고, 승인본 기준으로 세 콘텐츠의 근거를 다시 확인한다."""
    if not isinstance(body, dict) or body.get('schema_version') != 1 or not isinstance(body.get('items'), dict):
        raise PublishError('content_outdated', '이전 형식으로 만든 교육 자료라 다시 확인할 수 없습니다. 승인본에서 다시 생성해 주세요.',
                           'regenerate')
    if body.get('outline_revision') != revision or body.get('document_version') != version:
        raise PublishError('content_outdated', '예전 승인본으로 만든 교육 자료입니다. 최신 승인본에서 다시 생성해 주세요.',
                           'regenerate')
    names = {'video': '영상', 'quiz': '퀴즈', 'game': '미니게임'}
    missing = [names[kind] for kind in KINDS if not isinstance(body['items'].get(kind), dict)
               or body['items'][kind].get('status') != 'ready']
    if missing:
        raise PublishError('content_incomplete', f'{", ".join(missing)}을(를) 만든 뒤 게시해 주세요. 영상, 퀴즈, 미니게임이 모두 필요합니다.',
                           'generate')
    if body.get('study_steps') != holds.study_steps(steps) or body.get('held', []) != holds.left_out(steps):
        raise PublishError('content_mismatch', '학습 단계가 승인본과 다릅니다. 승인본에서 다시 생성해 주세요.', 'regenerate')
    for kind, schema in KINDS.items():
        try:
            payload = {field: body[field] for field in schema.model_fields}
            same = verified_payload(kind, payload, body['items'][kind]['step_ids'], steps) == payload
        except (InputError, KeyError, TypeError, IndexError, AttributeError, ValueError):
            same = False
        if not same:
            raise PublishError('content_mismatch', f'{names[kind]} 내용이 승인본과 다릅니다. 승인본에서 다시 생성해 주세요.',
                               'regenerate')


class Training:
    def __init__(self, repo, files, model, renderer, executor, generators, *, notifications, windows_voice=False, vision=None,
                 encoding=None):
        self.repo, self.files, self.model = repo, files, model
        self.renderer, self.executor = renderer, executor
        self.notifications = notifications
        self.delivery = mail.DeliveryQueue()
        self.generators = generators
        self.windows_voice = windows_voice
        self.vision = vision
        self.encoding = encoding or codec.DEFAULT
        self.closing = False

    def convert_later(self, manual_id):
        """변환을 줄 세운다. 영상·퀴즈 만들기와 같은 줄에서 하나씩 처리한다."""
        self.executor.submit(self.convert_waiting, manual_id)

    def convert_waiting(self, manual_id):
        if self.closing:  # 서버를 끄는 중이면 '대기 중'으로 두고, 다시 켤 때 이어서 한다.
            return
        try:
            if convert(self.repo, self.files, self.model, manual_id, vision=self.vision):
                self.notify_review(manual_id)
        except Exception:
            LOGGER.exception('지침서 변환 중 오류')
            self.repo.execute("UPDATE manuals SET status='unreadable', error=? WHERE manual_id=? AND status='converting'",
                              ('변환하는 중에 문제가 생겼습니다. 다시 올려 주세요.', manual_id))

    def resume_waiting(self):
        for row in self.repo.many("SELECT manual_id AS id FROM manuals WHERE status='waiting' ORDER BY created"):
            self.convert_later(row['id'])

    def notify_review(self, manual_id):
        document = self.repo.manual(manual_id)
        issues = sum(len(step['issues']) for step in document['outline']) if document else 0
        if issues:
            mail.notify_admins(self.repo, self.files.parent, 'review', f'[WI-Sync] 확인할 항목 {issues}개: {document["process"]}',
                               f'"{document["process"]} · {document["version"]}" 변환이 끝났어요. 확인할 항목 {issues}개가 있어요. '
                               'WI-Sync 홈에서 이어서 확인해 주세요.', document['owner'], deliver=self.delivery.submit)

    def drain_cleanup(self):
        try:
            pending = self.repo.many('SELECT asset FROM media_cleanup')
        except sqlite3.Error:
            LOGGER.exception('Media cleanup queue unavailable')
            return
        for row in pending:
            key = row['asset']
            try:
                with self.repo.connect(write=True) as db:
                    if db.execute("""SELECT 1 FROM courses WHERE course_id=? OR json_extract(body,'$.video_asset')=?
                                     UNION ALL SELECT 1 FROM manuals WHERE manual_id=?""", (key, key, key)).fetchone():
                        continue
                    target = scenes.folder(self.files, key)
                    if target.exists():
                        rmtree(target)
                    db.execute('DELETE FROM media_cleanup WHERE asset=?', (key,))
            except (sqlite3.Error, OSError, ValueError, RuntimeError):
                LOGGER.warning('Media cleanup deferred: %s', key)

    def delete_manual(self, manual_id):
        """지침서와 거기서 만든 강좌·학습 기록·게시 요청·파일을 모두 지운다. 생성 중이면 거절한다."""
        with self.repo.connect(write=True) as db:
            if not db.execute('SELECT 1 FROM manuals WHERE manual_id=?', (manual_id,)).fetchone():
                raise LookupError('지침서를 찾을 수 없습니다.')
            if db.execute("SELECT 1 FROM courses WHERE manual_id=? AND status='generating'", (manual_id,)).fetchone():
                raise InputError('콘텐츠를 만드는 중에는 삭제할 수 없습니다. 생성이 끝난 뒤 다시 시도해 주세요.')
            courses = [row['course_id'] for row in db.execute('SELECT course_id FROM courses WHERE manual_id=?', (manual_id,))]
            db.execute('DELETE FROM results WHERE course_id IN (SELECT course_id FROM courses WHERE manual_id=?)', (manual_id,))
            db.execute('DELETE FROM publication_requests WHERE manual_id=?', (manual_id,))
            db.execute('DELETE FROM courses WHERE manual_id=?', (manual_id,))
            db.execute('DELETE FROM approved_snapshots WHERE manual_id=?', (manual_id,))
            db.execute('DELETE FROM review_log WHERE manual_id=?', (manual_id,))
            db.execute('DELETE FROM manuals WHERE manual_id=?', (manual_id,))
            db.executemany('INSERT OR IGNORE INTO media_cleanup VALUES (?,?)',
                           [(key, time.time()) for key in (manual_id, *courses)])
        self.drain_cleanup()
        return {'ok': True, 'courses': len(courses)}

    def queue(self, manual, options):
        key = uuid4().hex
        kinds = [options.kind] if options.kind else list(KINDS)
        with self.repo.connect(write=True) as db:
            fresh = db.execute('SELECT status, revision FROM manuals WHERE manual_id=?', (manual['id'],)).fetchone()
            if fresh['status'] != 'approved' or fresh['revision'] != manual['revision']:
                raise InputError('승인된 최신 작업 단계가 필요합니다.')
            if db.execute("SELECT 1 FROM manuals WHERE family=? AND created>? AND status='approved'",
                          (manual['family'], manual['created'])).fetchone():
                raise InputError('이미 승인된 후속 개정본이 있습니다.')
            if db.execute("SELECT 1 FROM courses WHERE manual_id=? AND status='generating'", (manual['id'],)).fetchone():
                raise InputError('이미 생성 중입니다.')
            snapshot = db.execute('SELECT outline, created AS reviewed FROM approved_snapshots WHERE manual_id=? AND revision=?',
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
                    'study_steps': holds.study_steps(manual['outline']), 'held': holds.left_out(manual['outline'])}
            if options.base:
                base = self.repo.decode(db.execute(
                    """SELECT body FROM courses WHERE course_id=? AND manual_id=? AND revision=?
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
            if 'scene_file' in body:
                body.setdefault('video_asset', options.base)
                self.restore_scenes(db, {'id': options.base, 'manual': manual['id'],
                                         'revision': manual['revision']}, body.copy())
                body.pop('scenes', None)
            elif 'scenes' in body:
                asset = body.setdefault('video_asset', options.base)
                try:
                    folder = self.asset_folder(db, {'manual': manual['id'], 'revision': manual['revision']}, asset)
                    scenes.checked(folder / 'lesson.mp4')
                    body['scene_file'] = scenes.save(self.files, asset, body.pop('scenes'))
                except (OSError, RuntimeError, ValueError) as exc:
                    raise InputError('기존 영상 파일을 확인한 뒤 다시 생성해 주세요.') from exc
            for kind in kinds:
                body['items'][kind] = {'status': 'generating', 'step_ids': options.steps or []}
            if options.media:
                body['items']['video']['media'] = options.media.model_dump()
            db.execute('INSERT INTO courses (course_id,manual_id,revision,status,body,created) VALUES (?,?,?,?,?,?)',
                       (key, manual['id'], manual['revision'], 'generating', dump(body), time.time()))
        self.executor.submit(self.produce, key, manual, body, kinds, options.steps, selected, document)
        return key

    def discard_video(self, key):
        try:
            rmtree(scenes.folder(self.files, key), ignore_errors=True)
        except (OSError, RuntimeError, ValueError):
            LOGGER.warning('Unsafe video folder: %s', key)

    def produce(self, key, manual, body, kinds, requested, selected, document):
        for kind in kinds:
            if self.repo.one('SELECT status FROM courses WHERE course_id=?', (key,))['status'] != 'generating':
                return
            try:
                if not self.model and manual['mode'] == 'local':
                    raise InputError('로컬 LLM 연결을 복구해 주세요.')
                version, generator = self.generators[kind]
                output, ids, prompt_version = generator(
                    holds.teachable(manual['outline']), self.model if manual['mode'] == 'local' else None, requested,
                    document=document)
                clean = verified_payload(kind, output, ids, manual['outline'])
                if kind == 'video':
                    scenes.folder(self.files, key)
                    voice = render_video(self.files, key, manual, clean['scenes'], self.renderer,
                                         media=selected, windows_voice=self.windows_voice or bool(selected),
                                         encoding=self.encoding)
                    scenes.checked(scenes.folder(self.files, key) / 'lesson.mp4')
                    clean['scene_file'] = scenes.save(self.files, key, clean.pop('scenes'))
                    clean.update(format='MP4', voice=voice, video_asset=key)
                body.update(clean)
                body['items'][kind] = {**body['items'][kind], 'status': 'ready', 'generator': version,
                                       'prompt': prompt_version, 'step_ids': ids}
            except Exception as exc:
                if kind == 'video':
                    self.discard_video(key)
                LOGGER.warning('Content generation failed: kind=%s error=%s', kind, type(exc).__name__)
                message = str(exc) if isinstance(exc, InputError) else (
                    '콘텐츠 생성에 실패했습니다. 입력 형식과 로컬 연결 설정을 확인해 주세요.')
                body['items'][kind] = {'status': 'failed', 'error': message, 'step_ids': requested or []}
            try:
                updated = self.repo.execute("UPDATE courses SET body=? WHERE course_id=? AND status='generating'",
                                            (dump(body), key))
            except Exception:
                if kind == 'video':
                    self.discard_video(key)
                raise
            if not updated:
                if kind == 'video':
                    self.discard_video(key)
                return
        state = 'review' if any(item['status'] == 'ready' for item in body['items'].values()) else 'failed'
        self.repo.execute("UPDATE courses SET status=?, generated=? WHERE course_id=? AND status='generating'",
                          (state, time.time(), key))
        if state == 'review':
            mail.notify_admins(self.repo, self.files.parent, 'ready', f'[WI-Sync] 교육 자료를 다 만들었어요: {manual["process"]}',
                               f'"{manual["process"]} · {manual["version"]}"의 영상·미니게임·퀴즈를 만들었어요. 미리보기에서 확인하고 게시해 주세요.', manual['owner'], deliver=self.delivery.submit)

    def request_publication(self, manual, requester):
        with self.repo.connect(write=True) as db:
            active = db.execute(
                """SELECT revision FROM manuals WHERE manual_id=? AND status='approved' AND NOT EXISTS (
                    SELECT 1 FROM manuals newer WHERE newer.family=manuals.family
                    AND newer.created>manuals.created AND newer.status='approved')""", (manual,)).fetchone()
            if not active:
                raise InputError('현재 승인된 지침서만 요청할 수 있습니다.')
            if db.execute("SELECT 1 FROM courses WHERE manual_id=? AND status='published'", (manual,)).fetchone():
                raise InputError('이미 게시된 교육 자료가 있습니다.')
            db.execute(
                """INSERT OR IGNORE INTO publication_requests(publication_request_id,manual_id,revision,requester_username,status,created)
                   VALUES (?,?,?,?,'pending',?)""",
                (uuid4().hex, manual, active['revision'], requester, time.time()))
            return dict(db.execute(
                f'''SELECT {REQUEST_COLUMNS.format('publication_requests')} FROM publication_requests
                    WHERE manual_id=? AND revision=? AND requester_username=? AND status='pending' ''',
                (manual, active['revision'], requester)).fetchone())

    def publish(self, course):
        with self.repo.connect(write=True) as db:
            current = db.execute('SELECT c.status,c.revision,c.body,m.version,m.revision AS active_revision,m.status AS manual_status FROM courses c JOIN manuals m ON c.manual_id=m.manual_id WHERE c.course_id=?',
                                 (course['id'],)).fetchone()
            if current['status'] != 'review':
                raise PublishError('course_state', '미리보기(검토) 상태의 교육 자료만 게시할 수 있습니다. 화면을 새로 고쳐 상태를 확인해 주세요.',
                                   'reload')
            if current['revision'] != current['active_revision'] or current['manual_status'] != 'approved':
                raise PublishError('content_outdated', '지침서가 다시 검수되어 이 교육 자료는 예전 승인본 기준입니다. 최신 승인본에서 다시 생성해 주세요.',
                                   'regenerate')
            steps = approved_outline(db, course['manual'], current['revision'])
            body = json.loads(current['body'])
            self.restore_scenes(db, course, body)
            verify_for_publication(body, steps, current['revision'], current['version'])
            self.check_video(db, course, current['revision'], body)
            db.execute("""UPDATE courses SET status='stale' WHERE status='published' AND manual_id IN
                          (SELECT manual_id FROM manuals WHERE family=?)""", (course['family'],))
            db.execute("UPDATE courses SET status='published', published=? WHERE course_id=?", (time.time(), course['id']))
            db.execute("""UPDATE publication_requests SET status='fulfilled', course_id=?
                          WHERE manual_id=? AND revision=? AND status='pending'""",
                       (course['id'], course['manual'], course['revision']))

    def restore_scenes(self, db, course, body):
        if 'scene_file' not in body:
            return
        try:
            asset = body.get('video_asset', course['id'])
            self.asset_folder(db, course, asset)
            restored = scenes.load(self.files, asset, body.pop('scene_file'))
            if body.get('scenes', restored) != restored:
                raise InputError('장면 원본 불일치')
            body['scenes'] = restored
        except (OSError, ValueError, KeyError, RuntimeError) as exc:
            raise PublishError('video_missing', '영상 장면 파일을 확인할 수 없습니다.', 'regenerate') from exc

    def asset_folder(self, db, course, asset):
        path = scenes.folder(self.files, asset)
        if not db.execute('SELECT 1 FROM courses WHERE course_id=? AND manual_id=? AND revision=?',
                          (asset, course['manual'], course['revision'])).fetchone():
            raise InputError('다른 승인본의 영상입니다.')
        return path

    def video_path(self, db, course, body):
        try:
            asset = body.get('video_asset', course['id'])
            if not body.get('scenes'):
                raise InputError('영상 장면이 없습니다.')
            return scenes.checked(self.asset_folder(db, course, asset) / 'lesson.mp4')
        except (OSError, ValueError, RuntimeError) as exc:
            raise PublishError('video_missing', '영상 파일을 확인할 수 없습니다.', 'regenerate') from exc

    def check_video(self, db, course, revision, body):
        self.video_path(db, course, body)
        if body.get('format') != 'MP4' or not isinstance(body.get('voice'), str):
            raise PublishError('video_missing', '영상 형식을 확인해 주세요.', 'regenerate')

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
            if not db.execute("SELECT 1 FROM courses WHERE course_id=? AND status='published'", (course['id'],)).fetchone():
                raise InputError('강좌가 재검토 상태입니다. 학습 목록에서 최신 강좌를 확인해 주세요.')
            if record:
                db.execute('INSERT INTO results (username,course_id,kind,score,total,details,created) VALUES (?,?,?,?,?,?,?)',
                           (user, course['id'], kind, score, len(details), dump(details), time.time()))
        return {'score': score, 'total': len(details), 'details': details}
