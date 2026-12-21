"""Run the team UI flow against a loopback server backed by a disposable DB."""
import os
import secrets
import re
import tempfile
from pathlib import Path
from zipfile import ZipFile
from urllib.parse import urlparse

import pymupdf
from playwright.sync_api import expect, sync_playwright

port = int(os.getenv('WISYNC_BROWSER_TEST_PORT', '8765'))
BASE = f'http://127.0.0.1:{port}'
password = os.environ['WISYNC_ADMIN_PASSWORD']


with pymupdf.open() as pdf:
    page = pdf.new_page()
    lines = ('색종이를 준비합니다.', '색깔별로 분류합니다.', '카드 수를 기록합니다.')
    for index, line in enumerate(lines, 1):
        page.insert_text((42, 45 + index * 25), f'{index}. {line}', fontname='korea')
    raw = pdf.tobytes()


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
    expect(page.locator('#checked')).to_be_visible(timeout=45000)
    page.locator('#checked').check()
    page.locator('#done').click()
    with page.expect_download() as download:
        page.locator('#download').click()
    with tempfile.TemporaryDirectory() as folder:
        with ZipFile(download.value.path()) as archive:
            assert b'2026-12-17' in archive.read('course.js')
            archive.extractall(folder)
        offline = browser.new_page()
        offline.on('pageerror', lambda error: errors.append(str(error)))
        offline.context.set_offline(True)
        offline.goto((Path(folder) / 'index.html').as_uri())
        offline.locator('#newNo').fill('2026001')
        offline.locator('#newName').fill('test')
        offline.locator('#go').click()
        offline.get_by_text('사전 평가 후 교육 시작').click()

        def solve_quiz():
            expect(offline.locator('[data-o]').first).to_be_visible()
            for index in range(offline.evaluate('courseQuiz.length')):
                answer = offline.evaluate('i => courseQuiz[i].a', index)
                offline.locator('[data-o]').filter(has_text=re.compile('^' + re.escape(answer) + '$')).click()
                offline.locator('#next').click()

        solve_quiz()
        offline.locator('video').evaluate('v => { v.muted=true; v.playbackRate=16; return v.play() }')
        offline.locator('#next').click(timeout=20000)
        expect(offline.locator('[data-b]').first).to_be_visible()
        for index in range(offline.locator('[data-b]').count()):
            offline.locator(f'[data-b="{index}"]').click()
        offline.locator('#next').click()
        solve_quiz()
        expect(offline.locator('#nextCourse')).to_be_enabled()
        with offline.expect_download():
            offline.locator('#export').click()
        offline.close()
    learner = 'test-' + secrets.token_hex(5)
    assert page.request.post(BASE + '/api/learners', data={'username':learner, 'password':password}).ok
    page.locator('#logout').click()
    page.locator('#email').fill(learner)
    page.locator('#pw').fill(password)
    page.locator('#submit').click()
    page.locator('[data-course]').first.click()
    page.locator('video').evaluate('v => { v.muted=true; v.playbackRate=16; return v.play() }')
    page.locator('#next').click(timeout=20000)
    expect(page.locator('[data-b]').first).to_be_visible()
    for index in range(page.locator('[data-b]').count()):
        page.locator(f'[data-b="{index}"]').click()
    page.locator('#next').click()
    expect(page.locator('[data-o]').first).to_be_visible()
    for index in range(page.evaluate('courseQuiz.length')):
        page.locator('[data-o]').first.click()
        page.locator('#next').click()
    expect(page.locator('#nextCourse')).to_be_visible()
    page.locator('.logo').click()
    expect(page.locator('#published p')).to_have_count(2)
    page.locator('#logout').click()
    expect(page.locator('#email')).to_be_visible()
    assert not external, external
    assert not errors, errors
    print('PASS: 39 admin / PDF / review / JSON / publish / ZIP / offline MP4 / game / quiz / CSV')
    browser.close()
