from contextlib import contextmanager
from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile

from ai.agents.registry import resolve
from ai.document.analyze import analyze_pdf
from ai.document.extract import InputError, MAX_PAGES
from backend.schemas.llm import ChatReply, ChatRequest, ModelHealth, PdfAnalysis, PreviewReply, PreviewRequest

router = APIRouter(prefix="/api/llm", tags=["로컬 AI"])
MAX_PDF = 16 * 1024 * 1024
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


@router.post("/analyze", summary="PDF 작업지침서에서 원문 근거와 작업 단계 추출")
def analyze(request: Request, file: UploadFile = File(..., description=f"텍스트 PDF, 최대 {MAX_PAGES}쪽 · 16 MiB"),
            process: str = Form(..., min_length=1, max_length=100, description="공정 이름"),
            version: str = Form(..., min_length=1, max_length=60, description="문서 개정 번호")) -> PdfAnalysis:
    """결과는 담당자 검수용입니다. PDF와 분석 결과를 저장하거나 승인하지 않습니다."""
    name = (file.filename or "").replace("\\", "/").split("/")[-1]
    if not name.lower().endswith(".pdf"):
        raise HTTPException(415, detail="PDF 파일을 선택하세요.")
    if not process.strip() or not version.strip():
        raise HTTPException(422, detail="공정 이름과 개정 번호를 입력하세요.")
    if file.size is not None and file.size > MAX_PDF:
        raise HTTPException(413, detail="PDF는 16 MiB까지 분석할 수 있습니다.")
    with inference(request) as client:
        data = file.file.read(MAX_PDF + 1)
        if len(data) > MAX_PDF:
            raise HTTPException(413, detail="PDF는 16 MiB까지 분석할 수 있습니다.")
        try:
            sections, outline, warnings = analyze_pdf(data, client)
        except InputError as exc:
            raise HTTPException(422, detail=str(exc)) from None
    review = warnings or not outline or any(step.issues for step in outline)
    return PdfAnalysis(status="needs_review" if review else "draft", process=process.strip(),
                       version=version.strip(), filename=name, model=client.model,
                       sections=sections, outline=outline, warnings=warnings)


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
