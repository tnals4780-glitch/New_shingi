"""7일 보관 후 자동 삭제.

규칙 (spec: Front_end/pages/prototype/screens-spec.js 홈·다운로드 "기준")
- 올린 날부터 7일 안에 결과물을 받지 않으면 삭제한다.
- 받으면 처음 받은 날부터 7일 뒤 삭제한다. "다시 받기"는 기간을 늘리지 않는다.
- 확인 중(draft·needs_review)인 작업은 받기 전에 한 번 7일 연장할 수 있다.
- 지울 때는 홈의 "삭제"와 같이 지침서·강좌·학습 기록·파일을 모두 지운다.
"""
import logging
import os
import time

from Back_end.app.documents.extract import InputError
from Back_end.app.messaging import mail

LOGGER = logging.getLogger(__name__)
DAY = 24 * 3600
KEEP = 7 * DAY
REVIEWING = ('draft', 'needs_review')


def enabled():
    return os.getenv('WISYNC_AUTO_DELETE', '1') != '0'


def expires(row):
    """삭제 예정 시각(초). 받은 적이 있으면 받은 날 기준, 아니면 올린 날 기준 + 연장."""
    if row.get('downloaded'):
        return row['downloaded'] + KEEP
    start = row.get('kept_from') or row['created']
    return start + KEEP + (KEEP if row.get('extended') else 0)


def describe(row, now=None):
    """화면에 보낼 보관 정보: 삭제 예정 시각, 남은 날, 연장 가능 여부."""
    now = time.time() if now is None else now
    end = expires(row)
    left = max(0, end - now)
    return {
        'expires': end,
        'days_left': int(-(-left // DAY)),  # 올림: 23시간 남았으면 1일
        'can_extend': row.get('status') in REVIEWING and not row.get('downloaded') and not row.get('extended'),
        'auto_delete': enabled(),
    }


def mark_downloaded(repo, manual_id):
    repo.execute('UPDATE manuals SET downloaded=?, warned=NULL WHERE manual_id=? AND downloaded IS NULL', (time.time(), manual_id))


def extend(repo, manual_id):
    with repo.connect(write=True) as db:
        row = db.execute('SELECT status, downloaded, extended FROM manuals WHERE manual_id=?', (manual_id,)).fetchone()
        if not row:
            raise LookupError('지침서를 찾을 수 없습니다.')
        if row['extended']:
            raise InputError('7일 연장은 한 번만 할 수 있습니다.')
        if row['downloaded'] or row['status'] not in REVIEWING:
            raise InputError('확인 중인 작업만 7일 연장할 수 있습니다.')
        db.execute('UPDATE manuals SET extended=1, warned=NULL WHERE manual_id=?', (manual_id,))


def sweep(training, now=None):
    """보관 기간이 지난 작업을 지운다. 콘텐츠를 만드는 중이면 끝난 뒤 다음 차례에 지운다."""
    if not enabled():
        return []
    training.drain_cleanup()
    now = time.time() if now is None else now
    rows = training.repo.many('''SELECT manual_id AS id, process, version, status, created, kept_from, downloaded, extended, warned,
                                     owner_username AS owner FROM manuals''')
    removed = []
    for row in rows:
        if expires(row) > now:
            if expires(row) - now <= DAY and not row['warned']:
                training.repo.execute('UPDATE manuals SET warned=? WHERE manual_id=?', (now, row['id']))
                mail.notify_admins(training.repo, training.files.parent, 'expiring',
                                   f'[WI-Sync] 내일 자동 삭제: {row["process"]}',
                                   f'"{row["process"]} · {row["version"]}" 작업이 하루 뒤 서버에서 자동으로 지워져요. '
                                   '필요하면 지금 결과물을 받거나, 확인 중인 작업은 7일 연장해 주세요.', row['owner'], deliver=training.delivery.submit)
            continue
        try:
            training.delete_manual(row['id'])
            removed.append(row['id'])
        except (LookupError, InputError):
            continue
    if removed:
        LOGGER.info('보관 기간이 지난 작업 %d개를 자동 삭제했습니다.', len(removed))
    return removed
