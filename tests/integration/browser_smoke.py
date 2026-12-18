"""Run the synthetic WI-Sync web prototype flow against an already running loopback service."""
import os
from urllib.parse import urlparse

import pymupdf as fitz
from playwright.sync_api import expect, sync_playwright

BASE = 'http://127.0.0.1:8765'
sample_password = os.environ['WISYNC_ADMIN_PASSWORD']
browser_path = os.getenv('WISYNC_CHROMIUM') or None


def synthetic_pdf():
    document = fitz.open()
    page = document.new_page()
    lines = ['Synthetic panel work', '1. Place the panel on the bench.', '2. Align the bar inside the panel.',
             '3. Mark the fastened bolts.', '4. Fit the insulation cover.']
    for index, line in enumerate(lines):
        page.insert_text((72, 72 + index * 24), line, fontsize=12)
    return document.tobytes()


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

    # 첫 주소는 시제품 로그인 화면으로 옮겨집니다.
    page.goto(BASE)
    expect(page).to_have_url(f'{BASE}/assets/pages/prototype/index.html#/login')
    page.get_by_label('아이디').fill('admin')
    page.get_by_label('비밀번호').fill('wrong-password')
    page.get_by_role('button', name='로그인', exact=True).click()
    expect(page.locator('#error')).to_contain_text('확인해 주세요')
    page.get_by_label('비밀번호').fill(sample_password)
    page.get_by_role('button', name='로그인', exact=True).click()
    expect(page.get_by_role('heading', name='변환 작업')).to_be_visible()

    # 읽을 수 없는 PDF는 업로드 화면에 오류가 표시되어야 합니다.
    page.get_by_role('link', name='+ 새 매뉴얼 변환').click()
    page.locator('#file').set_input_files({'name': 'invalid.pdf', 'mimeType': 'application/pdf', 'buffer': b'not a PDF'})
    page.get_by_label('판').fill('1')
    page.get_by_label('개정일').fill('2026-12-16')
    page.get_by_role('button', name='업로드하고 정리 시작').click()
    expect(page.locator('#error')).not_to_be_empty()

    page.locator('#file').set_input_files({'name': 'synthetic.pdf', 'mimeType': 'application/pdf', 'buffer': synthetic_pdf()})
    page.get_by_label('매뉴얼 이름').fill('합성 판넬 작업')
    page.get_by_role('button', name='업로드하고 정리 시작').click()
    expect(page.get_by_role('heading', name='내용 확인')).to_be_visible()

    # 확인할 항목을 모두 처리한 뒤 승인하고 콘텐츠를 만듭니다.
    for _ in range(20):
        approve = page.get_by_role('button', name='승인하고 콘텐츠 만들기')
        if approve.count():
            break
        page.locator('.choice').first.click()
        page.get_by_role('button', name='확인하고 다음 항목').click()
        page.wait_for_timeout(300)
    approve.click()
    expect(page.get_by_role('heading', name='미리보기')).to_be_visible(timeout=40_000)
    expect(page.locator('video')).to_be_visible(timeout=40_000)
    page.get_by_role('button', name='퀴즈', exact=True).click()
    expect(page.locator('.preview-q').first).to_be_visible()

    page.get_by_role('link', name='변환 작업', exact=True).click()
    expect(page.get_by_text('확인 완료').first).to_be_visible()
    page.set_viewport_size({'width': 390, 'height': 840})
    assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
    page.get_by_role('link', name='로그아웃').click()
    expect(page.get_by_role('button', name='로그인', exact=True)).to_be_visible()
    assert not external, external
    assert not errors, errors
    print('PASS: real Chromium / login / upload / review / approve / video / quiz / mobile width')
    print('External browser requests:', len(external))
    browser.close()
