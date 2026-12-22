import os
import sqlite3
from contextlib import closing
from pathlib import Path

from database.db.training import MIGRATIONS, email_owners
from Back_end.app.api.training import reset_digest
import secrets
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from Back_end.app.main import create_app


class Account(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.admin_password = secrets.token_urlsafe(24)
        env = patch.dict(os.environ, {'WISYNC_DATA_DIR': self.directory.name, 'WISYNC_ADMIN_PASSWORD': self.admin_password,
                                     'WISYNC_ENABLE_VOICE': '0', 'WISYNC_MODEL': '', 'WISYNC_PIPER': '',
                                     'WISYNC_VOICE_MODEL': '', 'WISYNC_SECURE_COOKIE': '', 'WISYNC_ORIGIN': 'http://testserver'})
        env.start()
        self.addCleanup(env.stop)
        self.admin = self.enterContext(TestClient(create_app()))
        self.admin.post('/api/login', json={'username': 'admin', 'password': self.admin_password}).raise_for_status()

    def login(self, username, password):
        client = TestClient(self.admin.app)
        self.addCleanup(client.close)
        reply = client.post('/api/login', json={'username': username, 'password': password})
        return client, reply.status_code

    def test_change_password_checks_current_and_ends_other_logins(self):
        old = 'oldpassword1234'
        self.admin.post('/api/learners', json={'username': 'kim', 'password': old}).raise_for_status()
        first, _ = self.login('kim', old)
        second, _ = self.login('kim', old)
        wrong = first.post('/api/me/password', json={'current': 'nope-nope-nope1', 'new': 'newpassword5678'})
        self.assertEqual(wrong.status_code, 422)
        weak = first.post('/api/me/password', json={'current': old, 'new': 'short1'})
        self.assertEqual(weak.status_code, 422)
        self.assertEqual(first.post('/api/me/password', json={'current': old, 'new': 'newpassword5678'}).status_code, 200)
        self.assertEqual(first.get('/api/session').status_code, 200)
        self.assertEqual(second.get('/api/session').status_code, 401)
        self.assertEqual(self.login('kim', old)[1], 401)
        self.assertEqual(self.login('kim', 'newpassword5678')[1], 200)

    def test_leave_removes_account_but_admin_cannot_leave(self):
        password = 'leavepassword12'
        self.admin.post('/api/learners', json={'username': 'lee', 'password': password}).raise_for_status()
        user, _ = self.login('lee', password)
        self.assertEqual(user.post('/api/me/leave', json={'password': 'wrongpassword1'}).status_code, 422)
        self.assertEqual(user.post('/api/me/leave', json={'password': password}).status_code, 200)
        self.assertEqual(user.get('/api/session').status_code, 401)
        self.assertEqual(self.login('lee', password)[1], 401)
        refused = self.admin.post('/api/me/leave', json={'password': self.admin_password})
        self.assertEqual(refused.status_code, 409)

    def test_course_checks_report_missing_items(self):
        doc = self.admin.post('/api/manuals/sample').json()
        repo = self.admin.app.state.training.repo
        with repo.connect(write=True) as db:
            db.execute("UPDATE manuals SET status='approved' WHERE manual_id=?", (doc['id'],))
            db.execute("""INSERT INTO courses(course_id, manual_id, revision, status, body, created)
                          VALUES('c1', ?, ?, 'review', '{"items": {"video": {"status": "ready"}}}', 0)""",
                       (doc['id'], doc['revision']))
        reply = self.admin.get('/api/courses/c1/checks')
        self.assertEqual(reply.status_code, 200, reply.text)
        result = {c['id']: c for c in reply.json()['checks']}
        self.assertFalse(reply.json()['passed'])
        self.assertFalse(result['items']['ok'])
        self.assertIn('퀴즈', result['items']['detail'])
        self.assertTrue(result['revision']['ok'])


class Mail(Account):
    def setUp(self):
        super().setUp()
        self.enterContext(patch.dict(os.environ, WISYNC_SMTP_HOST=''))
        from Back_end.app.messaging import mail
        self.enterContext(patch.object(self.admin.app.state.training.delivery, 'submit', mail.send))
        self.enterContext(patch('Back_end.app.api.training.later', lambda training, fn, *args: fn(*args)))

    def outbox(self):
        path = os.path.join(self.directory.name, 'outbox.log')
        return open(path, encoding='utf-8').read() if os.path.exists(path) else ''

    def test_forgot_and_reset_password_by_mail_link(self):
        old = 'oldpassword1234'
        self.admin.post('/api/learners', json={'username': 'park', 'password': old, 'email': 'Park@Example.com'}).raise_for_status()
        anonymous = TestClient(self.admin.app)
        self.addCleanup(anonymous.close)
        unknown = anonymous.post('/api/password/forgot', json={'email': 'nobody@example.com'})
        known = anonymous.post('/api/password/forgot', json={'email': 'park@example.com'})
        self.assertEqual(unknown.json(), known.json())
        text = self.outbox()
        self.assertIn('park@example.com', text)
        self.assertNotIn('nobody@example.com', text)
        token = text.split('?reset=')[1].split('#')[0]
        self.assertEqual(anonymous.get('/api/password/reset', params={'token': token}).json(), {'username': 'park'})
        self.assertEqual(anonymous.post('/api/password/reset', json={'token': token, 'new': 'short'}).status_code, 422)
        self.assertEqual(anonymous.post('/api/password/reset', json={'token': token, 'new': 'brandnewpass99'}).status_code, 200)
        self.assertEqual(anonymous.post('/api/password/reset', json={'token': token, 'new': 'brandnewpass98'}).status_code, 410)
        self.assertEqual(anonymous.get('/api/password/reset', params={'token': 'x' * 20}).status_code, 410)
        self.assertEqual(self.login('park', 'brandnewpass99')[1], 200)

    def test_mail_settings_and_expiry_warning(self):
        saved = self.admin.put('/api/me/mail', json={'email': 'boss@example.com', 'mail': [False, False, True]})
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()['mail'], [False, False, True])
        self.assertEqual(self.admin.put('/api/me/mail', json={'email': 'not-mail', 'mail': [True] * 3}).status_code, 422)
        import time
        from Back_end.app.training import retention
        training = self.admin.app.state.training
        doc = self.admin.post('/api/manuals/sample').json()
        training.repo.execute('UPDATE manuals SET created=? WHERE manual_id=?', (time.time() - 6.5 * 86400, doc['id']))
        retention.sweep(training)
        retention.sweep(training)
        text = self.outbox()
        self.assertEqual(text.count('내일 자동 삭제'), 1)
        self.assertIn('boss@example.com', text)
        self.assertNotIn('확인할 항목', text)

    def test_email_collision(self):
        payload = dict(username='first', password='oldpassword1234', email='Test@example.com')
        self.admin.post('/api/learners', json=payload).raise_for_status()
        payload.update(username='other', email='test@example.com')
        self.assertEqual(self.admin.post('/api/learners', json=payload).status_code, 422)
        self.assertEqual(self.admin.put('/api/me/mail', json=dict(email=payload['email'], mail=[True]*3)).status_code, 422)

    def test_ambiguous_reset_is_not_sent(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {
            'WISYNC_DATA_DIR': folder, 'WISYNC_SMTP_HOST': '', 'WISYNC_ADMIN_EMAIL': 'ä@example.com',
        }):
            path = Path(folder) / 'training.sqlite'
            with closing(sqlite3.connect(path)) as db, db:
                for sql in sorted(MIGRATIONS.glob('00[1-8]_*.sql')):
                    db.executescript(sql.read_text(encoding='utf-8'))
                db.execute('PRAGMA user_version=8')
                db.executemany("INSERT INTO users(username,digest,role,email) VALUES(?,'demo','learner',?)",
                               [('one', '\tÄ@example.com\u3000'), ('two', 'ä@example.com'),
                                ('blank1', '\t'), ('blank2', '\u00a0'), ('single', 'single@example.com')])
                db.execute("INSERT INTO password_resets VALUES('old','one',1e12,NULL)")
            with TestClient(create_app()) as client:
                repo = client.app.state.training.repo
                self.assertFalse(repo.one("SELECT name FROM sqlite_master WHERE name LIKE 'users_unique_email%'"))
                self.assertEqual(repo.one("SELECT email FROM users WHERE username='admin'")['email'], '')
                self.assertIsNotNone(repo.one("SELECT used FROM password_resets WHERE token='old'")['used'])
                with repo.connect() as db:
                    self.assertEqual(len(email_owners(db, 'ä@example.com')), 2)
                    self.assertFalse(email_owners(db, ''))
                client.post('/api/login', json=dict(username='admin', password=self.admin_password)).raise_for_status()
                for response in [
                    client.post('/api/learners', json=dict(username='third', password='newpassword123', email='Ä@example.com')),
                    client.put('/api/me/mail', json=dict(email='ä@example.com', mail=[True]*3)),
                ]:
                    self.assertEqual(response.status_code, 422)
                    self.assertEqual(response.json()['detail'], '다른 계정이 쓰는 이메일이에요.')
                def forgot(email):
                    result = client.post('/api/password/forgot', json=dict(email=email))
                    self.assertEqual(result.status_code, 200)
                    return result.json()

                unknown = forgot('nobody@example.com')
                self.assertEqual(unknown, forgot('ä@example.com'))
                self.assertFalse(repo.many('SELECT * FROM password_resets WHERE used IS NULL'))
                self.assertFalse((path.parent / 'outbox.log').exists())
                self.assertEqual(unknown, forgot('single@example.com'))
                self.assertEqual(repo.one('SELECT username FROM password_resets WHERE used IS NULL')['username'], 'single')

    def test_reset_marks_other_tokens_used(self):
        repo = self.admin.app.state.training.repo
        tokens = [secrets.token_urlsafe(32) for _ in range(2)]
        for token in tokens:
            repo.execute("INSERT INTO password_resets VALUES(?,'admin',1e12,NULL)", (reset_digest(token),))
        self.admin.post('/api/password/reset', json=dict(token=tokens[0], new='changedpassword123')).raise_for_status()
        self.assertEqual(len(repo.many('SELECT * FROM password_resets WHERE used IS NOT NULL')), 2)
        self.assertEqual(self.admin.get('/api/password/reset', params=dict(token=tokens[1])).status_code, 410)

    def test_mail_and_password_changes_mark_tokens_used(self):
        repo = self.admin.app.state.training.repo
        for token in ('mail', 'password'):
            repo.execute("INSERT INTO password_resets(token,username,expires) VALUES (?,'admin',1e12)", (token,))
            if token == 'mail':
                self.admin.put('/api/me/mail', json=dict(email='new@example.com', mail=[True]*3)).raise_for_status()
            else:
                self.admin.post('/api/me/password', json=dict(current=self.admin_password, new='freshpassword123')).raise_for_status()
            self.assertIsNotNone(repo.one('SELECT used FROM password_resets WHERE token=?', (token,))['used'])

    def test_preferences_keep_token_but_clearing_email_invalidates_it(self):
        repo = self.admin.app.state.training.repo
        settings = dict(email='mail@example.com', mail=[True]*3)
        self.admin.put('/api/me/mail', json=settings).raise_for_status()
        token = secrets.token_urlsafe(32)
        repo.execute("INSERT INTO password_resets VALUES(?,'admin',1e12,NULL)", (reset_digest(token),))
        settings['mail'] = [False]*3
        self.admin.put('/api/me/mail', json=settings).raise_for_status()
        self.assertEqual(self.admin.get('/api/password/reset', params=dict(token=token)).status_code, 200)
        settings['email'] = ''
        self.admin.put('/api/me/mail', json=settings).raise_for_status()
        self.assertEqual(self.admin.get('/api/password/reset', params=dict(token=token)).status_code, 410)
