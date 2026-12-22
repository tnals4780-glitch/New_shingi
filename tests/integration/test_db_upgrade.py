import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from contextlib import closing
from pathlib import Path

from database.db.training import MIGRATIONS, Repository, email_owners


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
            self.assertEqual(upgraded.one('PRAGMA user_version')['user_version'], 12)
            self.assertEqual(upgraded.one("SELECT directory_account_id, enabled FROM users WHERE username='student'"),
                             {'directory_account_id': None, 'enabled': 1})
            self.assertEqual(upgraded.one("SELECT owner_username FROM manuals WHERE manual_id='m'"), {'owner_username': ''})
            self.assertEqual(upgraded.one('SELECT revision FROM approved_snapshots')['revision'], 2)
            self.assertEqual(upgraded.one('SELECT course_id,score FROM results'), {'course_id':'c','score':1})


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
            self.assertEqual(upgraded.one('PRAGMA user_version')['user_version'], 12)
            self.assertEqual(upgraded.one("SELECT owner_username FROM manuals WHERE manual_id='m'"), {'owner_username': 'boss'})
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
            for _ in range(2):
                with self.assertLogs(level='WARNING') as logs:
                    repo = Repository(path)
                self.assertNotIn('example.com', str(logs.output))
                self.assertEqual(repo.one('PRAGMA user_version')['user_version'], 12)
                self.assertFalse(repo.one("SELECT name FROM sqlite_master WHERE name='users_unique_email'"))
                self.assertEqual(repo.one('PRAGMA integrity_check')['integrity_check'], 'ok')
                self.assertEqual(repo.many('PRAGMA foreign_key_check'), [])
            self.assertEqual(len(repo.many('SELECT * FROM users')), 2)
            repo.execute("UPDATE users SET email='' WHERE username='second'")
            with self.assertRaises(sqlite3.IntegrityError):
                Repository(path).execute("UPDATE users SET email='a@example.com', email_key='a@example.com' WHERE username='second'")


