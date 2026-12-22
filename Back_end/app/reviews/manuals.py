import re
import time
from collections import Counter

from Back_end.app.agents.review import MANUAL_REVIEW_PREFIX
from Back_end.app.documents.analyze import form_steps
from Back_end.app.documents.extract import InputError
from Back_end.app.documents.analysis_files import approved_analysis_path, approved_payload, save_analysis
from Back_end.app.reviews import log
from Back_end.app.reviews.holds import held
from database.db.training import dump

MEASURE = re.compile(r'\d+(?:[.,]\d+)?(?:\s*(?:N[·./* -]?m|mm|cm|kgf(?:[·.* -]?cm)?|kg|V|A|개|초)\b)?', re.I)
# 토크 값(범위·공차 포함) 끝 위치. 바로 뒤에 단위가 있어야 한다.
# - "1차 25 N·m", "2단계 체결: 25 N·m"처럼 단계 표기가 앞에 오면 그 뒤의 값을 검사한다.
# - "1번", "12차"처럼 서수 접미사가 붙은 숫자는 토크 값으로 보지 않는다.
# - 값과 단위 사이는 줄바꿈 없이 수평 공백만 허용한다 (evidence.py와 같은 기준).
_H = r'[ \t]*'
_NUMBER = r'\d+(?:[.,]\d+)?'
_ORDINAL = r'(?:차|단계|회|번째|번)'
TORQUE = re.compile(
    rf'(?i)(?:토크|torque){_H}[:：=]?{_H}'
    rf'(?:\d+{_H}{_ORDINAL}{_H}(?:체결)?{_H}[:：=]?{_H})?'
    rf'[+-]?{_NUMBER}(?!\d|[.,]\d|{_H}{_ORDINAL})'
    rf'(?:{_H}[~～∼–—−±-]{_H}{_NUMBER})?{_H}')
# 단위 뒤에 한글 조사("N·m로", "Nm입니다")가 와도 단위로 본다.
UNIT = re.compile(r'(?i)(?:n[ \t]*[·⋅./*-]?[ \t]*m|kgf[ \t]*[·⋅./*-]?[ \t]*(?:cm|m))(?![a-z0-9])')
NEGATION = re.compile(r'금지|하지\s*마|하지\s*않|\b(?:not|never|no)\b', re.I)


def missing_torque_unit(text):
    # 같은 문구 안 다른 체결점의 단위로 현재 토크 값을 승인하지 않는다.
    return any(not UNIT.match(text, value.end()) for value in TORQUE.finditer(text))


def normalize(value):
    return ' '.join(value.split())


# 같은 토크 단위의 다른 표기(27.44 N/M, 27.44N.m, 27.44 Nm)를 27.44 N·m 하나로 맞춰 비교한다.
# 원문과 저장값은 바꾸지 않고, 근거 대조할 때만 쓴다.
TORQUE_UNIT = re.compile(r'(?i)(\d)\s*N\s*[·⋅./*-]?\s*m(?![a-z])')


def same_units(value):
    return TORQUE_UNIT.sub(lambda m: m.group(1) + ' N·m', value)


class SourceMismatch(InputError):
    """원문에 없는 값. 담당자가 사유를 적고 확정하면(confirmed) 저장할 수 있다."""
    code, action = 'source_mismatch', 'confirm'

    def __init__(self, mismatches):
        super().__init__(mismatches[0]['message'])
        self.mismatches = mismatches


def ground(steps, sections, assets):
    sources = {part['locator']: normalize(part['text']) for part in sections}
    names = {asset['name'] for asset in assets}
    by_step = {}
    form_torques = None
    mismatches = []
    for number, step in enumerate(steps, 1):
        quote = normalize(step.quote)
        if quote not in sources.get(step.locator, ''):
            raise InputError('근거 문구가 지정한 원문 위치에 없습니다.')
        if step.image and step.image not in names:
            raise InputError('해당 지침서에 등록된 사진을 선택해 주세요.')
        if step.image and not step.image.endswith('.png'):
            raise InputError('사진 형식이 올바르지 않습니다.')
        reasons = {same_units(normalize(value)): reason for value, reason in getattr(step, 'confirmed', {}).items()}
        used, asked = {}, set(reasons)

        def differs(value, message):
            asked.add(value)
            if value in reasons:
                used[value] = reasons[value]
            else:
                mismatches.append({'step': number, 'title': step.title, 'value': value, 'message': message})

        # Normalize equivalent torque units for comparison while preserving the saved text.
        compared = same_units(quote)
        for field in ('part', 'tool', 'spec', 'condition', 'direction', 'caution'):
            value = normalize(getattr(step, field))
            if value and value not in quote and same_units(value) not in compared:
                differs(same_units(value), f'{step.title}: {field} 항목에 원문 근거가 없습니다.')
        text = same_units(normalize(step.title + ' ' + step.detail))
        for value in asked:
            # 이미 따로 묻거나 확정한 값은 글 안에서 다시 묻지 않는다. ("45 N·m로"의 45)
            text, found = re.subn(rf'(?<![\d.,]){re.escape(value)}(?![A-Za-z\d]|[.,]\d)', ' ', text)
            if found and value in reasons:
                used[value] = reasons[value]
        stated = {match.strip() for match in re.findall(MEASURE, text)}
        supported = {match.strip() for match in re.findall(MEASURE, compared)}
        if any(value.endswith('N·m') and value not in supported for value in stated):
            if form_torques is None:
                form_torques = {form.locator: (normalize(form.quote), f'{form.torque} {form.unit}')
                                for form in form_steps(sections).values() if form.unit == 'N·m'}
            original, reading = form_torques.get(step.locator, ('', ''))
            if quote == original:
                supported.add(reading)
        for value in sorted(stated - supported):
            differs(value, f'{step.title}: 원문 근거에 없는 수치 또는 단위가 있습니다.')
        if reasons:
            step.confirmed = used  # 값이 바뀌어 더 쓰지 않는 확정은 남기지 않는다.
        if NEGATION.search(quote) and not NEGATION.search(step.detail + ' ' + step.caution):
            step.issues.append('원문의 금지·부정 표현을 확인하세요.')
        if missing_torque_unit(quote) or missing_torque_unit(normalize(step.spec)):
            step.issues.append('원문 또는 규격에서 단위가 빠진 토크 값을 확인하세요.')
        step.issues = list(dict.fromkeys(step.issues))
        key = (normalize(step.title).casefold(), normalize(step.condition).casefold())
        if step.spec:
            by_step.setdefault(key, []).append(step)
    if mismatches:
        unique = {(row['step'], row['value']): row for row in reversed(mismatches)}
        raise SourceMismatch(list(reversed(unique.values())))
    for group in by_step.values():
        if len({normalize(step.spec).casefold() for step in group}) > 1:
            for step in group:
                warning = '동일 작업과 적용 조건의 규격 표기가 서로 다릅니다.'
                if warning not in step.issues:
                    step.issues.append(warning)
    return [step.model_dump(mode='json') for step in steps]


