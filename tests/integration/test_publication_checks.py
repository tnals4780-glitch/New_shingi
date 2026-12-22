"""게시 직전 승인본 재검증과 토크 단위 검사 (합성 지침서, 모델·영상 도구 없이 실행)."""
import json
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

from tests.integration import test_training

RENDER = 'Back_end.app.training.service.render_video'


class PublicationChecks(unittest.TestCase):
    def setUp(self):
        # TrainingFlow의 준비 도구(임시 데이터 폴더, 관리자 로그인, fixture, approval 등)만 빌려 씁니다.
        self.flow = test_training.TrainingFlow()
        self.addCleanup(self.flow.doCleanups)
        self.flow.setUp()
        self.client = self.flow.client
        self.fixture, self.approval = self.flow.fixture, self.flow.approval
        self.wait_for_course = self.flow.wait_for_course

    def generate(self, doc, **payload):
        result = self.client.post(f"/api/manuals/{doc['id']}/generate", json=payload or None)
        self.assertEqual(result.status_code, 202, result.text)
        return result.json()['id']

    def publish(self, key):
        return self.client.post(f'/api/courses/{key}/publish')

    def assertRejected(self, key, code, action):
        reply = self.publish(key)
        self.assertEqual(reply.status_code, 422, reply.text)
        self.assertEqual((reply.json()['code'], reply.json()['action']), (code, action), reply.text)
        return reply.json()['detail']

    def ready_course(self):
        doc = self.approval(self.fixture())
        with patch(RENDER, side_effect=test_training.fake_render()):
            key = self.generate(doc)
            course = self.wait_for_course(key)
        return doc, key, course

    @patch(RENDER, side_effect=test_training.fake_render())
    def test_course_must_have_all_three_contents(self, render):
        doc = self.approval(self.fixture())
        single = self.generate(doc, kind='quiz')
        self.assertEqual(self.wait_for_course(single)['status'], 'review')
        self.assertEqual(self.publish(single).status_code, 422)
        render.assert_not_called()
        with patch(RENDER, side_effect=RuntimeError('stub')):
            partial = self.generate(doc)
            course = self.wait_for_course(partial)
        self.assertEqual(course['body']['items']['video']['status'], 'failed')
        self.assertEqual(self.publish(partial).status_code, 422)
        full = self.generate(doc)
        self.assertEqual(self.wait_for_course(full)['status'], 'review')
        published = self.publish(full)
        self.assertEqual(published.status_code, 200, published.text)

    @patch(RENDER, side_effect=test_training.fake_render())
    def test_snapshot_and_source_are_rechecked(self, render):
        doc = self.approval(self.fixture())
        key = self.generate(doc)
        course = self.wait_for_course(key)
        self.assertTrue(all(item['status'] == 'ready' for item in course['body']['items'].values()))
        repo = self.client.app.state.training.repo
        # 원문 근거가 사라지거나 승인 기록이 없으면 저장된 ready 표시가 있어도 게시하지 않습니다.
        for sql, code in (("UPDATE manuals SET sections='[]'", 'source_recheck_failed'),
                          ('DELETE FROM approved_snapshots', 'approval_missing')):
            repo.execute(sql)
            self.assertRejected(key, code, 'reapprove')
        self.assertEqual(repo.one("SELECT status FROM courses WHERE course_id=?", (key,))['status'], 'review')

    @patch(RENDER, side_effect=test_training.fake_render())
    def test_tampered_content_is_rejected(self, render):
        doc = self.approval(self.fixture())
        key = self.generate(doc)
        original = self.wait_for_course(key)['body']
        repo = self.client.app.state.training.repo
        changes = [('scenes', 'detail'), ('cards', 'title'), ('quiz', 'explanation'),
                   ('quiz', 'prompt'), ('quiz', 'locator'), ('quiz', 'correct'), ('study_steps', 'title')]
        for field, column in changes:
            with self.subTest(field=field, column=column):
                body = deepcopy(original)
                item = body[field][0]
                if column == 'correct':
                    item[column] = (item[column] + 1) % len(item['choices'])
                else:
                    item[column] = '승인 이후 합성 변경'
                repo.execute('UPDATE courses SET body=? WHERE course_id=?', (json.dumps(body), key))
                self.assertEqual(self.publish(key).status_code, 422)
        stale = deepcopy(original)
        stale['document_version'] = 'other'
        repo.execute('UPDATE courses SET body=? WHERE course_id=?', (json.dumps(stale), key))
        self.assertEqual(self.publish(key).status_code, 422)
        repo.execute('UPDATE courses SET body=? WHERE course_id=?', (json.dumps(original), key))
        self.assertEqual(self.publish(key).status_code, 200)

    def test_generator_with_unapproved_prompt_fails(self):
        doc = self.approval(self.fixture())
        generators = self.client.app.state.training.generators
        version, generate = generators['quiz']

        def wrong_prompt(*args, **kwargs):
            content, ids, prompt = generate(*args, **kwargs)
            content['quiz'][0]['prompt'] = '승인본과 무관한 작업을 선택하세요.'
            return content, ids, prompt

        with patch.dict(generators, quiz=(version, wrong_prompt)):
            key = self.generate(doc, kind='quiz')
            item = self.wait_for_course(key)['body']['items']['quiz']
        self.assertEqual(item['status'], 'failed')

    def test_review_checks_each_torque_unit(self):
        doc = self.fixture()
        path = f"/api/manuals/{doc['id']}/review"
        repo = self.client.app.state.training.repo
        cases = [('토크 12, 토크 20 N·m', True),          # 앞 값의 단위 없음
                 ('Torque: 12.5 Nm, Torque: 20', True),   # 뒤 값의 단위 없음
                 ('토크 12~14 N·m, 토크 20 N·m', False),
                 ('토크: 27.44 N/M', False),              # 기존 단위 표기 정규화 유지
                 ('토크 1차 25 N·m, 2차 40 N·m', False),   # 다단계 체결 표기
                 ('토크 2단계 체결: 25 N·m', False),
                 ('토크: 8.5 N·m로 조인다', False)]       # 단위 뒤 한글 조사
        for quote, invalid in cases:
            with self.subTest(quote=quote):
                sections = [{'locator': 'p1', 'text': quote}, {'locator': 'p2', 'text': '점검'}]
                repo.execute('UPDATE manuals SET sections=? WHERE manual_id=?', (json.dumps(sections), doc['id']))
                steps = [{'title': title, 'detail': title, 'ordered': True,
                          'locator': section['locator'], 'quote': section['text']}
                         for title, section in zip(['체결', '점검'], sections)]
                body = {'steps': steps, 'revision': doc['revision'], 'approve': True}
                result = self.client.put(path, json=body)
                if invalid:
                    self.assertEqual(result.status_code, 422, result.text)
                    body['approve'] = False
                    result = self.client.put(path, json=body)
                self.assertEqual(result.status_code, 200, result.text)
                doc = result.json()
                self.assertEqual(doc['status'], 'needs_review' if invalid else 'approved')
                if invalid:
                    self.assertIn('단위', doc['outline'][0]['issues'][0])
                    self.assertEqual(doc['outline'][0]['locator'], 'p1')

    def test_spec_without_unit_needs_review(self):
        # 원문에는 단위가 있어도 규격 칸에 값만 적으면 확인 항목으로 남깁니다.
        doc = self.fixture()
        repo = self.client.app.state.training.repo
        sections = [{'locator': 'p1', 'text': '토크 12 N·m로 조인다'}, {'locator': 'p2', 'text': '점검'}]
        repo.execute('UPDATE manuals SET sections=? WHERE manual_id=?', (json.dumps(sections), doc['id']))
        steps = [{'title': title, 'detail': title, 'ordered': True,
                  'locator': section['locator'], 'quote': section['text']}
                 for title, section in zip(['체결', '점검'], sections)]
        steps[0]['spec'] = '토크 12'
        result = self.client.put(f"/api/manuals/{doc['id']}/review",
                                 json={'steps': steps, 'revision': doc['revision'], 'approve': False})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertIn('단위', result.json()['outline'][0]['issues'][0])
        steps[0]['spec'] = '토크 12 N·m'
        result = self.client.put(f"/api/manuals/{doc['id']}/review",
                                 json={'steps': steps, 'revision': result.json()['revision'], 'approve': True})
        self.assertEqual(result.status_code, 200, result.text)

    def test_rejection_reasons_have_codes(self):
        doc, key, course = self.ready_course()
        repo = self.client.app.state.training.repo
        original = course['body']
        video = Path(self.flow.directory.name) / 'media' / key / 'lesson.mp4'

        def store(body):
            repo.execute('UPDATE courses SET body=? WHERE course_id=?', (json.dumps(body), key))

        # 영상 파일이 없거나 다른 자료를 가리키면 영상을 다시 만들라고 알립니다.
        video.unlink()
        self.assertIn('영상', self.assertRejected(key, 'video_missing', 'regenerate'))
        video.write_bytes(b'stub')
        for asset in ('../outside', 'other-course', None):
            store({**original, 'video_asset': asset})
            self.assertRejected(key, 'video_missing', 'regenerate')
        store({**original, 'format': 'WEBM'})
        self.assertRejected(key, 'video_missing', 'regenerate')
        # 이전 형식(schema_version 없음)·예전 승인본 기준 강좌는 다시 생성해야 합니다.
        legacy = {k: v for k, v in original.items() if k != 'schema_version'}
        store(legacy)
        self.assertIn('다시 생성', self.assertRejected(key, 'content_outdated', 'regenerate'))
        store({**original, 'outline_revision': original['outline_revision'] - 1})
        self.assertRejected(key, 'content_outdated', 'regenerate')
        # 승인 뒤 검수 규칙이 강화되어 원문 재대조에 걸리면 어느 단계·무슨 항목인지 알려 줍니다.
        store(original)
        with patch('Back_end.app.reviews.manuals.missing_torque_unit', return_value=True):
            detail = self.assertRejected(key, 'source_recheck_failed', 'reapprove')
        self.assertIn('단위', detail)
        self.assertIn(original['study_steps'][0]['title'], detail)
        # 승인본이 현재 단계와 다르면 다시 승인해야 합니다.
        outline = json.loads(repo.one('SELECT outline FROM manuals WHERE manual_id=?', (doc['id'],))['outline'])
        changed = [dict(step) for step in outline]
        changed[0]['detail'] += ' (승인 뒤 수정)'
        repo.execute('UPDATE manuals SET outline=? WHERE manual_id=?', (json.dumps(changed), doc['id']))
        self.assertRejected(key, 'approval_changed', 'reapprove')
        repo.execute('UPDATE manuals SET outline=? WHERE manual_id=?', (json.dumps(outline), doc['id']))
        self.assertEqual(self.publish(key).status_code, 200)
        self.assertRejected(key, 'course_state', 'reload')

    def test_partial_course_asks_to_generate(self):
        doc = self.approval(self.fixture())
        key = self.generate(doc, kind='quiz')
        self.wait_for_course(key)
        detail = self.assertRejected(key, 'content_incomplete', 'generate')
        self.assertIn('영상', detail)
        self.assertIn('미니게임', detail)

    @patch(RENDER, side_effect=test_training.fake_render())
    def test_regenerated_course_may_reuse_base_video(self, render):
        # 퀴즈만 다시 만든 강좌는 같은 승인본의 이전 강좌 영상을 그대로 씁니다.
        doc = self.approval(self.fixture())
        base = self.generate(doc)
        self.wait_for_course(base)
        key = self.generate(doc, kind='quiz', base=base)
        course = self.wait_for_course(key)
        self.assertEqual(course['body']['video_asset'], base)
        published = self.publish(key)
        self.assertEqual(published.status_code, 200, published.text)

    def test_scene_integrity_and_permissions(self):
        import hashlib
        _, key, course = self.ready_course()
        training = self.client.app.state.training
        body = training.repo.course(key)['body']
        self.assertNotIn('scenes', body)
        path = training.files / key / 'scenes.json'
        data = path.read_bytes()
        self.assertEqual(body['scene_file'], dict(path=f'{key}/scenes.json', size=len(data),
                                                 sha256=hashlib.sha256(data).hexdigest()))
        self.assertEqual(json.loads(data), course['body']['scenes'])
        self.assertNotIn('scene_file', course['body'])
        url = f'/api/courses/{key}/video'
        path.write_bytes(data + b' ')
        self.assertRejected(key, 'video_missing', 'regenerate')
        self.assertEqual(self.client.get(url).status_code, 422)
        path.unlink()
        self.assertRejected(key, 'video_missing', 'regenerate')
        path.write_bytes(data)
        body['scene_file']['path'] = '../scenes.json'
        training.repo.execute('UPDATE courses SET body=? WHERE course_id=?', (json.dumps(body), key))
        self.assertEqual(self.client.get(url).status_code, 422)
        self.client.cookies.clear()
        self.assertEqual(self.client.get(url).status_code, 401)

    def test_expired_shared_scenes(self):
        from Back_end.app.training import retention
        doc, base, _ = self.ready_course()
        key = self.generate(doc, kind='quiz', base=base)
        self.wait_for_course(key)
        training = self.client.app.state.training
        self.assertNotIn('scenes', training.repo.course(key)['body'])
        path = training.files / base / 'scenes.json'
        self.assertTrue(path.exists())
        training.repo.execute('UPDATE manuals SET created=0 WHERE manual_id=?', (doc['id'],))
        with patch.dict('os.environ', WISYNC_AUTO_DELETE='1'):
            self.assertIn(doc['id'], retention.sweep(training))
        self.assertFalse(path.exists())

    def test_hard_link_and_manual_cleanup_retry(self):
        doc, key, _ = self.ready_course()
        training = self.client.app.state.training
        path = training.files / key / 'scenes.json'
        link = training.files / 'outside.json'
        link.hardlink_to(path)
        self.assertRejected(key, 'video_missing', 'regenerate')
        link.unlink()
        with patch('Back_end.app.training.service.rmtree', side_effect=PermissionError):
            training.delete_manual(doc['id'])
        self.assertTrue(path.exists())
        training.drain_cleanup()
        self.assertFalse(path.exists())
        self.assertEqual(training.repo.many('SELECT * FROM media_cleanup'), [])

    def test_b15e944_missing_video_contract(self):
        doc, key, course = self.ready_course()
        training = self.client.app.state.training
        (training.files / key / 'lesson.mp4').unlink()
        quiz = self.generate(doc, kind='quiz')
        self.wait_for_course(quiz)
        for target in (key, quiz):
            url = f'/api/courses/{target}'
            for suffix, status, detail in [('video', 404, '재생할 영상이 없습니다.'),
                                           ('package', 409, '게시가 완료된 영상·게임·퀴즈가 필요합니다.')]:
                response = self.client.get(f'{url}/{suffix}')
                self.assertEqual((response.status_code, response.json()), (status, {'detail': detail}))
            checks = self.client.get(url + '/checks')
            self.assertEqual(checks.status_code, 200)
            self.assertIsNone(checks.json()['video_seconds'])
            self.assertEqual(checks.json()['scenes'], len(course['body']['scenes']) if target == key else 0)
        training.repo.execute('UPDATE courses SET body=? WHERE course_id=?', (json.dumps(course['body']), key))
        reply = self.client.post(f"/api/manuals/{doc['id']}/generate", json=dict(kind='quiz', base=key))
        self.assertEqual(reply.status_code, 422)

    def test_authorize_before_loading_and_score_without_video(self):
        _, key, course = self.ready_course()
        worker = self.flow.account('scenelearner', 'learner')
        url = f'/api/courses/{key}'
        with patch('Back_end.app.training.scenes.load', side_effect=AssertionError):
            self.assertEqual(worker.get(url + '/video').status_code, 404)
        self.assertEqual(self.publish(key).status_code, 200)
        public = worker.get(url).json()['body']
        self.assertNotIn('scene_file', public)
        self.assertTrue(public['scenes'])
        (self.client.app.state.training.files / key / 'scenes.json').write_bytes(b'[]')
        for suffix in ('checks', 'package'):
            self.assertEqual(self.client.get(url + '/' + suffix).status_code, 422)
        answers = [q['correct'] for q in course['body']['quiz']]
        self.assertEqual(worker.post(url + '/results/quiz', json={'answers': answers}).status_code, 200)

    def test_owner_and_inline_mismatch(self):
        from scripts.migrate_scenes import migrate
        from scripts.check_scenes import check
        _, base, course = self.ready_course()
        _, key, _ = self.ready_course()
        training = self.client.app.state.training
        repo = training.repo
        body = repo.course(base)['body']
        store = 'UPDATE courses SET body=? WHERE course_id=?'
        repo.execute(store, (json.dumps(body), key))
        self.assertRejected(key, 'video_missing', 'regenerate')
        self.assertIn(('invalid', key), list(check(training.files.parent)))
        repo.execute(store, (json.dumps(course['body']), key))
        self.assertEqual(migrate(repo, training.files), [key])
        self.assertNotIn('scene_file', repo.course(key)['body'])
        repo.execute('UPDATE courses SET manual_id=?, revision=revision+1 WHERE course_id=?',
                     (repo.course(base)['manual'], key))
        self.assertEqual(migrate(repo, training.files), [key])
        repo.execute(store, (json.dumps(body), key))
        self.assertEqual(self.client.get(f'/api/courses/{key}/video').status_code, 422)
        repo.execute(store, (json.dumps(dict(body, scenes=[])), base))
        self.assertRejected(base, 'video_missing', 'regenerate')

    def test_pending_shared_asset_survives_and_corrupt_json_defers_cleanup(self):
        import sqlite3
        doc, base, _ = self.ready_course()
        key = self.generate(doc, kind='quiz', base=base)
        self.wait_for_course(key)
        training = self.client.app.state.training
        repo = training.repo
        repo.execute('INSERT INTO media_cleanup VALUES (?,0)', (base,))
        repo.execute('DELETE FROM courses WHERE course_id=?', (base,))
        training.drain_cleanup()
        self.assertTrue((training.files / base / 'scenes.json').is_file())
        repo.execute('UPDATE courses SET body=? WHERE course_id=?', ('{bad', key))
        training.drain_cleanup()
        self.assertTrue((training.files / base / 'lesson.mp4').is_file())
        with patch.object(repo, 'many', side_effect=sqlite3.OperationalError):
            training.drain_cleanup()
