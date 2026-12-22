"""보류한 단계 다루기.

규칙 (spec: Front_end/pages/prototype/screens-spec.js 내용 확인·미리보기 "기준")
- 보류한 항목이 있는 단계는 통째로 교육 자료에서 빼고, 작업자 화면에 "확인 중이라 빠진 내용"으로 알린다.
- 토크·규격·치수 같은 수치 항목이 보류로 남으면 게시(다운로드)할 수 없다.
- 단계 번호는 원문 순서 그대로 둔다. 뺀 단계의 앞뒤를 이어 "다음 작업" 문제를 만들지 않는다.
"""
import re

NUMERIC = re.compile(r'토크|규격|치수|길이|온도|압력|수치|단위|N·m|(?<![a-z])mm(?![a-z])|(?<![a-z])M\d', re.I)


def held(step):
    return bool(step.get('holds'))


def teachable(steps):
    """보류한 단계는 순서가 확인되지 않은 것으로 본다. 퀴즈·게임이 이 단계와 그 앞뒤를 잇지 않게 한다."""
    return [{**step, 'ordered': False} if held(step) else step for step in steps]


def left_out(steps):
    return [{'id': i, 'title': step['title']} for i, step in enumerate(steps, 1) if held(step)]


def study_steps(steps):
    return [{'id': i, **{field: step[field] for field in ('title', 'detail', 'locator')}}
            for i, step in enumerate(steps, 1) if not held(step)]


def numeric_holds(steps):
    return [f'{i}단계 {step["title"]}: {issue}' for i, step in enumerate(steps, 1)
            for issue in step.get('holds') or {} if NUMERIC.search(f'{step["title"]} {issue}')]
