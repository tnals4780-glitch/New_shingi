"""Resolve only explicitly chosen assets from the same local collection and step."""
import json
import os
from pathlib import Path

from Back_end.app.documents.extract import InputError
from ai.media import ROOT

LIBRARY = ROOT / 'data/private/media'
BIN = ROOT / 'ai/models/video/ffmpeg-9.1-essentials_build/bin'


def settings():
    bundled = BIN / 'ffmpeg.exe'
    font = (Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts/malgun.ttf'
            if os.name == 'nt' else Path('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'))
    return (os.getenv('WISYNC_FFMPEG') or (str(bundled) if bundled.is_file() else 'ffmpeg'),
            os.getenv('WISYNC_PIPER'), os.getenv('WISYNC_VOICE_MODEL'),
            os.getenv('WISYNC_FONT') or str(font), os.getenv('WISYNC_VIDEO_THEME', 'default'))


def resolve_media(root, collection, scene, selection):
    result = {}
    for kind, suffix in [('image', '.png'), ('voice', '.wav')]:
        key = getattr(selection, kind)
        if not key:
            continue
        folder = root / key
        path = folder / ('asset' + suffix)
        info = folder / 'info.json'
        if (not path.is_file() or not path.resolve().is_relative_to(root.resolve())
                or not info.is_file() or not info.resolve().is_relative_to(root.resolve())):
            raise InputError('선택한 미디어 파일을 찾을 수 없습니다.')
        item = json.loads(info.read_text(encoding='utf8'))
        if (item['id'], item['collection'], item['locator'], item['kind']) != (
                key, collection, scene['locator'], kind):
            raise InputError('프로젝트, 작업 위치 또는 미디어 종류가 다릅니다.')
        if kind == 'image' and scene.get('image'):
            raise InputError('승인된 현장 사진은 작업실 이미지로 교체할 수 없습니다.')
        result[kind] = path
        if kind == 'image':
            result['origin'] = item['origin']
    return result
