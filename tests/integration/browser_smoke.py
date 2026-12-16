"""Run the synthetic WI-Sync flow against an already running loopback service."""
import os
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

BASE = 'http://127.0.0.1:8765'
sample_password = os.environ['WISYNC_ADMIN_PASSWORD']
browser_path = os.getenv('WISYNC_CHROMIUM') or None

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=browser_path, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1360, 'height': 900})
    external = []
    errors = []

    def watch(request):
        dst = urlparse(request.url)
        if dst.scheme in {'http', 'https'} and dst.netloc != '127.0.0.1:8765':
            external.append(request.url)

    page.on('request', watch)
    page.route('**/*', lambda route: route.continue_()
               if urlparse(route.request.url).netloc == '127.0.0.1:8765' else route.abort())
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(BASE)
    page.locator('#login-form').get_by_label('아이디').fill('admin')
    page.locator('#login-form').get_by_label('암호').fill(sample_password)
    page.get_by_role('button', name='로그인', exact=True).click()
    page.get_by_role('button', name='블루 테마').click()
    page.get_by_role('button', name='한 열 배치').click()
    expect(page.locator('html')).to_have_attribute('data-theme', 'blueprint')
    expect(page.locator('body')).to_have_class('layout-compact')
    # 등록 자체는 성공해도 읽을 수 없는 지침서라면 화면에 추출 실패가 표시되어야 합니다.
    upload = page.locator('#upload')
    upload.get_by_label('공정 이름').fill('합성 파일 검증')
    upload.get_by_label('개정 번호').fill('1')
    upload.get_by_label('지침서 파일').set_input_files({
        'name': 'invalid.pdf', 'mimeType': 'application/pdf', 'buffer': b'not a PDF',
    })
    upload.get_by_role('button', name='등록하고 정보 추출').click()
    expect(page.locator('#notice')).to_have_attribute('data-error', 'true')
    expect(page.locator('#notice')).not_to_contain_text('등록을 완료했습니다.')
    page.get_by_role('button', name='새 합성 예제 불러오기').click()
    page.get_by_role('button', name='원문 대조 완료 · 승인').click()
    page.get_by_role('button', name='영상·퀴즈·게임 생성').click()
    publish = page.get_by_role('button', name='승인하고 게시')
    expect(publish).to_be_visible(timeout=40_000)
    page.get_by_text('영상·퀴즈·게임을 원문과 대조했습니다.').check()
    publish.click()
    expect(page.get_by_text('게시됨', exact=True).first).to_be_visible()
    page.get_by_role('button', name='계정 관리',exact=True).click()
    expect(page.get_by_role('heading',name='교육 담당자·학습자 계정 추가')).to_be_visible()
    page.locator('#account-form').get_by_label('아이디').fill('training-learner')
    page.get_by_label('임시 암호').fill(sample_password)
    page.get_by_role('button', name='계정 추가').click()
    expect(page.get_by_role('status')).to_contain_text('만들었습니다')
    page.locator('#account-form').get_by_label('아이디').fill('training-educator')
    page.get_by_label('임시 암호').fill(sample_password)
    page.get_by_label('역할').select_option('educator')
    page.get_by_role('button', name='계정 추가').click()
    expect(page.get_by_role('status')).to_contain_text('training-educator')
    page.get_by_role('button', name='로그아웃').click()
    page.locator('#login-form').get_by_label('아이디').fill('training-educator')
    page.locator('#login-form').get_by_label('암호').fill(sample_password)
    page.get_by_role('button', name='로그인',exact=True).click()
    page.set_viewport_size({'width': 820, 'height': 1060})
    page.get_by_label('공정명 또는 작업 항목').fill('포장 라벨')
    page.get_by_role('button', name='검색', exact=True).click()
    page.get_by_role('button', name='교육 실행').click()
    expect(page.locator('video')).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
    page.get_by_role('button', name='로그아웃').click()
    page.locator('#login-form').get_by_label('아이디').fill('training-learner')
    page.locator('#login-form').get_by_label('암호').fill(sample_password)
    page.get_by_role('button', name='로그인',exact=True).click()
    page.get_by_role('button', name='학습하기').click()
    page.locator('video').evaluate('(video) => { video.muted = true; return video.play(); }')
    page.wait_for_function("() => document.querySelector('video').currentTime > 0.4")
    page.locator('video').evaluate('(video) => video.pause()')
    page.get_by_role('button', name='순서 확인').click()
    expect(page.locator('#play-game [data-feedback] h3')).to_be_visible()
    for row in page.locator('#play-quiz fieldset').all():
        row.get_by_role('radio').first.check()
    page.get_by_role('button', name='퀴즈 채점').click()
    expect(page.locator('#play-quiz [data-feedback] h3')).to_be_visible()
    page.locator('#play-quiz').get_by_role('link',name='작업 단계 2 복습').click()
    expect(page.locator('#step-2')).to_be_visible()
    page.get_by_role('button', name='내 학습 기록').click()
    expect(page.get_by_role('heading',name='학습 기록')).to_be_visible()
    assert page.locator('details.card').count() == 2
    page.set_viewport_size({'width':390,'height':840})
    assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
    assert not external, external
    assert not errors, errors
    print('PASS: real Chromium / video playback / game / quiz / account roles / results / mobile width')
    print('External browser requests:', len(external))
    browser.close()
