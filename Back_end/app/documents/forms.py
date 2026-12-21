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


class TableAction(NamedTuple):
    title: str
    tool: str = ""


_REVISION = re.compile(r"[A-Za-z]+(?:-[A-Za-z0-9]+)+\s+rev\.?\s*\d+(?:\.\d+)?", re.I)
_QUANTITY = re.compile(r"\d+\s*EA", re.I)
_MATERIAL_COLUMNS = ["사용자재/심볼", "품명", "규격", "수량", "연결자재/심볼", "작업위치(사진)"]
_MATERIAL_TOKEN = re.compile(r"[A-Z][A-Z0-9]*(?:[._-][A-Z0-9]+)*")
_IDENTIFIER = re.compile(r"(?=[A-Z0-9._-]*\d)" + _MATERIAL_TOKEN.pattern, re.I)
_WORK_WORDS = re.compile(r"한다|하세요|할\s*것|주의|확인|금지|[.!?]$|\b(?:install|attach|check|verify)\b", re.I)


def reference_tokens(text):
    return [word.rstrip(".") for word in re.split(r"[\s,;/|+]+", text) if word.rstrip(".")]


def identifier_only(text):
    tokens = reference_tokens(text)
    return bool(tokens) and all(_IDENTIFIER.fullmatch(token) for token in tokens)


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


_COLUMN_HEADERS = {
    "위치(사진)no작업방법", "위치(사진)번호작업방법", "작업내용(사진)",
    "no품명규격수량", "bolttorquetargettimetoolnote", "bolttorquestandardtimetoolnote",
    "사용자재/심볼품명규격수량연결자재/심볼작업위치(사진)", "고정및체결자재",
}
_TORQUE_LIMITS = re.compile(r"min\((?:n[/·.-]?m|kgf[·.-]?c?m)\)")


def non_work_lines(body: str, tables: list[dict[str, str]]) -> set[int]:
    """Identify headers and verified reference rows without removing source evidence."""
    excluded = metadata_lines(body, tables)
    reference_rows = set()
    for table in tables:
        rows = _cells(table["text"])
        if not rows:
            continue
        headings = [_compact(cell) for cell in rows[0]]
        if (len(headings) >= 5 and headings[:2] == ["no", "size"]
                and _TORQUE_LIMITS.fullmatch(headings[2])
                and headings[3] == "max" + headings[2][3:]
                and headings[4] in {"설정값" + headings[2][3:], "setpoint" + headings[2][3:]}):
            reference_rows.update(_compact("".join(row)) for row in rows if row)
            reference_rows.update({"torquecheck", "토크기준표"})
    for index, raw in enumerate(body.splitlines(), 1):
        compact = _compact(raw).rstrip(".")
        if compact in _COLUMN_HEADERS or compact in reference_rows:
            excluded.add(index)
    return excluded


def work_table_rows(body, tables):
    """Link only verified column layouts to their unchanged lines in the page text."""
    actions, references, material_tokens = {}, set(), set()
    for table in tables:
        rows = [line.split("|") for line in table["text"].splitlines()]
        fasteners = False
        numbered_materials = False
        material_end = None
        for index, row in enumerate(rows):
            positions = [i for i, value in enumerate(row) if value.strip()]
            cells = [row[i].strip() for i in positions]
            if not cells:
                continue
            labels = [_compact(cell).rstrip(".") for cell in cells]
            if (len(cells) >= 2 and labels[0] == "공정명"
                    and (len(cells) == 2 or labels[2:] == ["위치(사진)", "no", "작업방법"])):
                title_key = _compact("".join(cells[:2]))
                if identifier_only(cells[1]):
                    references.add(title_key)
                else:
                    actions[title_key] = TableAction(cells[1])
                if len(cells) > 2:
                    references.add(_compact("".join(cells[2:])))
            elif labels == _MATERIAL_COLUMNS:
                material_end = positions[-1]
                fasteners = numbered_materials = False
            elif labels == ["고정및체결자재"] or labels == ["체결자재"]:
                material_end = None
                fasteners = True
                numbered_materials = False
            elif labels == ["no", "품명", "규격", "수량"]:
                material_end = None
                fasteners = False
                numbered_materials = True
            elif (len(labels) == 4 and labels[0] == "bolttorque"
                  and labels[1] in {"targettime", "cycletime", "standardtime"}
                  and labels[2:] == ["tool", "note"]):
                for data in rows[index + 1:]:
                    left = [v.strip() for v in data[:positions[2]] if v.strip()]
                    tool = [v.strip() for v in data[positions[2]:positions[3]] if v.strip()]
                    note = [v.strip() for v in data[positions[3]:] if v.strip()]
                    if not (1 <= len(tool) <= 2 and 1 <= len(note) <= 2
                            and tool[0].isdigit() and tool[0] == note[0]):
                        break
                    row_key = _compact("".join(tool + note))
                    full_key = _compact("".join(left + tool + note))
                    if len(note) == 2 and not identifier_only(note[1]):
                        action = TableAction(note[1], tool[1] if len(tool) == 2 else "")
                        actions.update({row_key: action, full_key: action})
                    else:
                        references.update({row_key, full_key})
                    if len(left) == 2:
                        references.add(_compact("".join(left)))
                break
            elif material_end is not None:
                material_tokens.update(token.casefold() for token in reference_tokens(" ".join(row[:material_end])))
            elif (fasteners and len(cells) in (2, 4)
                  and all(_QUANTITY.fullmatch(value) for value in cells[1::2])):
                references.add(_compact("".join(cells)))
            elif (numbered_materials and len(cells) in (3, 4) and cells[0].isdigit()
                  and (cells[-1].isdigit() or _QUANTITY.fullmatch(cells[-1]))):
                references.add(_compact("".join(cells)))
    lines = {}
    material = False
    for index, line in enumerate(body.splitlines(), 1):
        key = _compact(line)
        lines[index] = key
        if key == "".join(_MATERIAL_COLUMNS):
            material = True
        elif key.rstrip(".") in {"고정및체결자재", "체결자재", "no품명규격수량"} or key.startswith("bolttorque"):
            material = False
        elif material:
            tokens = reference_tokens(line)
            if ((tokens and all(token.casefold() in material_tokens for token in tokens)
                 and not _WORK_WORDS.search(line))
                    or not any(char.isalnum() for char in line)):
                references.add(key)
    return ({index: actions[key] for index, key in lines.items() if key in actions
             and len(actions[key].title) <= 180 and len(actions[key].tool) <= 300},
            {index for index, key in lines.items() if key in references and key not in actions})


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
