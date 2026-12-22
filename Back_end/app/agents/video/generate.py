from Back_end.app.agents.selection import PROMPTS, select
from Back_end.app.reviews.holds import held

VERSION = 'video-v1'
PROMPT = PROMPTS / 'video.md'


def generate(steps, model, requested=None, *, document=None):
    eligible = [i for i, step in enumerate(steps, 1) if not held(step)]
    ids, prompt = select(PROMPT, steps, eligible, eligible, 1, len(steps), model, requested, document=document)
    return {'scenes': [{'id': i, **steps[i-1]} for i in ids]}, ids, prompt
