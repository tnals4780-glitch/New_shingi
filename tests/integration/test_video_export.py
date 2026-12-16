import io
import os
import secrets
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from Back_end.app.agents.video.resources import settings
from ai.media import music
from Back_end.app.llm_api import create_app as studio
from Back_end.app.main import create_app as dashboard


class VideoExportTests(unittest.TestCase):
    def setUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(tmp)
        self.api = self.enterContext(TestClient(studio(), base_url='http://127.0.0.1:8000'))
        self.api.app.state.media_root = self.root
        picture = io.BytesIO()
        Image.new('RGB', (140, 120), '#7ebbf6').save(picture, 'PNG')
        music(self.root / 'sample.wav', 'effect')
        self.inputs = {'image': picture.getvalue(), 'voice': (self.root / 'sample.wav').read_bytes()}

    def upload(self, locator):
        refs = {}
        for kind, data in self.inputs.items():
            r = self.api.post('/api/media/upload', data=dict(collection='A', locator=locator, kind=kind),
                              files={'file': ('sample', data)})
            self.assertEqual(r.status_code, 201, r.text)
            refs[kind] = r.json()['id']
        return refs

    def test_reject_mismatched_location_kind_and_path(self):
        refs = self.upload('1행')
        scene = dict(locator='1행', title='장면', detail='확인합니다.', **refs)
        for change, code in [({'locator':'2행'}, 422), ({'image':refs['voice']}, 422), ({'voice':'../x'}, 422)]:
            result = self.api.post('/api/media/video', json=dict(collection='A', scenes=[scene | change]))
            self.assertEqual(result.status_code, code)
        self.assertEqual(self.api.post('/api/media/video', json=dict(collection='B', scenes=[scene])).status_code, 422)
        self.assertEqual(self.api.get('/api/media/videos/secret.mp4').status_code, 404)

    @unittest.skipUnless(shutil.which(settings()[0]) and Path(settings()[3]).is_file(), 'FFmpeg and font required')
    def test_dashboard_uses_approved_steps_and_selected_media(self):
        password = secrets.token_hex(12)
        self.enterContext(patch.dict(os.environ, WISYNC_DATA_DIR=str(self.root / 'app'),
                                     WISYNC_ADMIN_PASSWORD=password, WISYNC_MODEL='', WISYNC_ORIGIN='http://testserver'))
        self.enterContext(patch('Back_end.app.training.service.LIBRARY', self.root))
        self.enterContext(patch('Back_end.app.api.training.LIBRARY', self.root))
        client = self.enterContext(TestClient(dashboard()))
        self.assertEqual(client.get('/api/studio-assets?collection=A').status_code, 401)
        client.post('/api/login', json=dict(username='admin', password=password)).raise_for_status()
        doc = client.post('/api/manuals/sample').json()
        url = '/api/manuals/' + doc['id']
        refs = self.upload(doc['outline'][0]['locator'])
        self.assertEqual(len(client.get('/api/studio-assets?collection=A').json()), 2)
        data = dict(kind='video', steps=[1], media=dict(collection='A', choices=[refs], confirmed=True))
        self.assertEqual(client.post(url + '/generate', json=data).status_code, 422)
        client.put(url + '/review', json=dict(steps=doc['outline'], revision=doc['revision'],
                                              approve=True)).raise_for_status()
        wrong = dict(data, media=dict(data['media'], collection='B'))
        self.assertEqual(client.post(url + '/generate', json=wrong).status_code, 422)
        key = client.post(url + '/generate', json=data).json()['id']
        for _ in range(100):
            course = client.get('/api/courses/' + key).json()
            if course['status'] != 'generating':
                break
            time.sleep(.1)
        self.assertEqual(course['status'], 'review', course)
        self.assertEqual(course['body']['voice'], 'recorded')
        self.assertEqual(course['body']['items']['video']['media']['choices'], [refs])
        video = client.get('/api/courses/' + key + '/video')
        self.assertEqual(video.content[4:8], b'ftyp')