def ai_flags(steps, only_held=False):
    return Counter(issue for step in steps for issue in ((step.get('holds') or {}) if only_held else step['issues'])
                   if issue.startswith(MANUAL_REVIEW_PREFIX))


def review(repo, files, manual, body, username=''):
    if manual['status'] in ('waiting', 'converting'):
        raise InputError('아직 변환 중입니다. 변환이 끝난 뒤 확인해 주세요.')
    if manual['status'] == 'unreadable':
        raise InputError('읽을 수 있는 지침서를 다시 등록해 주세요.')
    steps = ground(body.steps, manual['sections'], manual['assets'])
    # 보류한 채 빼고 승인하는 AI 검수 항목은 그대로 둔다. 없앤 항목은 먼저 저장해야 한다.
    if body.approve and ai_flags(manual['outline']) - ai_flags(steps, only_held=body.without_held is True):
        raise InputError('AI 검수 항목을 원문과 대조하고 확인을 저장한 뒤 승인해 주세요.')
    if body.approve and any(issue not in step['holds'] or not body.without_held for step in steps for issue in step['issues']):
        raise InputError('확인 필요 항목을 해결한 뒤 승인할 수 있습니다.')
    if body.approve and sum(step['ordered'] and not held(step) for step in steps) < 2:
        raise InputError('순서가 확인된 단계를 2개 이상 지정해 주세요.' if not any(map(held, steps)) else
                         '보류한 단계를 빼면 순서가 확인된 단계가 2개보다 적어 교육 자료를 만들 수 없습니다. 보류한 항목을 확인해 주세요.')
    status = 'approved' if body.approve else 'needs_review' if any(s['issues'] for s in steps) else 'draft'
    reviewed = time.time() if body.approve else None
    revision = body.revision + 1
    with repo.connect(write=True) as db:
        newer = db.execute("SELECT manual_id FROM manuals WHERE family=? AND created>? AND status='approved'",
                           (manual['family'], manual['created'])).fetchone()
        if newer:
            raise InputError('이미 승인된 후속 개정본이 있습니다.')
        changed = db.execute('UPDATE manuals SET outline=?, status=?, error=?, revision=revision+1, reviewed=? WHERE manual_id=? AND revision=?',
                             (dump(steps), status, '', reviewed, manual['id'], body.revision))
        if changed.rowcount != 1:
            raise InputError('다른 변경이 저장됐습니다. 화면을 새로고침해 주세요.')
        log.record(db, manual['id'], revision, username, manual['outline'], steps, approve=body.approve)
        db.execute("UPDATE courses SET status='stale' WHERE manual_id=? AND status IN ('review','published','generating')", (manual['id'],))
        db.execute(
            "UPDATE publication_requests SET status='superseded' WHERE status='pending' AND manual_id=?",
            (manual['id'],))
        if body.approve:
            db.execute('INSERT INTO approved_snapshots (manual_id, revision, outline, created) VALUES (?,?,?,?)',
                       (manual['id'], revision, dump(steps), reviewed))
            db.execute(
                '''UPDATE publication_requests SET status='superseded' WHERE status='pending' AND manual_id IN
                   (SELECT manual_id FROM manuals WHERE family=? AND created<?)''',
                (manual['family'], manual['created']))
            # MVP courses cover all approved steps and pin their source revision.
            db.execute("""UPDATE courses SET status='stale' WHERE status IN ('review','published','generating')
                          AND manual_id IN (SELECT manual_id FROM manuals WHERE family=? AND created<?)""",
                       (manual['family'], manual['created']))
            save_analysis(approved_analysis_path(files, manual['id'], revision),
                          approved_payload(manual, revision, reviewed, steps))
