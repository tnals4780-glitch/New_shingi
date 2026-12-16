"""Read a single process sheet only when its table accounts for the whole page."""
from collections import Counter
import re
from typing import NamedTuple

from pydantic import BaseModel


class Fastener(BaseModel):
    name: str
    quantity: str
    row: int


class FormDetails(BaseModel):
    quantity: str
    fasteners: list[Fastener]
    tools: list[str]
    notes: list[str]
    torque_text: str
    time_text: str


class ProcessForm(NamedTuple):
    title: str
    part: str
    spec: str
    details: FormDetails


_REVISION = re.compile(r"[A-Za-z]+(?:-[A-Za-z0-9]+)+\s+rev\.?\s*\d+(?:\.\d+)?", re.I)
_QUANTITY = re.compile(r"\d+\s*EA", re.I)


def _compact(text):
    return re.sub(r"\s", "", text).casefold()


def _cells(table):
    return [[v.strip() for v in line.split("|") if v.strip()] for line in table.splitlines()]


def _covered(body, tables):
    # PDF reading order can interleave adjacent columns. Check character counts
    # in both directions so text outside the grid cannot silently disappear.
    lines = body.splitlines()
    if lines and _REVISION.fullmatch(lines[-1].strip()):
        lines.pop()
    cells = "".join(t["text"].replace("|", "") for t in tables)
    return Counter(_compact("".join(lines))) == Counter(_compact(cells))


def metadata_lines(body: str, tables: list[dict[str, str]]) -> set[int]:
    """Keep source line numbers intact while excluding a verified document header."""
    lines = body.splitlines()
    if not tables or len(lines) < 3:
        return set()
    header = _cells(tables[0]["text"])
    if len(header) != 3:
        return set()
    prefix = _compact("".join(lines[:3]))
    if not all(label in prefix for label in ("작업지침서", "작성일", "모델명")):
        return set()
    cells = _compact("".join(cell for row in header for cell in row))
    if Counter(prefix) != Counter(cells):
        return set()
    excluded = {1, 2, 3}
    if _REVISION.fullmatch(lines[-1].strip()):
        excluded.add(len(lines))
    return excluded


def parse_form(body: str, tables: list[dict[str, str]]) -> ProcessForm | None:
    if len(tables) not in (1, 2):
        return None
    if len(tables) == 2:
        header = _cells(tables[0]["text"])
        if ([len(row) for row in header] != [5, 2, 4]
                or _compact(header[1][0]) != "작성일" or not _compact(header[2][0]).endswith("모델명")):
            return None

    raw = tables[-1]["text"]
    rows = _cells(raw)
    if len(rows) != 11:
        return None
    title, headings, product, extra, fastener_heading = rows[:5]
    columns, first, second = rows[8:]
    headings = [_compact(h) for h in headings]
    columns = [_compact(h) for h in columns]
    if (len(title) != 2 or _compact(title[0]) != "공정명"
            or len(headings) != 6 or not headings[0].startswith("사용자재")
            or headings[1:4] != ["품명", "규격", "수량"] or headings[5] != "작업위치(사진)"
            or len(product) != 5 or not _QUANTITY.fullmatch(product[3]) or extra
            or len(fastener_heading) != 1 or "체결자재" not in _compact(fastener_heading[0])
            or len(columns) != 4 or columns[0] != "bolttorque" or not columns[1].endswith("time")
            or columns[2:] != ["tool", "note"]):
        return None

    # A missing tool must not cause a note to slide into the tool field.
    if (len(first) not in (5, 6) or first[2] != "1" or first[4] != "1"
            or len(second) not in (3, 4) or second[0] != "2" or second[2] != "2"):
        return None
    positions = [[i for i, v in enumerate(line.split("|")) if v.strip()] for line in raw.splitlines()[8:]]
    labels, row1, row2 = positions
    if (labels[2:] != [row1[2], row1[4]] or row1[2:5] != row2[:3]
            or not _covered(body, tables)):
        return None

    fasteners = []
    for index, row in enumerate(rows[5:8], 6):
        if len(row) not in (0, 2, 4):
            return None
        for name, quantity in zip(row[::2], row[1::2]):
            if not _QUANTITY.fullmatch(quantity) or _QUANTITY.fullmatch(name):
                return None
            fasteners.append(Fastener(name=name, quantity=quantity, row=index))
    details = FormDetails(quantity=product[3], fasteners=fasteners,
                          tools=[first[3], second[1]], notes=first[5:] + second[3:],
                          torque_text=first[0], time_text=first[1])
    return ProcessForm(title[1], product[1], product[2], details)
