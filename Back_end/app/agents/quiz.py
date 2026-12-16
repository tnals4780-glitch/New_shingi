from Back_end.app.agents.selection import RNG, select
from Back_end.app.documents.extract import InputError

VERSION = 'next-step-v1'


def generate(steps, model, requested=None):
    ordered = [i for i, step in enumerate(steps, 1) if step['ordered']]
    eligible = [i for i in ordered if i - 1 in ordered]
    ids, prompt = select('quiz', steps, eligible, eligible[:4], 1, 4, model, requested)
    questions = []
    for i in ids:
        current, previous = steps[i-1], steps[i-2]
        choices = list(dict.fromkeys([current['title'], *(steps[j-1]['title'] for j in ordered)]))[:4]
        if len(choices) < 2:
            raise InputError('퀴즈에는 제목이 서로 다른 단계가 2개 이상 필요합니다.')
        RNG.shuffle(choices)
        questions.append({
            'prompt': f'“{previous["title"]}” 다음에 수행할 작업은 무엇인가요?',
            'choices': choices, 'correct': choices.index(current['title']),
            'explanation': current['detail'], 'step': i, 'locator': current['locator'],
        })
    return {'quiz': questions}, ids, prompt
