import json
import logging
import re
import sqlite3
import time
from contextlib import contextmanager

from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[1] / 'migrations' / 'sqlite'


LATEST_VERSION = 9


def migration_files():
    files = sorted(MIGRATIONS.glob('*.sql'))
    numbers = []
    for path in files:
        match = re.fullmatch(r'([0-9]{3})_.+\.sql', path.name)
        if not match or not path.is_file():
            raise RuntimeError(f'잘못된 SQLite 이관 파일: {path.name}')
        numbers.append(int(match[1]))
    if numbers != list(range(1, LATEST_VERSION + 1)):
        raise RuntimeError(f'SQLite 이관 번호 누락 또는 중복: {numbers}')
    return files


def apply_sql(db, sql):
    # executescript의 암묵적 COMMIT을 피하고 트리거 본문도 한 문장으로 실행한다.
    statement = ''
    for char in sql:
        statement += char
        if char == ';' and sqlite3.complete_statement(statement):
            db.execute(statement)
            statement = ''
    if statement.strip():
        db.execute(statement)


def dump(value):
    return json.dumps(value, ensure_ascii=False)


def invalidate_resets(db, username):
    db.execute('UPDATE password_resets SET used=? WHERE username=? AND used IS NULL',
               (time.time(), username))


def normalize_email(value):
    return value.strip().lower()


def register_email(db):
    db.create_function('wisync_email', 1, normalize_email, deterministic=True)


def email_owners(db, email):
    return db.execute('''SELECT username, email, enabled, digest FROM users
                         WHERE wisync_email(email) <> '' AND wisync_email(email)=? LIMIT 2''',
                      (normalize_email(email),)).fetchall()


def apply_indexes(db, path):
    parts = path.read_text(encoding='utf-8').split('-- optional: users_unique_email')
    if len(parts) != 2 or not all(part.strip() for part in parts):
        raise RuntimeError('009_email.sql의 선택 인덱스 구분 주석과 SQL을 확인하세요.')
    regular, unique = parts
    # 기존 009 파일은 보존하고 선택 인덱스의 키와 조건만 같은 함수로 바꾼다.
    legacy = "ON users(lower(trim(email))) WHERE trim(email) <> ''"
    if unique.count(legacy) != 1:
        raise RuntimeError('009_email.sql의 이메일 인덱스 정의를 확인하세요.')
    unique = unique.replace(legacy, "ON users(wisync_email(email)) WHERE wisync_email(email) <> ''")
    # 초기 v9에서 누락된 조회 인덱스도 복구한다.
    apply_sql(db, regular)
    indexes = dict(db.execute('''SELECT name, sql FROM sqlite_master
        WHERE type='index' AND name IN ('users_unique_email','users_unique_email_unicode')'''))
    if any('wisync_email(' in sql for sql in indexes.values()):
        return
    if 'users_unique_email' in indexes:
        # 이전 v9의 lower(trim()) 인덱스를 보존한다.
        unique = unique.replace('users_unique_email', 'users_unique_email_unicode')
    duplicates = db.execute('''SELECT count(*) FROM (
        SELECT wisync_email(email) FROM users WHERE wisync_email(email) <> ''
        GROUP BY wisync_email(email) HAVING count(*) > 1)''').fetchone()[0]
    if duplicates:
        logging.warning('중복 이메일 %d개로 고유 인덱스 생성을 보류합니다. 중복 해소 후 재기동하세요.', duplicates)
        db.execute('''UPDATE password_resets SET used=? WHERE used IS NULL AND username IN (
            SELECT username FROM users WHERE wisync_email(email) IN (
                SELECT wisync_email(email) FROM users WHERE wisync_email(email) <> ''
                GROUP BY wisync_email(email) HAVING count(*) > 1))''', (time.time(),))
    else:
        db.execute(unique)


