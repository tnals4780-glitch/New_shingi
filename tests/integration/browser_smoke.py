"""Run the team UI flow against a loopback server backed by a disposable DB."""
import os
import re
import secrets
from urllib.parse import urlparse
from zipfile import ZipFile

import pymupdf
from playwright.sync_api import expect, sync_playwright

port = int(os.getenv('WISYNC_BROWSER_TEST_PORT', '8765'))
BASE = f'http://127.0.0.1:{port}'
password = os.environ['WISYNC_ADMIN_PASSWORD']
learner = 'smoke-' + secrets.token_hex(4)

with pymupdf.open() as pdf:
    page = pdf.new_page()
    lines = ('색종이를 준비합니다.', '색깔별로 분류합니다.', '카드 수를 기록합니다.')
    for index, line in enumerate(lines, 1):
        page.insert_text((42, 45 + index * 25), f'{index}. {line}', fontname='korea')
    raw = pdf.tobytes()


def synthetic_pdf():
    document = pymupdf.open()
    page = document.new_page()
    lines = ['Synthetic panel work', '1. Place the panel on the bench.', '2. Align the bar inside the panel.',
             '3. Mark the fastened bolts.', '4. Fit the insulation cover.']
    for index, line in enumerate(lines):
        page.insert_text((72, 72 + index * 24), line, fontsize=12)
    return document.tobytes()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv('WISYNC_CHROMIUM') or None)
    page = browser.new_page(viewport={'width': 1140, 'height': 850})
    errors = []
    external = []

    def route_request(route):
        destination = urlparse(route.request.url)
        if destination.netloc == f'127.0.0.1:{port}':
            route.continue_()
        else:
            external.append(route.request.url)
            route.abort()

    page.route('**/*', route_request)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(BASE)
    expect(page).to_have_url(f'{BASE}/assets/pages/prototype/index.html#/login')

    expect(page.locator('link[href^="../../styles/prototype-theme-ibm.css"]')).to_have_count(1)
    page.get_by_label('아이디').fill('admin')
    page.get_by_label('비밀번호').fill('wrong-password')
    page.get_by_role('button', name='로그인', exact=True).click()
    expect(page.locator('#error')).to_contain_text('확인해 주세요')
    page.get_by_label('비밀번호').fill(password)
    page.get_by_role('button',name='로그인',exact=True).click()
    page.get_by_role('link', name='계정 관리').click()
    page.get_by_label('아이디').fill(learner)
    page.get_by_label('임시 암호').fill(password)
    page.get_by_role('button', name='계정 추가').click()
    expect(page.get_by_role('status')).to_contain_text(learner)
    page.get_by_role('link', name='변환 작업').click()
    page.get_by_role('link',name='+ 새 매뉴얼 변환').click()
    page.locator('#approve').check()
    page.locator('#file').set_input_files({'name': 'invalid.pdf', 'mimeType': 'application/pdf', 'buffer': b'not a PDF'})
    page.get_by_label('판', exact=True).fill('1')
    page.get_by_label('개정일').fill('2026-12-16')
    page.get_by_role('button', name='업로드하고 정리 시작').click()
    expect(page.locator('#error')).not_to_be_empty()

    page.locator('#file').set_input_files(dict(name='demo.pdf',mimeType='application/pdf',buffer=raw))
    page.get_by_label('판',exact=True).fill('A')
    page.get_by_label('개정일').fill('2026-12-17')
    page.get_by_role('button',name='업로드하고 정리 시작').click()
    expect(page.get_by_role('heading',name='내용 확인')).to_be_visible()
    page.get_by_role('link',name='전체 내용 보기·수정',exact=True).click()
    page.get_by_label('작업 제목').fill('검수한 색종이 준비')
    page.get_by_role('button',name='검토 저장').click()
    expect(page.get_by_text('검토 내용을 저장했습니다.')).to_be_visible()
    page.get_by_role('link',name='내용 확인으로 돌아가기').click()
    with page.expect_response(lambda response:response.request.method=='PUT' and response.url.endswith('/review')) as review:
        page.get_by_role('button',name='승인하고 콘텐츠 만들기').click()
    assert review.value.ok, review.value.text()
    approved=review.value.json()
    assert approved['analysis_available']
    approved_file=page.request.get(f"{BASE}/api/manuals/{approved['id']}/analysis.json").json()
    assert approved_file['outline'][0]['title']=='검수한 색종이 준비'
    expect(page.get_by_role('link',name='교육 영상 재생',exact=True)).to_be_visible(timeout=20000)
    expect(page.get_by_role('link',name='미니게임 실행',exact=True)).to_be_visible()
    expect(page.get_by_role('link',name='퀴즈 풀기',exact=True)).to_be_visible()
    page.locator('#publish-check').check()
    page.get_by_role('button',name='승인하고 게시',exact=True).click()
    expect(page.get_by_text('게시됨',exact=True)).to_be_visible()
    page.get_by_role('link', name='교육 패키지 다운로드').click()
    with page.expect_download() as download:
        page.locator('#download').click()
    with ZipFile(download.value.path()) as archive:
        assert b'2026-12-17' in archive.read('course.js')
        assert 'lesson.mp4' in archive.namelist()
    page.locator('a[href="#/preview"]').click()
    page.get_by_role('link',name='교육 영상 재생',exact=True).click()
    page.locator('video').evaluate('(video)=>{video.muted=true;return video.play()}')
    expect(page.locator('[data-video-time]')).to_have_text(re.compile(r'0:0[1-9] / '))
    page.get_by_role('link', name='미니게임으로').click()
    expect(page.locator('.game-card').first).to_be_visible()
    page.get_by_role('link', name='퀴즈', exact=True).click()
    expect(page.locator('[data-choice]').first).to_be_visible()
    page.get_by_role('link', name='학습 기록').click()
    expect(page.get_by_role('heading', name='학습 기록')).to_be_visible()
    page.get_by_role('link', name='변환 작업', exact=True).click()
    expect(page.get_by_text('확인 완료').first).to_be_visible()
    page.get_by_role('link', name='+ 새 매뉴얼 변환').click()
    page.locator('#approve').check()
    page.locator('#file').set_input_files({'name': 'synthetic.pdf', 'mimeType': 'application/pdf', 'buffer': synthetic_pdf()})
    page.get_by_label('판', exact=True).fill('1')
    page.get_by_label('개정일').fill('2026-12-16')
    page.get_by_label('매뉴얼 이름').fill('합성 판넬 작업')
    page.get_by_role('button', name='업로드하고 정리 시작').click()
    expect(page.get_by_role('heading', name='내용 확인')).to_be_visible()

    # 확인할 항목을 모두 처리한 뒤 승인하고 콘텐츠를 만듭니다.
    approve = page.get_by_role('button', name='승인하고 콘텐츠 만들기')
    choice = page.locator('.choice').first
    for _ in range(20):
        expect(approve.or_(choice).first).to_be_visible()
        if approve.count():
            break
        choice.click()
        page.get_by_role('button', name=re.compile('확인하고 다음 항목|원문 대조 확인 저장')).click()
        expect(page.locator('#next:enabled')).to_have_count(0)
    approve.click()
    expect(page.get_by_role('heading', name='미리보기')).to_be_visible(timeout=40_000)
    expect(page.locator('video')).to_be_visible(timeout=40_000)
    page.get_by_role('button', name='퀴즈', exact=True).click()
    expect(page.locator('.preview-q').first).to_be_visible()

    page.get_by_role('link', name='변환 작업', exact=True).click()
    expect(page.get_by_text('확인 완료').first).to_be_visible()
    page.get_by_role('link', name='로그아웃').click()
    page.get_by_label('아이디').fill(learner)
    page.get_by_label('비밀번호').fill(password)
    page.get_by_role('button', name='로그인', exact=True).click()
    page.get_by_role('link', name='강좌 열기').first.click()
    page.get_by_role('link', name='미니게임', exact=True).click()
    expect(page.locator('.game-card').first).to_be_visible()
    for card in page.locator('.game-card').all():
        card.click()
    page.get_by_role('button', name='순서 확인').click()
    expect(page.get_by_role('heading', name='미니게임 점수', exact=False)).to_be_visible()
    page.get_by_role('link', name='퀴즈', exact=True).click()
    expect(page.locator('[data-choice]').first).to_be_visible()
    while True:
        page.locator('[data-choice]').first.click()
        next_question = page.get_by_role('button', name='다음 문제')
        if not next_question.count():
            break
        next_question.click()
    page.get_by_role('button', name='퀴즈 채점').click()
    expect(page.get_by_role('heading', name='퀴즈 점수', exact=False)).to_be_visible()
    page.get_by_role('link', name='학습 기록').click()
    expect(page.locator('#learning-results details')).to_have_count(2)
    page.set_viewport_size({'width': 390, 'height': 840})
    assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
    page.get_by_role('link', name='로그아웃').click()
    expect(page.get_by_role('button', name='로그인', exact=True)).to_be_visible()
    assert not external, external
    assert not errors, errors
    print('PASS: team admin login / PDF upload / review edit / approved JSON / MP4 / quiz / publish')
    browser.close()
