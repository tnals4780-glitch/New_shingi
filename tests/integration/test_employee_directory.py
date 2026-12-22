"""PostgreSQL 사원 디렉터리·기업별 교환 통합 검증 (A사·B사 합성 데이터).

격리된 시험용 클러스터의 관리자 접속 문자열을 WISYNC_TEST_POSTGRES_URL에 넣을 때만 실행합니다.
예: host=127.0.0.1 port=55433 user=wi_test_owner dbname=postgres
시험마다 임시 DB와 역할을 만들고 끝나면 지웁니다. 운영·개발 DB 주소를 넣지 마세요.
"""
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

ADMIN_URL = os.environ.get('WISYNC_TEST_POSTGRES_URL', '')
ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / 'tests' / 'fixtures' / 'exchange'
OPERATOR = 'wisync_directory_operator'

if ADMIN_URL:
    import psycopg
    from psycopg.conninfo import make_conninfo
    from psycopg.rows import dict_row

    from database.db.directory import accounts
    from database.db.directory import exchange as ex
    from database.db.directory.cli import run
    from database.db.directory.postgres import GRANTS, DirectoryError, migrate
    from database.db.directory.roster import roster


def conninfo(name):
    return make_conninfo(ADMIN_URL, dbname=name)


def connect(name, **options):
    return psycopg.connect(conninfo(name), row_factory=dict_row, **options)


class Cluster(unittest.TestCase):
    """임시 DB를 만들고 지우는 공통 준비."""

    @classmethod
    def setUpClass(cls):
        cls.control = psycopg.connect(ADMIN_URL, row_factory=dict_row, autocommit=True)
        cls.addClassCleanup(cls.control.close)
        if not cls.control.execute("SELECT 1 FROM pg_roles WHERE rolname=%s", (OPERATOR,)).fetchone():
            cls.control.execute(f'CREATE ROLE {OPERATOR} NOLOGIN')
            cls.addClassCleanup(cls.control.execute, f'DROP ROLE IF EXISTS {OPERATOR}')
        if not cls.control.execute("SELECT 1 FROM pg_roles WHERE rolname='wisync_auth_runtime'").fetchone():
            cls.control.execute('CREATE ROLE wisync_auth_runtime NOLOGIN')
            cls.addClassCleanup(cls.control.execute, 'DROP ROLE IF EXISTS wisync_auth_runtime')

    @classmethod
    def database(cls, prefix):
        name = f'wi_test_{prefix}_{secrets.token_hex(4)}'
        cls.control.execute(f'CREATE DATABASE {name} TEMPLATE template0')
        cls.addClassCleanup(cls.control.execute, f'DROP DATABASE IF EXISTS {name} WITH (FORCE)')
        return name


