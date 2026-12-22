"""토크 값마다 바로 뒤 단위를 확인하는 검수 규칙 (Back_end/app/reviews/manuals.py)."""
import unittest

from Back_end.app.reviews.manuals import missing_torque_unit

WITH_UNIT = [
    '토크 1차 25 N·m, 2차 40 N·m',      # 다단계 체결
    '토크 2단계 체결: 25 N·m',
    '토크 1회 25 N·m',
    '토크: 8.5 N·m로 조인다',           # 단위 뒤 한글 조사
    '토크 20Nm로 체결',
    '토크: 8.5 N·m입니다',
    '토크 12~14 N·m, 토크 20 N·m',
    '토크 8～10 N·m', '토크 8∼10 N·m', '토크 8−10 N·m', '토크 8 – 10 N·m', '토크 25±2 N·m',
    '토크: 27.44 N/M', '토크 10 kgf/cm', '토크 10 kgf·cm', 'Torque: 12.5 Nm',
    '토크 1번 확인', '토크 12차 점검',      # 서수는 토크 값이 아님
    '토크 렌치를 준비한다',
]
WITHOUT_UNIT = [
    '토크 12, 토크 20 N·m',             # 앞 값만 단위 없음
    'Torque: 12.5 Nm, Torque: 20',     # 뒤 값만 단위 없음
    '토크 1차 25, 2차 40 N·m',          # 1차 값 단위 없음
    '토크 12~14',
    '토크 25.',
    '토크 8\nN·m',                      # 줄바꿈으로 떨어진 단위
    '토크 25 Nmm',
]


class TorqueUnit(unittest.TestCase):
    def test_values_followed_by_unit(self):
        for text in WITH_UNIT:
            with self.subTest(text=text):
                self.assertFalse(missing_torque_unit(text))

    def test_values_without_unit(self):
        for text in WITHOUT_UNIT:
            with self.subTest(text=text):
                self.assertTrue(missing_torque_unit(text))


if __name__ == '__main__':
    unittest.main()
