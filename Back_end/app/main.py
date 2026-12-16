import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from Back_end.app.agents.registry import GENERATORS, resolve
from Back_end.app.agents.video.theme import THEMES
from Back_end.app.documents.extract import InputError
from ai.llm.local import LocalModel
from Back_end.app.api.training import MAX_FILE, SessionBook, routes
from Back_end.app.api.auth import password_digest
from database.db.training import Repository
from Back_end.app.training.service import Training

FRONTEND = Path(__file__).resolve().parents[2] / 'Front_end'


def create_app():
    @asynccontextmanager
    async def lifespan(app):
        password = os.getenv('WISYNC_ADMIN_PASSWORD', '')
        if len(password) < 12:
            raise RuntimeError('WISYNC_ADMIN_PASSWORD에 12자 이상 암호를 설정해 주세요.')
        directory = Path(os.getenv('WISYNC_DATA_DIR', 'data/private/wisync')).resolve()
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        assets = directory / 'media'
        assets.mkdir(exist_ok=True, mode=0o700)
        repo = Repository(directory / 'training.sqlite')
        if not repo.one("SELECT username FROM users WHERE username='admin'"):
            repo.execute('INSERT INTO users VALUES (?,?,?)', ('admin', password_digest(password), 'admin'))
        llm_name = os.getenv('WISYNC_MODEL', '').strip()
        model = LocalModel(int(os.getenv('WISYNC_MODEL_PORT', '8080')), llm_name) if llm_name else None
        renderer = (os.getenv('WISYNC_FFMPEG', 'ffmpeg'), os.getenv('WISYNC_PIPER'),
                    os.getenv('WISYNC_VOICE_MODEL'),
                    os.getenv('WISYNC_FONT', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'),
                    os.getenv('WISYNC_VIDEO_THEME', 'default'))
        if bool(renderer[1]) != bool(renderer[2]):
            raise RuntimeError('로컬 TTS 실행 파일과 음성 모델을 함께 설정해 주세요.')
        if renderer[2]:
            renderer = (renderer[0], renderer[1], str(Path(renderer[2]).resolve()), renderer[3], renderer[4])
        if renderer[4] not in THEMES:
            raise RuntimeError('지원하지 않는 영상 테마입니다.')
        generators = {kind: resolve(kind, os.getenv(f'WISYNC_{kind.upper()}_GENERATOR', 'default'))
                      for kind in GENERATORS}
        pool = ThreadPoolExecutor(max_workers=1)
        app.state.training = Training(repo, assets, model, renderer, pool, generators)
        app.state.sessions = SessionBook()
        try:
            yield
        finally:
            pool.shutdown(wait=True, cancel_futures=False)

    app = FastAPI(title='WI-Sync', lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(InputError)
    async def invalid_input(request, exc):
        return JSONResponse({'detail': str(exc)}, status_code=422)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        return JSONResponse({'detail': '필수 입력과 형식을 확인해 주세요.'}, status_code=422)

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
                return JSONResponse({'detail': '요청은 16 MB 이하의 파일을 포함해야 합니다.'}, status_code=413)
        response = await call_next(request)
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'no-referrer'
        response.headers['Content-Security-Policy'] = ("default-src 'self'; img-src 'self'; media-src 'self'; "
                                                       "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        return response

    @app.get('/', include_in_schema=False)
    def home():
        # 첫 화면 = 웹 시제품(로그인부터). 시제품이 상대 경로(../../styles)를 써서 파일을 직접 주지 않고 주소를 옮긴다.
        return RedirectResponse('/assets/pages/prototype/index.html#/login')

    # 화면과 API를 같은 주소로 제공해 세션 쿠키와 브라우저 보안 정책을 함께 적용합니다.
    app.include_router(routes, prefix='/api')
    for path in ('pages', 'styles', 'services', 'components'):
        app.mount(f'/assets/{path}', StaticFiles(directory=FRONTEND / path), name=path)
    return app


app = create_app()