@unittest.skipUnless(ADMIN_URL, 'WISYNC_TEST_POSTGRES_URL(격리 시험 클러스터)이 필요합니다.')
class DirectoryIntegration(Cluster):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.name = cls.database('directory')
        cls.db = connect(cls.name)
        cls.addClassCleanup(cls.db.close)
        migrate(cls.db)
        migrate(cls.db)  # 두 번 적용해도 그대로여야 합니다.
        cls.db.execute("INSERT INTO wisync.departments(code, name) VALUES ('001', '합성 부서 A'), ('002', '합성 부서 B')")
        cls.db.commit()

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'roster.csv'

    def write(self, rows):
        self.path.write_text('employee_number,department_code,name,login_id\n' + rows, encoding='utf-8')

    def preview(self):
        return roster(self.db, self.path, employee_width=4, department_width=3)

    def apply(self, preview):
        return roster(self.db, self.path, approval=preview['approval'], employee_width=4, department_width=3)

    def test_migration_files(self):
        with tempfile.TemporaryDirectory() as tmp, patch('database.db.directory.postgres.MIGRATIONS', Path(tmp)):
            with self.assertRaisesRegex(DirectoryError, '없습니다'):
                migrate(self.db)
            for invalid in ['002_.sql', '0١٢_test.sql', 'stray.sql']:
                with tempfile.TemporaryDirectory() as bad, patch('database.db.directory.postgres.MIGRATIONS', Path(bad)):
                    (Path(bad) / invalid).touch()
                    with self.assertRaisesRegex(DirectoryError, '파일명'):
                        migrate(self.db)
            for name in ['001_first.sql', '001_duplicate.sql']:
                (Path(tmp) / name).touch()
            with self.assertRaisesRegex(DirectoryError, '중복'):
                migrate(self.db)

    def test_training_sync(self):
        from fastapi.testclient import TestClient
        from Back_end.app.main import create_app
        from database.db.directory.sync_training import initialize, sync

        password = secrets.token_hex(20) + 'a1'
        with patch.dict(os.environ, WISYNC_DATA_DIR=str(self.path.parent), WISYNC_ADMIN_PASSWORD=password,
                        WISYNC_SECURE_COOKIE='', WISYNC_ENABLE_VOICE='0'), TestClient(create_app()) as client:
            repo = client.app.state.training.repo
            pg = self.db
            pg.execute("""INSERT INTO wisync.employees(employee_number,name,department_id)
                          SELECT n,'동명',id FROM wisync.departments CROSS JOIN
                          unnest(ARRAY['00777','admin','00888']) n WHERE code='001'""")
            pg.execute("""INSERT INTO wisync.user_accounts(employee_id,login_id,status,password_hash)
                          SELECT id,'login-'||employee_number,'active',%s FROM wisync.employees
                          WHERE employee_number IN ('00777','admin')""", (accounts.HASHER.hash('different'),))
            pg.execute("""INSERT INTO wisync.account_roles SELECT a.id,r.code FROM wisync.user_accounts a
                          CROSS JOIN wisync.roles r WHERE login_id='login-00777'""")
            self.addCleanup(pg.rollback)

            def refresh():
                with repo.connect() as db:
                    self.assertEqual(sync(db, pg), 1)

            def login(name):
                return client.post('/api/login', json={'username': name, 'password': password})

            refresh()
            self.assertEqual(len(repo.many("SELECT * FROM users WHERE username IN ('admin','00777','00888')")), 2)
            self.assertEqual(login('admin').status_code, 200)
            self.assertEqual(login('00777').status_code, 401)
            with repo.connect(write=True) as db:
                initialize(db, '00777', password)
            refresh()
            self.assertEqual(login('00777').status_code, 409)
            new = secrets.token_hex(20) + 'b2'
            changed = client.post('/api/login', json={'username': '00777', 'password': password, 'new_password': new})
            self.assertEqual(changed.json()['role'], 'admin')
            password = new
            self.assertEqual(client.get('/api/manuals').status_code, 200)
            pg.execute("""DELETE FROM wisync.account_roles WHERE role_code='admin' AND account_id IN
                          (SELECT id FROM wisync.user_accounts WHERE login_id='login-00777')""")
            refresh()
            self.assertEqual(client.get('/api/session').json()['role'], 'educator')
            self.assertEqual(client.get('/api/manuals').status_code, 403)
            pg.execute("UPDATE wisync.user_accounts SET status='disabled' WHERE login_id='login-00777'")
            refresh()
            self.assertEqual(client.get('/api/session').status_code, 401)
            pg.execute("UPDATE wisync.user_accounts SET status='active' WHERE login_id='login-00777'")
            refresh()
            self.assertEqual(client.get('/api/session').status_code, 401)
            self.assertEqual(login('00777').status_code, 200)
            pg.execute("UPDATE wisync.employees SET employment_status='terminated' WHERE employee_number='00777'")
            refresh()
            self.assertEqual(login('00777').status_code, 401)
            self.assertEqual(client.get('/api/session').status_code, 401)


    def test_migration_checksum_is_pinned(self):
        applied = self.db.execute('SELECT name FROM wisync.schema_migrations ORDER BY name').fetchall()
        self.assertEqual([row['name'] for row in applied],
                         ['001_employee_directory.sql', '002_directory_exchange.sql'])
        with self.db.transaction():
            self.db.execute("UPDATE wisync.schema_migrations SET sha256='0' WHERE name='001_employee_directory.sql'")
            with self.assertRaises(DirectoryError):
                migrate(self.db)
            raise psycopg.Rollback()
        self.db.commit()

    def test_import_lifecycle(self):
        self.write('0100,001,가상 사원 a,synthetic100\n')
        preview = self.preview()
        self.assertEqual(preview['insert'], 1)
        self.assertEqual(self.apply(preview)['status'], 'applied')
        first_id = self.db.execute("SELECT id FROM wisync.employees WHERE employee_number='0100'").fetchone()['id']
        self.db.commit()
        self.assertEqual(self.apply(self.preview())['unchanged'], 1)
        token = accounts.issue_account(self.db, '0100', 'Synthetic100')
        self.assertTrue(accounts.activate_account(self.db, token, 'Synthetic example password'))
        self.assertFalse(accounts.activate_account(self.db, token, 'Second example password'))
        session = accounts.start_session(self.db, ' SYNTHETIC100 ', 'Synthetic example password')
        self.assertTrue(session)
        self.assertEqual(accounts.lookup_session(self.db, session)['roles'], ['learner'])
        self.db.commit()
        self.assertTrue(accounts.grant_role(self.db, 'synthetic100', 'educator'))
        self.write('0100,002,가상 사원 a,synthetic100\n')
        self.assertEqual(self.apply(self.preview())['update'], 1)
        employee = self.db.execute('''
            SELECT e.id, d.code FROM wisync.employees e JOIN wisync.departments d ON d.id=e.department_id
            WHERE e.employee_number='0100'
        ''').fetchone()
        self.assertEqual(employee, {'id': first_id, 'code': '002'})
        self.assertEqual(accounts.lookup_session(self.db, session)['roles'], ['educator', 'learner'])
        self.db.commit()
        # 손상된 해시가 저장되어 있어도 로그인은 예외 없이 거절됩니다.
        self.db.execute("UPDATE wisync.user_accounts SET password_hash='$argon2id$broken' WHERE login_id='synthetic100'")
        self.assertIsNone(accounts.start_session(self.db, 'synthetic100', 'Synthetic example password'))
        self.db.commit()
        accounts.disable_account(self.db, 'synthetic100')
        self.assertIsNone(accounts.lookup_session(self.db, session))
        self.assertIsNone(accounts.start_session(self.db, 'synthetic100', 'Synthetic example password'))
        self.db.commit()

    def test_rejection_and_stale_preview(self):
        self.write('0200,001,합성 사원,synthetic200\n0201,009,합성 사원,SYNTHETIC200\n')
        preview = self.preview()
        self.assertEqual({item['line'] for item in preview['errors']}, {2, 3})
        self.assertEqual(self.apply(preview)['status'], 'rejected')
        self.assertEqual(self.db.execute(
            "SELECT count(*) AS n FROM wisync.employees WHERE employee_number LIKE '02%'").fetchone()['n'], 0)
        self.db.commit()
        self.write('200,001,합성 사원,\n')
        self.assertIn('앞자리 0', self.preview()['errors'][0]['reason'])
        self.write('0200,001,합성 사원,\n')
        preview = self.preview()
        self.write('0200,002,합성 사원,\n')
        with self.assertRaises(DirectoryError):
            self.apply(preview)
        self.path.write_text('employee_number,department_code,name,password\n', encoding='utf-8')
        with self.assertRaises(DirectoryError):
            self.preview()

    def test_termination_and_unique_login(self):
        self.write('0300,001,합성 사원,synthetic300\n0301,001,합성 사원,synthetic301\n')
        self.apply(self.preview())
        token = accounts.issue_account(self.db, '0300', 'synthetic300')
        with self.assertRaises(DirectoryError):
            accounts.issue_account(self.db, '0301', 'SYNTHETIC300')
        new_token = accounts.issue_account(self.db, '0300', 'synthetic300', reissue=True)
        self.assertFalse(accounts.activate_account(self.db, token, 'Synthetic example password'))
        self.assertTrue(accounts.activate_account(self.db, new_token, 'Synthetic example password'))
        session = accounts.start_session(self.db, 'synthetic300', 'Synthetic example password')
        accounts.terminate_employee(self.db, '0300')
        self.assertIsNone(accounts.lookup_session(self.db, session))
        self.assertIsNone(accounts.start_session(self.db, 'synthetic300', 'Synthetic example password'))
        self.assertEqual(self.db.execute(
            "SELECT employment_status FROM wisync.employees WHERE employee_number='0300'"
        ).fetchone()['employment_status'], 'terminated')
        self.db.commit()

    def test_admin_cli_lifecycle(self):
        self.write('0400,001,합성 관리자,\n')
        self.assertEqual(self.apply(self.preview())['status'], 'applied')
        self.db.commit()
        command = [sys.executable, '-m', 'database.db.directory.cli', 'issue-admin', '0400', 'wisync-admin']
        env = {**os.environ, 'DATABASE_URL': conninfo(self.name), 'PYTHONIOENCODING': 'utf-8'}
        result = subprocess.run(command, env=env, cwd=ROOT, capture_output=True, encoding='utf-8')
        self.assertEqual(result.returncode, 0, result.stderr)
        token = result.stdout.strip().rsplit(' ', 1)[-1]
        duplicate = subprocess.run(command, env=env, cwd=ROOT, capture_output=True, encoding='utf-8')
        self.assertEqual(duplicate.returncode, 2)
        self.assertIn('이미 등록', duplicate.stderr)
        self.assertEqual(duplicate.stdout, '')
        password = secrets.token_urlsafe(24)
        self.assertIsNone(accounts.start_session(self.db, 'wisync-admin', password))
        self.assertTrue(accounts.activate_account(self.db, token, password))
        self.assertFalse(accounts.activate_account(self.db, token, password))
        self.assertIsNone(accounts.start_session(self.db, 'wisync-admin', 'incorrect password'))
        session = accounts.start_session(self.db, 'wisync-admin', password)
        self.assertIsNotNone(session)
        self.assertEqual(accounts.lookup_session(self.db, session)['roles'], ['admin', 'learner'])
        self.db.commit()
        accounts.disable_account(self.db, 'wisync-admin')
        self.assertIsNone(accounts.lookup_session(self.db, session))
        self.assertIsNone(accounts.start_session(self.db, 'wisync-admin', password))
        self.db.commit()