class MigrationSafety(unittest.TestCase):
    def test_files(self):
        from database.db.training import migration_files
        with tempfile.TemporaryDirectory() as directory, patch('database.db.training.MIGRATIONS', Path(directory)):
            with self.assertRaises(RuntimeError):
                migration_files()
            for path in MIGRATIONS.glob('*.sql'):
                if not path.name.startswith('003'):
                    (Path(directory) / path.name).touch()
            with self.assertRaises(RuntimeError):
                migration_files()
            (Path(directory) / '003_example.sql').touch()
            (Path(directory) / '003_again.sql').touch()
            with self.assertRaises(RuntimeError):
                migration_files()

    def test_future(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'future.sqlite'
            with closing(sqlite3.connect(path)) as db:
                db.execute('PRAGMA user_version=999')
            with self.assertRaises(RuntimeError):
                Repository(path)

    def test_concurrent_upgrade_and_reopen(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'current.sqlite'
            build(path, ['006_review_log.sql', '007_directory.sql', '008_directory_guard.sql'], 8)
            with ThreadPoolExecutor(max_workers=4) as pool:
                repos = list(pool.map(Repository, [path]*4))
            repo = repos[0]
            repo.execute("UPDATE manuals SET status='converting'")
            self.assertEqual(Repository(path).one('SELECT status FROM manuals')['status'], 'converting')
            repo.recover_interrupted_jobs()
            self.assertEqual(repo.one('SELECT status FROM manuals')['status'], 'unreadable')
            self.assertEqual(repo.one('PRAGMA integrity_check')['integrity_check'], 'ok')
            self.assertEqual(repo.many('PRAGMA foreign_key_check'), [])

    def test_lookup_indexes(self):
        with tempfile.TemporaryDirectory() as directory:
            repo = Repository(Path(directory) / 'index.sqlite')
            for table, column, index in [
                ('results', 'course_id', 'results_by_course'),
                ('publication_requests', 'manual_id', 'requests_by_manual'),
                ('publication_requests', 'requester_username', 'requests_by_requester'),
                ('password_resets', 'username', 'resets_by_username'),
            ]:
                plan = repo.one(f'EXPLAIN QUERY PLAN SELECT * FROM {table} WHERE {column}=?', ('sample',))
                self.assertIn('SEARCH', plan['detail'])
                self.assertIn(index, plan['detail'])

    def test_old_v9_unicode_index(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'v9.sqlite'
            build(path, ['006_review_log.sql', '007_directory.sql', '008_directory_guard.sql'], 9)
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("CREATE UNIQUE INDEX users_unique_email ON users(lower(trim(email))) WHERE trim(email) <> ''")
                db.execute("UPDATE users SET email=?", ('\tÄ@example.com\u3000',))
            repo = Repository(path)
            self.assertTrue(repo.one("SELECT name FROM sqlite_master WHERE name='users_unique_email'"))
            self.assertTrue(repo.one("SELECT name FROM sqlite_master WHERE name='results_by_course'"))
            with self.assertRaises(sqlite3.IntegrityError):
                repo.execute("INSERT INTO users(username,digest,role,email,email_key) VALUES('new','!','learner','ä@example.com','ä@example.com')")
            self.assertEqual(repo.one('PRAGMA integrity_check')['integrity_check'], 'ok')

    def test_unregistered_sqlite_writer_after_v9_function_index(self):
        for legacy in ('users_unique_email', 'users_unique_email_unicode'):
            with self.subTest(index=legacy), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / 'old.sqlite'
                build(path, ['006_review_log.sql', '007_directory.sql', '008_directory_guard.sql'], 9)
                with closing(sqlite3.connect(path)) as db, db:
                    db.create_function('wisync_email', 1, lambda s: s.strip().lower(), deterministic=True)
                    db.execute("UPDATE users SET email=?", ('\tÄ@example.com\u3000',))
                    if legacy.endswith('_unicode'):
                        db.execute("CREATE UNIQUE INDEX users_unique_email ON users(lower(trim(email))) WHERE trim(email) <> ''")
                    db.execute(f"CREATE UNIQUE INDEX {legacy} ON users(wisync_email(email)) WHERE wisync_email(email) <> ''")
                repo = Repository(path)
                self.assertEqual(repo.one('SELECT email_key FROM users')['email_key'], 'ä@example.com')
                with closing(sqlite3.connect(path)) as db, db:
                    db.execute("INSERT INTO users(username,digest,role,email) VALUES('other','!','learner','NEW@example.com')")
                    db.execute("UPDATE users SET email='new@example.com' WHERE username='boss'")
                    self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(), ('ok',))
                    self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
                with repo.connect() as db:
                    self.assertEqual(len(email_owners(db, 'new@example.com')), 2)
                    self.assertFalse(email_owners(db, 'ä@example.com'))
                with self.assertLogs(level='WARNING'):
                    Repository(path)
                with closing(sqlite3.connect(path)) as db, db:
                    db.execute("UPDATE users SET email='' WHERE username='other'")
                Repository(path)
                with closing(sqlite3.connect(path)) as db:
                    self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(), ('ok',))
                    self.assertEqual(db.execute("SELECT email_key FROM users WHERE username='other'").fetchone(), (None,))
                    self.assertTrue(db.execute("SELECT 1 FROM sqlite_master WHERE name='users_unique_email'").fetchone())


class SceneMigration(unittest.TestCase):
    def test_v10_interrupted_shared_export(self):
        import json
        from scripts.migrate_scenes import migrate
        from Back_end.app.training import scenes
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            dbfile = root / 'training.sqlite'
            build(dbfile, [p.name for p in sorted(MIGRATIONS.glob('*.sql'))[5:10]], 10)
            asset = 'a' * 32
            keys = [asset, 'b' * 32]
            folder = root / asset
            folder.mkdir()
            (folder / 'lesson.mp4').write_bytes(b'stub')
            body = dict(scenes=[dict(title='검사')], video_asset=asset)
            with closing(sqlite3.connect(dbfile)) as db, db:
                db.executemany("""INSERT INTO courses(id,manual,revision,status,created,body)
                                  VALUES (?,'m',1,'review',1,?)""", [(k, json.dumps(body)) for k in keys])
            repo = Repository(dbfile)
            save = scenes.save

            def interrupt(*args):
                save(*args)
                raise KeyboardInterrupt

            with patch.object(scenes, 'save', interrupt), self.assertRaises(KeyboardInterrupt):
                migrate(repo, root)
            self.assertEqual(repo.course(asset)['body'], body)
            repo = Repository(dbfile)
            self.assertEqual(migrate(repo, root), [])
            self.assertEqual(migrate(repo, root), [])
            for key in keys:
                result = repo.course(key)['body']
                self.assertEqual(scenes.load(root, asset, result.pop('scene_file')), body['scenes'])
                self.assertEqual(result, body)
            (folder / 'scenes.json').write_bytes(b'[]')
            self.assertEqual(migrate(repo, root), keys)
            self.assertEqual(repo.one('PRAGMA integrity_check'), {'integrity_check': 'ok'})
            self.assertEqual(repo.many('PRAGMA foreign_key_check'), [])
