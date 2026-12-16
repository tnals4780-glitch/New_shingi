import re
from collections import Counter
from pathlib import Path

MAX_PAGES = 300
MAX_PDF_TEXT = MAX_PAGES * 4_000
MAX_TEXT = 110_000
MAX_ASSETS = 32
MAX_PIXELS = 12_000_000
NUMBERED = re.compile(r'^\s*(\d{1,3})[.)]\s+(.+)$')
STEP_HEADING = re.compile(r'^\s*(?:#{1,6}\s*)?(?:단계|step)\s*(\d{1,3})\s*[:.)-]?\s*(.+)$', re.I)
FIELDS = {
    'part': ('부품', 'part', 'component'),
    'tool': ('공구', 'tool'),
    'spec': ('규격', '토크', 'specification', 'spec', 'torque'),
    'condition': ('조건', '적용 조건', 'condition'),
    'caution': ('주의', '주의사항', 'caution'),
    'direction': ('방향', 'direction'),
}


class InputError(ValueError):
    pass


def extract(name, data):
    extension = Path(name).suffix.lower()
    if extension in {'.txt', '.md'}:
        try:
            value = data.decode('utf-8-sig')
        except UnicodeError as exc:
            raise InputError('TXT·MD는 UTF-8 파일을 사용해 주세요.') from exc
        if '\x00' in value:
            raise InputError('텍스트 파일 형식이 올바르지 않습니다.')
        sections = [{'locator': f'줄 {i}', 'text': line}
                    for i, line in enumerate(value.splitlines(), 1) if line.strip()]
        assets = []
    elif extension == '.pdf':
        if not data.startswith(b'%PDF-'):
            raise InputError('PDF 파일 형식이 올바르지 않습니다.')
        sections, assets = read_pdf(data)
    else:
        raise InputError('PDF, TXT, MD 파일만 등록할 수 있습니다.')
    if not sections:
        raise InputError('읽을 수 있는 텍스트가 없습니다. 스캔 PDF에는 별도의 로컬 OCR이 필요합니다.')
    if extension != '.pdf' and sum(len(section['text']) for section in sections) > MAX_TEXT:
        raise InputError('본문이 처리 한도를 넘었습니다. 시범 공정 단위로 나누어 등록해 주세요.')
    return sections, assets


def table_rows(page, table):
    """Recover underscores split onto a separate line by table extraction."""
    for cells, layout in zip(table.extract(), table.rows, strict=True):
        row = []
        for text, box in zip(cells, layout.cells, strict=True):
            text = text or ''
            if box and '_' in text and '\n' in text:
                # Only accept a different reading order with exactly the same glyphs.
                source = page.get_textbox(box).strip()
                if Counter(''.join(text.split())) == Counter(''.join(source.split())):
                    text = source
            row.append(text.replace('\n', ' '))
        yield ' | '.join(row)


def read_pdf(data, *, include_images=True, warnings=None):
    # Text-only workflows and agent validation do not need the PDF runtime.
    try:
        import pymupdf as fitz
    except ImportError as exc:
        raise InputError('PDF 추출에는 PyMuPDF가 필요합니다. 설치 스크립트를 확인하세요.') from exc

    sections, assets = [], []
    seen_images = set()
    text_length = 0
    try:
        with fitz.open(stream=data, filetype='pdf') as pdf:
            if pdf.needs_pass:
                raise InputError('암호가 없는 PDF를 사용해 주세요.')
            if not 1 <= len(pdf) <= MAX_PAGES:
                raise InputError(f'PDF는 1~{MAX_PAGES}쪽까지 분석할 수 있습니다. 현재 {len(pdf)}쪽입니다.')
            for i, page in enumerate(pdf, 1):
                page_start = len(sections)
                value = page.get_text(sort=True).strip()
                if not value:
                    raise InputError(f'{i}쪽의 텍스트를 읽을 수 없습니다. 검색 가능한 PDF로 변환해 주세요.')
                # The body preserves the source text even if visual table detection fails.
                locator = f'PDF {i}쪽'
                sections.append({'locator': locator, 'text': value})
                try:
                    tables = page.find_tables().tables
                    if len(tables) > 6 and warnings is not None:
                        warnings.append(f'{locator}: 표 6개를 초과했습니다. 나머지는 본문에서 확인하세요.')
                    for number, table in enumerate(tables[:6], 1):
                        rows = list(table_rows(page, table))
                        if rows:
                            sections.append({'locator': f'{locator} {number}번 표', 'text': '\n'.join(rows)})
                except (ValueError, RuntimeError, IndexError, TypeError):
                    if warnings is not None:
                        warnings.append(f'{locator}: 표 자동 추출을 확인하세요.')
                text_length += sum(len(section['text']) for section in sections[page_start:])
                if text_length > MAX_PDF_TEXT:
                    raise InputError(f'PDF 본문과 표가 {MAX_PDF_TEXT:,}자를 초과합니다. 공정별로 나누어 등록하세요.')
                if not include_images:
                    continue
                for ref, _, width, height, *_ in page.get_images():
                    if ref in seen_images or len(assets) >= MAX_ASSETS or width * height > MAX_PIXELS:
                        continue
                    seen_images.add(ref)
                    pixels = fitz.Pixmap(pdf, ref)
                    if pixels.colorspace is None:
                        continue
                    if pixels.colorspace.n > 3:
                        pixels = fitz.Pixmap(fitz.csRGB, pixels)
                    if pixels.width > 1600 or pixels.height > 1600:
                        scale = min(1600 / pixels.width, 1600 / pixels.height)
                        pixels = fitz.Pixmap(pixels, round(pixels.width * scale), round(pixels.height * scale), None)
                    assets.append((f'p{i}-{ref}.png', locator, pixels.tobytes('png')))
    except (RuntimeError, ValueError) as exc:
        if isinstance(exc, InputError):
            raise
        raise InputError('PDF를 열거나 해석할 수 없습니다.') from exc
    return sections, assets


def fields(value):
    result = {}
    for item in re.split(r'\s*[;；|]\s*|\n', value):
        label, _, content = item.replace('：', ':').partition(':')
        if content.strip():
            for key, labels in FIELDS.items():
                if label.strip().lower() in labels:
                    result[key] = content.strip()
                    break
    return result


def demo_outline(sections):
    steps = []
    count = 0
    for source in sections:
        if source['locator'].endswith(' 표'):
            continue
        for line in source['text'].splitlines():
            match = NUMBERED.match(line) or STEP_HEADING.match(line)
            if not match:
                continue
            count += 1
            if count > 32 or len(line) > 1600:
                raise InputError('시연 모드는 공정당 32단계, 단계당 1,600자까지 처리합니다.')
            number, body = match.groups()
            title = re.split(r'[;；|]', body, maxsplit=1)[0].strip()
            issue = []
            if int(number) != count:
                issue.append('원문 단계 번호가 연속적이지 않습니다. 순서를 확인하세요.')
            if re.search(r'(?i)(?:토크|torque)\s*[:：]?\s*\d', body) and not re.search(r'(?i)(?:n\s*[·⋅.*-]?\s*m|kgf\s*[·⋅.*-]?\s*(?:cm|m))\b', body):
                issue.append('토크 값에 적용할 단위를 확인하세요.')
            steps.append({'title': title[:180], 'detail': body, 'locator': source['locator'],
                          'quote': line.strip(), 'ordered': int(number) == count, 'issues': issue,
                          **fields(body)})
    if not steps:
        raise InputError('시연 모드는 “1. 작업 설명”처럼 번호가 있는 지침이 필요합니다. 자유 양식은 로컬 LLM을 연결해 주세요.')
    return steps
