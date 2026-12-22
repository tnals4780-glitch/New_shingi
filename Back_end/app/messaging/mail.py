"""메일 보내기.

.env에 WISYNC_SMTP_HOST를 넣으면 그 메일 서버로 보낸다.
설정이 없으면 보내지 않고 데이터 폴더의 outbox.log와 서버 화면(로그)에 남긴다. 시험할 때 링크를 여기서 연다.
메일에는 작업 이름만 넣고 매뉴얼 내용은 넣지 않는다 (spec: screens-spec.js 내 정보 "기준").

  WISYNC_SMTP_HOST   메일 서버 주소 (예: smtp.company.co.kr)
  WISYNC_SMTP_PORT   기본 587
  WISYNC_SMTP_USER / WISYNC_SMTP_PASSWORD   로그인이 필요하면
  WISYNC_SMTP_FROM   보내는 사람 주소 (없으면 WISYNC_SMTP_USER)
  WISYNC_SMTP_TLS    1이면 STARTTLS (기본 1), ssl이면 처음부터 SSL(보통 465)
"""
import logging
import os
import smtplib
import time
from email.message import EmailMessage
from pathlib import Path
from queue import SimpleQueue
from threading import Lock, Thread, Event

LOGGER = logging.getLogger(__name__)
LOCK = Lock()


class DeliveryQueue:
    """Only detached message values enter this queue. Never pass a repository."""

    def __init__(self):
        self.pending = SimpleQueue()
        self.lock = Lock()
        self.worker = None
        self.closed = False
        self.expired = Event()

    def submit(self, folder, to, subject, text):
        with self.lock:
            if self.closed:
                LOGGER.warning('메일 큐 종료 후 발송 요청을 무시했습니다')
                return
            if self.worker is None:
                worker = Thread(target=self._deliver, name='mail-delivery', daemon=True)
                try:
                    worker.start()
                except RuntimeError:
                    LOGGER.exception('메일 작업 시작 실패')
                    return
                self.worker = worker
            self.pending.put((folder, to, subject, text))

    def _deliver(self):
        while (message := self.pending.get()) is not None:
            if self.expired.is_set():
                return
            try:
                send(*message)
            except Exception:
                LOGGER.exception('메일 전송 실패')

    def shutdown(self):
        with self.lock:
            self.closed = True
            if self.worker is None:
                return
            self.pending.put(None)
        # ThreadPoolExecutor would still join stuck SMTP calls at interpreter exit.
        try:
            timeout = float(os.getenv('WISYNC_MAIL_SHUTDOWN_SECONDS', '3'))
            if not 0 <= timeout <= 300:
                raise ValueError
        except ValueError:
            LOGGER.warning('메일 종료 대기 설정 오류로 기본값 3초를 사용합니다')
            timeout = 3
        self.worker.join(timeout)
        if self.worker.is_alive():
            self.expired.set()
            self.pending = SimpleQueue()
            self.pending.put(None)
            LOGGER.warning('메일 발송 종료 대기 %g초 초과, 남은 발송을 중단합니다', timeout)


def configured():
    return bool(os.getenv('WISYNC_SMTP_HOST', '').strip())


def send(folder, to, subject, text):
    """메일 한 통. 실패해도 예외를 밖으로 내지 않고 False를 돌려준다(메일 때문에 작업이 멈추지 않게)."""
    if not to:
        return False
    if not configured():
        line = f'[{time.strftime("%Y-%m-%d %H:%M:%S")}] 받는 사람: {to} | 제목: {subject}\n{text}\n\n'
        with LOCK:
            with open(Path(folder) / 'outbox.log', 'a', encoding='utf-8') as out:
                out.write(line)
        LOGGER.warning('메일 서버 설정이 없어 outbox.log에 남겼습니다: %s / %s', to, subject)
        return False
    message = EmailMessage()
    message['From'] = os.getenv('WISYNC_SMTP_FROM') or os.getenv('WISYNC_SMTP_USER', 'wisync@localhost')
    message['To'] = to
    message['Subject'] = subject
    message.set_content(text)
    host, port = os.environ['WISYNC_SMTP_HOST'].strip(), int(os.getenv('WISYNC_SMTP_PORT', '587'))
    tls = os.getenv('WISYNC_SMTP_TLS', '1')
    try:
        server = smtplib.SMTP_SSL(host, port, timeout=20) if tls == 'ssl' else smtplib.SMTP(host, port, timeout=20)
        with server:
            if tls == '1':
                server.starttls()
            if os.getenv('WISYNC_SMTP_USER'):
                server.login(os.environ['WISYNC_SMTP_USER'], os.getenv('WISYNC_SMTP_PASSWORD', ''))
            server.send_message(message)
        return True
    except (OSError, smtplib.SMTPException) as exc:
        LOGGER.warning('메일을 보내지 못했습니다: %s (%s)', to, type(exc).__name__)
        return False


# 알림 종류 → mail_prefs의 몇 번째 글자인지
TOPICS = {'review': 0, 'ready': 1, 'expiring': 2}


def notify_admins(repo, folder, topic, subject, text, owner='', *, deliver):
    """알림을 켠 관리자에게 보낸다. 작업은 올린 본인만 보므로 올린 사람에게만, 기록이 없는 예전 자료는 관리자 전체에게 보낸다."""
    index = TOPICS[topic]
    for user in repo.many("SELECT email, mail_prefs FROM users WHERE enabled=1 AND role='admin' AND email<>'' AND (?='' OR username=?)",
                          (owner, owner)):
        if user['mail_prefs'][index:index + 1] == '1':
            deliver(folder, user['email'], subject, text)
