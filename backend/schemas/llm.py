from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ai.document.analyze import ReviewStep


class PdfAnalysis(BaseModel):
    status: Literal["draft", "needs_review"]
    process: str
    version: str
    filename: str
    model: str
    sections: list[dict[str, str]]
    outline: list[ReviewStep]
    warnings: list[str]


class RequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)


class ChatRequest(RequestBody):
    message: str = Field(min_length=1, max_length=2000, examples=["작업 순서 퀴즈의 장점을 한 문장으로 설명해 주세요."])


class ChatReply(BaseModel):
    model: str
    answer: str


class ModelHealth(BaseModel):
    status: Literal["ready"] = "ready"
    model: str


class Step(RequestBody):
    title: str = Field(min_length=1, max_length=80)
    detail: str = Field(min_length=1, max_length=600)
    locator: str = Field(min_length=1, max_length=120)
    ordered: bool


class PreviewRequest(RequestBody):
    steps: Annotated[list[Step], Field(min_length=1, max_length=32)]
    model_config = ConfigDict(json_schema_extra={"examples": [{"steps": [
        {"title": "카드 준비", "detail": "종이 카드를 책상에 놓습니다.", "locator": "예시 1쪽 1행", "ordered": True},
        {"title": "색상 분류", "detail": "같은 색의 카드를 모읍니다.", "locator": "예시 1쪽 2행", "ordered": True},
        {"title": "수량 확인", "detail": "카드 묶음의 수를 셉니다.", "locator": "예시 1쪽 3행", "ordered": True},
    ]}]})

    @model_validator(mode="after")
    def validate_size(self):
        # Only titles, order flags and IDs are sent to the model.
        if sum(len(step.title) for step in self.steps) > 1000:
            raise ValueError("작업 제목을 나눠 입력하세요.")
        return self


class PreviewReply(BaseModel):
    status: Literal["draft"] = "draft"
    model: str
    kind: Literal["game", "quiz", "video"]
    step_ids: list[int]
    prompt_version: str
    result: dict
