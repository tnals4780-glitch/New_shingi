import re
import time

from Back_end.app.documents.extract import InputError
from database.db.training import dump

MEASURE = re.compile(r'\d+(?:[.,]\d+)?(?:\s*(?:N[·./* -]?m|mm|cm|kgf(?:[·.* -]?cm)?|kg|V|A|개|초)\b)?', re.I)
TORQUE = re.compile(r'(?i)(?:토크|torque)\s*[:：]?\s*\d')
UNIT = re.compile(r'(?i)(?:n\s*[·⋅./*-]?\s*m|kgf\s*[·⋅.*-]?\s*(?:cm|m))\b')
NEGATION = re.compile(r'금지|하지\s*마|하지\s*않|\b(?:not|never|no)\b', re.I)


def normalize(value):
    return ' '.join(value.split())


# 같은 토크 단위의 다른 표기(27.44 N/M, 27.44N.m, 27.44 Nm)를 27.44 N·m 하나로 맞춰 비교한다.
# 원문과 저장값은 바꾸지 않고, 근거 대조할 때만 쓴다.
TORQUE_UNIT = re.compile(r'(?i)(\d)\s*N\s*[·⋅./*-]?\s*m(?![a-z])')


def same_units(value):
    return TORQUE_UNIT.sub(lambda m: m.group(1) + ' N·m', value)


def ground(steps, sections, assets):
    sources = {part['locator']: normalize(part['text']) for part in sections}
    names = {asset['name'] for asset in assets}
    by_step = {}
    for step in steps:
        quote = normalize(step.quote)
        if quote not in sources.get(step.locator, ''):
            raise InputError('근거 문구가 지정한 원문 위치에 없습니다.')
        if step.image and step.image not in names:
            raise InputError('해당 지침서에 등록된 사진을 선택해 주세요.')
        if step.image and not step.image.endswith('.png'):
            raise InputError('사진 형식이 올바르지 않습니다.')
        # Technical fields keep their wording and unit exactly as the source.
        compared = same_units(quote)
        for field in ('part', 'tool', 'spec', 'condition', 'direction', 'caution'):
            value = normalize(getattr(step, field))
            if value and value not in quote and same_units(value) not in compared:
                raise InputError(f'{step.title}: {field} 항목에 원문 근거가 없습니다.')
        stated = re.findall(MEASURE, same_units(normalize(step.title + ' ' + step.detail)))
        supported = set(re.findall(MEASURE, compared))
        if any(value.strip() not in {match.strip() for match in supported} for value in stated):
            raise InputError(f'{step.title}: 원문 근거에 없는 수치 또는 단위가 있습니다.')
        if NEGATION.search(quote) and not NEGATION.search(step.detail + ' ' + step.caution):
            step.issues.append('원문의 금지·부정 표현을 확인하세요.')
        if (TORQUE.search(quote) or TORQUE.search(step.spec)) and not UNIT.search(quote):
            step.issues.append('토크 값의 단위가 원문 근거에 없습니다.')
        step.issues = list(dict.fromkeys(step.issues))
        key = (normalize(step.title).casefold(), normalize(step.condition).casefold())
        if step.spec:
            by_step.setdefault(key, []).append(step)
    for group in by_step.values():
        if len({normalize(step.spec).casefold() for step in group}) > 1:
            for step in group:
                warning = '동일 작업과 적용 조건의 규격 표기가 서로 다릅니다.'
                if warning not in step.issues:
                    step.issues.append(warning)
    return [step.model_dump(mode='json') for step in steps]


def review(repo, manual, body):
    if manual['status'] == 'unreadable':
        raise InputError('읽을 수 있는 지침서를 다시 등록해 주세요.')
    steps = ground(body.steps, manual['sections'], manual['assets'])
    if body.approve and any(step['issues'] for step in steps):
        raise InputError('확인 필요 항목을 해결한 뒤 승인할 수 있습니다.')
    if body.approve and sum(step['ordered'] for step in steps) < 2:
        raise InputError('순서가 확인된 단계를 2개 이상 지정해 주세요.')
    status = 'approved' if body.approve else 'needs_review' if any(s['issues'] for s in steps) else 'draft'
    with repo.connect(write=True) as db:
        newer = db.execute("SELECT id FROM manuals WHERE family=? AND created>? AND status='approved'",
                           (manual['family'], manual['created'])).fetchone()
        if newer:
            raise InputError('이미 승인된 후속 개정본이 있습니다.')
        changed = db.execute('UPDATE manuals SET outline=?, status=?, error=?, revision=revision+1, reviewed=? WHERE id=? AND revision=?',
                             (dump(steps), status, '', time.time() if body.approve else None, manual['id'], body.revision))
        if changed.rowcount != 1:
            raise InputError('다른 변경이 저장됐습니다. 화면을 새로고침해 주세요.')
        db.execute("UPDATE courses SET status='stale' WHERE manual=? AND status IN ('review','published','generating')", (manual['id'],))
        db.execute(
            "UPDATE publication_requests SET status='superseded' WHERE status='pending' AND manual=?",
            (manual['id'],))
        if body.approve:
            db.execute('INSERT INTO approved_snapshots VALUES (?,?,?,?)',
                       (manual['id'], body.revision + 1, dump(steps), time.time()))
            db.execute(
                '''UPDATE publication_requests SET status='superseded' WHERE status='pending' AND manual IN
                   (SELECT id FROM manuals WHERE family=? AND created<?)''',
                (manual['family'], manual['created']))
            # MVP courses cover all approved steps and pin their source revision.
            db.execute("""UPDATE courses SET status='stale' WHERE status IN ('review','published','generating')
                          AND manual IN (SELECT id FROM manuals WHERE family=? AND created<?)""",
                       (manual['family'], manual['created']))
