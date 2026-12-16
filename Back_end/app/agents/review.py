"""Compare one training draft against its supplied source, without approving it."""
import re
from pathlib import Path

from pydantic import BaseModel, ConfigDict

PROMPT = Path(__file__).resolve().parents[3] / "ai/prompts/review.md"
NUMBER = re.compile(r"[+-]?\d+(?:[.,]\d+)*")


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
    if flags.omission:
        issues.append("원문의 작업이나 조건, 주의사항이 빠졌을 수 있습니다.")
    if flags.contradiction:
        issues.append("원문과 초안의 의미가 서로 다를 수 있습니다.")
    if flags.addition:
        issues.append("원문에 없는 작업이나 조건이 추가됐을 수 있습니다.")
    return issues
