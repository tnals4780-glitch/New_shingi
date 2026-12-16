import subprocess

from Back_end.app.documents.extract import InputError


def synthesize(folder, text, step, settings, run):
    ffmpeg, piper, model, *_ = settings
    if not piper:
        if not text.isascii():
            text = f"Sample demonstration. Step {step}. Read the caption on the screen."
        (folder / 'speech.txt').write_text(text, encoding='utf-8')
        run([ffmpeg, '-nostdin', '-loglevel', 'error', '-y', '-f', 'lavfi',
             '-i', 'flite=textfile=speech.txt:voice=slt', 'speech.wav'], folder)
        return
    try:
        subprocess.run([piper, '--model', model, '--output_file', 'speech.wav'],
                       input=text.encode('utf-8'), cwd=folder, timeout=65, check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError) as exc:
        raise InputError('로컬 TTS 음성 생성에 실패했습니다.') from exc
