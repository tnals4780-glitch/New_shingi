"""SQLite 012 칼럼 이름 변경 회귀 검증.

v11 DB(001~011 적용, 모든 표에 행이 있음)를 서버 Repository로 올린 뒤 아래를 확인합니다.
- 행 수와 행 해시(칼럼 순서대로 값만 비교)가 그대로인지
- FK, 인덱스(부분 인덱스 조건 포함), 트리거가 새 이름을 가리키고 계속 동작하는지
- integrity_check, foreign_key_check, 반복 기동, 새로 만든 DB와 스키마가 같은지
"""
import hashlib
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from database.db.training import LATEST_VERSION, MIGRATIONS, Repository, refresh_email_keys

DOWN = MIGRATIONS.parents[1] / 'rollback' / 'sqlite_012_down.sql'

TABLES = ['users', 'manuals', 'courses', 'results', 'approved_snapshots', 'publication_requests',
          'password_resets', 'review_log', 'media_cleanup']

RENAMED = {
    'manuals': {'id': 'manual_id', 'owner': 'owner_username'},
    'courses': {'id': 'course_id', 'manual': 'manual_id'},
    'results': {'id': 'result_id', 'course': 'course_id'},
    'approved_snapshots': {'manual': 'manual_id'},
    'publication_requests': {'id': 'publication_request_id', 'manual': 'manual_id', 'course': 'course_id',
                             'requester': 'requester_username'},
    'review_log': {'id': 'review_log_id', 'manual': 'manual_id', 'username': 'actor_username'},
}

EXPECTED_FKS = {
    'courses': {('manual_id', 'manuals', 'manual_id')},
    'results': {('username', 'users', 'username'), ('course_id', 'courses', 'course_id')},
    'approved_snapshots': {('manual_id', 'manuals', 'manual_id')},
    'publication_requests': {('manual_id', 'manuals', 'manual_id'), ('requester_username', 'users', 'username'),
                             ('course_id', 'courses', 'course_id'), ('manual_id', 'approved_snapshots', 'manual_id'),
                             ('revision', 'approved_snapshots', 'revision')},
    'password_resets': {('username', 'users', 'username')},
    'review_log': {('manual_id', 'manuals', 'manual_id')},
}

EXPECTED_INDEXES = {
    'courses_by_manual': ['manual_id'],
    'manuals_by_family': ['family', 'created'],
    'results_by_user': ['username', 'created'],
    'results_by_course': ['course_id'],
    'one_open_request': ['manual_id', 'revision', 'requester_username'],
    'requests_by_manual': ['manual_id'],
    'requests_by_requester': ['requester_username'],
    'review_log_by_manual': ['manual_id', 'review_log_id'],
    'resets_by_username': ['username'],
    'users_by_email': ['email'],
    'users_directory_account': ['directory_account_id'],
    'users_pending_email': ['email'],
    'users_unique_email': ['email_key'],
}


def build_v11(path):
    """main(bcdca4f) 서버가 만든 v11 DB와 같은 상태를 만들고 모든 표에 합성 행을 넣는다."""
    with closing(sqlite3.connect(path)) as db, db:
        for number in range(1, 12):
            db.executescript(next(MIGRATIONS.glob(f'{number:03d}_*.sql')).read_text(encoding='utf-8'))
        db.execute('PRAGMA foreign_keys=ON')
        db.executemany('INSERT INTO users (username, digest, role, email, email_key, directory_account_id) '
                       'VALUES (?,?,?,?,?,?)', [
                           ('boss', 'd1', 'admin', 'boss@example.test', 'boss@example.test', None),
                           ('teach', 'd2', 'educator', '', None, None),
                           ('E100', '!', 'learner', 'e100@example.test', 'e100@example.test', 7)])
        manual = ('INSERT INTO manuals (id,family,version,process,filename,source,sections,outline,assets,status,'
                  'mode,revision,created,reviewed,owner) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        db.execute(manual, ('m1', 'm1', '1', '가상 공정', 'a.pdf', b'\x00\x01', '[]', '[{"title":"a"}]', '[]',
                            'approved', 'demo', 2, 1.5, 2.5, 'boss'))
        db.execute(manual, ('m2', 'm1', '2', '가상 공정', 'b.pdf', b'\x02', '[]', '[]', '[]', 'draft', 'demo',
                            0, 3.5, None, ''))
        db.execute("INSERT INTO approved_snapshots VALUES ('m1', 2, '[{\"title\":\"a\"}]', 2.5)")
        db.executemany('INSERT INTO courses (id,manual,revision,status,body,created,published) VALUES (?,?,?,?,?,?,?)',
                       [('c1', 'm1', 2, 'published', '{"video_asset":"c1"}', 4.0, 5.0),
                        ('c2', 'm1', 2, 'review', '{}', 6.0, None)])
        db.execute("INSERT INTO results (username,course,kind,score,total,details,created) "
                   "VALUES ('E100','c1','quiz',2,3,'[]',7.0)")
        db.executemany('INSERT INTO publication_requests VALUES (?,?,?,?,?,?,?)', [
            ('r1', 'm1', 2, 'teach', 'fulfilled', 8.0, 'c1'),
            ('r2', 'm1', 2, 'teach', 'pending', 9.0, None)])
        db.execute("INSERT INTO password_resets VALUES ('t1', 'teach', 10.0, NULL)")
        db.executemany('INSERT INTO review_log (manual,revision,created,username,action,step,title) '
                       'VALUES (?,?,?,?,?,?,?)', [('m1', 1, 11.0, 'boss', '승인', 1, 'a'),
                                                  ('m2', 0, 12.0, 'boss', '올릴 권한 확인', None, '')])
        db.execute("INSERT INTO media_cleanup VALUES ('" + 'f' * 32 + "', 13.0)")
        refresh_email_keys(db)
        db.execute('PRAGMA user_version = 11')


