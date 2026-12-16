import re
import sqlite3
import time
from pathlib import Path
from shutil import rmtree
from uuid import uuid4

from Back_end.app.documents.analyze import analyze_sections
from Back_end.app.documents.evidence import verified_fields
from Back_end.app.documents.extract import InputError, demo_outline, extract, read_pdf
from database.db.training import dump
from Back_end.app.reviews.manuals import ground
from Back_end.schemas.training import Outline, Step

ROOT = Path(__file__).resolve().parents[3]


def dashboard_step(item):
    # The source selector indexes whole pages and tables. Row evidence stays in quote.
    locator = re.sub(r' \d+(?:-\d+)?행$', '', item.locator)
    fields = {key: getattr(item, key) or '' for key in
              ('part', 'tool', 'spec', 'condition', 'direction', 'caution')}
    detail = item.detail
    if item.form:
        form = item.form
        detail = '\n'.join([detail, f'수량 {form.quantity}', f'토크 {form.torque_text}',
                            '공구 ' + ', '.join(form.tools),
                            *(f'{entry.name} {entry.quantity}' for entry in form.fasteners)])
    return Step(title=item.title, detail=detail, locator=locator, quote=item.quote,
                ordered=item.ordered, issues=item.issues, **fields)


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
        pdf_analysis = model is not None and filename.lower().endswith('.pdf')
        warnings = []
        if pdf_analysis:
            if not source.startswith(b'%PDF-'):
                raise InputError('PDF 파일 형식이 올바르지 않습니다.')
            sections, extracted = read_pdf(source, warnings=warnings)
        else:
            sections, extracted = extract(filename, source)
        folder.mkdir()
        for name, locator, image in extracted:
            (folder / name).write_bytes(image)
            assets.append({'name': name, 'locator': locator})
        try:
            if pdf_analysis:
                _, outline, warnings = analyze_sections(sections, model, warnings)
                if not outline:
                    raise InputError('작업 단계를 찾지 못했습니다. 원문을 확인하고 직접 입력해 주세요.')
                steps = ground([dashboard_step(item) for item in outline], sections, assets)
                if warnings or any(step['issues'] for step in steps):
                    status, error = 'needs_review', '\n'.join(dict.fromkeys(warnings))
            else:
                parsed = model.run(ROOT / 'ai/prompts/normalize.md', {'sources': sections}, Outline) if model else Outline(steps=demo_outline(sections))
                if model:
                    for step in parsed.steps:
                        for field, value in verified_fields(step.quote, step, step.issues).items():
                            setattr(step, field, value or '')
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
