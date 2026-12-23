"""Local illustration and sound generation for draft training materials."""
import base64
import math
from pathlib import Path
import subprocess
import wave
from array import array

from PIL import Image
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / 'ai/models/image/bin/sd-cli.exe'
MODEL = ROOT / 'ai/models/image/sdxl_lightning_4step.safetensors'


class VisualPrompt(BaseModel, extra='forbid'):
    prompt: str = Field(min_length=1, max_length=500)


def illustration(path, text, seed, client):
    if not ENGINE.is_file() or not MODEL.is_file():
        raise FileNotFoundError('SDXL')
    if not text.isascii():
        text = client.run(ROOT / 'ai/prompts/illustration.md', {'description': text}, VisualPrompt).prompt
    if not text.strip() or any(c in text for c in '<>\0') or text.startswith('-'):
        raise ValueError('prompt')
    subprocess.run([
        str(ENGINE), '-m', str(MODEL), '-p', text, '-o', str(path),
        '-W', '768', '-H', '768', '--steps', '4', '--cfg-scale', '1',
        '--sampling-method', 'euler', '--sigmas', '14.6146,4.0817,1.6129,0.6932,0',
        '--offload-to-cpu', '--vae-tiling', '--seed', str(seed),
    ], cwd=path.parent, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=480)
    with Image.open(path) as image:
        rgb = image.convert('RGB')
    rgb.info.clear()
    rgb.save(path)


def speech(path, text):
    subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                    '-File', str(ROOT / 'ai/scripts/speech_ko.ps1'), str(path)],
                   input=base64.b64encode(text.encode()) + b'\n', check=True, timeout=60,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def music(path, kind):
    # Original short cue or a loop with a soft attack and a decaying chord.
    rate = 24000
    loop = kind == 'music'
    duration = 0.42 if loop else 0.14
    notes = [60, 64, 67, 71, 69, 67, 64, 62, 57, 60, 64, 67, 65, 64, 62, 55] if loop else [72, 76, 79]
    samples = array('h')
    for index, note in enumerate(notes):
        hz = 440 * 2 ** ((note - 69) / 12)
        bass = [130.81, 98, 110, 87.31][index // 4]
        for i in range(round(rate * duration)):
            t = i / rate
            envelope = math.sin(math.pi * t / duration) ** 2 * math.exp(-3 * t)
            signal = math.sin(math.tau * hz * t) + 0.16 * math.sin(math.tau * 2 * hz * t)
            if loop:
                signal += 0.6 * math.sin(math.tau * bass * t)
            samples.append(int(14500 * envelope * signal))
    with wave.open(str(path), 'wb') as out:
        out.setparams((1, 2, rate, 0, 'NONE', ''))
        out.writeframes(samples.tobytes())
