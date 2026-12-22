"""발급 계정 동기화와 교육용 최초 암호 설정."""
import argparse
import getpass
import os
import re
import sqlite3
from contextlib import closing
from pathlib import Path

from Back_end.app.api.auth import password_digest
from .postgres import connect

ROSTER = """
SELECT a.id, e.employee_number, a.status='active' AND e.employment_status='employed' AS active,
       ARRAY(SELECT role_code FROM wisync.account_roles WHERE account_id=a.id) AS roles
FROM wisync.user_accounts a JOIN wisync.employees e ON e.id=a.employee_id
"""


def sync(db, pg):
    """호출자가 SQLite 쓰기 트랜잭션을 소유한다. PG 조회 실패 시 전체 취소."""
    linked = dict(db.execute('SELECT directory_account_id, username FROM users WHERE directory_account_id IS NOT NULL'))
    conflicts = 0
    for row in pg.execute(ROSTER):
        key, name = row['id'], row['employee_number']
        role = next((r for r in ('admin', 'educator', 'learner') if r in row['roles']), None)
        if key in linked and linked[key] != name:
            conflicts += 1
            continue
        if key not in linked:
            if (not re.fullmatch(r'[a-zA-Z0-9_.-]{2,40}', name) or name.lower() == 'admin'
                    or db.execute('SELECT 1 FROM users WHERE username=? COLLATE NOCASE', (name,)).fetchone()):
                conflicts += 1
                continue
            db.execute("""INSERT INTO users(username, digest, role, directory_account_id, enabled)
                          VALUES (?, '!', 'learner', ?, 0)""", (name, key))
        linked.pop(key, None)
        enabled = int(row['active'] and bool(role))
        db.execute("""UPDATE users SET role=?, session_version=session_version+(enabled > ?), enabled=?
                      WHERE directory_account_id=?""", (role or 'learner', enabled, enabled, key))
    db.executemany("""UPDATE users SET enabled=0, session_version=session_version+1
                      WHERE directory_account_id=? AND enabled=1""", [(key,) for key in linked])
    db.execute("""DELETE FROM password_resets WHERE username IN
                  (SELECT username FROM users WHERE directory_account_id IS NOT NULL AND enabled=0)""")
    return conflicts


def initialize(db, name, password, *, reset=False):
    if not (12 <= len(password) <= 180 and any(c.isalpha() for c in password)
            and any(c.isdigit() for c in password)):
        raise SystemExit('영문 또는 문자와 숫자를 포함해 12~180자로 입력하세요.')
    if not db.execute("""UPDATE users SET digest=?, must_change=1, session_version=session_version+1
                         WHERE username=? AND directory_account_id IS NOT NULL
                         AND enabled=1 AND (digest='!' OR ?)""", (password_digest(password), name, reset)).rowcount:
        raise SystemExit('활성 사원과 최초 설정 여부를 확인하세요.')
    db.execute('DELETE FROM password_resets WHERE username=?', (name,))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['sync', 'init-password', 'reset-password'])
    args = parser.parse_args()
    path = Path(os.getenv('WISYNC_DATA_DIR', 'data/private/wisync')) / 'training.sqlite'
    if args.action != 'sync':
        name = input('사번: ').strip()
        password = getpass.getpass('새 교육 암호: ')
        if password != getpass.getpass('확인: '):
            raise SystemExit('암호가 일치하지 않습니다.')
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=rw', uri=True, timeout=10)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        if args.action != 'sync':
            initialize(db, name, password, reset=args.action == 'reset-password')
        else:
            with connect() as pg:
                conflicts = sync(db, pg)
    if args.action == 'sync' and conflicts:
        raise SystemExit(f'동기화 완료. 충돌 또는 지원하지 않는 사번 {conflicts}건 제외.')


if __name__ == '__main__':
    main()