class Repository:
    def __init__(self, path):
        self.path = path
        files = migration_files()
        with self.connect(write=True) as db:
            version = db.execute('PRAGMA user_version').fetchone()[0]
            if not 0 <= version <= LATEST_VERSION:
                raise RuntimeError(f'지원하지 않는 SQLite 버전: {version}')
            version = self._bridge_directory_numbering(db, version)
            for number, migration in enumerate(files, 1):
                if number == 9:
                    apply_indexes(db, migration)
                elif number > version:
                    apply_sql(db, migration.read_text(encoding='utf-8'))
            if version != LATEST_VERSION:
                db.execute(f'PRAGMA user_version = {LATEST_VERSION}')

    def recover_interrupted_jobs(self):
        """단일 교육 서버의 시작 단계에서만 호출한다."""
        with self.connect(write=True) as db:
            db.execute("UPDATE courses SET status='failed', error='서버가 재시작됐습니다. 다시 생성해 주세요.' WHERE status='generating'")
            db.execute('''UPDATE manuals SET status='unreadable', error='변환하던 중 서버가 재시작됐습니다. 다시 올려 주세요.'
                          WHERE status='converting' ''')

    @staticmethod
    def _bridge_directory_numbering(db, version):
        """사원 디렉터리 변경이 006·007이던 브랜치 DB를 지금 번호(006 검수 기록, 007·008 디렉터리)로 맞춘다.

        그 DB는 users.directory_account_id가 있지만 manuals.owner(006_review_log)가 없다.
        빠진 006을 적용하고 번호를 하나 올린다(6→7, 7→8). 나머지는 평소처럼 이어서 적용한다.
        """
        if version not in (6, 7):
            return version
        users = {row[1] for row in db.execute('PRAGMA table_info(users)')}
        manuals = {row[1] for row in db.execute('PRAGMA table_info(manuals)')}
        if 'directory_account_id' not in users or 'owner' in manuals:
            return version
        apply_sql(db, (MIGRATIONS / '006_review_log.sql').read_text(encoding='utf-8'))
        return version + 1

    @contextmanager
    def connect(self, write=False):
        db = sqlite3.connect(self.path, timeout=10)
        register_email(db)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys = ON')
        try:
            if write:
                db.execute('BEGIN IMMEDIATE')
            with db:
                yield db
        finally:
            db.close()

    @staticmethod
    def decode(row, keys=()):
        if not row:
            return None
        value = dict(row)
        for key in keys:
            value[key] = json.loads(value[key])
        return value

    def one(self, sql, args=(), keys=()):
        with self.connect() as db:
            return self.decode(db.execute(sql, args).fetchone(), keys)

    def many(self, sql, args=(), keys=()):
        with self.connect() as db:
            return [self.decode(row, keys) for row in db.execute(sql, args)]

    def manual(self, key):
        return self.one('SELECT * FROM manuals WHERE id=?', (key,), ('sections', 'outline', 'assets'))

    def search_manuals(self, query, owner=None):
        # owner를 주면 그 관리자가 올린 지침서(와 올린 사람 기록이 없는 예전 자료)만 찾는다.
        # Label-only catalog for educators. Source files and extracted values stay private.
        documents = self.many('''
            SELECT m.id, m.process, m.version, m.outline, c.id AS course
            FROM manuals m LEFT JOIN courses c ON c.manual=m.id AND c.status='published'
            WHERE m.status='approved' AND (? IS NULL OR m.owner IN (?, '')) AND NOT EXISTS (
                SELECT 1 FROM manuals next WHERE next.family=m.family
                    AND next.created>m.created AND next.status='approved'
            ) ORDER BY m.created DESC
        ''', (owner, owner), keys=('outline',))
        rows = []
        for document in documents:
            titles = [step['title'] for step in document.pop('outline')]
            if not query or any(query in value.casefold() for value in [document['process'], *titles]):
                rows.append({**document, 'titles': titles})
        return rows

    def course(self, key):
        return self.one('''SELECT c.*, m.process, m.version, m.family, m.reviewed, m.mode, m.owner
                           FROM courses c JOIN manuals m ON m.id=c.manual WHERE c.id=?''', (key,), ('body',))

    def execute(self, sql, args=()):
        with self.connect(write=True) as db:
            return db.execute(sql, args).rowcount
