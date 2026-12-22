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
    with closing(sqlite3.connect(uri, uri=True)) as db:
        for key, status, raw in db.execute('SELECT id,status,body FROM courses'):
            body = json.loads(raw)
            asset = body.get('video_asset', key)
            if status == 'generating':
                active.add(key)
            if 'scene_file' in body or 'scenes' in body:
                active.add(asset)
                try:
                    scenes.checked(scenes.folder(root, asset) / 'lesson.mp4')
                    if 'scene_file' in body:
                        data = scenes.load(root, asset, body['scene_file'])
                        if data != body.get('scenes', data):
                            raise ValueError('mismatch')
                except (ValueError, OSError, RuntimeError):
                    yield 'invalid', key
    for folder in root.iterdir():
        if folder.name in active:
            continue
        try:
            target = scenes.folder(root, folder.name)
        except (ValueError, OSError, RuntimeError):
            yield 'inspect', folder.name
            continue
        if (target / 'scenes.json').exists() or (target / 'lesson.mp4').exists():
            yield 'unreferenced', folder.name


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    for issue in check(parser.parse_args().directory.resolve()):
        print(*issue)
