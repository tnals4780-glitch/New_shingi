"""Extract review-only, source-backed work steps from a PDF."""
import re
from itertools import groupby
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from Back_end.app.documents.evidence import extract_torque, form_torque, has_technical_data, is_field_line, verified_fields
from Back_end.app.documents.extract import InputError, MAX_PAGES, NUMBERED, STEP_HEADING, read_pdf
from Back_end.app.documents.forms import FormDetails, identifier_only, non_work_lines, parse_form, work_table_rows

PROMPT = Path(__file__).resolve().parents[3] / "ai/prompts/pdf_steps.md"
# Document budgets are separate from the model's per-call context and output limits.
MAX_BATCHES = MAX_PAGES * 4
MAX_STEPS_PER_CALL = 32
MAX_DOCUMENT_STEPS = MAX_PAGES * 32


class Facts(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = ""
    part: str = ""
    tool: str = ""
    spec: str = ""
    condition: str = ""
    caution: str = ""
    direction: str = ""


class Candidate(BaseModel, extra="forbid"):
    first: int
    last: int
    facts: Facts | None


class Candidates(BaseModel, extra="forbid"):
    steps: list[Candidate] = Field(max_length=MAX_STEPS_PER_CALL)


class ReviewStep(BaseModel):
    title: str
    detail: str
    locator: str
    quote: str
    ordered: bool
    part: str | None
    tool: str | None
    spec: str | None
    condition: str | None
    caution: str | None
    direction: str | None
    torque: str | None
    unit: str | None
    issues: list[str]
    form: FormDetails | None = None
    columns_verified: bool = Field(default=False, exclude=True)


def number(text):
    return NUMBERED.match(text) or STEP_HEADING.match(text)


def identifier_line(text):
    match = number(text)
    return identifier_only(match.group(2) if match else re.sub(r"^\d{1,3}\s+", "", text))


def form_steps(sections):
    """Only replace a whole page if its process form has been verified."""
    result = {}
    for _, sources in groupby(sections, key=lambda s: s["locator"].split(" ", 2)[:2]):
        body, *tables = sources
        form = parse_form(body["text"], tables)
        if form is None:
            continue
        table = tables[-1]
        details = form.details
        issues = ["공정표에서 추출했습니다. 작업 순서와 사진의 작업 위치를 원본에서 확인하세요."]
        if details.notes:
            issues.append("비고의 적용 조건과 주의사항을 확인하세요.")
        torque, unit = form_torque(details.torque_text, details.notes, issues)
        result[body["locator"]] = ReviewStep(
            title=form.title, detail="\n".join([form.title, *details.notes]), ordered=False,
            locator=table["locator"], quote=table["text"], part=form.part, spec=form.spec,
            tool=None, condition=None, caution=None, direction=None, torque=torque, unit=unit,
            issues=issues, form=details,
        )
    return result


def batches(sections, forms=(), table_rows=None):
    """An empty group reserves a verified form's position in the page sequence."""
    groups = []
    for _, sources in groupby(sections, key=lambda s: s["locator"].split(" ", 2)[:2]):
        source, *tables = sources
        if source["locator"] in forms:
            groups.append((source["locator"], []))
            continue
        direct, references = work_table_rows(source["text"], tables)
        if table_rows is not None:
            table_rows[source["locator"]] = direct
        excluded = non_work_lines(source["text"], tables) | references
        lines, size = [], 0
        for index, raw in enumerate(source["text"].splitlines(), 1):
            text = raw.strip()
            if index in excluded or index in direct:
                if lines:
                    groups.append((source["locator"], lines))
                    lines, size = [], 0
                if index in direct:
                    groups.append((source["locator"], [{"id": index, "text": text}]))
                continue
            if not text:
                continue
            if len(text) > 1000:
                raise InputError("한 줄이 너무 깁니다. 원문을 나누어 등록하세요.")
            if size + len(text) > 1000 or len(lines) == 16:
                groups.append((source["locator"], lines))
                lines, size = [], 0
            lines.append({"id": index, "text": text})
            size += len(text)
        if lines:
            groups.append((source["locator"], lines))
    if len(groups) > MAX_BATCHES:
        raise InputError(f"분석 범위가 {MAX_BATCHES:,}묶음을 초과합니다. 공정별로 PDF를 분리하세요.")
    return groups


def group_attributes(candidates, lines, warnings, page):
    """Reattach a standalone field row to an immediately preceding numbered operation."""
    texts = {row["id"]: row["text"] for row in lines}
    grouped = []
    for item in sorted(candidates, key=lambda step: step.first):
        previous = grouped[-1] if grouped else None
        if (previous and item.first == item.last and is_field_line(texts.get(item.first, ""))
                and number(texts.get(previous.first, ""))
                and previous.last in texts
                and item.first == max(previous.first, previous.last) + 1):
            if previous.last < previous.first:
                warnings.append(f"{page} {previous.first}행: 원문 번호와 바로 다음 속성 행으로 범위를 복원했습니다. 확인하세요.")
            grouped[-1] = previous.model_copy(update={"last": item.last})
        else:
            grouped.append(item)
    return grouped


def grounded(candidate, rows, page):
    quote = "\n".join(row["text"] for row in rows)
    issues = []
    facts = candidate.facts or Facts()
    first_line = rows[0]["text"]
    match = number(first_line)
    source_title = (match.group(2) if match else first_line)[:80].strip() or first_line[:80]
    title = facts.title or source_title
    if title not in quote:
        title = source_title
        issues.append("단계 제목을 원문과 대조하세요.")
    values = verified_fields(quote, facts, issues)
    torque, unit = extract_torque(quote, issues)
    locator = f"{page} {rows[0]['id']}"
    if len(rows) > 1:
        locator += f"-{rows[-1]['id']}"
    return ReviewStep(title=title, detail=quote, quote=quote, locator=locator + "행",
                      ordered=bool(number(rows[0]["text"])), issues=issues,
                      torque=torque, unit=unit, **values)


def analyze_pdf(data, client):
    if not data.startswith(b"%PDF-"):
        raise InputError("PDF 헤더가 올바르지 않습니다.")
    warnings = []
    sections, _ = read_pdf(data, include_images=False, warnings=warnings)
    return analyze_sections(sections, client, warnings)


def analyze_sections(sections, client, warnings):
    """Reuse the dashboard's PDF extraction, including its original table locations."""
    # Coordinate-based PDF extraction inserts blank lines for visual spacing.
    # Use the same nonempty lines for returned source text and model indices.
    for section in sections:
        section["text"] = "\n".join(line.strip() for line in section["text"].splitlines() if line.strip())
    outline = []
    expected = 1
    forms = form_steps(sections)
    remaining_steps = MAX_DOCUMENT_STEPS - len(forms)
    table_rows = {}
    groups = batches(sections, forms, table_rows)
    if len(groups) > len({page for page, _ in groups}):
        warnings.append("긴 페이지를 분할했습니다. 묶음 경계에서 누락된 조건이나 주의사항을 확인하세요.")
    # Cache only inference in this request. Recheck evidence and order on every page.
    predictions = {}
    for page, lines in groups:
        if page in forms:
            outline.append(forms[page])
            continue
        if len(lines) == 1 and (action := table_rows[page].get(lines[0]["id"])):
            line = lines[0]
            if remaining_steps <= 0:
                raise InputError(f"작업 단계가 {MAX_DOCUMENT_STEPS:,}개를 초과합니다. 공정별로 나누어 등록하세요.")
            remaining_steps -= 1
            outline.append(ReviewStep(
                title=action.title, detail=action.title, locator=f"{page} {line['id']}행",
                quote=line["text"], ordered=False, part=None, tool=action.tool or None,
                spec=None, condition=None, caution=None, direction=None, torque=None, unit=None,
                issues=["공정표의 작업·공구와 적용 조건을 원문에서 확인하세요."],
                columns_verified=True,
            ))
            continue
        ids = [row["id"] for row in lines]
        key = tuple((row["id"], row["text"]) for row in lines)
        if key not in predictions:
            predictions[key] = client.run(PROMPT, {"lines": lines}, Candidates)
        parsed = predictions[key]
        covered = set()
        identifiers = {row["id"] for row in lines if identifier_line(row["text"])}
        for item in group_attributes(parsed.steps, lines, warnings, page):
            if item.first not in ids or item.last not in ids or item.first > item.last:
                warnings.append(f"{page}: 원문 행 번호가 유효하지 않은 후보를 제외했습니다.")
                continue
            rows = [row for row in lines if item.first <= row["id"] <= item.last]
            if all(row["id"] in identifiers for row in rows):
                continue
            if any(row["id"] in covered for row in rows) or any(number(row["text"]) for row in rows[1:]):
                warnings.append(f"{page} {item.first}행: 중복되거나 여러 단계가 합쳐진 후보를 제외했습니다.")
                continue
            step = grounded(item, rows, page)
            match = number(rows[0]["text"])
            if match:
                if int(match.group(1)) != expected:
                    step.ordered = False
                    step.issues.append("단계 번호가 연속적이지 않습니다.")
                expected = int(match.group(1)) + 1
            else:
                step.issues.append("작업 순서가 명확한지 확인하세요.")
            covered.update(row["id"] for row in rows)
            if remaining_steps <= 0:
                raise InputError(f"작업 단계가 {MAX_DOCUMENT_STEPS:,}개를 초과합니다. 공정별로 PDF를 분리하세요.")
            outline.append(step)
            remaining_steps -= 1
        covered.update(identifiers)
        for row in lines:
            if row["id"] not in covered and number(row["text"]):
                warnings.append(f"{page} {row['id']}행: 번호가 있는 원문이 단계에서 누락됐습니다.")
            elif row["id"] not in covered and has_technical_data(row["text"]):
                warnings.append(f"{page} {row['id']}행: 작업에 연결되지 않은 기술 항목을 확인하세요.")
        if not covered:
            warnings.append(f"{page} {ids[0]}행부터 작업 단계를 확인할 수 없습니다.")
    by_task = {}
    for step in outline:
        if step.torque and step.unit:
            fasteners = (tuple(sorted({entry.name.casefold() for entry in step.form.fasteners}))
                         if step.form else None)
            key = (step.title, step.part, step.condition, step.unit, fasteners)
            by_task.setdefault(key, []).append(step)
    for group in by_task.values():
        if len({step.torque for step in group}) > 1:
            for step in group:
                step.issues.append("같은 작업·부품·조건에서 토크 표기가 다릅니다. 원문을 대조하세요.")
    if any(section["locator"].endswith(" 표") for section in sections):
        warnings.append("표의 열 머리글, 행과 단위는 추출된 표 원문과 대조하세요.")
    return sections, outline, warnings
