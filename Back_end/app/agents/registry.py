from Back_end.app.agents import game, quiz
from Back_end.app.agents.video import generate as video

# Register approved local implementations by name. Settings only select known entries.
GENERATORS = {
    'video': {'default': (video.VERSION, video.generate)},
    'quiz': {'default': (quiz.VERSION, quiz.generate)},
    'game': {'default': (game.VERSION, game.generate)},
}


def resolve(kind, name):
    try:
        return GENERATORS[kind][name]
    except KeyError as exc:
        raise RuntimeError(f'지원하지 않는 로컬 콘텐츠 생성기입니다: {kind}/{name}') from exc
