"""Validate PDF technical data against the original step, without another model call."""
import re
from collections import defaultdict

from Back_end.app.documents.extract import FIELDS


_ALIASES = {label: key for key, labels in FIELDS.items() for label in labels}
_LABEL = re.compile(r"(?<!\w)((?ai:" + "|".join(map(re.escape, _ALIASES)) + r"))[ \t]*[:：]")
_TORQUE = re.compile(r"(?:토크|(?<![a-z])torque)[ \t]*[:：]?[ \t]*(\d+(?:[.,]\d+)?)", re.I)
_UNIT = re.compile(r"[ \t]*((?:N[ \t]*[·⋅.*-]?[ \t]*m|kgf[ \t]*[·⋅.*-]?[ \t]*c?m))(?![a-z0-9])", re.I)
_RANGE = re.compile(
    r"\s*[(（]?\s*(?:[±~～∼–—−]|[+-]\s*(?:/\s*-|\d)|(?:to|or|또는|/|,)\s*\d|이상|이하|미만|초과)",
    re.I,
)
_TORQUE_NOTE = re.compile(r"토크|torque|\d\s*(?:N\s*[/·.*-]?\s*m|kgf)", re.I)
_FORM_SLASH_UNIT = re.compile(r"N[ \t]*/[ \t]*M", re.I)
_QUANTITY_ONLY = re.compile(
    r"(?:수량\s*[:：]?\s*|qty\.?\s*[:：]?\s*)?"
    r"\d+(?:[.,]\d+)?(?:\s*[-~～–]\s*\d+(?:[.,]\d+)?)?"
    r"\s*(?:ea\.?|pcs?\.?|개|세트|sets?)", re.I,
)
_NUMBERED_OPERATION = re.compile(r"^\s*\d+(?:[.)．]\s*|\s{2,})\S")


def has_technical_data(text: str) -> bool:
    return bool(_LABEL.search(text) or _TORQUE.search(text))


def is_field_line(text: str) -> bool:
    fragments = [s.strip() for s in re.split(r"[;；|]", text) if s.strip()]
    return bool(fragments) and all(_LABEL.match(s) for s in fragments)


def verified_fields(quote: str, facts, issues: list[str]) -> dict[str, str | None]:
    """Prefer explicit labels. A value under another label is not supporting evidence."""
    labels = defaultdict(set)
    prose = []
    for fragment in re.split(r"[;；|\n]", quote):
        matches = list(_LABEL.finditer(fragment))
        prose.append(fragment[:matches[0].start()] if matches else fragment)
        for i, match in enumerate(matches):
            end = matches[i + 1].start() if i + 1 < len(matches) else len(fragment)
            value = fragment[match.end():end].strip().rstrip(",，").strip()
            label = match[1].lower()
            key = "torque" if label in ("토크", "torque") else _ALIASES[label]
            labels[key].add(value)

    result = {}
    for key, aliases in FIELDS.items():
        value = getattr(facts, key, "")
        stated = labels.get(key)
        if stated:
            if len(stated) > 1 or "" in stated:
                issues.append(f"{aliases[0]} 항목이 비어 있거나 값이 여러 개입니다. 원문을 확인하세요.")
                value = ""
            else:
                explicit = next(iter(stated))
                if value and value != explicit and not value.endswith((":" + explicit, ": " + explicit)):
                    issues.append(f"{aliases[0]} 추출값과 원문 표기가 달라 원문 값을 사용했습니다.")
                value = explicit
        elif value:
            # Reject partial identifiers such as M6 in M60, including in free text.
            token = re.compile(r"(?<![A-Za-z0-9])(?<!\d[.,])" + re.escape(value) + r"(?![A-Za-z0-9]|[.,]\d)")
            if not any(token.search(text) for text in prose):
                issues.append(f"{aliases[0]} 항목의 근거가 없어 값을 제외했습니다.")
                value = ""
            elif key in {"spec", "direction"} and any(
                line.strip() == value and _NUMBERED_OPERATION.match(line) for line in prose
            ):
                issues.append(f"{aliases[0]} 항목에 작업 문장 전체가 들어가 필드에서 제외했습니다.")
                value = ""
        if key in {"spec", "condition"} and _QUANTITY_ONLY.fullmatch(value.strip()):
            issues.append(f"{aliases[0]} 항목에 자재 수량이 들어가 필드에서 제외했습니다. 원문 수량을 확인하세요.")
            value = ""
        result[key] = value or None
    return result


def extract_torque(quote: str, issues: list[str]) -> tuple[str | None, str | None]:
    """Only unambiguous scalar torque readings fit the review schema."""
    matches = list(_TORQUE.finditer(quote))
    if not matches:
        return None, None
    if len(matches) > 1:
        issues.append("토크 값이 여러 개입니다. 적용 조건을 확인하세요.")
        return None, None

    match = matches[0]
    unit = _UNIT.match(quote, match.end())
    if _RANGE.match(quote, unit.end() if unit else match.end()):
        issues.append("토크 범위 또는 공차를 단일 값으로 표시할 수 없습니다. 원문을 확인하세요.")
        return None, None
    if not unit:
        issues.append("토크 단위를 확인할 수 없습니다. 표 머리글과 각주를 확인하세요.")
    return match[1], unit[1] if unit else None


def form_torque(text: str, notes: list[str], issues: list[str]) -> tuple[str | None, str | None]:
    """Keep the cell verbatim in the form. Only expose a single reading here."""
    value = re.fullmatch(r"(\d+(?:[.,]\d+)?)\s*([^\d]*)", text)
    if not value or _RANGE.search(value[2]) or any(_TORQUE_NOTE.search(note) for note in notes):
        issues.append("토크 칸과 비고에서 적용할 값과 단위를 확인하세요.")
        return None, None
    if _FORM_SLASH_UNIT.fullmatch(value[2].strip()):
        return value[1], "N·m"
    unit = _UNIT.fullmatch(value[2])
    if not unit:
        issues.append("토크 단위를 확인할 수 없습니다. 표의 원문 표기를 확인하세요.")
    return value[1], unit[1] if unit else None
