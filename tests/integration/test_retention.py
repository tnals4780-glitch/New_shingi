import os
import secrets
import sqlite3
import tempfile
import time
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from Back_end.app.main import create_app
from Back_end.app.training import retention
from database.db.training import Repository

DAY = 24 * 3600


class Retention(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        password = secrets.token_urlsafe(24)
        env = patch.dict(os.environ, {'WISYNC_DATA_DIR': self.directory.name, 'WISYNC_ADMIN_PASSWORD': password,
                                     'WISYNC_ENABLE_VOICE': '0', 'WISYNC_MODEL': '', 'WISYNC_PIPER': '',
                                     'WISYNC_VOICE_MODEL': '', 'WISYNC_SECURE_COOKIE': '',
                                     'WISYNC_ORIGIN': 'http://testserver', 'WISYNC_AUTO_DELETE': '1'})
        env.start()
        self.addCleanup(env.stop)
        self.client = self.enterContext(TestClient(create_app()))
        self.client.post('/api/login', json={'username': 'admin', 'password': password}).raise_for_status()
        self.training = self.client.app.state.training

    def sample(self):
        reply = self.client.post('/api/manuals/sample')
        self.assertEqual(reply.status_code, 201, reply.text)
        return reply.json()

    def test_new_manual_is_kept_seven_days_and_listed_with_days_left(self):
        doc = self.sample()
        self.assertAlmostEqual(doc['expires'], doc['created'] + 7 * DAY, delta=1)
        row = next(m for m in self.client.get('/api/manuals').json() if m['id'] == doc['id'])
        self.assertEqual(row['days_left'], 7)
        self.assertTrue(row['auto_delete'])
        self.assertEqual(row['can_extend'], doc['status'] in retention.REVIEWING)

    def test_extend_once_only_while_reviewing(self):
        doc = self.sample()
        self.assertIn(doc['status'], retention.REVIEWING)
        url = f'/api/manuals/{doc["id"]}/extend'
        extended = self.client.post(url)
        self.assertEqual(extended.status_code, 200, extended.text)
        self.assertAlmostEqual(extended.json()['expires'], doc['created'] + 14 * DAY, delta=1)
        self.assertFalse(extended.json()['can_extend'])
        again = self.client.post(url)
        self.assertEqual(again.status_code, 409)
        self.assertIn('한 번', again.json()['detail'])
        self.assertEqual(self.client.post('/api/manuals/none/extend').status_code, 404)

    def test_download_restarts_seven_days_once(self):
        doc = self.sample()
        self.training.repo.execute('UPDATE manuals SET created=?, extended=1 WHERE manual_id=?', (time.time() - 5 * DAY, doc['id']))
        retention.mark_downloaded(self.training.repo, doc['id'])
        first = self.client.get(f'/api/manuals/{doc["id"]}').json()
        self.assertEqual(first['days_left'], 7)
        self.assertFalse(first['can_extend'])
        retention.mark_downloaded(self.training.repo, doc['id'])
        self.assertEqual(self.client.get(f'/api/manuals/{doc["id"]}').json()['downloaded'], first['downloaded'])

    def test_sweep_deletes_only_expired_and_skips_generating(self):
        old, busy, fresh = self.sample()['id'], self.sample()['id'], self.sample()['id']
        repo = self.training.repo
        repo.execute('UPDATE manuals SET created=? WHERE manual_id IN (?,?)', (time.time() - 8 * DAY, old, busy))
        with repo.connect(write=True) as db:
            db.execute("INSERT INTO courses(course_id, manual_id, revision, status, created) VALUES('busy', ?, 0, 'generating', 0)", (busy,))
        self.assertEqual(retention.sweep(self.training), [old])
        ids = [m['id'] for m in self.client.get('/api/manuals').json()]
        self.assertNotIn(old, ids)
        self.assertIn(busy, ids)
        self.assertIn(fresh, ids)
        self.assertFalse((Path(self.directory.name) / 'media' / old).exists())
        with patch.dict(os.environ, {'WISYNC_AUTO_DELETE': '0'}):
            self.assertEqual(retention.sweep(self.training, now=time.time() + 30 * DAY), [])

    def test_sweep_warns_the_uploader_once_a_day_before(self):
        # 만료 하루 전 경고 분기는 올린 사람(owner_username AS owner)에게만 한 번 알린다.
        doc = self.sample()
        repo = self.training.repo
        repo.execute('UPDATE manuals SET created=? WHERE manual_id=?', (time.time() - 6.5 * DAY, doc['id']))
        with patch.object(retention.mail, 'notify_admins') as notify:
            self.assertEqual(retention.sweep(self.training), [])
            self.assertEqual(retention.sweep(self.training), [])
        notify.assert_called_once()
        self.assertEqual(notify.call_args.args[2], 'expiring')
        self.assertEqual(notify.call_args.args[-1], 'admin')
        self.assertIsNotNone(repo.one('SELECT warned FROM manuals WHERE manual_id=?', (doc['id'],))['warned'])


class Upgrade(unittest.TestCase):
    def test_manuals_made_before_update_start_counting_from_update(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            path = Path(folder) / 'training.sqlite'
            migrations = Path(__file__).resolve().parents[2] / 'database' / 'migrations' / 'sqlite'
            with closing(sqlite3.connect(path)) as db, db:
                for number in (1, 2, 3):
                    db.executescript(next(migrations.glob(f'00{number}_*.sql')).read_text(encoding='utf-8'))
                db.execute('PRAGMA user_version = 3')
                db.execute("""INSERT INTO manuals (id,family,version,process,filename,source,sections,outline,assets,
                              status,mode,created) VALUES ('old','f','1','p','a.txt',x'00','[]','[]','[]','approved','demo',0)""")
            repo = Repository(path)
            row = repo.one('SELECT * FROM manuals')
            self.assertGreater(retention.expires(row), time.time() + 6 * DAY)
