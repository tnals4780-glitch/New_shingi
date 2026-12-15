from hashlib import sha256
from pathlib import Path
from random import SystemRandom

from pydantic import BaseModel, Field

from ai.document.extract import InputError

PROMPTS = Path(__file__).resolve().parents[1] / 'prompts'
RNG = SystemRandom()


class Plan(BaseModel, extra='forbid'):
    steps: list[int] = Field(min_length=1, max_length=32)


def select(kind, steps, allowed, default, minimum, maximum, model, requested):
    prompt = PROMPTS / f'{kind}.md'
    mode = 'reviewer' if requested is not None else 'rules'
    ids = requested if requested is not None else default
    if requested is None and model:
        rows = [{'id': i, 'title': step['title'], 'ordered': step['ordered']}
                for i, step in enumerate(steps, 1)]
        ids = model.run(prompt, {'steps': rows, 'allowed_ids': allowed}, Plan).steps
        mode = 'local'
    if (not minimum <= len(ids) <= maximum or ids != sorted(set(ids))
            or any(i not in allowed for i in ids)):
        raise InputError(f'{kind}: 승인된 단계 번호를 중복 없이 원문 순서로 선택해 주세요.')
    version = sha256(prompt.read_bytes()).hexdigest()[:12] if mode == 'local' else mode
    return ids, version
