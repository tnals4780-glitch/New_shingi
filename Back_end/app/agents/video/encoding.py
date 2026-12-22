"""영상 구간 인코딩 설정 (WISYNC_VIDEO_PROFILE, WISYNC_VIDEO_TIMING).

기본값 legacy·shortest는 기존 명령(-preset ultrafast, -shortest)과 같습니다.
WI-sync 합성 장면 측정에서 veryfast-18은 파일이 35.6% 작아지고 처리 시간이 25.4% 늘었습니다.
"""
import os
import wave

from Back_end.app.documents.extract import InputError

# 측정한 조합만 허용합니다. legacy는 CRF를 지정하지 않던 기존 명령 그대로입니다.
PROFILES = {
    'legacy': ('ultrafast',),
    'veryfast-18': ('veryfast', '-crf', '18'),
    'veryfast-23': ('veryfast', '-crf', '23'),
    'medium-18': ('medium', '-crf', '18'),
}
TIMINGS = ('shortest', 'fixed')
DEFAULT = ('legacy', 'shortest')
PAD_SECONDS = 0.6


def validate(profile, timing):
    if profile not in PROFILES or timing not in TIMINGS:
        raise InputError('지원하지 않는 영상 인코딩 또는 재생 시간 설정입니다.')
    return profile, timing


def configured():
    """환경변수에서 읽은 (프로필, 재생 시간 방식). 값이 비어 있거나 공백뿐이면 기본값을 씁니다."""
    return validate(os.getenv('WISYNC_VIDEO_PROFILE', '').strip() or DEFAULT[0],
                    os.getenv('WISYNC_VIDEO_TIMING', '').strip() or DEFAULT[1])


def video_args(encoding=DEFAULT):
    profile, _ = validate(*encoding)
    return ['-c:v', 'libx264', '-preset', *PROFILES[profile]]


def speech_end(encoding, speech):
    """음성 구간을 끝내는 인자. fixed는 WAV 샘플 수로 길이를 정해 마지막 음절 뒤 여백을 남깁니다."""
    _, timing = validate(*encoding)
    if timing == 'shortest':
        return ['-shortest']
    try:
        with wave.open(str(speech), 'rb') as source:
            seconds = source.getnframes() / source.getframerate()
    except (wave.Error, EOFError, OSError, ZeroDivisionError) as exc:
        raise InputError('내레이션 WAV 길이를 확인할 수 없습니다.') from exc
    if seconds <= 0:
        raise InputError('음성 파일이 비어 있습니다.')
    return ['-t', f'{seconds + PAD_SECONDS:.6f}']
