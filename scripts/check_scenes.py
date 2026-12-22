"""Read-only offline report. Never remove or repair media automatically."""
import argparse
import json
import sqlite3
from contextlib import closing
from pathlib import Path

from Back_end.app.training import scenes


def check(directory):
    root = directory / 'media'
    uri = (directory / 'training.sqlite').as_uri() + '?mode=ro'
    active = set()
    try:
        scenes.folder(root, '0' * 32)
        folders = list(root.iterdir())
    except (OSError, ValueError, RuntimeError):
        yield 'inspect', 'media'
        return
    try:
        with closing(sqlite3.connect(uri, uri=True)) as db:
            active.update(row[0] for row in db.execute('SELECT id FROM manuals'))
            for key, status, raw, manual, revision in db.execute(
                    'SELECT id,status,body,manual,revision FROM courses'):
                if status == 'generating':
                    active.add(key)
                try:
                    body = json.loads(raw)
                    if not isinstance(body, dict):
                        raise ValueError('invalid body')
                    if not {'scenes', 'scene_file', 'video_asset'}.intersection(body):
                        continue
                    asset = body.get('video_asset', key)
                    folder = scenes.folder(root, asset)
                    if not db.execute('SELECT 1 FROM courses WHERE id=? AND manual=? AND revision=?',
                                      (asset, manual, revision)).fetchone():
                        raise ValueError('asset mismatch')
                    active.add(asset)
                    scenes.checked(folder / 'lesson.mp4')
                    if 'scene_file' in body:
                        data = scenes.load(root, asset, body['scene_file'])
                        if data != body.get('scenes', data):
                            raise ValueError('mismatch')
                    elif not isinstance(body.get('scenes'), list):
                        raise ValueError('missing scenes')
                except (ValueError, OSError, RuntimeError, TypeError):
                    yield 'invalid', key
    except sqlite3.Error:
        yield 'inspect', 'training.sqlite'
        return
    for folder in folders:
        if folder.name in active:
            continue
        try:
            target = scenes.folder(root, folder.name)
            if any(target.iterdir()):
                yield 'unreferenced', folder.name
        except (ValueError, OSError, RuntimeError):
            yield 'inspect', folder.name


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    for issue in check(parser.parse_args().directory.resolve()):
        print(*issue)
