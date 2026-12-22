"""사원 계정 로그인 검증과 CLI 입력 처리 (PostgreSQL 없이 가짜 연결로 실행)."""
import unittest
from contextlib import nullcontext
from unittest.mock import patch

from database.db.directory import accounts, cli
from database.db.directory.postgres import DirectoryError


class FakeResult:
    def __init__(self, row=None, rowcount=1):
        self.row, self.rowcount = row, rowcount

    def fetchone(self):
        return self.row


class FakeDB:
    """start_session이 보내는 조회 순서대로 계정 행을 돌려줍니다."""

    def __init__(self, account=None):
        self.account, self.sql = account, []

    def transaction(self):
        return nullcontext()

    def execute(self, sql, args=()):
        self.sql.append((sql, args))
        if 'SELECT a.account_id, a.password_hash' in sql:
            return FakeResult(self.account)
        return FakeResult(rowcount=1)


class StartSession(unittest.TestCase):
    def test_unknown_or_invalid_login_still_verifies_a_hash(self):
        # 없는 계정·형식이 틀린 아이디에도 같은 비용의 Argon2 검증을 수행합니다.
        for login in ('nobody', '한글아이디'):
            with self.subTest(login=login), patch.object(accounts, 'password_matches',
                                                         wraps=accounts.password_matches) as verify:
                self.assertIsNone(accounts.start_session(FakeDB(), login, 'any password value'))
                verify.assert_called_once()
                self.assertEqual(verify.call_args.args[0], accounts.DUMMY_HASH)

    def test_corrupted_hash_does_not_raise(self):
        for broken in ('$argon2id$broken', '$argon2id$v=19$m=65536,t=3,p=4$AAAA$BBBB', ''):
            with self.subTest(hash=broken):
                db = FakeDB({'account_id': 1, 'password_hash': broken})
                self.assertIsNone(accounts.start_session(db, 'synthetic100', 'Synthetic example password'))
                self.assertFalse(any('INSERT INTO wisync.account_sessions' in sql for sql, _ in db.sql))

    def test_valid_password_creates_session(self):
        password = 'Synthetic example password'
        db = FakeDB({'account_id': 1, 'password_hash': accounts.HASHER.hash(password)})
        self.assertTrue(accounts.start_session(db, ' SYNTHETIC100 ', password))
        self.assertIsNone(accounts.start_session(db, 'synthetic100', 'wrong password value'))
        self.assertIsNone(accounts.start_session(db, 'synthetic100', 'x' * 129))


class CommandInput(unittest.TestCase):
    def test_department_rejects_control_characters(self):
        for code, name in (('001', '부서\n이름'), ('0\t1', '부서'), (' ', '부서')):
            with self.subTest(code=code, name=name), self.assertRaises(DirectoryError):
                cli.department(FakeDB(), code, name)
        db = FakeDB()
        cli.department(db, ' 001 ', ' 합성 부서 ')
        self.assertEqual(db.sql[-1][1], ('001', '합성 부서'))

    def test_activate_reports_closed_input(self):
        with patch('getpass.getpass', side_effect=EOFError), self.assertRaises(DirectoryError):
            cli.activate(FakeDB())


if __name__ == '__main__':
    unittest.main()
