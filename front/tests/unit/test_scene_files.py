import sqlite3
from unittest.mock import patch

import pytest

from front.app.training import scenes
from front.scripts.check_scenes import check


def test_concurrent_writer_wins(tmp_path):
    key = 'a' * 32
    folder = tmp_path / key
    folder.mkdir()
    target = folder / 'scenes.json'
    checked = scenes.checked

    def competing_write(path):
        if path != target:
            target.write_bytes(b'["winner"]')
        return checked(path)

    with patch.object(scenes, 'checked', competing_write), pytest.raises(ValueError):
        scenes.save(tmp_path, key, ['loser'])
    assert target.read_bytes() == b'["winner"]'
    assert list(folder.iterdir()) == [target]


def test_linked_folder_denied(tmp_path):
    key = 'a' * 32
    link = tmp_path / key
    outside = tmp_path / 'outside'
    outside.mkdir()
    try:
        link.symlink_to(outside, target_is_directory=True)
    except OSError as exc:
        if getattr(exc, 'winerror', None) != 1314:
            raise
        import _winapi
        _winapi.CreateJunction(str(outside), str(link))
    with pytest.raises(ValueError):
        scenes.folder(tmp_path, key)
    with patch.object(type(link), 'is_symlink', return_value=True), pytest.raises(ValueError):
        scenes.folder(tmp_path, 'b' * 32)


def test_audit_bad_rows_and_interrupted_write(tmp_path):
    assert list(check(tmp_path)) == [('inspect', 'media')]
    root = tmp_path / 'media'
    root.mkdir()
    assert list(check(tmp_path)) == [('inspect', 'training.sqlite')]
    db = sqlite3.connect(tmp_path / 'training.sqlite')
    with db:
        db.execute('CREATE TABLE manuals(id)')
        db.execute('CREATE TABLE courses(id,status,body,manual,revision)')
        db.executemany("INSERT INTO courses VALUES (?, 'review', ?, 'm', 1)",
                       [('x', '{'), ('y', '{"video_asset":[],"scenes":[]}'), ('z', 'null')])
    db.close()
    folder = root / ('a' * 32)
    folder.mkdir()
    (folder / 'tmp123').touch()
    assert set(check(tmp_path)) == {('invalid', key) for key in 'xyz'} | {('unreferenced', folder.name)}


def test_non_array_and_boolean_size_rejected(tmp_path):
    asset = 'a' * 32
    folder = tmp_path / asset
    folder.mkdir()
    (folder / 'scenes.json').write_bytes(b'1')
    info = scenes.metadata(asset, b'1')
    with pytest.raises(ValueError):
        scenes.load(tmp_path, asset, info)
    with patch.object(scenes.json, 'loads', side_effect=AssertionError), pytest.raises(ValueError):
        scenes.load(tmp_path, asset, dict(info, size=True))
