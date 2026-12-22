import asyncio
import logging
import os
from http import HTTPStatus
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from Back_end.app.agents.registry import GENERATORS, resolve
from Back_end.app.agents.video import encoding as codec
from Back_end.app.agents.video.theme import THEMES
from Back_end.app.agents.video.resources import settings
from Back_end.app.documents.extract import InputError
from ai.llm.local import LocalModel, OllamaClient
from Back_end.app.api.training import MAX_FILE, SessionBook, routes
from Back_end.app.api.auth import password_digest
from database.db.training import Repository, email_owners, invalidate_resets, normalize_email
from Back_end.schemas.training import Health
from Back_end.app.training.service import Training
from Back_end.app.training import retention

FRONTEND = Path(__file__).resolve().parents[2] / 'Front_end'
# 문구 없이 올라온 오류도 화면에 그대로 보여 줄 수 있게 한국어 detail로 바꿉니다.
DEFAULT_DETAIL = {404: '요청한 자료를 찾을 수 없습니다.', 405: '지원하지 않는 요청 방식입니다.'}


async def clean_expired(training):
    # 7일 보관이 끝난 작업을 켤 때와 그 뒤 주기적으로 지운다. WISYNC_AUTO_DELETE=0이면 지우지 않는다.
    every = max(60, int(os.getenv('WISYNC_SWEEP_SECONDS', '600')))
    while True:
        try:
            await asyncio.get_running_loop().run_in_executor(training.notifications, retention.sweep, training)
        except Exception:  # 지우기가 실패해도 서버는 계속 돈다. 다음 차례에 다시 한다.
            logging.getLogger(__name__).exception('자동 삭제 중 오류')
        await asyncio.sleep(every)


