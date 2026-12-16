import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

from Back_end.app.agents.video.theme import THEMES
from Back_end.app.agents.video.voice import synthesize
from Back_end.app.documents.extract import InputError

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
    draw.text((55, 51), f'WI-Sync   /   STEP {number:02d}', font=small, fill=accent)
    for row, line in enumerate(line_wrap(draw, item['title'], title, 838)[:2]):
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
    draw.text((55, 470), f"{item['locator']}   /   {page + 1}", font=small, fill=muted)
    pic.save(folder / 'frame.png')


def render_video(files, course, manual, scenes, settings):
    folder = files / course
    folder.mkdir()
    ffmpeg, piper, model, font_path, theme = settings
    font = Path(font_path)
    if not font.is_file():
        raise InputError('영상에 사용할 글꼴 경로를 설정해 주세요.')
    fonts = [ImageFont.truetype(str(font), size) for size in (35, 24, 19)]
    segments = []
    voice = 'configured' if piper and model else 'demo-en'
    if voice == 'demo-en' and manual['mode'] != 'demo':
        raise InputError('실제 콘텐츠를 생성하려면 승인된 로컬 TTS와 음성 모델을 설정해 주세요.')
    for item in scenes:
        source = files / manual['id'] / item['image'] if item['image'] else None
        source = source if source and source.is_file() else None
        wrap = ImageDraw.Draw(Image.new('RGB', (1, 1)))
        extra = [(label, item[field]) for field, label in (
            ('part', '부품'), ('tool', '공구'), ('spec', '규격'), ('condition', '조건'),
            ('direction', '방향'), ('caution', '주의')) if item[field] and item[field] not in item['detail']]
        display = '\n'.join([item['detail']] + [f'{label}: {value}' for label, value in extra])
        lines = line_wrap(wrap, display, fonts[1], 440 if source else 840)
        for start in range(0, len(lines), 8):
            page = start // 8
            part = lines[start:start+8]
            scene_art(folder, item, item['id'], page, part, source, fonts, THEMES[theme])
            voice_text = (item['title'] + '. ' if page == 0 else '') + ' '.join(part)
            synthesize(folder, voice_text, item['id'], settings, run)
            segment = f'segment-{len(segments):03d}.mp4'
            run([ffmpeg, '-nostdin', '-loglevel', 'error', '-y', '-loop', '1', '-framerate', '12',
                 '-i', 'frame.png', '-i', 'speech.wav', '-af', 'apad=pad_dur=0.6', '-shortest',
                 '-c:v', 'libx264', '-preset', 'ultrafast', '-threads', '2', '-pix_fmt', 'yuv420p',
                 '-c:a', 'aac', '-ar', '48000', '-ac', '1', segment], folder)
            segments.append(segment)
    (folder / 'concat.txt').write_text(''.join(f"file '{segment}'\n" for segment in segments), encoding='utf-8')
    run([ffmpeg, '-nostdin', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '1',
         '-i', 'concat.txt', '-c', 'copy', '-movflags', '+faststart', 'lesson.mp4'], folder)
    for name in [*segments, 'frame.png', 'speech.txt', 'speech.wav', 'concat.txt']:
        (folder / name).unlink(missing_ok=True)
    return voice
