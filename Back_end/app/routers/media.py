"""Local-only media library for the independent AI preview server."""
import json
import subprocess
import wave
from io import BytesIO
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageOps
from pydantic import BaseModel, Field

from ai import media
from Back_end.app.agents.video import encoding as codec
from Back_end.app.agents.video.render import render_video
from Back_end.app.agents.video.resources import resolve_media, settings
from Back_end.app.documents.extract import InputError
from Back_end.schemas.training import MediaChoice
from ai.llm.local import LocalModelError
from Back_end.app.inference import inference

router = APIRouter(prefix='/api/media', tags=['로컬 미디어'])
LIMIT = 16 * 1024**2


class CreateMedia(BaseModel, extra='forbid', str_strip_whitespace=True):
    collection: str = Field(min_length=1, max_length=80)
    locator: str = Field(min_length=1, max_length=120)
    kind: Literal['image', 'voice', 'effect', 'music']
    text: str = Field(default='', max_length=400)
    seed: int = Field(default=42, ge=0, le=2147483647)


def validate_wave(path):
    with wave.open(str(path)) as audio:
        frames = audio.getnframes()
        width = audio.getsampwidth() * audio.getnchannels()
        if (audio.getnchannels() not in (1, 2) or audio.getsampwidth() not in (1, 2, 3, 4)
                or not 8000 <= audio.getframerate() <= 96000
                or not 0 < frames <= 180 * audio.getframerate() or frames * width > LIMIT
                or len(audio.readframes(frames)) != frames * width):
            raise ValueError('audio')


def save(root, body, upload=None, client=None):
    root.mkdir(parents=True, exist_ok=True)
    key = uuid4().hex
    suffix = '.png' if body.kind == 'image' else '.wav'
    with TemporaryDirectory(dir=root) as temp:
        folder = Path(temp)
        path = folder / ('asset' + suffix)
        if upload is not None:
            if suffix == '.png':
                with Image.open(BytesIO(upload), formats=['PNG', 'JPEG', 'WEBP']) as image:
                    if image.width * image.height > 12000000 or getattr(image, 'n_frames', 1) != 1:
                        raise ValueError('image')
                    rgb = ImageOps.exif_transpose(image).convert('RGBA')
                    rgb.info.clear()
                    rgb.save(path)
            else:
                path.write_bytes(upload)
        elif body.kind == 'image':
            media.illustration(path, body.text, body.seed, client)
        elif body.kind == 'voice':
            media.speech(path, body.text)
        else:
            media.music(path, body.kind)
        if suffix == '.wav':
            validate_wave(path)
        item = dict(id=key, kind=body.kind, locator=body.locator, collection=body.collection,
                    origin='upload' if upload is not None else
                    {'image':'SDXL Lightning', 'voice':'Windows TTS', 'effect':'synth', 'music':'synth'}[body.kind],
                    url=f'/api/media/files/{key}{suffix}', status='draft')
        if body.kind == 'image' and upload is None:
            item['seed'] = body.seed
        (folder / 'info.json').write_text(json.dumps(item, ensure_ascii=False), encoding='utf8')
        folder.rename(root / key)
        return item


@router.get('/studio', include_in_schema=False)
def studio():
    return FileResponse(media.ROOT / 'Front_end/media.html')


@router.get('/list')
def library(request: Request, collection: str):
    return list_media(request.app.state.media_root, collection.strip())


def list_media(root, collection):
    paths = sorted(root.glob('?' * 32 + '/info.json'), key=lambda p: p.stat().st_mtime_ns, reverse=True)
    result = []
    for path in paths:
        item = json.loads(path.read_text(encoding='utf8'))
        if item['collection'] == collection:
            result.append(item)
    return result


@router.get('/files/{name}')
def download(request: Request, name: str):
    return media_file(request.app.state.media_root, name)


def media_file(root, name):
    if not re.fullmatch(r'[0-9a-f]{32}\.(png|wav)', name):
        raise HTTPException(404)
    path = root / name[:32] / ('asset' + name[32:])
    if not path.is_file() or not path.resolve().is_relative_to(root.resolve()):
        raise HTTPException(404)
    return FileResponse(path, media_type='image/png' if name.endswith('.png') else 'audio/wav',
                        headers={'X-Content-Type-Options':'nosniff'})


class DraftScene(MediaChoice):
    locator: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=1, max_length=70)
    detail: str = Field(min_length=1, max_length=400)


class DraftVideo(BaseModel, extra='forbid', str_strip_whitespace=True):
    collection: str = Field(min_length=1, max_length=80)
    scenes: list[DraftScene] = Field(min_length=1, max_length=12)


@router.post('/video', status_code=201, summary='교육 영상 MP4 초안 만들기')
def draft_video(body: DraftVideo, request: Request):
    root = request.app.state.media_root
    videos = root / 'videos'
    key = uuid4().hex
    scenes, assets = [], {}
    try:
        for i, scene in enumerate(body.scenes, 1):
            row = dict(id=i, title=scene.title, detail=scene.detail, locator=scene.locator,
                       image='', roi=None, part='', tool='', spec='', condition='', direction='', caution='')
            assets[i] = resolve_media(root, body.collection, row, scene)
            scenes.append(row)
        with inference(request):
            videos.mkdir(exist_ok=True, parents=True)
            with TemporaryDirectory(dir=videos) as temp:
                voice = render_video(Path(temp), key, {'mode': 'draft'}, scenes, settings(),
                                     media=assets, windows_voice=True, encoding=codec.configured())
                (Path(temp) / key / 'lesson.mp4').rename(videos / (key + '.mp4'))
    except InputError as exc:
        raise HTTPException(422, str(exc)) from None
    except OSError:
        raise HTTPException(503, '영상 저장 경로와 설치 상태를 확인하세요.') from None
    return dict(status='draft', voice=voice, scenes=len(scenes), url=f'/api/media/videos/{key}.mp4')


@router.get('/videos/{name}')
def draft_file(name: str, request: Request):
    root = request.app.state.media_root / 'videos'
    path = root / name
    if not re.fullmatch(r'[0-9a-f]{32}\.mp4', name) or not path.is_file() or path.is_symlink():
        raise HTTPException(404)
    return FileResponse(path, media_type='video/mp4')


@router.post('/generate', status_code=201)
def generate(body: CreateMedia, request: Request):
    if body.kind in ('image', 'voice') and not body.text:
        raise HTTPException(422, '이미지 설명 또는 음성 대본을 입력하세요.')
    try:
        with inference(request) as client:
            return save(request.app.state.media_root, body, client=client)
    except LocalModelError:
        raise
    except subprocess.TimeoutExpired:
        raise HTTPException(504, '생성 시간이 초과됐습니다.') from None
    except (ValueError, OSError, subprocess.CalledProcessError, wave.Error, EOFError):
        raise HTTPException(503, '생성 실패. 이미지 모델 설치, GPU 메모리, 한국어 음성 또는 저장 경로를 확인하세요.') from None


@router.post('/upload', status_code=201)
def upload(request: Request, collection: str = Form(...), locator: str = Form(...),
           kind: str = Form(...), file: UploadFile = File(...)):
    data = file.file.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise HTTPException(413, '최대 16 MiB입니다.')
    try:
        body = CreateMedia(collection=collection, locator=locator, kind=kind)
        return save(request.app.state.media_root, body, upload=data)
    except (ValueError, OSError, EOFError, wave.Error, Image.DecompressionBombError, SyntaxError):
        raise HTTPException(422, '분류와 위치, 정지 이미지 또는 PCM WAV 형식을 확인하세요.') from None
