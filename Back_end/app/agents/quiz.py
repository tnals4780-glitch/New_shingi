from Back_end.app.agents.selection import PROMPTS, RNG, select
from Back_end.app.documents.extract import InputError

VERSION = 'next-step-v1'
PROMPT = PROMPTS / 'quiz.md'


def question_text(previous):
    # 게시 전 재검증에서도 같은 문구로 대조한다.
    return f'“{previous["title"]}” 다음에 수행할 작업은 무엇인가요?'


def generate(steps, model, requested=None, *, document=None):
    ordered = [i for i, step in enumerate(steps, 1) if step['ordered']]
    eligible = [i for i in ordered if i - 1 in ordered]
    ids, prompt = select(PROMPT, steps, eligible, eligible[:4], 1, 4, model, requested, document=document)
    questions = []
    for i in ids:
        current, previous = steps[i-1], steps[i-2]
        choices = list(dict.fromkeys([current['title'], *(steps[j-1]['title'] for j in ordered)]))[:4]
        if len(choices) < 2:
            raise InputError('퀴즈에는 제목이 서로 다른 단계가 2개 이상 필요합니다.')
        RNG.shuffle(choices)
        questions.append({
            'prompt': question_text(previous),
            'choices': choices, 'correct': choices.index(current['title']),
            'explanation': current['detail'], 'step': i, 'locator': current['locator'],
        })
    return {'quiz': questions}, ids, prompt
