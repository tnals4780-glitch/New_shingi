import unittest
from unittest.mock import Mock, patch

from ai.document.analyze import Candidates, analyze_pdf


def analyze_pages(client, *pages):
    sections = [{"locator": f"PDF {i}쪽", "text": text} for i, text in enumerate(pages, 1)]
    with patch("ai.document.analyze.read_pdf", return_value=(sections, [])):
        return analyze_pdf(b"%PDF-test", client)


class PdfDedupTests(unittest.TestCase):
    def test_same_prediction_preserves_each_source_and_order_validation(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[{"first": 1, "last": 1, "facts": None}])
        _, steps, _ = analyze_pages(client, "1. 카드 준비", "1. 카드 준비")
        client.run.assert_called_once()
        self.assertEqual([s.locator for s in steps], ["PDF 1쪽 1행", "PDF 2쪽 1행"])
        self.assertEqual([s.ordered for s in steps], [True, False])
        self.assertEqual([s.title for s in steps], ["카드 준비", "카드 준비"])
        self.assertFalse(steps[0].issues)
        self.assertTrue(steps[1].issues)

    def test_inference_cache_does_not_cross_requests(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[])
        for _ in range(2):
            _, _, warnings = analyze_pages(client, "1. 카드 준비", "1. 카드 준비")
            self.assertTrue(any("PDF 1쪽" in warning for warning in warnings))
            self.assertTrue(any("PDF 2쪽" in warning for warning in warnings))
        self.assertEqual(client.run.call_count, 2)

    def test_changed_number_and_row_position_require_new_inference(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[])
        repeated = "표시 확인 토크 8 Nm"
        changed = "표시 확인 토크 9 Nm"
        # Identical text at row 17 must not reuse a row 1 prediction.
        page = "항목\n" * 16 + repeated
        analyze_pages(client, repeated, changed, page, repeated)
        self.assertEqual(client.run.call_count, 4)

    def test_compact_response_keeps_label_values_and_multiline_evidence(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[{"first": 1, "last": 3, "facts": None}])
        source = "1. 외관 확인\n조건: 실내용; 공구: 확대경\n주의: 표면 손상 금지"
        _, steps, warnings = analyze_pages(client, source)
        self.assertEqual(warnings, [])
        self.assertEqual(len(steps), 1)
        step = steps[0]
        self.assertEqual((step.title, step.locator, step.quote), ("외관 확인", "PDF 1쪽 1-3행", source))
        self.assertEqual((step.condition, step.tool, step.caution), ("실내용", "확대경", "표면 손상 금지"))
        self.assertIsNone(step.direction)

    def test_unassigned_technical_line_is_flagged_on_both_pages(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[{"first": 1, "last": 1, "facts": None}])
        source = "1. 외관 확인\n주의: 표면 손상 금지"
        _, steps, warnings = analyze_pages(client, source, source)
        client.run.assert_called_once()
        self.assertIsNone(steps[0].caution)
        self.assertTrue(any("PDF 1쪽 2행" in msg for msg in warnings))
        self.assertTrue(any("PDF 2쪽 2행" in msg for msg in warnings))
