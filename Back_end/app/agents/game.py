from Back_end.app.agents.selection import RNG, select
from Back_end.app.documents.extract import InputError

from Back_end.app.agents.selection import PROMPTS

PROMPT = PROMPTS / 'game.md'
VERSION = 'ordered-cards-v1'


def generate(steps, model, requested=None, *, document=None):
    eligible = [i for i, step in enumerate(steps, 1) if step['ordered']]
    ids, prompt = select(PROMPT, steps, eligible, eligible[:6], 2, 6, model, requested, document=document)
    cards = [{'id': i, 'title': steps[i-1]['title'], 'detail': steps[i-1]['detail']} for i in ids]
    if len({card['title'] for card in cards}) != len(cards):
        raise InputError('게임에 포함된 단계의 제목이 중복됩니다.')
    RNG.shuffle(cards)
    if [card['id'] for card in cards] == ids:
        cards.reverse()
    return {'cards': cards, 'order': ids}, ids, prompt
