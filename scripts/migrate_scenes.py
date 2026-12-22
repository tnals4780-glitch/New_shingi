"""Offline, resumable scene export. Retain all inline originals."""
import argparse
import json
import logging
import sqlite3
from pathlib import Path

from Back_end.app.training import scenes
from database.db.training import COURSE_COLUMNS, Repository, dump


def migrate(repo, root):
    failures = []
    for row in repo.many("SELECT course_id AS id FROM courses WHERE status!='generating' ORDER BY course_id"):
        key = row['id']
        try:
            with repo.connect(write=True) as db:
                course = db.execute(f"SELECT {COURSE_COLUMNS.format('courses')} FROM courses WHERE course_id=?",
                                    (key,)).fetchone()
                if not course or course['status'] == 'generating':
                    continue
                body = json.loads(course['body'])
                if not isinstance(body, dict):
                    raise ValueError('invalid body')
                if 'scenes' not in body:
                    continue
                asset = body.get('video_asset', key)
                scenes.checked(scenes.folder(root, asset) / 'lesson.mp4')
                owner = db.execute('SELECT body FROM courses WHERE course_id=? AND manual_id=? AND revision=?',
                                   (asset, course['manual'], course['revision'])).fetchone()
                if not owner:
                    raise ValueError('asset mismatch')
                if asset != key:
                    original = json.loads(owner['body'])
                    if not isinstance(original, dict) or original.get('video_asset', asset) != asset:
                        raise ValueError('invalid owner')
                    expected = (scenes.load(root, asset, original['scene_file'])
                                if 'scene_file' in original else original.get('scenes'))
                    if expected != body['scenes']:
                        raise ValueError('shared scene mismatch')
                if 'scene_file' in body:
                    if scenes.load(root, asset, body['scene_file']) != body['scenes']:
                        raise ValueError('scene mismatch')
                    continue
                body['scene_file'] = scenes.save(root, asset, body['scenes'])
                db.execute('UPDATE courses SET body=? WHERE course_id=?', (dump(body), key))
        except (sqlite3.Error, OSError, ValueError, RuntimeError, TypeError) as exc:
            logging.warning("Scene migration failed for %s (%s)", key, type(exc).__name__)
            failures.append(key)
    return failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    directory = parser.parse_args().directory.resolve()
    path = directory / 'training.sqlite'
    if not path.is_file():
        parser.error('training.sqlite missing')
    failed = migrate(Repository(path), directory / 'media')
    print('Failed courses:', failed)
    raise SystemExit(bool(failed))
