"""검수 기록: 누가 언제 어떤 값을 골랐는지 저장하고 검수기록.csv로 내보낸다.

화면이 보낸 설명을 믿지 않고, 저장하기 전 단계와 저장한 단계를 서버에서 비교해 남긴다.
"""
import csv
import io
import time
from difflib import SequenceMatcher

from Back_end.app.reviews.holds import held

FIELDS = {'title': '작업 제목', 'detail': '작업 설명', 'part': '부품', 'tool': '공구', 'spec': '규격',
          'condition': '적용 조건', 'direction': '방향', 'caution': '주의사항', 'locator': '원문 위치',
          'quote': '원문 근거', 'image': '사진', 'roi': '표시 위치', 'ordered': '작업 순서 확인'}
HEAD = ['일시', '사람', '한 일', '단계', '작업', '확인 항목', '이전 값', '고른 값', '사유', '원문 위치']


def add(db, manual, revision, username, action, *, number=None, step=None, **values):
    step = step or {}
    db.execute('''INSERT INTO review_log (manual_id,revision,created,actor_username,action,step,title,item,old_value,new_value,reason,locator)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)''',
               (manual, revision, time.time(), username, action, number, step.get('title', ''), values.get('item', ''),
                values.get('old', ''), values.get('new', ''), values.get('reason', ''), step.get('locator', '')))


def pairs(old, new):
    """이전 단계와 새 단계를 짝짓는다. 중간에 단계를 넣거나 빼도 다른 단계와 비교하지 않게 한다."""
    if len(old) == len(new):
        return list(zip(range(len(old)), range(len(new))))
    keys = [[(step['locator'], step['quote']) for step in steps] for steps in (old, new)]
    matched = []
    for tag, a1, a2, b1, b2 in SequenceMatcher(None, *keys, autojunk=False).get_opcodes():
        same = min(a2 - a1, b2 - b1)
        matched += [(a1 + i, b1 + i) for i in range(same)]
        matched += [(i, None) for i in range(a1 + same, a2)] + [(None, i) for i in range(b1 + same, b2)]
    return matched


def shown(value):
    return {True: '예', False: '아니요', None: ''}.get(value, value) if not isinstance(value, (list, tuple)) else ', '.join(map(str, value))


def record(db, manual, revision, username, old, new, *, approve=False):
    def write(action, number, step, **values):
        add(db, manual, revision, username, action, number=number, step=step, **values)

    for before, after in pairs(old, new):
        if after is None:
            write('단계 삭제', before + 1, old[before], old=old[before]['detail'])
            continue
        step, number = new[after], after + 1
        previous = old[before] if before is not None else {}
        if before is None:
            write('단계 추가', number, step, new=step['detail'])
            changed = []
        else:
            changed = [field for field in FIELDS if (previous.get(field) or '') != (step.get(field) or '')]
        was = '\n'.join(f'{FIELDS[field]}: {shown(previous.get(field))}' for field in changed)
        now = '\n'.join(f'{FIELDS[field]}: {shown(step.get(field))}' for field in changed)
        solved = [issue for issue in previous.get('issues', []) if issue not in step['issues']]
        for issue in solved:
            write('값 고름' if changed else '그대로 쓰기로 확인', number, step, item=issue, old=was,
                  new=now or step.get('spec') or step['detail'])
        if changed and not solved:
            write('내용 수정', number, step, old=was, new=now)
        holds, held_before = step.get('holds') or {}, previous.get('holds') or {}
        for issue, reason in holds.items():
            if held_before.get(issue) != reason:
                write('보류', number, step, item=issue, reason=reason)
        for issue in held_before:
            if issue not in holds and issue in step['issues']:
                write('보류 풀기', number, step, item=issue)
        confirmed, confirmed_before = step.get('confirmed') or {}, previous.get('confirmed') or {}
        for value, reason in confirmed.items():
            if confirmed_before.get(value) != reason:
                write('원문과 다른 값 확정', number, step, new=value, reason=reason)
    if approve:
        skipped = [str(i) for i, step in enumerate(new, 1) if held(step)]
        write('승인', None, None, item=f'보류한 {", ".join(skipped)}단계는 빼고 승인' if skipped else '')


def rows(repo, manual):
    return repo.many('''SELECT revision,created,actor_username AS username,action,step,title,item,old_value,new_value,
                        reason,locator FROM review_log WHERE manual_id=? ORDER BY review_log_id''', (manual,))


def guard(value):
    # 엑셀이 수식으로 읽지 않게 한다. 학습 결과 CSV와 같은 방식.
    text = str(value if value is not None else '')
    return "'" + text if text.startswith(('=', '+', '-', '@', '\t', '\r')) else text


def as_csv(repo, manual):
    out = io.StringIO(newline='')
    table = csv.writer(out)
    table.writerow(HEAD)
    for row in rows(repo, manual):
        when = time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(row['created']))
        table.writerow([guard(value) for value in (when, row['username'], row['action'], row['step'], row['title'], row['item'],
                                                   row['old_value'], row['new_value'], row['reason'], row['locator'])])
    return out.getvalue().encode('utf-8-sig')
