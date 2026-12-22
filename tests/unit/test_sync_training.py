"""PostgreSQL 서버나 드라이버 없이 검증하는 교육 계정 동기화."""
import secrets
import sqlite3
import time
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from Back_end.app.api.training import reset_digest
from Back_end.app.main import create_app
from database.db.directory.sync_training import initialize, sync


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setenv('WISYNC_DATA_DIR', str(tmp_path))
    monkeypatch.setenv('WISYNC_ADMIN_PASSWORD', secrets.token_hex(24))
    monkeypatch.setenv('WISYNC_SECURE_COOKIE', '')
    monkeypatch.setenv('WISYNC_ENABLE_VOICE', '0')
    with TestClient(create_app()) as client:
        yield client, client.app.state.training.repo


def employee(key=1, name='E01', active=True, role='learner'):
    return dict(account_id=key, employee_number=name, active=active, roles=[role])


def refresh(repo, *rows):
    class PG:
        def execute(self, sql):
            for row in rows:
                assert not db.in_transaction
                if isinstance(row, Exception):
                    raise row
                yield row

    with repo.connect() as db:
        return sync(db, PG())


def test_conflict_and_rollback(app):
    _, repo = app
    repo.execute("INSERT INTO users(username, role, digest) VALUES ('abc','learner','!')")
    assert refresh(repo, employee(2, 'ABC'), employee()) == 1
    assert repo.one("SELECT directory_account_id FROM users WHERE username='abc'")['directory_account_id'] is None
    assert repo.one("SELECT enabled FROM users WHERE username='E01'")['enabled']
    with pytest.raises(ConnectionError):
        refresh(repo, employee(active=False), ConnectionError())
    with pytest.raises(OverflowError):
        refresh(repo, employee(active=False), employee(2**70, 'E02'))
    assert repo.one("SELECT enabled FROM users WHERE username='E01'")['enabled']


def test_first_login_leave_and_recovery(app):
    client, repo = app
    refresh(repo, employee())
    old, new = secrets.token_hex(18) + 'a1', secrets.token_hex(18) + 'b2'
    with repo.connect(write=True) as db:
        initialize(db, 'E01', old)
    login = dict(username='E01', password=old)
    assert client.post('/api/login', json=login).status_code == 409
    assert client.get('/api/session').status_code == 401
    assert client.post('/api/login', json=dict(login, new_password=old)).status_code == 422
    repo.execute("INSERT INTO password_resets VALUES('first','E01',1e12,NULL)")
    assert client.post('/api/login', json=dict(login, new_password=new)).status_code == 200
    assert repo.one("SELECT used FROM password_resets WHERE token='first'")['used'] is not None
    assert client.post('/api/me/leave', json={'password': new}).status_code == 409
    with pytest.raises(sqlite3.IntegrityError):
        repo.execute("DELETE FROM users WHERE username='E01'")
    refresh(repo, employee())
    assert client.get('/api/session').status_code == 200
    with repo.connect(write=True) as db:
        db.execute("INSERT INTO password_resets VALUES('second','E01',1e12,NULL)")
        initialize(db, 'E01', old, reset=True)
        assert db.execute("SELECT used FROM password_resets WHERE token='second'").fetchone()[0] is not None
    assert client.get('/api/session').status_code == 401
    assert client.post('/api/login', json=login).status_code == 409


def test_disabled_reset(app):
    client, repo = app
    refresh(repo, employee(role='admin'))
    with repo.connect(write=True) as db:
        initialize(db, 'E01', secrets.token_hex(18) + 'a1')
        db.execute("UPDATE users SET email='e@example.com' WHERE username='E01'")
    refresh(repo, employee(active=False, role='admin'))
    assert repo.one("SELECT role FROM users WHERE username='E01'")['role'] == 'learner'
    with patch('Back_end.app.api.training.later') as send:
        assert client.post('/api/password/forgot', json={'email': 'e@example.com'}).status_code == 200
        send.assert_not_called()
    assert not repo.many('SELECT * FROM password_resets')
    token = secrets.token_urlsafe(32)
    repo.execute("INSERT INTO password_resets(token, username, expires) VALUES (?, 'E01', ?)",
                 (reset_digest(token), time.time() + 60))
    assert client.get('/api/password/reset', params={'token': token}).status_code == 410
    assert client.post('/api/password/reset', json={'token': token, 'new': secrets.token_hex(18)+'a1'}).status_code == 410


def test_number_preflight(app, caplog):
    _, repo = app
    assert refresh(repo, employee(1, '사번'), employee(2, 'AdMiN'), employee(3, 'A'*41), employee(4, 'good')) == 3
    assert '사번 3건' in caplog.text
    assert repo.many('SELECT username FROM users WHERE directory_account_id IS NOT NULL') == [{'username': 'good'}]
