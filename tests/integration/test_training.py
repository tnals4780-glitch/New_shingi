import io
from zipfile import ZipFile
import json
import os
import secrets
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import pymupdf as fitz
from fastapi.testclient import TestClient
from PIL import Image

from Back_end.app.documents.extract import InputError, demo_outline
from Back_end.app.agents.review import ManualFlags
from Back_end.app.agents.vision import VisualFinding
from Back_end.app.documents.analyze import Candidates
from Back_end.app.documents.manuals import dashboard_step
from Back_end.app.main import create_app


def fake_render(voice='stub'):
    """render_video 대신 쓰는 가짜. 게시 검증이 확인하는 <강좌ID>/lesson.mp4 자리만 만든다."""
    def render(files, course, *args, **kwargs):
        folder = files / course
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'lesson.mp4').write_bytes(b'stub')
        return voice
    return render


class TrainingFlow(unittest.TestCase):
    def test_analysis_json_is_saved_only_after_approval_and_requires_admin(self):
        doc = self.fixture()
        key = doc['id']
        url = f'/api/manuals/{key}/analysis.json'
        folder = Path(self.directory.name) / 'media' / key
        self.assertFalse(doc['analysis_available'])
        self.assertEqual(list(folder.rglob('analysis.json')), [])
        self.assertEqual(self.client.get(url).status_code, 404)
        doc['outline'][0]['title'] = '검수한 포장 상자 확인'
        draft = self.client.put(f'/api/manuals/{key}/review',
                                json={'steps': doc['outline'], 'revision': doc['revision']}).json()
        self.assertFalse(draft['analysis_available'])
        self.assertEqual(list(folder.rglob('analysis.json')), [])
        approved = self.approval(draft)
        self.assertTrue(approved['analysis_available'])
        path = folder / 'approved' / str(approved['revision']) / 'analysis.json'
        reply = self.client.get(url)
        self.assertEqual(reply.content, path.read_bytes())
        self.assertEqual(reply.json()['outline'], approved['outline'])
        self.assertEqual(reply.json()['status'], 'approved')
        self.assertEqual(reply.json()['revision'], approved['revision'])
        self.assertNotIn('source', reply.json())
        self.assertEqual(self.account('reader', 'learner').get(url).status_code, 403)
        self.client.put(f'/api/manuals/{key}/review', json={
            'steps': approved['outline'], 'revision': approved['revision']}).raise_for_status()
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_approval_rolls_back_if_json_cannot_be_saved(self):
        doc = self.fixture()
        key = doc['id']
        with patch('Back_end.app.reviews.manuals.save_analysis', side_effect=OSError):
            self.approval(doc, 503)
        current = self.client.get(f'/api/manuals/{key}').json()
        self.assertEqual(current['status'], doc['status'])
        self.assertEqual(current['revision'], doc['revision'])
        self.assertFalse(current['analysis_available'])

    def test_approved_analysis_json_drives_all_three_agents(self):
        plans = {'video.md': [1, 2, 3], 'game.md': [1, 2, 3], 'quiz.md': [2, 3]}
        inputs = {}

        def reply(prompt, data, schema):
            if prompt.name == 'normalize.md':
                return schema(steps=demo_outline(data['sources']))
            if schema is ManualFlags:
                return ManualFlags(results=[
                    {'step': row['step'], 'omission': False, 'addition': False, 'contradiction': False}
                    for row in data['steps']
                ])
            inputs[prompt.name] = data
            return schema(steps=plans[prompt.name])

        self.client.app.state.training.model = Mock(run=Mock(side_effect=reply))
        source = '1. 색종이를 준비합니다.\n2. 색깔별로 분류합니다.\n3. 수량을 기록합니다.'
        doc = self.client.post('/api/manuals', data={'process': '가상 실습', 'version': 'A'},
                               files={'file': ('steps.txt', source.encode('utf-8'), 'text/plain')}).json()
        url = f'/api/manuals/{doc["id"]}'
        self.assertEqual(self.client.post(url + '/generate').status_code, 422)
        doc['outline'][0]['title'] = '검수한 색종이 준비'
        approved = self.approval(doc)
        saved = self.client.get(url + '/analysis.json').json()
        with patch('Back_end.app.training.service.render_video', side_effect=fake_render('recorded')):
            queued = self.client.post(url + '/generate')
            self.assertEqual(queued.status_code, 202, queued.text)
            course = self.wait_for_course(queued.json()['id'])
        self.assertEqual(course['status'], 'review')
        self.assertEqual(set(inputs), set(plans))
        for request in inputs.values():
            self.assertEqual(request['document'], {k: saved[k] for k in ('analysis_id', 'process', 'version', 'revision')})
            for row in request['steps']:
                self.assertEqual(row['title'], saved['outline'][row['id'] - 1]['title'])
        self.assertEqual(course['body']['scenes'][0]['title'], approved['outline'][0]['title'])
        self.assertEqual(course['body']['quiz'][0]['locator'], approved['outline'][1]['locator'])

        path = Path(self.directory.name) / 'media' / doc['id'] / 'approved' / str(saved['revision']) / 'analysis.json'
        saved['outline'][0]['title'] = '변경된 파일'
        path.write_text(json.dumps(saved, ensure_ascii=False), encoding='utf-8')
        self.assertEqual(self.client.post(url + '/generate', json={'kind': 'quiz'}).status_code, 422)

        path.unlink()
        queued = self.client.post(url + '/generate', json={'kind': 'quiz'})
        self.assertEqual(queued.status_code, 202, queued.text)
        self.assertEqual(self.wait_for_course(queued.json()['id'])['status'], 'review')
        self.assertEqual(json.loads(path.read_text(encoding='utf-8'))['outline'], approved['outline'])

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.admin_password = secrets.token_urlsafe(24)
        self.member_password = secrets.token_urlsafe(24)
        env = patch.dict(os.environ, {'WISYNC_DATA_DIR': self.directory.name,
                                     'WISYNC_ADMIN_PASSWORD': self.admin_password,
                                     'WISYNC_ENABLE_VOICE': '0', 'WISYNC_MODEL': '', 'WISYNC_PIPER': '', 'WISYNC_VOICE_MODEL': '',
                                     'WISYNC_SECURE_COOKIE': '', 'WISYNC_ORIGIN': 'http://testserver'})
        env.start()
        self.addCleanup(env.stop)
        self.addCleanup(self.directory.cleanup)
        self.client = self.enterContext(TestClient(create_app()))
        self.assertEqual(self.client.post('/api/login', json={
            'username':'admin', 'password':self.admin_password}).status_code, 200)

    def test_health_needs_no_login_and_errors_use_korean_detail(self):
        anonymous = TestClient(self.client.app)
        health = anonymous.get('/api/health')
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json(), {'status': 'ok', 'mode': 'demo'})
        missing = anonymous.get('/api/없는-주소')
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json(), {'detail': '요청한 자료를 찾을 수 없습니다.'})
        self.assertEqual(anonymous.delete('/api/session').json(), {'detail': '지원하지 않는 요청 방식입니다.'})
        self.assertEqual(anonymous.get('/api/session').json(), {'detail': '로그인해 주세요.'})
        doc = self.fixture()
        photo = self.client.get(f'/api/manuals/{doc["id"]}/photos/none.png')
        self.assertEqual(photo.json(), {'detail': '사진을 찾을 수 없습니다.'})

    def fixture(self):
        response = self.client.post('/api/manuals/sample')
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_hold_survives_reload_and_blocks_approval(self):
        doc = self.fixture()
        step = doc['outline'][0]
        issue = '원문 확인 필요'
        step.update(issues=[issue], holds={issue: '현장 담당자 확인 중'})
        url = '/api/manuals/' + doc['id']
        payload = {'steps': doc['outline'], 'revision': doc['revision']}
        saved = self.client.put(url + '/review', json=payload)
        self.assertEqual(saved.status_code, 200, saved.text)
        loaded = self.client.get(url).json()
        self.assertEqual(loaded['outline'][0]['holds'], step['holds'])
        self.approval(loaded, 422)
        loaded['outline'][0]['issues'] = []
        self.approval(loaded, 422)
        loaded['outline'][0]['holds'] = {}
        self.approval(loaded)

    def test_demo_is_separate_from_evaluation_data(self):
        doc = self.fixture()
        self.assertEqual(doc['filename'], 'demo-instruction.txt')
        self.assertEqual(len(doc['outline']), 4)
        self.assertNotIn('카드', str(doc['sections']))
        self.assertEqual(self.approval(doc)['status'], 'approved')

    def approval(self, doc, expected=200):
        result = self.client.put(f'/api/manuals/{doc["id"]}/review',
                                 json={'steps':doc['outline'], 'revision':doc['revision'], 'approve':True})
        self.assertEqual(result.status_code, expected, result.text)
        return result.json()

    def test_dashboard_pdf_uses_page_analysis_and_saves_all_steps(self):
        model = Mock()
        def infer(prompt, data, schema):
            if schema is ManualFlags:
                return ManualFlags(results=[
                    {'step': row['step'], 'omission': row['step'] == 32,
                     'addition': False, 'contradiction': False}
                    for row in data['steps']
                ])
            return Candidates(steps=[{'first': 1, 'last': 1, 'facts': None}])
        model.run.side_effect = infer
        self.client.app.state.training.model = model
        def draft_from(item):
            step = dashboard_step(item)
            if step.locator == 'PDF 33쪽':
                step.detail = 'Check'
            return step
        with fitz.open() as pdf, patch('Back_end.app.documents.manuals.dashboard_step', draft_from):
            for i in range(1, 34):
                pdf.new_page().insert_text((40, 50), f'{i}. Check card')
            result = self.client.post('/api/manuals', data={'process':'Cards','version':'1'},
                                      files={'file':('cards.pdf', pdf.tobytes(), 'application/pdf')})
        self.assertEqual(result.status_code, 201)
        doc = result.json()
        review_calls = [call for call in model.run.call_args_list if call.args[2] is ManualFlags]
        only_review, = review_calls
        self.assertEqual([step['step'] for step in only_review.args[1]['steps']], [32])
        self.assertEqual(doc['mode'], 'local')
        self.assertEqual(len(doc['outline']), 33)
        self.assertEqual(doc['outline'][-1]['locator'], 'PDF 33쪽')
        self.assertEqual(doc['outline'][-1]['quote'], '33. Check card')
        self.assertEqual(doc['status'], 'needs_review')
        self.assertTrue(doc['outline'][-1]['issues'][0].startswith('AI 검수: '))
        self.assertFalse(doc['analysis_available'])
        doc['outline'][-1]['issues'] = []
        self.approval(doc, 422)
        draft = self.client.put(f'/api/manuals/{doc["id"]}/review',
                                json={'steps': doc['outline'], 'revision': doc['revision']})
        self.assertEqual(draft.status_code, 200, draft.text)
        self.assertEqual(len(self.approval(draft.json())['outline']), 33)

    def test_pdf_and_extraction_failure_and_review(self):
        vision = Mock()
        vision.run_image.return_value = VisualFinding(
            image_kind='cad', description='파란색 사각형', labels=[])
        self.client.app.state.training.vision = vision
        src = fitz.open()
        page = src.new_page()
        page.insert_text((60,60),'1. Lay cards on a desk; Tool: paper tray\n2. Sort cards by color')
        jpeg = io.BytesIO()
        Image.new('RGB', (80, 80), 'blue').save(jpeg, format='PNG')
        page.insert_image(fitz.Rect(60,90,180,210), stream=jpeg.getvalue())
        content = src.tobytes()
        src.close()
        result = self.client.post('/api/manuals', data={'process':'PDF sample','version':'1'},
                                  files={'file':('work.pdf',content,'application/pdf')})
        self.assertEqual(result.status_code, 201, result.text)
        doc = result.json()
        self.assertEqual(doc['outline'][0]['locator'], 'PDF 1쪽')
        self.assertTrue(doc['assets'])
        self.assertEqual(doc['outline'][0]['image'], doc['assets'][0]['name'])
        self.assertEqual(doc['assets'][0]['vision']['description'], '파란색 사각형')
        vision.run_image.assert_called_once()
        manual_id = doc['id']
        doc['outline'][0]['image'] = doc['assets'][0]['name']
        doc['outline'][0]['roi'] = [.1,.1,.5,.5]
        approved = self.approval(doc)
        self.assertEqual(approved['outline'][0]['roi'], [.1,.1,.5,.5])
        self.assertEqual(self.client.get(f'/api/manuals/{manual_id}/source').content, content)
        preview = self.client.get(f'/api/manuals/{manual_id}/pages/1')
        self.assertEqual(preview.status_code, 200)
        self.assertTrue(preview.content.startswith(b'\x89PNG'))
        self.assertEqual(self.client.get(f'/api/manuals/{manual_id}/photos/{doc["assets"][0]["name"]}').status_code,200)
        doc['outline'][0]['spec'] = '23 Nm'
        self.approval(doc, 422)
        scan = fitz.open()
        scan.new_page()
        content = scan.tobytes()
        scan.close()
        result = self.client.post('/api/manuals', data={'process':'Blank scan','version':'1'},
                                  files={'file':('scan.pdf',content,'application/pdf')})
        self.assertEqual(result.json()['status'], 'unreadable')

    def test_missing_unit_and_origin(self):
        doc = self.client.post('/api/manuals', data={'process':'Missing test','version':'1'},
                               files={'file':('work.md',b'1. Prepare fixture; Torque: 10\n2. Record result','text/plain')}).json()
        self.assertTrue(doc['outline'][0]['issues'])
        doc['outline'][0]['issues'] = []
        self.approval(doc, 422)
        self.assertEqual(self.client.post('/api/manuals/sample', headers={'Origin':'https://outside.invalid'}).status_code,403)

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'local video tools required')
    def test_mp4_learning_permissions_and_revision(self):
        doc = self.fixture()
        did = doc['id']
        self.assertEqual(self.client.post(f'/api/manuals/{did}/generate').status_code,422)
        self.approval(doc)
        key = self.client.post(f'/api/manuals/{did}/generate').json()['id']
        for _ in range(140):
            course = self.client.get(f'/api/courses/{key}').json()
            if course['status'] != 'generating':
                break
            time.sleep(.25)
        self.assertEqual(course['status'], 'review', course)
        video = Path(self.directory.name)/'media'/key/'lesson.mp4'
        raw = subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_type',
                                       '-of','csv=p=0',str(video)], text=True)
        self.assertEqual(set(raw.split()), {'video'})
        self.assertEqual(course['body']['voice'], 'silent')
        self.assertEqual(self.client.get(f'/api/courses/{key}/package').status_code, 409)
        clip = self.client.get(f'/api/courses/{key}/video', headers={'Range':'bytes=0-63'})
        self.assertEqual(clip.status_code,206)
        self.assertEqual(len(clip.content),64)
        self.assertEqual(self.client.post('/api/learners',json={'username':'learner',
                                                               'password':self.member_password}).status_code,201)
        worker = TestClient(self.client.app)
        self.assertEqual(worker.post('/api/login',json={'username':'learner',
                                                        'password':self.member_password}).status_code,200)
        self.assertEqual(worker.get(f'/api/courses/{key}/video').status_code,404)
        self.assertEqual(worker.get(f'/api/manuals/{did}/source').status_code,403)
        self.assertEqual(worker.post(f'/api/courses/{key}/publish').status_code,403)
        self.assertEqual(self.client.post(f'/api/courses/{key}/publish').status_code,200)
        self.assertEqual(worker.get(f'/api/courses/{key}/package').status_code, 403)
        package = self.client.get(f'/api/courses/{key}/package')
        self.assertEqual(package.status_code, 200, package.content[:150])
        with ZipFile(io.BytesIO(package.content)) as archive:
            self.assertEqual(archive.read('lesson.mp4'), video.read_bytes())
            self.assertIn('course.js', archive.namelist())
            self.assertNotIn('source.pdf', archive.namelist())
            for name in ('wi-sync-logo-navy.png', 'wi-sync-logo-white.png', 'wi-sync-favicon.png'):
                self.assertIn(name, archive.namelist())
        public_course = worker.get(f'/api/courses/{key}').json()
        self.assertNotIn('order',public_course['body'])
        self.assertNotIn('correct',public_course['body']['quiz'][0])
        self.assertEqual(worker.get(f'/api/courses/{key}/video').status_code,200)
        quiz = course['body']['quiz']
        wrong = [(q['correct'] + 1) % len(q['choices']) for q in quiz]
        answer = worker.post(f'/api/courses/{key}/results/quiz', json={'answers':wrong}).json()
        self.assertEqual(answer['score'],0)
        self.assertTrue(all(r['step'] for r in answer['details']))
        game = worker.post(f'/api/courses/{key}/results/game', json={'answers':course['body']['order']}).json()
        self.assertEqual(game['score'],game['total'])
        self.assertEqual(len(worker.get('/api/results').json()),2)
        self.assertEqual(len(self.client.get('/api/results').json()),2)
        new = self.client.post('/api/manuals', data={'process':'Demo','version':'2','previous':did},
                               files={'file':('new.txt',b'1. Put plain cards on the desk\n2. Count the cards','text/plain')}).json()
        self.approval(new)
        self.assertEqual(self.client.get(f'/api/courses/{key}').json()['status'],'stale')
        self.assertEqual(worker.get(f'/api/courses/{key}/video').status_code,404)
        self.assertEqual(len(worker.get('/api/results').json()),2)

    def test_delete_manual_removes_courses_results_and_files(self):
        doc = self.approval(self.fixture())
        manual = doc['id']
        media = Path(self.directory.name) / 'media'
        with patch('Back_end.app.training.service.render_video', side_effect=fake_render('recorded')):
            queued = self.client.post(f'/api/manuals/{manual}/generate')
            self.assertEqual(queued.status_code, 202, queued.text)
            course = self.wait_for_course(queued.json()['id'])
        published = self.client.post(f'/api/courses/{course["id"]}/publish')
        self.assertEqual(published.status_code, 200, published.text)
        student = self.account('student', 'learner')
        answers = [q['correct'] for q in course['body']['quiz']]
        self.assertEqual(student.post(f'/api/courses/{course["id"]}/results/quiz', json={'answers': answers}).status_code, 200)
        self.assertTrue((media / manual).exists())
        self.assertEqual(student.delete(f'/api/manuals/{manual}').status_code, 403)

        reply = self.client.delete(f'/api/manuals/{manual}')
        self.assertEqual(reply.status_code, 200, reply.text)
        self.assertEqual(reply.json(), {'ok': True, 'courses': 1})
        self.assertEqual(self.client.get(f'/api/manuals/{manual}').status_code, 404)
        self.assertEqual(self.client.get(f'/api/courses/{course["id"]}').status_code, 404)
        self.assertNotIn(manual, [m['id'] for m in self.client.get('/api/manuals').json()])
        self.assertEqual(student.get('/api/results').json(), [])
        self.assertFalse((media / manual).exists())
        self.assertFalse((media / course['id']).exists())
        self.assertEqual(self.client.delete(f'/api/manuals/{manual}').status_code, 404)

    def test_delete_manual_is_refused_while_generating(self):
        manual = self.approval(self.fixture())['id']
        repo = self.client.app.state.training.repo
        with repo.connect(write=True) as db:
            db.execute("INSERT INTO courses(course_id, manual_id, revision, status, created) VALUES('busy', ?, 1, 'generating', 0)", (manual,))
        reply = self.client.delete(f'/api/manuals/{manual}')
        self.assertEqual(reply.status_code, 409)
        self.assertIn('생성', reply.json()['detail'])
        self.assertEqual(self.client.get(f'/api/manuals/{manual}').status_code, 200)

    def wait_for_course(self, key):
        for _ in range(160):
            course = self.client.get(f'/api/courses/{key}').json()
            if course['status'] != 'generating':
                return course
            time.sleep(.15)
        self.fail('Content generation timed out')

    def account(self, username, role):
        payload = {'username': username, 'password':self.member_password}
        self.assertEqual(self.client.post('/api/learners', json={**payload, 'role': role}).status_code, 201)
        user = TestClient(self.client.app)
        self.addCleanup(user.close)
        self.assertEqual(user.post('/api/login', json=payload).status_code, 200)
        return user

    @unittest.skipUnless(shutil.which('ffmpeg'), 'local video tool required')
    def test_educator_request_and_isolated_regeneration(self):
        doc = self.approval(self.fixture())
        manual = doc['id']
        educator = self.account('instructor', 'educator')
        student = self.account('student', 'learner')
        self.assertEqual(student.get('/api/catalog').status_code, 403)
        self.assertEqual(educator.get(f'/api/manuals/{manual}/source').status_code, 403)
        self.assertEqual(educator.get('/api/catalog?q=라벨').json()[0]['id'], manual)
        self.assertEqual(educator.get('/api/catalog?q=포장').json()[0]['id'], manual)
        request = educator.post(f'/api/publication-requests/{manual}').json()
        self.assertEqual(request['status'], 'pending')
        self.assertEqual(educator.post(f'/api/publication-requests/{manual}').json()['id'], request['id'])

        key = self.client.post(f'/api/manuals/{manual}/generate').json()['id']
        original = self.wait_for_course(key)
        self.assertEqual(original['status'], 'review')
        self.assertEqual(self.client.post(f'/api/courses/{key}/publish').status_code, 200)
        self.assertEqual(educator.get('/api/publication-requests').json()[0]['status'], 'fulfilled')
        self.assertEqual(educator.get('/api/catalog').json()[0]['course'], key)
        self.assertEqual(educator.get(f'/api/courses/{key}/video').status_code, 200)
        self.assertNotIn('correct', educator.get(f'/api/courses/{key}').json()['body']['quiz'][0])
        preview = educator.post(f'/api/courses/{key}/results/quiz', json={'answers': [q['correct'] for q in original['body']['quiz']]})
        self.assertEqual(preview.json()['score'], preview.json()['total'])
        self.assertEqual(self.client.get('/api/results').json(), [])

        first_answers = [q['correct'] for q in original['body']['quiz']]
        first = student.post(f'/api/courses/{key}/results/quiz', json={'answers': first_answers})
        self.assertEqual(first.json()['score'], len(first_answers))
        generators = self.client.app.state.training.generators
        _, previous_quiz = generators['quiz']

        def failed_quiz(*args, **kwargs):
            raise InputError('퀴즈 입력 확인이 필요합니다.')

        generators['quiz'] = ('test-fail', failed_quiz)
        url = f'/api/manuals/{manual}/generate'
        failed = self.client.post(url, json={'kind':'quiz', 'base':key}).json()['id']
        partial = self.wait_for_course(failed)['body']
        self.assertEqual(partial['items']['quiz']['status'], 'failed')
        self.assertEqual(partial['video_asset'], key)
        self.assertEqual(student.get(f'/api/courses/{key}').status_code, 200)
        self.assertEqual(self.client.post(f'/api/courses/{failed}/publish').status_code, 422)

        def replacement(steps, model, requested, *, document=None):
            return previous_quiz(steps, model, requested or [2], document=document)

        generators['quiz'] = ('test-replacement', replacement)
        next_id = self.client.post(url, json={'kind':'quiz', 'base':failed}).json()['id']
        revised = self.wait_for_course(next_id)['body']
        self.assertEqual(revised['items']['quiz']['generator'], 'test-replacement')
        self.assertEqual(revised['items']['quiz']['step_ids'], [2])
        self.assertEqual(revised['video_asset'], key)
        self.assertEqual(self.client.post(f'/api/courses/{next_id}/publish').status_code, 200)
        self.assertEqual(student.get(f'/api/courses/{key}').status_code, 404)
        self.assertEqual(student.get(f'/api/courses/{next_id}/video').status_code, 200)
        history = student.get('/api/results').json()
        self.assertEqual((history[0]['course'], history[0]['score']), (key, len(first_answers)))
