from Back_end.app.agents.selection import select

VERSION = 'video-v1'


def generate(steps, model, requested=None):
    eligible = list(range(1, len(steps) + 1))
    ids, prompt = select('video', steps, eligible, eligible, 1, len(steps), model, requested)
    return {'scenes': [{'id': i, **steps[i-1]} for i in ids]}, ids, prompt