def snapshot(path):
    """표마다 (행 수, 칼럼 순서대로 값만 이어 붙인 SHA-256)."""
    result = {}
    with closing(sqlite3.connect(path)) as db:
        for table in TABLES:
            rows = db.execute(f'SELECT * FROM {table} ORDER BY rowid').fetchall()
            result[table] = (len(rows), hashlib.sha256(repr(rows).encode()).hexdigest())
    return result


def schema(path):
    with closing(sqlite3.connect(path)) as db:
        return sorted(db.execute("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL"))


def columns(db, table):
    return [row[1] for row in db.execute(f'PRAGMA table_info({table})')]


class KeyRename(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.path = self.folder / 'training.sqlite'
        build_v11(self.path)
        with closing(sqlite3.connect(self.path)) as db:
            self.old_columns = {table: columns(db, table) for table in TABLES}
            self.old_objects = sorted(db.execute(
                "SELECT type, name FROM sqlite_master WHERE type IN ('index','trigger')"))
        self.before = snapshot(self.path)

    def test_upgrade_keeps_rows_and_renames_columns(self):
        repo = Repository(self.path)
        self.assertEqual(LATEST_VERSION, 12)
        self.assertEqual(repo.one('PRAGMA user_version')['user_version'], 12)
        self.assertEqual(snapshot(self.path), self.before)
        self.assertEqual(repo.one('PRAGMA integrity_check'), {'integrity_check': 'ok'})
        self.assertEqual(repo.many('PRAGMA foreign_key_check'), [])
        with closing(sqlite3.connect(self.path)) as db:
            for table in TABLES:
                with self.subTest(table=table):
                    mapping = RENAMED.get(table, {})
                    self.assertEqual(columns(db, table), [mapping.get(name, name) for name in self.old_columns[table]])
            for table, expected in EXPECTED_FKS.items():
                with self.subTest(fk=table):
                    found = {(row[3], row[2], row[4]) for row in db.execute(f'PRAGMA foreign_key_list({table})')}
                    self.assertEqual(found, expected)
            objects = sorted(db.execute("SELECT type, name FROM sqlite_master WHERE type IN ('index','trigger')"))
            self.assertEqual(objects, self.old_objects)
            for index, expected in EXPECTED_INDEXES.items():
                with self.subTest(index=index):
                    self.assertEqual([row[2] for row in db.execute(f'PRAGMA index_info({index})')], expected)
            sql = '\n'.join(row[0] for row in db.execute("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL"))
            for old in ('manuals(id)', 'courses(id)', 'REFERENCES approved_snapshots(manual,', '(manual)',
                        '(manual, id)', '(course)', '(requester)'):
                self.assertNotIn(old, sql)

    def test_constraints_and_triggers_still_work(self):
        Repository(self.path)
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('PRAGMA foreign_keys=ON')
            with self.assertRaisesRegex(sqlite3.IntegrityError, 'FOREIGN KEY'):
                db.execute("INSERT INTO courses (course_id,manual_id,revision,status,created) VALUES ('x','none',1,'review',1)")
            with self.assertRaisesRegex(sqlite3.IntegrityError, 'FOREIGN KEY'):
                db.execute("INSERT INTO publication_requests VALUES ('r3','m2',0,'teach','pending',1,NULL)")
            with self.assertRaisesRegex(sqlite3.IntegrityError, 'UNIQUE'):
                db.execute("INSERT INTO publication_requests VALUES ('r4','m1',2,'teach','pending',1,NULL)")
            db.execute("INSERT INTO publication_requests VALUES ('r5','m1',2,'teach','superseded',1,NULL)")
            with self.assertRaisesRegex(sqlite3.IntegrityError, 'directory user cannot be deleted'):
                db.execute("DELETE FROM users WHERE username='E100'")
            db.execute("UPDATE users SET email='new@example.test' WHERE username='E100'")
            self.assertIsNone(db.execute("SELECT email_key FROM users WHERE username='E100'").fetchone()[0])
            with self.assertRaisesRegex(sqlite3.IntegrityError, 'UNIQUE'):
                db.execute("UPDATE users SET email_key='boss@example.test' WHERE username='teach'")
            db.rollback()
        plan = Repository(self.path).one(
            'EXPLAIN QUERY PLAN SELECT 1 FROM publication_requests WHERE requester_username=?', ('teach',))
        self.assertIn('requests_by_requester', plan['detail'])

    def test_repository_reads_with_previous_keys(self):
        repo = Repository(self.path)
        manual = repo.manual('m1')
        self.assertEqual((manual['id'], manual['owner'], manual['revision']), ('m1', 'boss', 2))
        self.assertEqual(list(manual)[:3], ['id', 'family', 'version'])
        course = repo.course('c1')
        self.assertEqual((course['id'], course['manual'], course['owner']), ('c1', 'm1', 'boss'))
        found = repo.search_manuals('', owner='boss')
        self.assertEqual([(row['id'], row['course']) for row in found], [('m1', 'c1')])
        repo.execute("UPDATE manuals SET status='approved' WHERE manual_id='m2'")
        self.assertEqual([row['id'] for row in repo.search_manuals('', owner='boss')], ['m2'])  # 최신 승인본만

    def test_repeated_start_is_idempotent(self):
        Repository(self.path)
        upgraded = schema(self.path)
        for _ in range(3):
            repo = Repository(self.path)
            repo.recover_interrupted_jobs()
            self.assertEqual(repo.one('PRAGMA user_version')['user_version'], 12)
            self.assertEqual(schema(self.path), upgraded)
            self.assertEqual(snapshot(self.path), self.before)

    def test_fresh_database_matches_upgraded_columns(self):
        Repository(self.path)
        fresh = self.folder / 'fresh.sqlite'
        Repository(fresh)
        with closing(sqlite3.connect(self.path)) as old, closing(sqlite3.connect(fresh)) as new:
            for table in TABLES:
                self.assertEqual(columns(old, table), columns(new, table))
                self.assertEqual(list(old.execute(f'PRAGMA foreign_key_list({table})')),
                                 list(new.execute(f'PRAGMA foreign_key_list({table})')))
        old_objects = [row[:3] for row in schema(self.path)]
        self.assertEqual(old_objects, [row[:3] for row in schema(fresh)])

    def test_reverse_rename_restores_v11_without_data_loss(self):
        v11_schema = schema(self.path)
        repo = Repository(self.path)
        repo.execute("INSERT INTO review_log (manual_id,revision,created,actor_username,action) VALUES ('m1',2,20,'boss','추가')")
        after = snapshot(self.path)
        with closing(sqlite3.connect(self.path)) as db:
            db.executescript(DOWN.read_text(encoding='utf-8'))
        self.assertEqual(schema(self.path), v11_schema)  # 이름뿐 아니라 CREATE 문 전체가 v11과 같다.
        self.assertEqual(snapshot(self.path), after)     # 업그레이드 뒤에 쌓인 행도 남는다.
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 11)
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
            self.assertEqual(db.execute("SELECT owner, username FROM manuals JOIN review_log ON review_log.manual=manuals.id "
                                        "WHERE review_log.created=20").fetchone(), ('boss', 'boss'))
        Repository(self.path)  # 다시 올려도 같은 v12가 된다.
        self.assertEqual(snapshot(self.path), after)

    def test_reverse_rename_on_v11_changes_nothing(self):
        with closing(sqlite3.connect(self.path)) as db:
            with self.assertRaises(sqlite3.OperationalError):
                db.executescript(DOWN.read_text(encoding='utf-8'))
            db.rollback()
        self.assertEqual(snapshot(self.path), self.before)
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 11)
            self.assertEqual(columns(db, 'manuals')[0], 'id')

    def test_newer_version_is_rejected(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('PRAGMA user_version = 13')
        with self.assertRaisesRegex(RuntimeError, '지원하지 않는'):
            Repository(self.path)
        self.assertEqual(snapshot(self.path), self.before)


if __name__ == '__main__':
    unittest.main()
