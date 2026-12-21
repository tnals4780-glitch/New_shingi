import os
import unittest
from unittest.mock import Mock

import httpx
import pymupdf as pdf
from PIL import Image
from io import BytesIO

from Back_end.app.documents.analyze import Candidates, analyze_pdf
from Back_end.app.documents.extract import read_pdf
from ai.llm.local import OllamaClient
from Back_end.app.llm_api import create_app


def sample_pdf(lines, table=False):
    with pdf.open() as doc:
        page = doc.new_page(width=540, height=310)
        for i, line in enumerate(lines):
            page.insert_text((30, 38 + 28*i), line, fontname="korea", fontsize=12)
        if table:
            for y in (180, 210, 240):
                page.draw_line((30, y), (390, y))
            for x in (30, 210, 390):
                page.draw_line((x, 180), (x, 240))
            for x, y, value in [(40, 200, "항목"), (220, 200, "개수"), (40, 230, "카드"), (220, 230, "3")]:
                page.insert_text((x, y), value, fontname="korea", fontsize=12)
        return doc.tobytes()


SAMPLE = ["1. 카드 준비", "2. 색상 분류", "3. 카드 확인"]


class PdfImageTests(unittest.TestCase):
    def test_reused_work_image_is_extracted_on_each_page_beyond_old_limit(self):
        image = BytesIO()
        Image.new("RGB", (64, 64), "blue").save(image, format="PNG")
        with pdf.open() as document:
            for index in range(40):
                page = document.new_page()
                page.insert_text((30, 38), f"{index + 1}. Check item")
                page.insert_image(pdf.Rect(80, 180, 300, 400), stream=image.getvalue())
            _, assets = read_pdf(document.tobytes())
        self.assertEqual(len(assets), 40)
        self.assertEqual(assets[-1][:2], ("p40-work.png", "PDF 40쪽"))


def long_pdf(pages):
    with pdf.open() as doc:
        for i in range(1, pages + 1):
            page = doc.new_page()
            # Exceed the former 110,000-character limit across 300 pages.
            text = f"{i}. Check cards\n" + "Compare each card with the matching sample.\n" * 10
            page.insert_text((30, 38), text, fontsize=10)
        return doc.tobytes()


class PdfApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = Mock(model="fake")
        self.api = httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(self.client)),
                                     base_url="http://127.0.0.1:8000")
        self.addAsyncCleanup(self.api.aclose)

    async def upload(self, data, name="sample.pdf"):
        return await self.api.post("/api/llm/analyze", files={"file": (name, data, "application/pdf")},
                                   data={"process": "가상 실습", "version": "A"})

    async def test_bad_uploads(self):
        for data, name, expected in [(b"abc", "a.pdf", 422), (b"%PDF-xxx", "a.pdf", 422),
                                     (sample_pdf([]), "empty.pdf", 422), (b"test", "file.txt", 415),
                                     (b"x" * (50 * 1024**2 + 1), "large.pdf", 413)]:
            with self.subTest(name=name):
                self.assertEqual((await self.upload(data, name)).status_code, expected)
        self.client.run.assert_not_called()

    async def test_500_page_pdf_keeps_last_step(self):
        self.client.run.return_value = Candidates(steps=[
            {"first": 1, "last": 1, "facts": None},
        ])
        response = await self.upload(long_pdf(500))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(len(body["sections"]), 500)
        self.assertGreater(sum(len(s["text"]) for s in body["sections"]), 110_000)
        self.assertEqual(len(body["outline"]), 500)
        self.assertEqual(body["outline"][-1]["locator"], "PDF 500쪽 1행")
        self.assertEqual(body["outline"][-1]["quote"], "500. Check cards")
        self.assertEqual(self.client.run.call_count, 500)

    async def test_501_page_pdf_rejected_before_inference(self):
        response = await self.upload(long_pdf(501))
        self.assertEqual(response.status_code, 422)
        self.assertIn("500쪽", response.json()["detail"])
        self.assertIn("501쪽", response.json()["detail"])
        self.client.run.assert_not_called()

    async def test_grounding_and_missing_unit(self):
        self.client.run.return_value = Candidates(steps=[
            {"first": 1, "last": 1, "facts": {"title": "부품 확인", "part": "invented"}},
            {"first": 2, "last": 2, "facts": {"title": "표시 확인"}},
        ])
        r = await self.upload(sample_pdf(["1. 부품 확인 토크 8", "2. 표시 확인 토크 9 Nm"]))
        self.assertEqual(r.status_code, 200, r.text)
        result = r.json()
        self.assertEqual(result["status"], "needs_review")
        first, second = result["outline"]
        self.assertIsNone(first["part"])
        self.assertEqual(first["torque"], "8")
        self.assertIsNone(first["unit"])
        self.assertTrue(any("단위" in issue for issue in first["issues"]))
        self.assertEqual(second["unit"].replace(" ", ""), "Nm")
        self.assertEqual(first["locator"], "PDF 1쪽 1행")
        self.assertIn(first["quote"], result["sections"][0]["text"])

    async def test_invalid_line_and_table(self):
        self.client.run.return_value = Candidates(steps=[{"first": 9, "last": 9, "facts": None}])
        r = await self.upload(sample_pdf(SAMPLE, table=True))
        body = r.json()
        self.assertEqual(body["outline"], [])
        self.assertTrue(any("누락" in warning for warning in body["warnings"]))
        self.assertEqual(body["sections"][1]["locator"], "PDF 1쪽 1번 표")
        self.assertIn("카드", body["sections"][1]["text"])

    async def test_conflict_across_pages(self):
        self.client.run.return_value = Candidates(steps=[{"first": 1, "last": 1, "facts": {"title": "표시 확인"}}])
        with pdf.open() as doc:
            for i, value in enumerate([8, 9], 1):
                doc.new_page().insert_text((40, 40), f"{i}. 표시 확인 토크 {value} Nm", fontname="korea")
            result = (await self.upload(doc.tobytes())).json()
        self.assertEqual(result["status"], "needs_review")
        self.assertEqual(result["outline"][1]["locator"], "PDF 2쪽 1행")
        for step in result["outline"]:
            self.assertTrue(any("표기가 다릅니다" in issue for issue in step["issues"]))

    async def test_clean_numbered_steps(self):
        self.client.run.return_value = Candidates(steps=[
            {"first": i, "last": i, "facts": None} for i in range(1, len(SAMPLE) + 1)])
        r = await self.upload(sample_pdf(SAMPLE))
        self.assertEqual(r.json()["status"], "draft")
        self.assertEqual(len(r.json()["outline"]), 3)


@unittest.skipUnless(os.getenv("WI_SYNC_TEST_PORT"), "Requires local Ollama")
class LivePdfTests(unittest.TestCase):
    def test_korean_instructions(self):
        client = OllamaClient(int(os.environ["WI_SYNC_TEST_PORT"]))
        sections, steps, warnings = analyze_pdf(sample_pdf(SAMPLE), client)
        self.assertEqual(len(steps), 3, warnings)
        self.assertEqual([s.quote for s in steps], sections[0]["text"].splitlines())