@unittest.skipUnless(ADMIN_URL, 'WISYNC_TEST_POSTGRES_URL(격리 시험 클러스터)이 필요합니다.')
class ExchangeIntegration(Cluster):
    """A사·B사를 각각 독립 DB(설치)로 두고 CSV·JSON 반입, 재반입 차단, 기업 간 격리를 확인합니다."""

    def install(self, company, inbox):
        name = self.database('exchange_' + company.lower())
        role = 'op_' + name
        self.control.execute(f'CREATE ROLE {role} NOLOGIN IN ROLE {OPERATOR}')
        self.addCleanup(self.control.execute, f'DROP ROLE IF EXISTS {role}')
        self.control.execute(f'REVOKE CONNECT ON DATABASE {name} FROM PUBLIC')
        self.control.execute(f'GRANT CONNECT ON DATABASE {name} TO {role}')
        self.addCleanup(self.control.execute, f'REVOKE ALL ON DATABASE {name} FROM {role}')
        db = connect(name, autocommit=True)
        self.addCleanup(db.close)
        migrate(db)
        for grants in ('directory.sql', 'exchange.sql'):
            db.execute((GRANTS / grants).read_text(encoding='utf-8'))
        folder = inbox / company
        shutil.copytree(FIXTURES / company, folder)
        db.execute('''INSERT INTO wisync.exchange_installation
                      (company, source_system, profile, inbox, employee_width, department_width)
                      VALUES (%s, 'HR', %s, %s, 4, 3)''', (company, company, str(folder)))
        db.execute("INSERT INTO wisync.departments(code, name) VALUES ('001', '시험')")
        db.execute(f'SET ROLE {role}')
        return name, role, db, folder

    def test_two_installations(self):
        inbox = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        installs = {}
        for company in ('A', 'B'):
            name, role, db, folder = installs[company] = self.install(company, inbox)
            # 운영자 역할은 설치 설정(기업·수신 폴더)을 바꿀 수 없습니다.
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                db.execute("UPDATE wisync.exchange_installation SET company='X'")
            argv = ['exchange', 'employees.json', '--batch', 'cli', '--version', '1']
            with patch.dict(os.environ, DATABASE_URL=conninfo(name)), redirect_stdout(StringIO()) as out:
                self.assertEqual(run(argv), 0)
            self.assertEqual(json.loads(out.getvalue())['insert'], 1)
            with self.assertRaises(DirectoryError):
                ex.exchange(db, 'employees.json', 'test', version='2')
            wrong = 'B' if company == 'A' else 'A'
            shutil.copyfile(FIXTURES / wrong / 'employees.csv', folder / 'wrong.csv')
            with self.assertRaises(DirectoryError):
                ex.exchange(db, 'wrong.csv', 'test', version='1')
            self.assertEqual(db.execute('SELECT count(*) n FROM wisync.employees').fetchone()['n'], 0)
            # CLI는 승인 값 없이 미리보기만 합니다. 먼저 반입한 형식은 추가, 다른 형식의 같은 내용은 변경 없음입니다.
            order = ('csv', 'json') if company == 'A' else ('json', 'csv')
            for ext in order:
                args = (db, f'employees.{ext}', f'batch-{ext}')
                plan = ex.exchange(*args, version='1')
                self.assertEqual(plan['insert' if ext == order[0] else 'unchanged'], 1)
                approved = {'version': '1', 'approval': plan['approval']}
                self.assertEqual(ex.exchange(*args, **approved)['status'], 'applied')
                self.assertEqual(ex.exchange(*args, **approved)['status'], 'duplicate')
                self.assertEqual(ex.exchange(*args[:2], 'alias', version='1')['status'], 'duplicate')
            self.assertEqual(db.execute('SELECT count(*) n FROM wisync.exchange_receipt').fetchone()['n'], 2)
            self.assertEqual(db.execute('SELECT count(*) n FROM wisync.exchange_identity').fetchone()['n'], 1)
            with self.assertRaises(DirectoryError):
                ex.exchange(db, '../B/employees.csv', 'test', version='1')

        # 한 기업 운영자는 다른 기업 DB에 접속할 수 없습니다.
        for company, other in (('A', 'B'), ('B', 'A')):
            self.assertFalse(self.control.execute(
                "SELECT has_database_privilege(%s, %s, 'CONNECT') ok",
                (installs[company][1], installs[other][0])).fetchone()['ok'])
        a, b = installs['A'][2], installs['B'][2]
        query = 'SELECT employee_number, name FROM wisync.employees ORDER BY employee_number'
        self.assertEqual(a.execute(query).fetchall(), [{'employee_number': '0007', 'name': '가상, "가"'}])
        before = b.execute(query).fetchall()
        self.assertEqual(before, [{'employee_number': '0007', 'name': '가상 나'}])
        self.check_change_review(a, installs['A'][3], query)
        self.assertEqual(b.execute(query).fetchall(), before)

    def check_change_review(self, a, folder, query):
        file = folder / 'change.csv'

        def submit(rows, approval=None, batch='new'):
            file.write_text('EMP_NO,DEPT_CD,EMP_NM,LOGIN_ID\n' + rows, encoding='utf-8')
            return ex.exchange(a, file.name, batch, version='1', approval=approval)

        a.execute('RESET ROLE')
        accounts.issue_account(a, '0007', 'existing')
        for bad in ('7,001,x,', '0008,999,x,', '0008,001,,', '0007,001,x,other',
                    '0008,001,x,existing', '0008,001,x,\n0008,001,y,'):
            result = submit(bad)
            self.assertTrue(result['errors'], bad)
            self.assertNotIn('approval', result)
        rows = '0007,001,변경,\n0008,001,신규,'
        with self.assertRaises(DirectoryError):
            submit(rows, batch='batch-csv')  # 이미 다른 내용으로 쓴 배치 ID
        plan = submit(rows)
        self.assertEqual((plan['update'], plan['insert']), (1, 1))
        with self.assertRaises(DirectoryError):
            submit(rows + '\n0009,001,z,', plan['approval'])  # 검수 후 파일이 바뀜
        a.execute("UPDATE wisync.employees SET name='수정'")
        with self.assertRaises(DirectoryError):
            submit(rows, plan['approval'])  # 검수 후 DB가 바뀜
        token = submit(rows)['approval']
        apply = ex.apply_plan

        def interrupt(*args):
            apply(*args)
            raise RuntimeError('interrupt')

        # 반영 도중 실패하면 트랜잭션 전체가 취소됩니다.
        with patch.object(ex, 'apply_plan', interrupt), self.assertRaises(RuntimeError):
            submit(rows, token)
        self.assertEqual(a.execute(query).fetchall(), [{'employee_number': '0007', 'name': '수정'}])
        self.assertEqual(a.execute('SELECT count(*) n FROM wisync.employee_import_batches').fetchone()['n'], 2)
        self.assertEqual(submit(rows, token)['status'], 'applied')
        self.assertEqual(len(a.execute(query).fetchall()), 2)
        partial = '0008,001,신규,'
        one = submit(partial, batch='partial')
        self.assertEqual(one['unchanged'], 1)
        submit(partial, one['approval'], batch='partial')
        self.assertEqual(len(a.execute(query).fetchall()), 2)
        # 대응표 없는 기존 사원은 같은 사번이어도 자동 연결하지 않습니다.
        a.execute("INSERT INTO wisync.employees(employee_number, name, department_id) "
                  "SELECT '0010', '기존', id FROM wisync.departments")
        unmapped = submit('0010,001,기존,', batch='unmapped')
        self.assertTrue(unmapped['errors'])
        self.assertEqual(unmapped['unchanged'], 0)
        a.execute("UPDATE wisync.employees SET employment_status='terminated' WHERE employee_number='0007'")
        self.assertTrue(submit('0007,001,재입사,', batch='return')['errors'])


if __name__ == '__main__':
    unittest.main()
