"""Compare one training draft against its supplied source, without approving it."""
import re
from pathlib import Path

from pydantic import BaseModel, ConfigDict

from Back_end.app.documents.evidence import verified_fields
from Back_end.app.documents.extract import NUMBERED, STEP_HEADING

PROMPT = Path(__file__).resolve().parents[3] / "ai/prompts/review.md"
MANUAL_PROMPT = PROMPT.with_name("review-manual.md")
NUMBER = re.compile(r"[+-]?\d+(?:[.,]\d+)*")
MANUAL_REVIEW_PREFIX = 'AI 검수: '
INPUT_BUDGET = 2600
MAX_PAIRS = 6
TECHNICAL_FIELDS = ('condition', 'caution', 'spec', 'direction', 'part', 'tool')
TABLE_STEP_NUMBER = re.compile(r'^\d+(?: {2,}|\t+)(.+)$')


class ReviewFlags(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    omission: bool
    contradiction: bool
    addition: bool


def review(source: str, draft: str, client) -> list[str]:
    if source == draft:
        return []
    flags = client.run(PROMPT, {"source": source, "draft": draft}, ReviewFlags)
    issues = []
    if NUMBER.findall(source) != NUMBER.findall(draft):
        issues.append("숫자 표기 또는 등장 순서가 다릅니다. 수량·규격·단위를 대조하세요.")
    return issues + flag_messages(flags)


def flag_messages(flags: ReviewFlags) -> list[str]:
    issues = []
    if flags.omission:
        issues.append("원문의 작업이나 조건, 주의사항이 빠졌을 수 있습니다.")
    if flags.contradiction:
        issues.append("원문과 초안의 의미가 서로 다를 수 있습니다.")
    if flags.addition:
        issues.append("원문에 없는 작업이나 조건이 추가됐을 수 있습니다.")
    return issues


class StepFlags(ReviewFlags):
    step: int


class ManualFlags(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    results: list[StepFlags]


def same_source(step):
    quote = step['quote']
    def normalize(text):
        return ' '.join(text.split())

    source = normalize(quote)
    if source != normalize(step['detail']):
        return False
    first = quote.splitlines()[0].strip()
    match = NUMBERED.match(first) or STEP_HEADING.match(first)
    table_match = TABLE_STEP_NUMBER.match(first)
    heading = match.group(2) if match else first
    titles = {source, normalize(first), normalize(heading[:80])}
    if table_match:
        titles.add(normalize(table_match[1]))
    if normalize(step['title']) not in titles:
        return False
    fields = {field: normalize(step[field]) for field in TECHNICAL_FIELDS if step[field]}
    if not fields:
        return True
    stated = verified_fields(quote, None, [])
    return all(stated[field] and normalize(stated[field]) == value for field, value in fields.items())


def review_batches(steps, verified_forms=()):
    batch, size = [], 0
    for index, step in enumerate(steps):
        if index in verified_forms or same_source(step):
            continue
        source = ' '.join(step['quote'].split())
        parts = [step[field] for field in ('detail', 'title', *TECHNICAL_FIELDS) if step[field]]
        draft = ' '.join(' '.join(dict.fromkeys(parts)).split())
        length = len(source) + len(draft)
        if length > INPUT_BUDGET:
            yield [], [index]
            continue
        if batch and (size + length > INPUT_BUDGET or len(batch) == MAX_PAIRS):
            yield batch, []
            batch, size = [], 0
        batch.append({'step': index, 'source': source, 'draft': draft})
        size += length
    if batch:
        yield batch, []


def review_manual_steps(steps, client, *, verified_forms=()):
    """Add advisory findings to grounded steps without discarding extracted values."""
    unavailable = False
    for batch, oversized in review_batches(steps, verified_forms):
        for index in oversized:
            steps[index]['issues'].append(MANUAL_REVIEW_PREFIX + '분량이 길어 담당자의 원문 대조가 필요합니다.')
        if not batch:
            continue
        indices = [row['step'] for row in batch]
        if not unavailable:
            try:
                flags = client.run(MANUAL_PROMPT, {'steps': batch}, ManualFlags).results
                if [row.step for row in flags] != indices:
                    raise ValueError('Incomplete or out-of-order review')
            except ValueError:
                unavailable = True
            else:
                for row in flags:
                    steps[row.step]['issues'].extend(MANUAL_REVIEW_PREFIX + issue for issue in flag_messages(row))
        if unavailable:
            for index in indices:
                steps[index]['issues'].append(MANUAL_REVIEW_PREFIX + '자동 대조를 완료하지 못했습니다. 담당자가 원문을 확인해 주세요.')
