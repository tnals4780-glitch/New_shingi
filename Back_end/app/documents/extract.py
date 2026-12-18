import re
from collections import Counter
from pathlib import Path

MAX_PAGES = 300
MAX_PDF_TEXT = MAX_PAGES * 4_000
MAX_TEXT = 110_000
MAX_ASSETS = MAX_PAGES
MAX_ASSET_BYTES = 256 * 1024 * 1024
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
    asset_bytes = 0
    text_length = 0
    try:
        with fitz.open(stream=data, filetype='pdf') as pdf:
            if pdf.needs_pass:
                raise InputError('암호가 없는 PDF를 사용해 주세요.')
            if not 1 <= len(pdf) <= MAX_PAGES:
                raise InputError(f'PDF는 1~{MAX_PAGES}쪽까지 분석할 수 있습니다. 현재 {len(pdf)}쪽입니다.')
            repeated = Counter()
            if include_images:
                for page in pdf:
                    repeated.update({image[0] for image in page.get_images()})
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
                # Render actual placements, including vector annotations and masks.
                # Reused logo images in the header are not work photographs.
                photos = []
                for info in page.get_image_info(xrefs=True):
                    rect = fitz.Rect(info['bbox']) & page.rect
                    if rect.is_empty or rect.get_area() < page.rect.get_area() * .003:
                        continue
                    if (repeated[info['xref']] >= 3 and rect.y1 <= page.rect.height * .22
                            and rect.get_area() < page.rect.get_area() * .06):
                        continue
                    if (rect.get_area() < page.rect.get_area() * .01 and
                            (rect.y1 <= page.rect.height * .22 or rect.y0 >= page.rect.height * .85)):
                        continue
                    photos.append(rect)
                if photos:
                    clip = photos[0]
                    for rect in photos[1:]:
                        clip |= rect
                    scale = min(2.0, 1280 / max(clip.width, clip.height))
                    pixels = page.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=clip, alpha=False)
                    crop_data = pixels.tobytes('png')
                    if len(assets) < MAX_ASSETS and asset_bytes + len(crop_data) <= MAX_ASSET_BYTES:
                        assets.append((f'p{i}-work.png', locator, crop_data))
                        asset_bytes += len(crop_data)
                    elif warnings is not None:
                        warnings.append(f'{locator}: 이미지 저장 한도를 초과했습니다. 원문 페이지에서 사진을 확인하세요.')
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
