from Back_end.app.agents.selection import PROMPTS, select

VERSION = 'video-v1'
PROMPT = PROMPTS / 'video.md'


def generate(steps, model, requested=None, *, document=None):
    eligible = list(range(1, len(steps) + 1))
    ids, prompt = select(PROMPT, steps, eligible, eligible, 1, len(steps), model, requested, document=document)
    return {'scenes': [{'id': i, **steps[i-1]} for i in ids]}, ids, prompt
