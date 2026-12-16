from hashlib import sha256
from pathlib import Path
from random import SystemRandom

from typing import Literal

from pydantic import BaseModel, Field, create_model

from Back_end.app.documents.extract import InputError

PROMPTS = Path(__file__).resolve().parents[3] / 'ai' / 'prompts'
RNG = SystemRandom()


class Plan(BaseModel, extra='forbid'):
    steps: list[int] = Field(min_length=1, max_length=32)


def select(kind, steps, allowed, default, minimum, maximum, model, requested):
    prompt = PROMPTS / f'{kind}.md'
    mode = 'reviewer' if requested is not None else 'rules'
    ids = requested if requested is not None else default
    if requested is None and model:
        if len(allowed) < minimum:
            raise InputError(f'{kind}: 승인된 작업 단계가 부족합니다.')
        rows = [{'id': i, 'title': step['title'], 'ordered': step['ordered']}
                for i, step in enumerate(steps, 1) if i in allowed]
        # Restrict generation itself, then independently check the returned order below.
        plan = create_model(
            'AllowedPlan', __base__=Plan,
            steps=(list[Literal[*allowed]], Field(min_length=minimum, max_length=min(maximum, len(allowed), 32))),
        )
        ids = model.run(prompt, {'steps': rows, 'allowed_ids': allowed}, plan).steps
        mode = 'local'
    if (not minimum <= len(ids) <= maximum or ids != sorted(set(ids))
            or any(i not in allowed for i in ids)):
        raise InputError(f'{kind}: 승인된 단계 번호를 중복 없이 원문 순서로 선택해 주세요.')
    version = sha256(prompt.read_bytes()).hexdigest()[:12] if mode == 'local' else mode
    return ids, version
