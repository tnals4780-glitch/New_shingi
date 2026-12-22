"""영상 인코딩 프로필과 음성 구간 종료 방식 (ffmpeg 없이 실행)."""
import os
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

from Back_end.app.agents.video import encoding as codec
from Back_end.app.agents.video.render import render_video
from Back_end.app.agents.video.resources import settings
from Back_end.app.documents.extract import InputError


def write_wav(path, seconds=1.0, rate=16000):
    with wave.open(str(path), 'wb') as output:
        output.setparams((1, 2, rate, 0, 'NONE', 'NONE'))
        output.writeframes(bytes(int(seconds * rate) * 2))


class EncodingOptions(unittest.TestCase):
    def test_default_keeps_previous_command(self):
        self.assertEqual(codec.DEFAULT, ('legacy', 'shortest'))
        self.assertEqual(codec.video_args(), ['-c:v', 'libx264', '-preset', 'ultrafast'])
        self.assertEqual(codec.speech_end(codec.DEFAULT, 'not-read.wav'), ['-shortest'])
        for blank in ('', '   '):
            with patch.dict(os.environ, {'WISYNC_VIDEO_PROFILE': blank, 'WISYNC_VIDEO_TIMING': blank}):
                self.assertEqual(codec.configured(), codec.DEFAULT)
        with patch.dict(os.environ, {'WISYNC_VIDEO_PROFILE': ' veryfast-18 ', 'WISYNC_VIDEO_TIMING': 'fixed'}):
            self.assertEqual(codec.configured(), ('veryfast-18', 'fixed'))

    def test_profiles_and_fixed_timing(self):
        for profile, crf in (('veryfast-18', '18'), ('veryfast-23', '23'), ('medium-18', '18')):
            args = codec.video_args((profile, 'fixed'))
            self.assertEqual(args[3], profile.split('-')[0])
            self.assertEqual(args[-2:], ['-crf', crf])
        with tempfile.TemporaryDirectory() as folder:
            wav = Path(folder) / 'speech.wav'
            write_wav(wav, 1.0)
            # 음성 길이 + 여백 0.6초
            self.assertEqual(codec.speech_end(('legacy', 'fixed'), wav), ['-t', '1.600000'])
            wav.write_bytes(b'invalid')
            with self.assertRaises(InputError):
                codec.speech_end(('legacy', 'fixed'), wav)
            write_wav(wav, 0)
            with self.assertRaises(InputError):
                codec.speech_end(('legacy', 'fixed'), wav)

    def test_invalid_settings(self):
        for pair in (('medium-23', 'fixed'), ('legacy', 'unknown'), ('', 'fixed')):
            with self.subTest(pair=pair), self.assertRaises(InputError):
                codec.video_args(pair)
        with patch.dict(os.environ, {'WISYNC_VIDEO_PROFILE': 'fastest'}), self.assertRaises(InputError):
            codec.configured()


@unittest.skipUnless(Path(settings()[3]).is_file(), 'video font required')
class RenderCommand(unittest.TestCase):
    """render_video가 만드는 ffmpeg 구간 명령에 설정이 반영되는지 확인합니다."""

    def render(self, encoding=None):
        commands = []
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        voice = root / 'voice.wav'
        write_wav(voice, 2.0)
        scene = {'id': 1, 'title': '체결', 'detail': '볼트를 조입니다.', 'image': '', 'part': '', 'tool': '',
                 'spec': '', 'condition': '', 'direction': '', 'caution': '', 'locator': 'p1'}
        options = {} if encoding is None else {'encoding': encoding}
        with patch.dict(os.environ, {'WISYNC_ENABLE_VOICE': '1'}), \
                patch('Back_end.app.agents.video.render.run', lambda args, folder, **_: commands.append(args)):
            render_video(root, 'course', {'id': 'manual', 'mode': 'demo'}, [scene], settings(),
                         media={1: {'voice': voice}}, **options)
        return next(args for args in commands if 'frame.png' in args)

    def test_default_command_is_unchanged(self):
        args = self.render()
        self.assertIn('-shortest', args)
        index = args.index('-c:v')
        self.assertEqual(args[index:index + 4], ['-c:v', 'libx264', '-preset', 'ultrafast'])
        self.assertNotIn('-crf', args)

    def test_selected_profile_and_fixed_timing(self):
        args = self.render(('veryfast-18', 'fixed'))
        self.assertNotIn('-shortest', args)
        self.assertEqual(args[args.index('-t') + 1], '2.600000')
        self.assertEqual(args[args.index('-preset') + 1:args.index('-preset') + 4], ['veryfast', '-crf', '18'])


if __name__ == '__main__':
    unittest.main()
