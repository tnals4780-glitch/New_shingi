import os
import subprocess
from pathlib import Path
from shutil import copyfile

from PIL import Image, ImageDraw, ImageFont, ImageOps

from Back_end.app.agents.video import encoding as codec
from Back_end.app.agents.video.theme import THEMES
from Back_end.app.agents.video.voice import synthesize
from Back_end.app.documents.extract import InputError
from ai.media import speech

WIDTH, HEIGHT = 960, 540


def run(args, folder, timeout=50):
    try:
        subprocess.run(args, cwd=folder, check=True, timeout=timeout,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError) as exc:
        raise InputError('로컬 영상 또는 음성 도구가 실행되지 않았습니다. 실행 경로와 모델을 확인해 주세요.') from exc


def line_wrap(draw, value, font, width):
    lines = []
    for paragraph in value.splitlines():
        line = ''
        for char in paragraph:
            if line and draw.textlength(line + char, font=font) > width:
                left, _, word = line.rpartition(' ')
                if left and not char.isspace() and draw.textlength(word + char, font=font) <= width:
                    lines.append(left.rstrip())
                    line = word + char
                else:
                    lines.append(line.rstrip())
                    line = char.lstrip()
            else:
                line += char
        if line:
            lines.append(line.rstrip())
    return lines


def scene_art(folder, item, number, page, lines, photo, fonts, colors):
    title, normal, small = fonts
    background, panel, accent, heading, text, muted, marker = colors
    pic = Image.new('RGB', (WIDTH, HEIGHT), background)
    draw = ImageDraw.Draw(pic)
    draw.rounded_rectangle((27, 25, 933, 515), 22, fill=panel)
    tag = '   /   AI 일러스트' if item.get('origin') == 'SDXL Lightning' else ''
    draw.text((55, 51), f'WI-Sync   /   STEP {number:02d}{tag}', font=small, fill=accent)
    headings = line_wrap(draw, item['title'], title, 838)
    if len(headings) > 2:
        raise InputError('영상 제목이 두 줄을 넘습니다. 제목을 줄여 주세요.')
    for row, line in enumerate(headings):
        draw.text((54, 83 + row * 43), line, font=title, fill=heading)
    if photo:
        with Image.open(photo) as raw:
            image = ImageOps.contain(raw.convert('RGB'), (375, 280))
        left, top = 532 + (370-image.width)//2, 178 + (280-image.height)//2
        pic.paste(image, (left, top))
        if item['roi']:
            x, y, w, h = item['roi']
            draw.rectangle((left+x*image.width, top+y*image.height,
                            left+(x+w)*image.width, top+(y+h)*image.height),
                           outline=marker, width=5)
    for row, line in enumerate(lines):
        draw.text((55, 175 + row * 35), line, font=normal, fill=text)
    label = line_wrap(draw, item['locator'], small, 760)
    draw.text((55, 470), label[0] + ('…' if len(label) > 1 else '') + f'   /   {page + 1}', font=small, fill=muted)
    pic.save(folder / 'frame.png')


def render_video(files, course, manual, scenes, settings, *, media=None, windows_voice=False,
                 encoding=codec.DEFAULT):
    folder = files / course
    folder.mkdir()
    ffmpeg, piper, model, font_path, theme = settings
    font = Path(font_path)
    if not font.is_file():
        raise InputError('영상에 사용할 글꼴 경로를 설정해 주세요.')
    fonts = [ImageFont.truetype(str(font), size) for size in (35, 24, 19)]
    segments = []
    media = media or {}
    use_windows = os.name == 'nt' and (windows_voice or manual['mode'] == 'demo')
    voice = 'configured' if piper and model else ('windows-ko' if use_windows else 'demo-en')
    if all(media.get(item['id'], {}).get('voice') for item in scenes):
        voice = 'recorded'
    if os.getenv('WISYNC_ENABLE_VOICE') != '1':
        voice = 'silent'
    if voice == 'demo-en' and manual['mode'] != 'demo':
        raise InputError('실제 콘텐츠를 생성하려면 승인된 로컬 TTS와 음성 모델을 설정해 주세요.')
    for item in scenes:
        selected = media.get(item['id'], {})
        source = files / manual['id'] / item['image'] if item['image'] else selected.get('image')
        if source and not source.is_file():
            raise InputError('선택한 장면의 사진 파일이 없습니다.')
        wrap = ImageDraw.Draw(Image.new('RGB', (1, 1)))
        extra = [(label, item[field]) for field, label in (
            ('part', '부품'), ('tool', '공구'), ('spec', '규격'), ('condition', '조건'),
            ('direction', '방향'), ('caution', '주의')) if item[field] and item[field] not in item['detail']]
        display = '\n'.join([item['detail']] + [f'{label}: {value}' for label, value in extra])
        lines = line_wrap(wrap, display, fonts[1], 440 if source else 840)
        if voice != 'silent' and selected.get('voice') and len(lines) > 8:
            raise InputError('녹음된 음성은 한 화면에 맞는 자막만 지원합니다. 장면을 나누거나 자동 음성을 사용하세요.')
        for start in range(0, len(lines), 8):
            page = start // 8
            part = lines[start:start+8]
            scene_art(folder, {**item, 'origin': selected.get('origin')}, item['id'], page, part, source, fonts, THEMES[theme])
            voice_text = (item['title'] + '. ' if page == 0 else '') + ' '.join(part)
            if voice == 'silent':
                # Leave time to read each page without starting a speech engine.
                duration = max(4, len(voice_text) / 6)
                audio_args = ['-an', '-t', str(duration)]
            else:
                audio_args = ['-i', 'speech.wav', '-af', 'apad=pad_dur=0.6',
                              '-c:a', 'aac', '-ar', '48000', '-ac', '1']
            if voice != 'silent' and selected.get('voice'):
                copyfile(selected['voice'], folder / 'speech.wav')
            elif voice == 'windows-ko':
                try:
                    speech(folder / 'speech.wav', voice_text)
                except (OSError, subprocess.SubprocessError):
                    raise InputError('Windows 한국어 음성 합성에 실패했습니다. 한국어 음성 설치를 확인하세요.') from None
            elif voice != 'silent':
                synthesize(folder, voice_text, item['id'], settings, run)
            if voice != 'silent':
                # 음성 합성·녹음 파일이 준비된 뒤 길이를 읽어야 fixed 방식을 계산할 수 있다.
                audio_args += codec.speech_end(encoding, folder / 'speech.wav')
            segment = f'segment-{len(segments):03d}.mp4'
            run([ffmpeg, '-nostdin', '-loglevel', 'error', '-y', '-loop', '1', '-framerate', '12',
                 '-i', 'frame.png', *audio_args,
                 *codec.video_args(encoding), '-threads', '2', '-pix_fmt', 'yuv420p',
                 segment], folder)
            segments.append(segment)
    (folder / 'concat.txt').write_text(''.join(f"file '{segment}'\n" for segment in segments), encoding='utf-8')
    run([ffmpeg, '-nostdin', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '1',
         '-i', 'concat.txt', '-c', 'copy', '-movflags', '+faststart', 'lesson.mp4'], folder)
    for name in [*segments, 'frame.png', 'speech.txt', 'speech.wav', 'concat.txt']:
        (folder / name).unlink(missing_ok=True)
    return 'mixed' if voice not in ('recorded', 'silent') and any(x.get('voice') for x in media.values()) else voice
