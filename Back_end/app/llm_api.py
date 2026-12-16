"""Loopback-only development API. No account, database or persistence required."""
import os
from threading import Lock

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from ai.llm.local import LocalModelError, OllamaClient
from Back_end.app.routers.llm import router


def create_app(client: OllamaClient | None = None) -> FastAPI:
    app = FastAPI(title="WI-sync 로컬 AI", version="1.0",
                  description="로컬 개발용입니다. 요청과 결과를 저장하거나 게시하지 않습니다.",
                  redoc_url=None, swagger_ui_parameters={"validatorUrl": None})
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    app.state.inference = Lock()
    app.state.llm = client or OllamaClient(
        port=int(os.getenv("WISYNC_MODEL_PORT") or 11435),
        model=os.getenv("WISYNC_MODEL") or "qwen3:4b",
    )

    @app.middleware("http")
    async def local_requests(request: Request, call_next):
        if request.method == "POST":
            origin = request.headers.get("origin")
            if origin and origin != str(request.base_url).rstrip("/"):
                return JSONResponse({"detail": "같은 주소에서 요청하세요."}, status_code=403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request, exc):
        # Do not reflect input documents or prompt fragments in validation errors.
        return JSONResponse({"detail": "요청 항목과 길이, 자료형을 확인하세요."}, status_code=422)

    @app.exception_handler(LocalModelError)
    async def model_error(request, exc):
        status = {"timeout": 504, "connection": 503, "missing_model": 503,
                  "http_404": 503, "http_503": 503, "http_429": 503}.get(exc.code, 502)
        return JSONResponse({"detail": str(exc)}, status_code=status)

    app.include_router(router)
    return app


app = create_app()
