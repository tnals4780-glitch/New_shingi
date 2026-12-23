from contextlib import contextmanager

from fastapi import HTTPException, Request


@contextmanager
def inference(request: Request):
    """Serialize image and LLM jobs on the local GPU."""
    lock = request.app.state.inference
    if not lock.acquire(blocking=False):
        raise HTTPException(429, detail="다른 생성 요청을 처리 중입니다. 잠시 후 다시 시도하세요.")
    try:
        yield request.app.state.llm
    finally:
        lock.release()
