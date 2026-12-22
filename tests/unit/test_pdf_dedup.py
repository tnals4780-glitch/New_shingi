import unittest
from unittest.mock import Mock, patch

from Back_end.app.documents.analyze import Candidates, analyze_pdf


def analyze_pages(client, *pages):
    sections = [{"locator": f"PDF {i}쪽", "text": text} for i, text in enumerate(pages, 1)]
    with patch("Back_end.app.documents.analyze.read_pdf", return_value=(sections, [])):
        return analyze_pdf(b"%PDF-test", client)


class PdfDedupTests(unittest.TestCase):
    def test_reversed_end_can_only_recover_with_adjacent_field(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[
            {"first": 2, "last": 1, "facts": None}, {"first": 3, "last": 3, "facts": None}
        ])
        _, steps, warnings = analyze_pages(client, "문서명\n1. 라벨 확인\n공구: 확대경")
        self.assertEqual([(s.locator, s.tool) for s in steps], [("PDF 1쪽 2-3행", "확대경")])
        self.assertTrue(any("복원" in message for message in warnings))
        _, steps, _ = analyze_pages(client, "문서명\n1. 라벨 확인\n2. 품목 확인")
        self.assertEqual([s.locator for s in steps], ["PDF 1쪽 3행"])

    def test_separate_attributes_keep_numbered_step_and_next_operation(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[
            {"first": i, "last": i, "facts": None} for i in range(1, 4)
        ])
        text = "1. 라벨 확인\n부품: KX_71; 공구: 확대경; 주의: 표면 손상 금지\n2. 확인 기록"
        _, steps, _ = analyze_pages(client, text, text)
        client.run.assert_called_once()
        self.assertEqual(len(steps), 4)
        self.assertEqual([s.locator for s in steps], [
            "PDF 1쪽 1-2행", "PDF 1쪽 3행", "PDF 2쪽 1-2행", "PDF 2쪽 3행"])
        self.assertEqual((steps[0].part, steps[0].tool, steps[0].caution),
                         ("KX_71", "확대경", "표면 손상 금지"))
        self.assertEqual(client.run.return_value.steps[0].last, 1)

    def test_header_is_kept_in_source_but_not_sent_as_work(self):
        header = "작업지침서 | A\n작성일 | 2026-01-01\n모델명 | 샘플"
        text = header.replace(" | ", " ") + "\n1. 카드 확인\nTEST-A Rev.1"
        sources = [{"locator": "PDF 1쪽", "text": text},
                   {"locator": "PDF 1쪽 1번 표", "text": header}]
        client = Mock()
        client.run.return_value = Candidates(steps=[{"first": 4, "last": 4, "facts": None}])
        with patch("Back_end.app.documents.analyze.read_pdf", return_value=(sources, [])):
            sections, steps, _ = analyze_pdf(b"%PDF-test", client)
        prompt, data, _ = client.run.call_args.args
        self.assertEqual(prompt.name, "pdf_steps.md")
        self.assertEqual(data["lines"], [{"id": 4, "text": "1. 카드 확인"}])
        self.assertEqual(sections[0]["text"], text)
        self.assertEqual(steps[0].locator, "PDF 1쪽 4행")

    def test_header_with_extra_instruction_is_not_discarded(self):
        header = "작업지침서 | A\n작성일 | 2026-01-01\n모델명 | 샘플"
        sources = [{"locator": "PDF 1쪽", "text": header.replace(" | ", " ") + " 1. 카드 확인"},
                   {"locator": "PDF 1쪽 1번 표", "text": header}]
        client = Mock()
        client.run.return_value = Candidates(steps=[])
        with patch("Back_end.app.documents.analyze.read_pdf", return_value=(sources, [])):
            analyze_pdf(b"%PDF-test", client)
        self.assertIn("카드 확인", client.run.call_args.args[1]["lines"][-1]["text"])

    def test_reference_torque_and_column_headers_stay_in_source_only(self):
        text = ("TORQUE CHECK\nNo Size MIN(N/M) MAX(N/M) 설정값(N/M) 비고\n"
                "1 M3 0.6 0.9 0.8\n위치 (사진) No 작 업 방 법\n"
                "BOLT TORQUE Target Time TOOL Note\n1. 카드 위치를 확인한다.")
        table = "No | Size | MIN(N/M) | MAX(N/M) | 설정값(N/M) | 비고\n1 | M3 | 0.6 | 0.9 | 0.8 |"
        sources = [{"locator": "PDF 1쪽", "text": text}, {"locator": "PDF 1쪽 1번 표", "text": table}]
        client = Mock()
        client.run.return_value = Candidates(steps=[{"first": 6, "last": 6, "facts": None}])
        with patch("Back_end.app.documents.analyze.read_pdf", return_value=(sources, [])):
            sections, steps, _ = analyze_pdf(b"%PDF-test", client)
        client.run.assert_called_once()
        self.assertEqual(client.run.call_args.args[1]["lines"], [{"id": 6, "text": "1. 카드 위치를 확인한다."}])
        self.assertEqual([s["text"] for s in sections], [text, table])
        step, = steps
        self.assertIsNone(step.condition)
        self.assertIsNone(step.direction)

    def test_table_note_becomes_step_and_tool_stays_in_its_column(self):
        rows = [
            ("공정명 포장 조립", "공정명 | 포장 조립"),
            ("고정 및 체결 자재.", "고정 및 체결 자재."),
            ("고정 볼트 4EA", "고정 볼트 | 4EA"),
            ("BOLT TORQUE Target Time TOOL Note", "Bolt Torque | Target Time | Tool | | Note |"),
            ("1 전동 드릴 1 표시한 자리에 배치할 것.", "8 N·m | 10초 | 1 | 전동 드릴 | 1 | 표시한 자리에 배치할 것."),
            ("8 N·m 10초", ""),
            ("2 렌치 2", " | | 2 | 렌치 | 2 |"),
        ]
        text = "\n".join(line for line, _ in rows)
        table = "\n".join(cells for _, cells in rows if cells)
        sources = [{"locator": "PDF 1쪽", "text": text}, {"locator": "PDF 1쪽 1번 표", "text": table}]
        client = Mock()
        with patch("Back_end.app.documents.analyze.read_pdf", return_value=(sources, [])):
            sections, steps, _ = analyze_pdf(b"%PDF-test", client)
        client.run.assert_not_called()
        self.assertEqual([step.title for step in steps], ["포장 조립", "표시한 자리에 배치할 것."])
        self.assertEqual(steps[1].tool, "전동 드릴")
        self.assertIsNone(steps[1].spec)
        self.assertTrue(steps[1].columns_verified)
        self.assertEqual(steps[1].quote, rows[4][0])
        self.assertEqual(sections[0]["text"], text)

    def test_isolated_identifiers_are_filtered_without_losing_action_context(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[
            {"first": 1, "last": 1, "facts": None},
            {"first": 2, "last": 2, "facts": None},
            {"first": 3, "last": 4, "facts": None},
        ])
        text = "XX01, YY01\n2. XX000X-XX000-X000\n1. 식별자를 확인합니다.\nXX01"
        sections, steps, warnings = analyze_pages(client, text)
        self.assertEqual(sections[0]["text"], text)
        self.assertEqual([step.quote for step in steps], ["1. 식별자를 확인합니다.\nXX01"])
        self.assertEqual(warnings, [])

    def test_split_material_identifiers_are_filtered_only_in_the_material_section(self):
        heading = "사용 자재/심볼 | 품명 | 규격 | 수량 | 연결 자재/심볼 | 작업 위치 (사진)"
        body = (heading.replace(" | ", " ") + "\nFUSE,\nXX01,\nZZ1 퓨즈 M6 1EA"
                "\n표시한 자리에 배치할 것.\n고정 및 체결 자재.\n1. XX01을 확인합니다.")
        table = (heading + "\nFUSE, ZZ1 | 퓨즈 | M6 | 1EA | XX01, XX02 | 표시한 자리에 배치할 것."
                 "\n고정 및 체결 자재.")
        sources = [{"locator":"PDF 1쪽", "text":body}, {"locator":"PDF 1쪽 1번 표", "text":table}]
        client = Mock()
        def read_steps(prompt, data, schema):
            index = data["lines"][0]["id"]
            return schema(steps=[{"first": index, "last": index, "facts": None}])
        client.run.side_effect = read_steps
        with patch("Back_end.app.documents.analyze.read_pdf", return_value=(sources, [])):
            sections, steps, _ = analyze_pdf(b"%PDF-test", client)
        self.assertEqual([call.args[1]["lines"][0]["id"] for call in client.run.call_args_list], [5, 7])
        self.assertEqual([step.title for step in steps], ["표시한 자리에 배치할 것.", "XX01을 확인합니다."])
        self.assertEqual(sections[0]["text"], body)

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