def create_app():
    @asynccontextmanager
    async def lifespan(app):
        directory = Path(os.getenv('WISYNC_DATA_DIR', 'data/private/wisync')).resolve()
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        assets = directory / 'media'
        assets.mkdir(exist_ok=True, mode=0o700)
        repo = Repository(directory / 'training.sqlite')
        repo.recover_interrupted_jobs()
        with repo.connect(write=True) as db:
            admin = db.execute("SELECT email FROM users WHERE username='admin'").fetchone()
            if not admin:
                password = os.getenv('WISYNC_ADMIN_PASSWORD', '')
                if len(password) < 12:
                    raise RuntimeError('WISYNC_ADMIN_PASSWORD에 12자 이상 암호를 설정해 주세요.')
                db.execute('INSERT INTO users (username, digest, role) VALUES (?,?,?)',
                           ('admin', password_digest(password), 'admin'))
            email = normalize_email(os.getenv('WISYNC_ADMIN_EMAIL', ''))
            if email and (not admin or not admin['email']):
                if email_owners(db, email):
                    logging.warning('이미 사용 중인 관리자 초기 이메일을 적용하지 않았습니다.')
                else:
                    invalidate_resets(db, 'admin')
                    db.execute("UPDATE users SET email=?, email_key=? WHERE username='admin'", (email, email))
        llm_name = os.getenv('WISYNC_MODEL', '').strip()
        client = OllamaClient if os.getenv('WISYNC_MODEL_API') == 'ollama' else LocalModel
        port = os.getenv('WISYNC_MODEL_PORT') or ('11435' if client is OllamaClient else '8080')
        model = client(int(port), llm_name) if llm_name else None
        vision_name = os.getenv('WISYNC_VISION_MODEL', '').strip()
        vision = OllamaClient(int(os.getenv('WISYNC_VISION_PORT', '11435')), vision_name) if vision_name else None
        renderer = settings()
        if os.getenv('WISYNC_ENABLE_VOICE') != '1':
            renderer = (renderer[0], '', '', *renderer[3:])
        if bool(renderer[1]) != bool(renderer[2]):
            raise RuntimeError('로컬 TTS 실행 파일과 음성 모델을 함께 설정해 주세요.')
        if renderer[2]:
            renderer = (renderer[0], renderer[1], str(Path(renderer[2]).resolve()), renderer[3], renderer[4])
        if renderer[4] not in THEMES:
            raise RuntimeError('지원하지 않는 영상 테마입니다.')
        try:
            encoding = codec.configured()
        except InputError as exc:
            raise RuntimeError(str(exc)) from None
        generators = {kind: resolve(kind, os.getenv(f'WISYNC_{kind.upper()}_GENERATOR', 'default'))
                      for kind in GENERATORS}
        pool = ThreadPoolExecutor(max_workers=1)
        notifications = ThreadPoolExecutor(max_workers=2, thread_name_prefix="notifications")
        app.state.training = Training(repo, assets, model, renderer, pool, generators,
                                      notifications=notifications, windows_voice=os.getenv('WISYNC_WINDOWS_TTS') == '1', vision=vision,
                                      encoding=encoding)
        app.state.sessions = SessionBook()
        app.state.training.drain_cleanup()
        app.state.training.resume_waiting()
        cleaner = asyncio.create_task(clean_expired(app.state.training))
        try:
            yield
        finally:
            cleaner.cancel()
            app.state.training.closing = True
            notifications.shutdown(wait=True)
            pool.shutdown(wait=True, cancel_futures=False)
            app.state.training.delivery.shutdown()

    app = FastAPI(title='WI-Sync', lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(InputError)
    async def invalid_input(request, exc):
        body = {'detail': str(exc)}
        # 게시 거절 등 원인을 구분해야 하는 오류는 code(원인)와 action(다음에 할 일)을 함께 보낸다.
        for field in ('code', 'action', 'mismatches'):
            if getattr(exc, field, None):
                body[field] = getattr(exc, field)
        return JSONResponse(body, status_code=422)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        return JSONResponse({'detail': '필수 입력과 형식을 확인해 주세요.'}, status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request, exc):
        # 오류 바디는 항상 {"detail": "화면에 보여 줄 문장"} (spec: PM/docs/WEB_API.md#2. 공통 규칙)
        detail = exc.detail
        if not isinstance(detail, str) or detail == HTTPStatus(exc.status_code).phrase:
            detail = DEFAULT_DETAIL.get(exc.status_code, '요청을 처리하지 못했습니다.')
        return JSONResponse({'detail': detail}, status_code=exc.status_code, headers=getattr(exc, 'headers', None))

    @app.middleware('http')
    async def security(request, call_next):
        if request.method not in {'GET', 'HEAD', 'OPTIONS'}:
            origin = request.headers.get('origin')
            expected = os.getenv('WISYNC_ORIGIN', f'{request.url.scheme}://{request.url.netloc}')
            if (origin and origin != expected) or request.headers.get('sec-fetch-site') == 'cross-site':
                return JSONResponse({'detail': '다른 사이트에서 보낸 요청을 허용하지 않습니다.'}, status_code=403)
        if request.headers.get('content-type', '').startswith('multipart/form-data'):
            try:
                length = int(request.headers.get('content-length', '0'))
            except ValueError:
                length = 0
            if not 0 < length <= MAX_FILE + 65536:
                return JSONResponse({'detail': '요청은 50 MB 이하의 파일을 포함해야 합니다.'}, status_code=413)
        response = await call_next(request)
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'no-referrer'
        response.headers['Content-Security-Policy'] = ("default-src 'self'; img-src 'self'; media-src 'self'; "
                                                       "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        return response

    @app.get('/', include_in_schema=False)
    def home():
        return RedirectResponse('/assets/pages/prototype/index.html#/login')

    @app.get('/api/health', response_model=Health, status_code=200)
    def health(request: Request, response: Response):
        # 로그인 없이 서버 기동 여부만 알려 줍니다. 계정·자료 정보는 넣지 않습니다.
        # spec: Back_end/prompts/fastapi.md#5단계: 검증
        training = request.app.state.training
        response.headers['X-WISync-Dashboard'] = 'manual-delete-v1'
        return {'status': 'ok', 'mode': 'local' if training.model else 'demo'}

    # 화면과 API를 같은 주소로 제공해 세션 쿠키와 브라우저 보안 정책을 함께 적용합니다.
    app.include_router(routes, prefix='/api')
    for path in ('pages', 'styles', 'services', 'components'):
        app.mount(f'/assets/{path}', StaticFiles(directory=FRONTEND / path), name=path)
    return app


app = create_app()
