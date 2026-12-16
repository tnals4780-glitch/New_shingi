import sqlite3
import time
from pathlib import Path
from shutil import rmtree
from uuid import uuid4

from Back_end.app.documents.extract import InputError, demo_outline, extract
from database.db.training import dump
from Back_end.app.reviews.manuals import ground
from Back_end.schemas.training import Outline

ROOT = Path(__file__).resolve().parents[3]


def upload(repo, files, model, process, version, filename, source, previous=None):
    key, created = uuid4().hex, time.time()
    old = repo.manual(previous) if previous else None
    if previous and not old:
        raise LookupError('이전 개정본을 찾을 수 없습니다.')
    family = old['family'] if old else key
    if old:
        process = old['process']
    sections, assets, steps = [], [], []
    status, error = 'draft', ''
    folder = files / key
    try:
        sections, extracted = extract(filename, source)
        folder.mkdir()
        for name, locator, image in extracted:
            (folder / name).write_bytes(image)
            assets.append({'name': name, 'locator': locator})
        try:
            parsed = model.run(ROOT / 'ai/prompts/normalize.md', {'sources': sections}, Outline) if model else Outline(steps=demo_outline(sections))
            steps = ground(parsed.steps, sections, assets)
        except ValueError as exc:
            status, error = 'needs_review', str(exc) if isinstance(exc, InputError) else '자동 정리에 실패했습니다. 원문을 확인하고 직접 입력해 주세요.'
    except InputError as exc:
        status, error = 'unreadable', str(exc)
    try:
        with repo.connect(write=True) as db:
            db.execute('''INSERT INTO manuals (id,family,version,process,filename,source,sections,outline,assets,status,mode,error,created)
                          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                       (key, family, version, process, filename, source, dump(sections), dump(steps), dump(assets),
                        status, 'local' if model else 'demo', error, created))
    except sqlite3.IntegrityError as exc:
        rmtree(folder, ignore_errors=True)
        raise InputError('이미 등록된 개정 번호입니다.') from exc
    return key
