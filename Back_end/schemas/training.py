from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_serializer, model_validator

from Back_end.app.documents.analyze import MAX_DOCUMENT_STEPS


class Model(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Step(Model):
    title: str = Field(min_length=1, max_length=180)
    detail: str = Field(min_length=1, max_length=1600)
    part: str = Field(default='', max_length=300)
    tool: str = Field(default='', max_length=300)
    spec: str = Field(default='', max_length=300)
    condition: str = Field(default='', max_length=300)
    caution: str = Field(default='', max_length=500)
    direction: str = Field(default='', max_length=300)
    locator: str = Field(min_length=1, max_length=80)
    quote: str = Field(min_length=1, max_length=16000)
    ordered: bool = False
    holds: dict[str, str] = Field(default_factory=dict, max_length=16)
    issues: list[str] = Field(default_factory=list, max_length=16)
    image: str = Field(default='', max_length=60)
    roi: tuple[float, float, float, float] | None = None

    @model_validator(mode='after')
    def valid_region(self):
        for issue, reason in self.holds.items():
            if issue not in self.issues or not reason.strip() or len(reason) > 500:
                raise ValueError('Invalid review hold')
        if self.roi:
            x, y, width, height = self.roi
            if not (0 <= x < 1 and 0 <= y < 1 and width > 0 and height > 0
                    and x + width <= 1.00001 and y + height <= 1.00001 and self.image):
                raise ValueError('Invalid photo region')
        return self


class Outline(Model):
    steps: list[Step] = Field(min_length=1, max_length=32)


class ReviewStep(Step):
    # 원문과 다르지만 담당자가 사유를 적고 확정한 값 {값: 사유}. AI가 채우지 못하게 Step과 나눈다.
    confirmed: dict[str, str] = Field(default_factory=dict, max_length=16)

    @model_validator(mode='after')
    def valid_confirmations(self):
        if any(not value.strip() or not reason.strip() or len(reason) > 500 for value, reason in self.confirmed.items()):
            raise ValueError('Invalid confirmation')
        return self

    @model_serializer(mode='wrap')
    def without_empty_confirmations(self, handler):
        # 확정한 값이 없으면 칸을 만들지 않는다. 이 기능 전에 승인한 자료와 그대로 비교할 수 있다.
        data = handler(self)
        if not data.get('confirmed'):
            data.pop('confirmed', None)
        return data


class Review(Outline):
    steps: list[ReviewStep] = Field(min_length=1, max_length=MAX_DOCUMENT_STEPS)
    revision: int = Field(ge=0)
    approve: bool = False
    without_held: bool = False  # 보류한 단계는 빼고 승인


class Credentials(Model):
    username: str = Field(pattern=r'^[a-zA-Z0-9_.-]{2,40}$')
    password: str = Field(min_length=8, max_length=180)


class Login(Credentials):
    new_password: str | None = Field(default=None, max_length=180)


class Answers(Model):
    answers: list[int] = Field(max_length=32)


class MediaChoice(Model):
    image: str | None = Field(default=None, pattern=r'^[0-9a-f]{32}$')
    voice: str | None = Field(default=None, pattern=r'^[0-9a-f]{32}$')


class VideoSelection(Model):
    collection: str = Field(min_length=1, max_length=80)
    choices: list[MediaChoice] = Field(min_length=1, max_length=32)
    confirmed: Literal[True]


class Generate(Model):
    media: VideoSelection | None = None
    kind: Literal['video', 'quiz', 'game'] | None = None
    base: str | None = Field(default=None, pattern=r'^[0-9a-f]{32}$')
    steps: list[int] | None = Field(default=None, min_length=1, max_length=32)

    @model_validator(mode='after')
    def targeted_changes(self):
        if self.media and (self.kind != 'video' or not self.steps or len(self.media.choices) != len(self.steps)):
            raise ValueError('영상에 사용할 단계별 자료를 확인하세요.')
        if (self.base or self.steps is not None) and not self.kind:
            raise ValueError('콘텐츠 종류를 지정해 주세요.')
        return self


class PasswordChange(Model):
    current: str = Field(min_length=1, max_length=180)
    new: str = Field(min_length=1, max_length=180)


class PasswordCheck(Model):
    password: str = Field(min_length=1, max_length=180)


EMAIL = r'^$|^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$'


class Account(Credentials):
    role: Literal['educator', 'learner'] = 'learner'
    email: str = Field(default='', max_length=254, pattern=EMAIL)


class MailSettings(Model):
    email: str = Field(default='', max_length=254, pattern=EMAIL)
    mail: list[bool] = Field(min_length=3, max_length=3)


class Forgot(Model):
    email: str = Field(max_length=254)


class PasswordReset(Model):
    token: str = Field(min_length=10, max_length=200)
    new: str = Field(min_length=1, max_length=180)


class Scene(ReviewStep):
    id: int = Field(ge=1)


class VideoContent(Model):
    scenes: list[Scene] = Field(min_length=1, max_length=32)


class Question(Model):
    prompt: str = Field(min_length=1, max_length=520)
    choices: list[str] = Field(min_length=2, max_length=4)
    correct: int = Field(ge=0, le=3)
    explanation: str = Field(min_length=1, max_length=1600)
    step: int = Field(ge=1)
    locator: str = Field(min_length=1, max_length=80)

    @model_validator(mode='after')
    def valid_choices(self):
        if self.correct >= len(self.choices) or len(set(self.choices)) != len(self.choices):
            raise ValueError('정답과 선택지 구성이 올바르지 않습니다.')
        return self


class QuizContent(Model):
    quiz: list[Question] = Field(min_length=1, max_length=4)


class Card(Model):
    id: int = Field(ge=1)
    title: str = Field(min_length=1, max_length=180)
    detail: str = Field(min_length=1, max_length=1600)


class GameContent(Model):
    cards: list[Card] = Field(min_length=2, max_length=6)
    order: list[int] = Field(min_length=2, max_length=6)

    @model_validator(mode='after')
    def valid_order(self):
        if sorted(card.id for card in self.cards) != self.order or len(set(self.order)) != len(self.order):
            raise ValueError('카드와 정답 순서가 일치하지 않습니다.')
        return self


class Health(BaseModel):
    status: Literal['ok']
    mode: Literal['local', 'demo']


class ManualQuestion(Model):
    """Question about one uploaded PDF manual. start is the evidence batch to continue from."""
    question: str = Field(min_length=1, max_length=400)
    start: int = Field(default=0, ge=0, le=10000)
