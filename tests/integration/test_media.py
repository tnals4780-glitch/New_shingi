import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock
import wave

import httpx
from PIL import Image

from Back_end.app.llm_api import create_app


class MediaTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.model = Mock(model='local')
        self.app = create_app(self.model)
        self.app.state.media_root = Path(self.temp.name)
        self.api = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app),
                                     base_url='http://127.0.0.1:8000')
        self.addAsyncCleanup(self.api.aclose)
        self.meta = dict(collection='실습 A', locator='1행', kind='image')

    async def upload(self, data):
        return await self.api.post('/api/media/upload', data=self.meta,
                                   files={'file': ('../../test.png', data, 'image/png')})

    async def test_media_links_use_step_id_and_collection(self):
        buf = io.BytesIO()
        Image.new('RGB', (12, 10), 'blue').save(buf, format='PNG')
        response = await self.upload(buf.getvalue())
        self.assertEqual(response.status_code, 201)
        item = response.json()
        image = await self.api.get(item['url'])
        self.assertEqual(image.headers['content-type'], 'image/png')
        self.assertEqual(Image.open(io.BytesIO(image.content)).size, (12, 10))
        self.assertEqual((await self.api.get('/api/media/list?collection=B')).json(), [])
        self.model.run.return_value.steps = [1, 2]
        steps = [dict(title=f'제목{i}', detail='설명', locator=f'{i}행', ordered=True) for i in (1, 2)]
        for kind, key in [('game', 'cards'), ('video', 'scenes'), ('quiz', 'quiz')]:
            if kind == 'quiz':
                self.model.run.return_value.steps = [2]
                steps[1]['locator'] = '1행'
            r = await self.api.post('/api/llm/preview/' + kind, json=dict(steps=steps, collection='실습 A'))
            self.assertEqual(r.status_code, 200, r.text)
            for row in r.json()['result'][key]:
                self.assertEqual(row['media'], [item] if kind == 'quiz' or row.get('id') == 1 else [])

    async def test_effect_roundtrip(self):
        data = self.meta | {'kind': 'effect'}
        generated = await self.api.post('/api/media/generate', json=data)
        sound = await self.api.get(generated.json()['url'])
        with wave.open(io.BytesIO(sound.content)) as wav:
            self.assertGreater(wav.getnframes(), 1000)
        self.meta = data
        self.assertEqual((await self.upload(sound.content)).status_code, 201)

    async def test_invalid_files_and_busy(self):
        for kind in ('image', 'voice'):
            self.meta['kind'] = kind
            self.assertEqual((await self.upload(b'bad')).status_code, 422)
        self.assertFalse(list(Path(self.temp.name).iterdir()))
        self.assertEqual((await self.api.get('/api/media/files/secret.txt')).status_code, 404)
        with self.app.state.inference:
            result = await self.api.post('/api/media/generate', json=self.meta | {'text': 'test'})
            self.assertEqual(result.status_code, 429)
