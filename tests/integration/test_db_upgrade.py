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
            self.assertEqual(upgraded.one('PRAGMA user_version')['user_version'], 6)
            self.assertEqual(upgraded.one("SELECT directory_account_id, enabled FROM users WHERE username='student'"),
                             {'directory_account_id': None, 'enabled': 1})
            self.assertEqual(upgraded.one('SELECT revision FROM approved_snapshots')['revision'], 2)
            self.assertEqual(upgraded.one('SELECT course,score FROM results'), {'course':'c','score':1})
