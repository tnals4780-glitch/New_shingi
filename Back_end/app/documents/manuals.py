import re
import sqlite3
import time
from pathlib import Path
from shutil import rmtree
from uuid import uuid4

from Back_end.app.agents.review import review_manual_steps
from Back_end.app.agents.vision import inspect_assets
from Back_end.app.documents.analyze import analyze_sections
from Back_end.app.documents.evidence import verified_fields
from Back_end.app.documents.extract import InputError, demo_outline, extract, read_pdf
from database.db.training import dump
from Back_end.app.reviews import log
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
        torque_text = f'{item.torque} {item.unit}' if item.unit == 'N·m' else form.torque_text
        detail = '\n'.join([detail, f'수량 {form.quantity}', f'토크 {torque_text}', f'작업 시간 {form.time_text}',
                            '공구 ' + ', '.join(form.tools),
                            *(f'{entry.name} {entry.quantity}' for entry in form.fasteners)])
    return Step(title=item.title, detail=detail, locator=locator, quote=item.quote,
                ordered=item.ordered, issues=item.issues, **fields)


def begin(repo, process, version, filename, source, previous=None, *, mode='demo', revision_date=None, owner='', consent=False):
    """원본을 저장하고 '대기 중'으로 줄에 세운다. 내용 정리는 convert가 한다."""
    key, created = uuid4().hex, time.time()
    old = repo.manual(previous) if previous else None
    if previous and not old:
        raise LookupError('이전 개정본을 찾을 수 없습니다.')
    try:
        with repo.connect(write=True) as db:
            db.execute('''INSERT INTO manuals (manual_id,family,version,process,filename,source,sections,outline,assets,status,mode,created,
                                               revision_date,owner_username)
                          VALUES (?,?,?,?,?,?,'[]','[]','[]','waiting',?,?,?,?)''',
                       (key, old['family'] if old else key, version, old['process'] if old else process, filename, source,
                        mode, created, revision_date, owner))
            if consent:
                log.add(db, key, 0, owner, '올릴 권한 확인', item='이 자료를 서버에 올릴 권한이 있음')
    except sqlite3.IntegrityError as exc:
        raise InputError('이미 등록된 개정 번호입니다.') from exc
    return key


def convert(repo, files, model, key, *, vision=None):
    """대기 중인 지침서 하나를 정리한다. 그사이 지워졌으면 False."""
    if not repo.execute("UPDATE manuals SET status='converting' WHERE manual_id=? AND status='waiting'", (key,)):
        return False
    manual = repo.manual(key)
    if not manual:
        return False
    filename, source = manual['filename'], manual['source']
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
            verified_forms = set()
            if pdf_analysis:
                _, outline, warnings = analyze_sections(sections, model, warnings)
                if not outline:
                    raise InputError('작업 단계를 찾지 못했습니다. 원문을 확인하고 직접 입력해 주세요.')
                steps = ground([dashboard_step(item) for item in outline], sections, assets)
                verified_forms = {index for index, step in enumerate(outline)
                                  if step.form is not None or step.columns_verified}
            else:
                parsed = model.run(ROOT / 'ai/prompts/normalize.md', {'sources': sections}, Outline) if model else Outline(steps=demo_outline(sections))
                if model:
                    for step in parsed.steps:
                        for field, value in verified_fields(step.quote, step, step.issues).items():
                            setattr(step, field, value or '')
                steps = ground(parsed.steps, sections, assets)
            if model:
                review_manual_steps(steps, model, verified_forms=verified_forms)
            if filename.lower().endswith('.pdf'):
                by_page = {asset['locator']: asset['name'] for asset in assets}
                for step in steps:
                    page = re.match(r'PDF \d+쪽', step['locator'])
                    if page and not step['image']:
                        step['image'] = by_page.get(page[0], '')
                linked = {step['image'] for step in steps if step['image']}
                inspect_assets([asset for asset in assets if asset['name'] in linked], folder, vision,
                               sections=sections, steps=steps)
            if warnings or any(step['issues'] for step in steps):
                status, error = 'needs_review', '\n'.join(dict.fromkeys(warnings))
        except ValueError as exc:
            status, error = 'needs_review', str(exc) if isinstance(exc, InputError) else '자동 정리에 실패했습니다. 원문을 확인하고 직접 입력해 주세요.'
    except InputError as exc:
        status, error = 'unreadable', str(exc)
    saved = repo.execute("""UPDATE manuals SET sections=?, outline=?, assets=?, status=?, mode=?, error=?
                            WHERE manual_id=? AND status='converting'""",
                         (dump(sections), dump(steps), dump(assets), status, 'local' if model else 'demo', error, key))
    if not saved:  # 변환하는 동안 사용자가 작업을 지웠다.
        rmtree(folder, ignore_errors=True)
    return bool(saved)


def upload(repo, files, model, process, version, filename, source, previous=None, *, vision=None, revision_date=None,
           owner='', consent=False):
    """저장과 정리를 한 번에 하고 끝날 때까지 기다린다."""
    key = begin(repo, process, version, filename, source, previous, mode='local' if model else 'demo',
                revision_date=revision_date, owner=owner, consent=consent)
    try:
        convert(repo, files, model, key, vision=vision)
    except BaseException:
        with repo.connect(write=True) as db:
            db.execute('DELETE FROM review_log WHERE manual_id=?', (key,))
            db.execute('DELETE FROM manuals WHERE manual_id=?', (key,))
        rmtree(files / key, ignore_errors=True)
        raise
    return key
