import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from database.db.training import MIGRATIONS, Repository


class SchemaUpgrade(unittest.TestCase):
    def test_legacy_data_and_idempotence(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'legacy.sqlite'
            with closing(sqlite3.connect(path)) as db, db:
                db.executescript((MIGRATIONS / '001_initial.sql').read_text())
                db.execute("INSERT INTO users VALUES ('student','demo','learner')")
                db.execute("""INSERT INTO manuals (id,family,version,process,filename,source,sections,
                    outline,assets,status,mode,revision,created)
                    VALUES ('m','m','1','가상 공정','test.txt',X'00','[]','[]','[]','approved','demo',2,1)""")
                db.execute("INSERT INTO courses(id,manual,revision,status,created) VALUES ('c','m',2,'stale',1)")
                db.execute("INSERT INTO results(username,course,kind,score,total,details,created) "
                           "VALUES ('student','c','quiz',1,1,'[]',1)")
            Repository(path)
            upgraded = Repository(path)
            self.assertEqual(upgraded.one('PRAGMA user_version')['user_version'], 9)
            self.assertEqual(upgraded.one("SELECT directory_account_id, enabled FROM users WHERE username='student'"),
                             {'directory_account_id': None, 'enabled': 1})
            self.assertEqual(upgraded.one("SELECT owner FROM manuals WHERE id='m'"), {'owner': ''})
            self.assertEqual(upgraded.one('SELECT revision FROM approved_snapshots')['revision'], 2)
            self.assertEqual(upgraded.one('SELECT course,score FROM results'), {'course':'c','score':1})


def build(path, files, version):
    with closing(sqlite3.connect(path)) as db, db:
        for name in BASE:
            db.executescript((MIGRATIONS / name).read_text(encoding='utf-8'))
        db.execute("INSERT INTO users (username, digest, role) VALUES ('boss','demo','admin')")
        db.execute("INSERT INTO manuals (id,family,version,process,filename,source,sections,outline,assets,status,mode,revision,created) "
                   "VALUES ('m','m','1','가상 공정','test.txt',X'00','[]','[]','[]','approved','demo',1,1)")
        for name in files:
            db.executescript((MIGRATIONS / name).read_text(encoding='utf-8'))
        db.execute(f'PRAGMA user_version = {version}')


BASE = ['001_initial.sql', '002_workflow.sql', '003_revision_date.sql', '004_retention.sql', '005_mail.sql']


class AppliedNumbering(unittest.TestCase):
    """이미 적용된 DB(main의 006, 이 브랜치가 006·007로 쓰던 디렉터리 변경)가 모두 최신 버전으로 올라간다."""

    def check(self, files, version):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'applied.sqlite'
            build(path, files, version)
            Repository(path)
            upgraded = Repository(path)
            self.assertEqual(upgraded.one('PRAGMA user_version')['user_version'], 9)
            self.assertEqual(upgraded.one("SELECT owner FROM manuals WHERE id='m'"), {'owner': 'boss'})
            self.assertEqual(upgraded.one("SELECT directory_account_id, enabled, must_change FROM users WHERE username='boss'"),
                             {'directory_account_id': None, 'enabled': 1, 'must_change': 0})
            self.assertEqual(upgraded.one("SELECT COUNT(*) AS n FROM review_log")['n'], 0)
            self.assertEqual(upgraded.one("SELECT name FROM sqlite_master WHERE type='trigger'")['name'],
                             'protect_directory_user')

    def test_main_review_log_db(self):
        self.check(['006_review_log.sql'], 6)

    def test_branch_directory_db(self):
        self.check(['007_directory.sql'], 6)

    def test_branch_directory_guard_db(self):
        self.check(['007_directory.sql', '008_directory_guard.sql'], 7)

    def test_duplicate_email_retry(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'old.sqlite'
            build(path, ['006_review_log.sql', '007_directory.sql', '008_directory_guard.sql'], 8)
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("UPDATE users SET email='A@example.com'")
                db.execute("INSERT INTO users(username,digest,role,email) VALUES('second','!','learner',' a@example.com ')")
            with self.assertLogs(level='WARNING'):
                repo = Repository(path)
            self.assertEqual(len(repo.many('SELECT * FROM users')), 2)
            repo.execute("UPDATE users SET email='' WHERE username='second'")
            with self.assertRaises(sqlite3.IntegrityError):
                Repository(path).execute("UPDATE users SET email='a@example.com' WHERE username='second'")
