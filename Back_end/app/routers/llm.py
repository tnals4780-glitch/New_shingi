from contextlib import contextmanager
from typing import Literal

from fastapi import APIRouter, HTTPException, Request

from Back_end.app.agents.registry import resolve
from Back_end.app.documents.extract import InputError
from Back_end.schemas.llm import ChatReply, ChatRequest, ModelHealth, PreviewReply, PreviewRequest

router = APIRouter(prefix="/api/llm", tags=["로컬 AI"])
SYSTEM = "한국어로 간결하게 답하세요. 작업 기준은 추측하지 말고 근거가 부족하면 확인이 필요하다고 알려 주세요."


@contextmanager
def inference(request: Request):
    # Keep health checks responsive without building an unbounded GPU queue.
    lock = request.app.state.inference
    if not lock.acquire(blocking=False):
        raise HTTPException(429, detail="다른 생성 요청을 처리 중입니다. 잠시 후 다시 시도하세요.")
    try:
        yield request.app.state.llm
    finally:
        lock.release()


@router.get("/health", summary="Ollama 연결 및 모델 설치 확인")
def health(request: Request) -> ModelHealth:
    client = request.app.state.llm
    client.check_model()
    return ModelHealth(model=client.model)


@router.post("/chat", summary="로컬 모델과 한 번 대화하기")
def chat(body: ChatRequest, request: Request) -> ChatReply:
    with inference(request) as client:
        answer = client.chat(SYSTEM, body.message)
    return ChatReply(model=client.model, answer=answer)


@router.post("/preview/{kind}", summary="검수용 게임·퀴즈·영상 장면 초안 생성")
def preview(kind: Literal["game", "quiz", "video"], body: PreviewRequest, request: Request) -> PreviewReply:
    """가상 자료 또는 검수된 단계만 입력합니다. 게시하지 않으며 video는 장면 목록을 반환합니다."""
    _, generate = resolve(kind, "default")
    try:
        with inference(request) as client:
            result, ids, version = generate([step.model_dump() for step in body.steps], client)
    except InputError as exc:
        raise HTTPException(422, detail=str(exc)) from None
    return PreviewReply(model=client.model, kind=kind, step_ids=ids, prompt_version=version, result=result)
