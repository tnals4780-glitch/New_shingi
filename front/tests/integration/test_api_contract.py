"""API 응답 키 계약 스냅숏.

DB 칼럼 이름을 바꿔도(SQLite 012, PostgreSQL 003) 화면이 받는 응답 키와 순서는 그대로여야 합니다.
기대값 front/tests/fixtures/api_contract.json은 이름 변경 전 main(bcdca4f) 코드에서 만들었습니다.
의도한 계약 변경일 때만 WISYNC_UPDATE_API_CONTRACT=1로 다시 만들고 리뷰에서 차이를 확인합니다.
"""
import csv
import io
import json
import os
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from front.tests.integration import test_training

FIXTURE = Path(__file__).resolve().parents[1] / 'fixtures' / 'api_contract.json'
RENDER = 'front.app.training.service.render_video'


def shape(value):
    """값 대신 키 순서와 타입만 남긴다. 목록은 모든 원소의 모양을 합친다."""
    if isinstance(value, dict):
        return {key: shape(item) for key, item in value.items()}
    if isinstance(value, list):
        shapes = []
        for item in value:
            if shape(item) not in shapes:
                shapes.append(shape(item))
        return shapes
    if value is None:
        return 'null'
    if isinstance(value, bool):
        return 'bool'
    if isinstance(value, (int, float)):
        return 'number'
    return 'str'


class ApiContract(unittest.TestCase):
    def setUp(self):
        self.flow = test_training.TrainingFlow()
        self.addCleanup(self.flow.doCleanups)
        self.flow.setUp()
        self.client = self.flow.client

    def call(self, client, method, url, expected=200, **kwargs):
        reply = getattr(client, method)(url, **kwargs)
        self.assertEqual(reply.status_code, expected, f'{method} {url}: {reply.text}')
        return reply

    @patch(RENDER, side_effect=test_training.fake_render())
    def test_response_keys_match_main(self, render):
        admin, flow = self.client, self.flow
        educator = flow.account('contract_educator', 'educator')
        learner = flow.account('contract_learner', 'learner')
        seen = {}

        def record(name, value):
            seen[name] = shape(value)
            return value

        doc = record('POST /manuals/sample', self.call(admin, 'post', '/api/manuals/sample', 201).json())
        key = doc['id']
        record('GET /manuals', self.call(admin, 'get', '/api/manuals').json())
        record('GET /manuals/same', self.call(admin, 'get', '/api/manuals/same',
                                              params={'process': doc['process'], 'version': doc['version']}).json())
        record('GET /manuals/{key} draft', self.call(admin, 'get', f'/api/manuals/{key}').json())
        doc = record('POST /manuals/{key}/extend', self.call(admin, 'post', f'/api/manuals/{key}/extend').json())
        approved = record('PUT /manuals/{key}/review', flow.approval(doc))
        record('GET /manuals/{key}/review-log', self.call(admin, 'get', f'/api/manuals/{key}/review-log').json())
        log_csv = self.call(admin, 'get', f'/api/manuals/{key}/review-log.csv').content.decode('utf-8-sig')
        seen['GET /manuals/{key}/review-log.csv header'] = next(csv.reader(io.StringIO(log_csv)))
        record('GET /catalog educator', self.call(educator, 'get', '/api/catalog').json())
        request = record('POST /publication-requests/{manual}',
                         self.call(educator, 'post', f'/api/publication-requests/{key}', 201).json())
        generated = record('POST /manuals/{key}/generate',
                           self.call(admin, 'post', f'/api/manuals/{key}/generate', 202).json())
        course_key = generated['id']
        course = flow.wait_for_course(course_key)
        self.assertEqual(course['status'], 'review', course)
        record('GET /courses/{key} admin review', course)
        record('GET /courses/{key}/checks', self.call(admin, 'get', f'/api/courses/{course_key}/checks').json())
        record('POST /courses/{key}/publish', self.call(admin, 'post', f'/api/courses/{course_key}/publish').json())
        record('GET /courses admin', self.call(admin, 'get', '/api/courses').json())
        record('GET /courses learner', self.call(learner, 'get', '/api/courses').json())
        published = record('GET /courses/{key} admin published', self.call(admin, 'get', f'/api/courses/{course_key}').json())
        record('GET /courses/{key} learner', self.call(learner, 'get', f'/api/courses/{course_key}').json())
        answers = [q['correct'] for q in published['body']['quiz']]
        record('POST /courses/{key}/results/quiz', self.call(
            learner, 'post', f'/api/courses/{course_key}/results/quiz', json={'answers': answers}).json())
        self.call(learner, 'post', f'/api/courses/{course_key}/results/quiz', json={'answers': answers})
        record('GET /results admin', self.call(admin, 'get', '/api/results').json())
        results = record('GET /results learner', self.call(learner, 'get', '/api/results').json())
        # 두 번 제출한 기록은 최근 것이 먼저 오고, 기록 순번(result_id AS id)은 제출 순서대로 커진다.
        self.assertEqual(len(results), 2)
        self.assertGreaterEqual(results[0]['created'], results[1]['created'])
        self.assertEqual(results[0]['id'], results[1]['id'] + 1)
        requests = record('GET /publication-requests educator', self.call(educator, 'get', '/api/publication-requests').json())
        record('GET /publication-requests admin', self.call(admin, 'get', '/api/publication-requests').json())
        catalog = record('GET /catalog after publish', self.call(educator, 'get', '/api/catalog').json())
        package = self.call(admin, 'get', f'/api/courses/{course_key}/package').content
        with ZipFile(io.BytesIO(package)) as archive:
            names = [name for name in archive.namelist() if name.endswith('.csv')]
            seen['GET /courses/{key}/package csv headers'] = {
                name: next(csv.reader(io.StringIO(archive.read(name).decode('utf-8-sig')))) for name in sorted(names)}

        # 값의 연결 관계도 이전과 같아야 한다.
        self.assertEqual(course['manual'], key)
        self.assertEqual(approved['id'], key)
        self.assertEqual((request['manual'], request['requester']), (key, 'contract_educator'))
        self.assertEqual((requests[0]['course'], requests[0]['status']), (course_key, 'fulfilled'))
        self.assertEqual((results[0]['course'], results[0]['username']), (course_key, 'contract_learner'))
        self.assertEqual((catalog[0]['id'], catalog[0]['course']), (key, course_key))
        self.assertEqual(approved['owner'], 'admin')

        if os.environ.get('WISYNC_UPDATE_API_CONTRACT') == '1':
            FIXTURE.write_text(json.dumps(seen, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        expected = json.loads(FIXTURE.read_text(encoding='utf-8'))
        self.assertEqual(list(seen), list(expected))
        for name, value in expected.items():
            with self.subTest(endpoint=name):
                # dict 비교는 키 순서를 무시하므로 순서를 보존한 JSON 문자열로 비교한다.
                self.assertEqual(json.dumps(seen[name], ensure_ascii=False), json.dumps(value, ensure_ascii=False))


if __name__ == '__main__':
    unittest.main()
