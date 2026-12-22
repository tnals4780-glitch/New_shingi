"""Scene sidecars are immutable and shared by courses using the same video."""
import hashlib
import json
import os
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from Back_end.app.documents.extract import InputError


def folder(root, asset):
    if not isinstance(asset, str) or not re.fullmatch('[0-9a-f]{32}', asset):
        raise InputError('영상 식별자가 올바르지 않습니다.')
    target = root / asset
    for path in (root, target):
        if path.is_symlink() or getattr(path, 'is_junction', lambda: False)() or path.resolve() != path.absolute():
            raise InputError('영상 폴더 링크는 허용하지 않습니다.')
    return target


def checked(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_nlink != 1:
        raise InputError('영상 파일을 확인할 수 없습니다.')
    return path


def metadata(asset, data):
    return dict(path=f'{asset}/scenes.json', size=len(data), sha256=hashlib.sha256(data).hexdigest())


def save(root, asset, scenes):
    target = folder(root, asset) / 'scenes.json'
    data = json.dumps(scenes, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()
    info = metadata(asset, data)
    if not target.exists() and not target.is_symlink():
        with NamedTemporaryFile(dir=target.parent, delete=False) as stream:
            temp = Path(stream.name)
            try:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            except BaseException:
                stream.close()
                temp.unlink(missing_ok=True)
                raise
        try:
            if metadata(asset, checked(temp).read_bytes()) != info:
                raise InputError('장면 기록 검증 실패')
            temp.replace(target)
        finally:
            temp.unlink(missing_ok=True)
    if load(root, asset, info) != scenes:
        raise InputError('장면 복원 검증 실패')
    return info


def load(root, asset, info):
    data = checked(folder(root, asset) / 'scenes.json').read_bytes()
    if info != metadata(asset, data):
        raise InputError('장면 파일 검증 실패')
    return json.loads(data)
