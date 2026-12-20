import unittest
from unittest.mock import Mock, patch

import pymupdf as pdf

from Back_end.app.documents.analyze import Candidates, analyze_pdf
from Back_end.app.documents.extract import InputError, read_pdf
from Back_end.app.documents.manuals import dashboard_step
from Back_end.app.reviews.manuals import ground


def form_pdf(extra_text="", *, title="카드 포장", part="카드", spec="A5", torque="8 Nm", note="", tool="자",
             fastener="클립"):
    rows = [
        ["공정명", title],
        ["사용자재", "품명", "규격", "수량", "보조자재", "작업위치(사진)"],
        ["A", part, spec, "1EA", "B"],
        [],
        ["체결자재"],
        [fastener, "2EA"],
        [],
        [],
        ["Bolt Torque", "Cycle Time", "Tool", "", "Note", ""],
        [torque, "10 sec", "1", tool, "1", note],
        ["", "", "2", "펜", "2", ""],
    ]
    with pdf.open() as doc:
        page = doc.new_page(width=660, height=440)
        for x in range(30, 631, 100):
            page.draw_line((x, 30), (x, 360))
        for y in range(30, 361, 30):
            page.draw_line((30, y), (630, y))
        for i, row in enumerate(rows):
            for j, cell in enumerate(row):
                if cell:
                    font = "helv" if cell.isascii() else "korea"
                    page.insert_text((35 + j * 100, 50 + i * 30), cell, fontname=font, fontsize=10)
        if extra_text:
            page.insert_text((30, 405), extra_text, fontname="korea", fontsize=10)
        return doc.tobytes()


class PdfFormTests(unittest.TestCase):
    def test_identifier_keeps_underscore_in_reading_order(self):
        client = Mock()
        sections, steps, _ = analyze_pdf(form_pdf(part="ABC_XYZ-123"), client)
        client.run.assert_not_called()
        self.assertEqual(steps[0].part, "ABC_XYZ-123")
        self.assertIn(steps[0].part, sections[1]["text"])

    def test_complete_form_uses_source_table_without_inference(self):
        client = Mock()
        sections, steps, _ = analyze_pdf(form_pdf(), client)
        client.run.assert_not_called()
        self.assertEqual(len(steps), 1)
        step = steps[0]
        self.assertEqual(step.quote, sections[1]["text"])
        self.assertEqual((step.title, step.part, step.spec), ("카드 포장", "카드", "A5"))
        self.assertEqual((step.torque, step.unit), ("8", "Nm"))
        self.assertEqual(step.locator, "PDF 1쪽 1번 표")
        self.assertFalse(step.ordered)
        self.assertTrue(step.issues)
        self.assertEqual(step.form.quantity, "1EA")
        self.assertEqual(step.form.tools, ["자", "펜"])
        self.assertEqual([(f.name, f.quantity) for f in step.form.fasteners], [("클립", "2EA")])

    def test_extra_instruction_outside_form_reaches_model(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[])
        analyze_pdf(form_pdf("포장 후 카드 개수를 확인하세요."), client)
        client.run.assert_called()

    def test_metadata_sheet_and_revision_are_retained_in_source(self):
        sources, _ = read_pdf(form_pdf(), include_images=False)
        body, sheet = sources
        header = "실습 | 문서 | A | 개정 | 1\n작성일 | 2026-01-01\n대상 모델명 | 종이 | 유형 | 기본"
        footer = "DEMO-123 Rev. 1.0"
        body["text"] = "\n".join([header.replace("|", " "), body["text"], footer])
        sheet["locator"] = "PDF 1쪽 2번 표"
        sources.insert(1, {"locator": "PDF 1쪽 1번 표", "text": header})
        client = Mock()
        with patch("Back_end.app.documents.analyze.read_pdf", return_value=(sources, [])):
            original, steps, _ = analyze_pdf(b"%PDF-test", client)
        client.run.assert_not_called()
        self.assertIn(footer, original[0]["text"])
        self.assertEqual(original[1]["text"], header)
        self.assertEqual(steps[0].locator, "PDF 1쪽 2번 표")
        self.assertEqual(steps[0].quote, sheet["text"])

    def test_missing_tool_does_not_move_a_note_into_the_tool_slot(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[])
        analyze_pdf(form_pdf(tool="", note="내용 확인"), client)
        client.run.assert_called()

    def test_slash_unit_normalizes_but_keeps_original_cell_and_note(self):
        client = Mock()
        sections, steps, _ = analyze_pdf(form_pdf(torque="8.5 N/M", note="표면 확인"), client)
        client.run.assert_not_called()
        step, = steps
        self.assertEqual((step.torque, step.unit), ("8.5", "N·m"))
        self.assertEqual(step.form.torque_text, "8.5 N/M")
        self.assertEqual(step.form.notes, ["표면 확인"])
        self.assertFalse(any("단위" in issue for issue in step.issues))
        self.assertTrue(any("비고" in issue for issue in step.issues))
        draft = dashboard_step(step)
        self.assertIn("토크 8.5 N·m", draft.detail)
        self.assertIn("8.5 N/M", draft.quote)
        ground([draft], sections, [])
        with self.assertRaises(InputError):
            ground([draft.model_copy(update={"detail": "토크 9.5 N·m"})], sections, [])

    def test_multiple_readings_or_qualifications_are_not_single_values(self):
        for cell, note in [
            ("8 N/M, 9 N/M", ""), ("8 N/M", "9 N/M"), ("8 Nm 이하", ""),
        ]:
            with self.subTest(cell=cell, note=note):
                client = Mock()
                _, steps, _ = analyze_pdf(form_pdf(torque=cell, note=note), client)
                client.run.assert_not_called()
                step, = steps
                self.assertEqual((step.torque, step.unit), (None, None))
                self.assertTrue(any("토크" in issue for issue in step.issues))

    def test_torque_conflicts_compare_the_same_fastener_configuration(self):
        with pdf.open() as document:
            for fastener, torque in (("M6 볼트", "8 N/M"), ("M8 볼트", "12 N/M"), ("M6 볼트", "9 N/M")):
                with pdf.open(stream=form_pdf(torque=torque, fastener=fastener), filetype="pdf") as form:
                    document.insert_pdf(form)
            _, steps, _ = analyze_pdf(document.tobytes(), Mock())
        self.assertEqual(
            [any("토크 표기가 다릅니다" in issue for issue in step.issues) for step in steps],
            [True, False, True],
        )

    def test_mixed_document_preserves_page_order_and_source(self):
        client = Mock()
        client.run.return_value = Candidates(steps=[{"first": 1, "last": 1, "facts": None}])
        with pdf.open() as doc, pdf.open(stream=form_pdf(), filetype="pdf") as sheet:
            doc.insert_pdf(sheet)
            doc.new_page().insert_text((40, 40), "1. Check packaging")
            doc.insert_pdf(sheet)
            sections, steps, _ = analyze_pdf(doc.tobytes(), client)
        client.run.assert_called_once()
        self.assertEqual([s.locator for s in steps], ["PDF 1쪽 1번 표", "PDF 2쪽 1행", "PDF 3쪽 1번 표"])
        self.assertEqual(steps[2].quote, sections[-1]["text"])
        self.assertIsNone(steps[1].form)
