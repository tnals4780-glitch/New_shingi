from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from Back_end.app.documents.analyze import ReviewStep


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


class ReviewRequest(RequestBody):
    locator: str = Field(min_length=1, max_length=120, examples=["실습 1단계"])
    source: str = Field(min_length=1, max_length=600)
    draft: str = Field(min_length=1, max_length=600)


class ReviewReply(BaseModel):
    status: Literal["needs_review", "no_issue_detected"]
    locator: str
    source: str
    draft: str
    issues: list[str]
    model: str | None


class Step(RequestBody):
    title: str = Field(min_length=1, max_length=80)
    detail: str = Field(min_length=1, max_length=600)
    locator: str = Field(min_length=1, max_length=120)
    ordered: bool


class PreviewRequest(RequestBody):
    collection: str | None = Field(default=None, min_length=1, max_length=80)
    steps: Annotated[list[Step], Field(min_length=1, max_length=32)]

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
