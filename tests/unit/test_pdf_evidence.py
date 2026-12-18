import unittest
from types import SimpleNamespace

from Back_end.app.documents.evidence import extract_torque, verified_fields


class PdfEvidenceTests(unittest.TestCase):
    def test_explicit_labels_override_partial_and_misassigned_fields(self):
        issues = []
        values = verified_fields("1. 부품: M60; 공구: 렌치", SimpleNamespace(part="M6", tool="M60"), issues)
        self.assertEqual((values["part"], values["tool"]), ("M60", "렌치"))
        self.assertEqual(len(issues), 2)

    def test_free_text_rejects_wrong_label_and_partial_identifier(self):
        issues = []
        values = verified_fields("1. M60 확인; 부품: 덮개", SimpleNamespace(spec="M6", tool="덮개"), issues)
        self.assertIsNone(values["spec"])
        self.assertIsNone(values["tool"])
        self.assertEqual(len(issues), 2)

    def test_numbered_title_and_multiline_labels(self):
        issues = []
        values = verified_fields(
            "1. 덮개 점검 부품：볼트 | 공구: 렌치\n규격: M6; 토크: 8 Nm; 적용 조건: 실내용; 주의: 오염 금지",
            SimpleNamespace(),
            issues,
        )
        self.assertEqual(values, dict(part="볼트", tool="렌치", spec="M6", condition="실내용",
                                      caution="오염 금지", direction=None))
        self.assertFalse(issues)

    def test_distinct_conditions_require_review_even_if_the_model_selected_one(self):
        issues = []
        values = verified_fields("조건: A; 적용 조건: B; 공구: 렌치; Tool: 렌치",
                                 SimpleNamespace(condition="A"), issues)
        self.assertIsNone(values["condition"])
        self.assertEqual(values["tool"], "렌치")
        self.assertEqual(len(issues), 1)
        self.assertIn("조건", issues[0])

    def test_scalar_torque_keeps_source_units(self):
        for source, expected in [("토크 9 Nm", ("9", "Nm")), ("토크：8.5 N·m로", ("8.5", "N·m")),
                                 ("Torque: 9,2 kgf·cm", ("9,2", "kgf·cm")), ("카드 확인", (None, None))]:
            with self.subTest(source=source):
                issues = []
                self.assertEqual(extract_torque(source, issues), expected)
                self.assertFalse(issues)

    def test_torque_alone_does_not_populate_specification(self):
        issues = []
        values = verified_fields("1. 확인; 토크: 8 Nm", SimpleNamespace(spec="8 Nm"), issues)
        self.assertIsNone(values["spec"])
        self.assertTrue(issues)

    def test_material_count_is_not_a_condition_or_specification(self):
        issues = []
        values = verified_fields("볼트 4EA 너트 4EA", SimpleNamespace(spec="4EA", condition="4EA"), issues)
        self.assertIsNone(values["spec"])
        self.assertIsNone(values["condition"])
        self.assertEqual(len([issue for issue in issues if "자재 수량" in issue]), 2)

    def test_count_with_a_real_condition_and_dimension_are_kept(self):
        issues = []
        values = verified_fields("품목 확인; 규격: M8 × 20 mm; 조건: 4개 미만일 때 보충",
                                 SimpleNamespace(), issues)
        self.assertEqual(values["spec"], "M8 × 20 mm")
        self.assertEqual(values["condition"], "4개 미만일 때 보충")
        self.assertFalse(issues)

    def test_work_sentence_is_not_a_direction_but_direction_label_is_kept(self):
        operation = "1  심볼 라벨을 지정 위치에 부착한다."
        issues = []
        values = verified_fields(operation, SimpleNamespace(direction=operation, spec=operation), issues)
        self.assertIsNone(values["direction"])
        self.assertIsNone(values["spec"])
        self.assertEqual(len(issues), 2)
        values = verified_fields(operation + "\n방향: 위쪽", SimpleNamespace(), [])
        self.assertEqual(values["direction"], "위쪽")

    def test_missing_or_unrecognized_unit_is_not_inferred(self):
        for source in ("토크 8", "토크 8 Nmm", "토크 8\nNm", "torque 8 kgf·mm"):
            with self.subTest(source=source):
                issues = []
                self.assertEqual(extract_torque(source, issues), ("8", None))
                self.assertIn("단위", issues[0])

    def test_ranges_tolerances_and_multiple_values_do_not_return_a_scalar(self):
        for source in ("토크 8~10 Nm", "토크 8±1 Nm", "토크 8 N·m (+/- 1)", "Torque: 8 - 10 Nm",
                       "토크 8 Nm; 토크 9 Nm", "토크: 8 Nm 이하"):
            with self.subTest(source=source):
                issues = []
                self.assertEqual(extract_torque(source, issues), (None, None))
                self.assertTrue(issues)
