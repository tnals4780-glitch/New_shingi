"""로그인 잠금, 본인 작업만 보기, 변환 줄 세우기, 같은 판 안내, 검수 기록, 보류 빼고 만들기, 다른 값 확정."""
import csv
import io
import json
import secrets
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from fastapi.testclient import TestClient

from Back_end.app.api import training as api
from Back_end.app.api.auth import password_digest
from Back_end.app.documents import manuals as documents
from Back_end.app.main import create_app
from tests.integration import test_training
from tests.integration.waiting import wait_for_status

RENDER = 'Back_end.app.training.service.render_video'
SOURCE = '1. 색종이를 준비합니다.\n2. 색깔별로 분류합니다.\n3. 수량을 기록합니다.\n4. 상자에 담습니다.\n5. 라벨을 붙입니다.'


class Records(unittest.TestCase):
    def setUp(self):
        self.flow = test_training.TrainingFlow()
        self.addCleanup(self.flow.doCleanups)
        self.flow.setUp()
        self.client, self.app = self.flow.client, self.flow.client.app
        self.training = self.app.state.training
        self.wait_for_course = self.flow.wait_for_course

    def other_admin(self):
        password = secrets.token_urlsafe(24)
        self.training.repo.execute('INSERT INTO users (username, digest, role) VALUES (?,?,?)',
                                   ('second', password_digest(password), 'admin'))
        client = TestClient(self.app)
        self.addCleanup(client.close)
        client.post('/api/login', json={'username': 'second', 'password': password}).raise_for_status()
        return client

    def upload(self, text=SOURCE, status=201, **data):
        reply = self.client.post('/api/manuals', data={'process': '색종이 정리', 'version': 'Rev.1', **data},
                                 files={'file': ('steps.txt', text.encode(), 'text/plain')})
        self.assertEqual(reply.status_code, status, reply.text)
        return reply.json()

    def review(self, doc, status=200, **options):
        reply = self.client.put(f'/api/manuals/{doc["id"]}/review',
                                json={'steps': doc['outline'], 'revision': doc['revision'], **options})
        self.assertEqual(reply.status_code, status, reply.text)
        return reply.json()

    def log(self, doc):
        return self.client.get(f'/api/manuals/{doc["id"]}/review-log').json()

    def generate(self, doc):
        with patch(RENDER, side_effect=test_training.fake_render()):
            queued = self.client.post(f'/api/manuals/{doc["id"]}/generate')
            self.assertEqual(queued.status_code, 202, queued.text)
            return self.wait_for_course(queued.json()['id'])

    # ---- 로그인 잠금 ----
    def test_five_wrong_logins_lock_the_connection_for_ten_minutes(self):
        visitor = TestClient(self.app)
        self.addCleanup(visitor.close)
        right = {'username': 'admin', 'password': self.flow.admin_password}
        names = ['admin', 'nobody', 'admin', 'nobody', 'admin']
        codes = [visitor.post('/api/login', json={'username': name, 'password': 'wrong-password'}) for name in names]
        self.assertEqual([reply.status_code for reply in codes], [401, 401, 401, 401, 429])
        locked = visitor.post('/api/login', json=right)
        self.assertEqual((locked.status_code, locked.json()['detail']), (429, api.LOCKED))
        self.assertGreater(int(locked.headers['retry-after']), 500)
        self.assertEqual(self.client.get('/api/session').status_code, 200)  # 이미 로그인한 사람은 그대로
        with patch.object(api.time, 'monotonic', return_value=time.monotonic() + 601):
            self.assertEqual(visitor.post('/api/login', json=right).status_code, 200)

    def test_correct_login_clears_the_count(self):
        right = {'username': 'admin', 'password': self.flow.admin_password}
        for _ in range(2):
            for _ in range(4):
                self.assertEqual(self.client.post('/api/login', json={**right, 'password': 'wrong-password'}).status_code, 401)
            self.assertEqual(self.client.post('/api/login', json=right).status_code, 200)

    # ---- 본인 작업만 ----
    def test_only_the_uploader_sees_the_work(self):
        doc = self.upload()
        course = self.generate(self.review(doc, approve=True))
        second = self.other_admin()
        base, lesson = f'/api/manuals/{doc["id"]}', f'/api/courses/{course["id"]}'
        for url in ('/api/manuals', '/api/courses', '/api/catalog', '/api/results', '/api/publication-requests'):
            self.assertEqual(second.get(url).json(), [], url)
        for url in (base, base + '/source', base + '/analysis.json', base + '/review-log', base + '/review-log.csv',
                    lesson, lesson + '/checks', lesson + '/video', lesson + '/package'):
            self.assertEqual(second.get(url).status_code, 404, url)
        for reply in (second.delete(base), second.post(base + '/extend'), second.post(base + '/generate'),
                      second.post(lesson + '/publish'),
                      second.put(base + '/review', json={'steps': doc['outline'], 'revision': 1}),
                      second.post('/api/manuals', data={'process': 'x', 'version': '2', 'previous': doc['id']},
                                  files={'file': ('a.txt', SOURCE.encode(), 'text/plain')})):
            self.assertEqual(reply.status_code, 404, reply.text)
        self.assertEqual([row['id'] for row in self.client.get('/api/manuals').json()], [doc['id']])
        self.training.repo.execute("UPDATE manuals SET owner_username=''")
        self.assertEqual(len(second.get('/api/manuals').json()), 1)

    def test_mail_goes_to_the_uploader_only(self):
        self.other_admin()
        repo = self.training.repo
        repo.execute("UPDATE users SET email=username || '@example.com'")
        # Read only after all recipients have been processed and the file closed.
        self.enterContext(patch.object(self.training.delivery, 'submit', api.mail.send))
        with patch.dict('os.environ', WISYNC_SMTP_HOST=''), patch.object(api, 'later', lambda training, fn, *args: fn(*args)):
            self.upload(text='1. Prepare fixture; Torque: 10\n2. Record result')
        box = Path(self.flow.directory.name) / 'outbox.log'
        self.assertTrue(box.is_file(), '검토 알림이 outbox.log에 기록되지 않았습니다')
        text = box.read_text(encoding='utf-8')
        self.assertIn('admin@example.com', text)
        self.assertNotIn('second@example.com', text)

    def test_upload_delivers_review_mail_in_background(self):
        self.training.repo.execute("UPDATE users SET email='admin@example.com' WHERE username='admin'")
        delivered = threading.Event()
        workers = []
        send = api.mail.send

        def record(*args):
            workers.append(threading.current_thread())
            send(*args)
            delivered.set()

        with patch.dict('os.environ', WISYNC_SMTP_HOST=''), patch.object(api.mail, 'send', record):
            self.upload(text='1. Prepare fixture; Torque: 10\n2. Record result')
            self.assertTrue(delivered.wait(10), '10초 안에 업로드 알림 발송이 완료되지 않았습니다')
        box = Path(self.flow.directory.name) / 'outbox.log'
        self.assertEqual(workers, [self.training.delivery.worker])
        self.assertIn('admin@example.com', box.read_text(encoding='utf-8'))

    def test_upload_survives_notification_shutdown(self):
        self.training.notifications.shutdown()
        with self.assertLogs(api.__name__, level='WARNING') as logs:
            self.upload()
        self.assertIn('알림 작업 등록 실패', ' '.join(logs.output))

    def test_shutdown_limits_mail_wait(self):
        started, release, finished = threading.Event(), threading.Event(), threading.Event()

        def blocked(*args):
            started.set()
            release.wait(10)
            finished.set()

        with patch.object(api.mail, 'send', blocked), patch.dict('os.environ', WISYNC_MAIL_SHUTDOWN_SECONDS='0.05'):
            try:
                self.training.delivery.submit(self.training.files.parent, 'admin@example.com', 'test', 'test')
                self.assertTrue(started.wait(5), '메일 작업이 시작되지 않았습니다')
                with self.assertLogs(api.mail.__name__, level='WARNING') as logs:
                    self.flow.doCleanups()
                self.assertIn('0.05초 초과', ' '.join(logs.output))
                self.assertFalse(finished.is_set(), '종료가 메일 전송 완료까지 대기했습니다')
            finally:
                release.set()
                self.assertTrue(finished.wait(5), '메일 작업이 종료되지 않았습니다')

    # ---- 변환 줄 ----
    def wait(self, key, statuses):
        return wait_for_status(self.client, f'/api/manuals/{key}', statuses.__contains__, statuses)

    def test_background_uploads_wait_in_line_and_can_be_deleted(self):
        gate, original = threading.Event(), documents.extract
        timed_out = threading.Event()
        self.addCleanup(gate.set)

        def slow(*args):
            # Keep the gate closed beyond the 60s status deadline plus intervening API checks.
            if not gate.wait(90):
                timed_out.set()
            return original(*args)

        with patch.object(documents, 'extract', slow):
            first, second, third, fourth = (self.upload(status=202, version=str(i), background='true') for i in range(4))
            self.wait(first['id'], ['converting'])
            rows = {row['id']: row for row in self.client.get('/api/manuals').json()}
            self.assertEqual([rows[doc['id']]['status'] for doc in (first, second, third)], ['converting', 'waiting', 'waiting'])
            self.assertEqual([rows[doc['id']].get('ahead') for doc in (first, second, third)], [None, 1, 2])
            url = f'/api/manuals/{first["id"]}'
            self.assertEqual(self.client.put(url + '/review', json={'steps': [
                {'title': 'a', 'detail': 'a', 'locator': 'a', 'quote': 'a'}], 'revision': 0}).status_code, 422)
            self.assertEqual(self.client.post(url + '/generate').status_code, 422)
            for doc in (first, second):  # 변환 중·대기 중에도 지울 수 있다
                self.assertEqual(self.client.delete(f'/api/manuals/{doc["id"]}').status_code, 200)
            gate.set()
            self.assertFalse(timed_out.is_set(), '변환 대기 해제 신호 누락')
            done = self.wait(third['id'], ['draft', 'needs_review'])
            self.wait(fourth['id'], ['draft', 'needs_review'])
        self.assertEqual(len(done['outline']), 5)
        self.assertFalse((self.training.files / first['id']).exists())

    def test_unexpected_error_becomes_a_failed_conversion(self):
        with patch.object(documents, 'extract', side_effect=RuntimeError('boom')):
            key = self.upload(status=202, background='true')['id']
            doc = self.wait(key, ['unreadable'])
        self.assertIn('다시 올려', doc['error'])

    def test_waiting_work_resumes_after_restart(self):
        repo = self.training.repo
        waiting = documents.begin(repo, '공정', '1', 'a.txt', SOURCE.encode(), owner='admin')
        broken = documents.begin(repo, '공정', '2', 'a.txt', SOURCE.encode(), owner='admin')
        repo.execute("UPDATE manuals SET status='converting' WHERE manual_id=?", (broken,))
        with TestClient(create_app()) as again:
            again.post('/api/login', json={'username': 'admin', 'password': self.flow.admin_password}).raise_for_status()
            self.client = again
            self.assertEqual(len(self.wait(waiting, ['draft', 'needs_review'])['outline']), 5)
            self.assertIn('재시작', self.wait(broken, ['unreadable'])['error'])

    # ---- 같은 판, 올릴 권한 ----
    def test_same_edition_is_reported(self):
        doc = self.upload()
        self.upload(text=' ', version='Rev.9')
        found = self.client.get('/api/manuals/same', params={'process': ' 색종이  정리', 'version': 'rev.1'}).json()
        self.assertEqual([(row['id'], row['issues']) for row in found], [(doc['id'], 0)])
        self.assertNotIn('outline', found[0])
        for version in ('Rev.2', 'Rev.9'):  # 없는 판, 읽기 실패한 판
            self.assertEqual(self.client.get('/api/manuals/same', params={'process': '색종이 정리', 'version': version}).json(), [])
        self.assertEqual(self.other_admin().get('/api/manuals/same', params={'process': '색종이 정리', 'version': 'Rev.1'}).json(), [])

    def test_upload_consent_is_recorded_with_person_and_time(self):
        self.assertEqual(self.log(self.upload(version='0')), [])
        row, = self.log(self.upload(consent='true'))
        self.assertEqual((row['action'], row['username']), ('올릴 권한 확인', 'admin'))
        self.assertAlmostEqual(row['created'], time.time(), delta=30)

    # ---- 검수 기록 ----
    def test_choices_holds_and_edits_are_logged_and_exported(self):
        doc = self.upload(text='1. Prepare fixture; Torque: 10 Nm\n2. Record result\n3. Close box')
        first, second, third = doc['outline']
        first.update(issues=['규격 확인', '이름 확인'], spec='')
        second['issues'] = ['뜻이 애매함']
        doc = self.review(doc)
        doc['outline'][0].update(issues=['이름 확인'], spec='10 Nm')
        doc['outline'][1]['holds'] = {'뜻이 애매함': '=현장 확인'}
        doc = self.review(doc)
        doc['outline'].insert(1, {**doc['outline'][2], 'title': '새 단계', 'issues': []})
        doc = self.review(doc)
        rows = [row for row in self.log(doc)]
        chosen = next(row for row in rows if row['action'] == '값 고름')
        self.assertEqual((chosen['username'], chosen['step'], chosen['item']), ('admin', 1, '규격 확인'))
        self.assertIn('규격: 10 Nm', chosen['new_value'])
        hold = next(row for row in rows if row['action'] == '보류')
        self.assertEqual((hold['step'], hold['item'], hold['reason']), (2, '뜻이 애매함', '=현장 확인'))
        self.assertEqual([row['title'] for row in rows if row['action'] == '단계 추가'], ['새 단계'])
        self.assertEqual(sum(row['action'] == '보류' for row in rows), 1)
        reply = self.client.get(f'/api/manuals/{doc["id"]}/review-log.csv')
        self.assertTrue(reply.content.startswith(b'\xef\xbb\xbf'))
        table = list(csv.reader(io.StringIO(reply.content.decode('utf-8-sig'))))
        self.assertEqual(len(table), len(rows) + 1)
        self.assertIn("'=현장 확인", [row[8] for row in table])
        self.client.delete(f'/api/manuals/{doc["id"]}').raise_for_status()
        self.assertEqual(self.training.repo.many('SELECT * FROM review_log'), [])

    def test_rejected_save_leaves_no_record(self):
        doc = self.upload()
        before = self.log(doc)
        doc['outline'][0]['spec'] = '99 N·m'
        self.review(doc, 422)
        self.assertEqual(self.log(doc), before)

    # ---- 보류한 내용만 빼고 만들기 ----
    def test_held_step_is_left_out_everywhere(self):
        doc = self.upload()
        doc['outline'][2].update(issues=['뜻이 애매함'], holds={'뜻이 애매함': '담당자 확인 중'})
        doc = self.review(doc)
        self.review(doc, 422, approve=True)
        doc = self.review(doc, approve=True, without_held=True)
        self.assertEqual(doc['status'], 'approved')
        course = self.generate(doc)
        body = course['body']
        self.assertEqual(body['held'], [{'id': 3, 'title': doc['outline'][2]['title']}])
        self.assertEqual([scene['id'] for scene in body['scenes']], [1, 2, 4, 5])
        self.assertEqual([step['id'] for step in body['study_steps']], [1, 2, 4, 5])
        self.assertEqual(body['order'], [1, 2, 4, 5])
        # 3단계가 빠졌으니 "2단계 다음은 4단계"라고 묻지 않는다
        self.assertEqual([question['step'] for question in body['quiz']], [2, 5])
        self.assertNotIn(doc['outline'][2]['title'], json.dumps([body['quiz'], body['cards']], ensure_ascii=False))
        checks = self.client.get(f'/api/courses/{course["id"]}/checks').json()
        self.assertTrue(checks['passed'], checks)
        self.assertEqual(len(checks['held']), 1)
        published = self.client.post(f'/api/courses/{course["id"]}/publish')
        self.assertEqual(published.status_code, 200, published.text)
        with ZipFile(io.BytesIO(self.client.get(f'/api/courses/{course["id"]}/package').content)) as archive:
            data = json.loads(archive.read('course.js').decode().split('trainingPackage = ')[1].rstrip(';'))
            self.assertEqual(data['held'], [f'3단계 {doc["outline"][2]["title"]}'])
            log = archive.read('검수기록.csv').decode('utf-8-sig')
        self.assertIn('담당자 확인 중', log)
        self.assertIn('보류한 3단계는 빼고 승인', log)

    def test_numeric_hold_cannot_be_published(self):
        doc = self.upload()
        doc['outline'][4].update(issues=['토크 값 확인'], holds={'토크 값 확인': '담당자 확인 중'})
        course = self.generate(self.review(doc, approve=True, without_held=True))
        checks = self.client.get(f'/api/courses/{course["id"]}/checks').json()
        self.assertFalse(checks['passed'])
        refused = self.client.post(f'/api/courses/{course["id"]}/publish')
        self.assertEqual((refused.status_code, refused.json().get('code')), (422, 'numeric_hold'), refused.text)

    def test_only_held_issues_may_remain(self):
        doc = self.upload()
        doc['outline'][0]['issues'] = ['확인 필요']
        self.review(doc, 422, approve=True, without_held=True)
        for step in doc['outline'][:4]:
            step.update(issues=['확인 필요'], holds={'확인 필요': '확인 중'})
        self.assertIn('2개보다 적어', self.review(doc, 422, approve=True, without_held=True)['detail'])

    def test_ai_flag_must_be_saved_first_unless_held(self):
        doc = self.upload()
        flag = 'AI 검수: 원문과 비교하세요.'
        doc['outline'][2]['issues'] = [flag]
        doc = self.review(doc)
        cleared = json.loads(json.dumps(doc))
        cleared['outline'][2]['issues'] = []
        self.review(cleared, 422, approve=True, without_held=True)
        doc['outline'][2]['holds'] = {flag: '확인 중'}
        self.review(doc, approve=True, without_held=True)

    # ---- 원문과 다른 값 확정 ----
    def test_different_value_needs_a_reason_and_is_logged(self):
        doc = self.upload()
        doc['outline'][1].update(spec='45 N·m', detail='색깔별로 45 N·m로 분류합니다.')
        refused = self.review(doc, 422)
        self.assertEqual((refused['code'], refused['action']), ('source_mismatch', 'confirm'))
        self.assertEqual([(row['step'], row['value']) for row in refused['mismatches']], [(2, '45 N·m')])
        doc['outline'][1]['confirmed'] = {'45 N·m': '  '}
        self.review(doc, 422)
        doc['outline'][1]['confirmed'] = {'45 N·m': '12쪽 개정 표 기준', '50 N·m': '안 쓰는 값'}
        doc = self.review(doc, approve=True)
        self.assertEqual(doc['outline'][1]['confirmed'], {'45 N·m': '12쪽 개정 표 기준'})
        self.assertNotIn('confirmed', doc['outline'][0])
        row, = [row for row in self.log(doc) if row['action'] == '원문과 다른 값 확정']
        self.assertEqual((row['username'], row['new_value'], row['reason']), ('admin', '45 N·m', '12쪽 개정 표 기준'))
        course = self.generate(doc)
        checks = self.client.get(f'/api/courses/{course["id"]}/checks').json()
        self.assertEqual(checks['confirmed'][0]['reason'], '12쪽 개정 표 기준')
        self.assertEqual(self.client.post(f'/api/courses/{course["id"]}/publish').status_code, 200)
        # 확정은 그 값에만 듣는다. 값을 또 바꾸면 다시 사유를 받는다.
        doc['outline'][1].update(spec='46 N·m', detail='색깔별로 46 N·m로 분류합니다.')
        self.assertEqual(self.review(doc, 422)['mismatches'][0]['value'], '46 N·m')

    def test_confirming_one_value_does_not_cover_another(self):
        doc = self.upload()
        doc['outline'][1].update(detail='145 N·m와 45.5 N·m, 45 mm로 분류합니다.', confirmed={'45 N·m': '이유'})
        self.assertEqual({row['value'] for row in self.review(doc, 422)['mismatches']}, {'145', '45.5 N·m', '45'})

    def test_quote_must_still_be_in_the_source(self):
        doc = self.upload()
        doc['outline'][0].update(quote='원문에 없는 문장', confirmed={'원문에 없는 문장': '이유'})
        self.assertNotIn('code', self.review(doc, 422))


if __name__ == '__main__':
    unittest.main()
