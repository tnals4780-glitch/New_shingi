from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile

from Back_end.app.agents.registry import resolve
from Back_end.app.agents.review import review
from Back_end.app.documents.analyze import analyze_pdf
from Back_end.app.documents.extract import InputError, MAX_PAGES
from Back_end.app.inference import inference
from Back_end.app.routers.media import list_media
from Back_end.schemas.llm import ChatReply, ChatRequest, ModelHealth, PdfAnalysis, PreviewReply, PreviewRequest
from Back_end.schemas.llm import ReviewReply, ReviewRequest

router = APIRouter(prefix="/api/llm", tags=["로컬 AI"])
MAX_PDF = 50 * 1024 * 1024
SYSTEM = "한국어로 간결하게 답하세요. 작업 기준은 추측하지 말고 근거가 부족하면 확인이 필요하다고 알려 주세요."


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


@router.post("/review", summary="교육 초안 한 단계와 원문 비교")
def review_draft(body: ReviewRequest, request: Request) -> ReviewReply:
    """검토 사유를 반환합니다. 미탐지 결과도 승인을 의미하지 않으며 저장하거나 게시하지 않습니다."""
    with inference(request) as client:
        issues = review(body.source, body.draft, client)
    return ReviewReply(**body.model_dump(), issues=issues,
                       model=client.model if body.source != body.draft else None,
                       status="needs_review" if issues else "no_issue_detected")


@router.post("/analyze", summary="PDF 작업지침서에서 원문 근거와 작업 단계 추출")
def analyze(request: Request, file: UploadFile = File(..., description=f"텍스트 PDF, 최대 {MAX_PAGES}쪽 · 50 MiB"),
            process: str = Form(..., min_length=1, max_length=100, description="공정 이름"),
            version: str = Form(..., min_length=1, max_length=60, description="문서 개정 번호")) -> PdfAnalysis:
    """결과는 담당자 검수용입니다. PDF와 분석 결과를 저장하거나 승인하지 않습니다."""
    name = (file.filename or "").replace("\\", "/").split("/")[-1]
    if not name.lower().endswith(".pdf"):
        raise HTTPException(415, detail="PDF 파일을 선택하세요.")
    if not process.strip() or not version.strip():
        raise HTTPException(422, detail="공정 이름과 개정 번호를 입력하세요.")
    if file.size is not None and file.size > MAX_PDF:
        raise HTTPException(413, detail="PDF는 50 MiB까지 분석할 수 있습니다.")
    with inference(request) as client:
        data = file.file.read(MAX_PDF + 1)
        if len(data) > MAX_PDF:
            raise HTTPException(413, detail="PDF는 50 MiB까지 분석할 수 있습니다.")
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
    if body.collection:
        assets = list_media(request.app.state.media_root, body.collection)
        for item in result[{"game": "cards", "quiz": "quiz", "video": "scenes"}[kind]]:
            step_id = item["step"] if kind == "quiz" else item["id"]
            locator = body.steps[step_id - 1].locator
            item["media"] = [asset for asset in assets if asset["locator"] == locator]
    return PreviewReply(model=client.model, kind=kind, step_ids=ids, prompt_version=version, result=result)
