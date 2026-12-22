import json
import unittest
from unittest.mock import Mock, patch

import httpx

from Back_end.app.documents.analyze import Candidates, analyze_pdf
from ai.llm.local import OllamaClient
from ai.llm.pdf_retrieval import (
    AnswerSelection, answer_pdf_question, answer_pdf_question_pages, ground_pdf_step_spans,
    pdf_evidence_batches, pdf_evidence_plan, prepare_pdf_step_input, retrieve_pdf_evidence,
)
from ai.llm.local import LocalModelError
from ai.llm.pdf_retrieval import ANSWER_PROMPT

# Synthetic practice-kit pages. They mirror common layouts, not any real document.
HEADER = ["관리번호   QX-01   Rev.  2", "연습 키트 조립 지침서.    작성일  2020-01-01", "적용모델명  TEST-A   페이지  {page} / 9"]
FOOTER = "QX-01                Rev.2"
WORK = [
    "1   덮개를 받침 위에 올려놓은",
    "다.",
    "(덮개 방향 주의할 것.)",
    "2  나사와 와셔를 순서대로 받침과",
    "덮개에 끼울 것.",
]


def rows(texts, start=1):
    return {"lines": [{"id": i, "text": text} for i, text in enumerate(texts, start)]}


def page(number, body):
    return {"locator": f"PDF {number}쪽", "text": "\n".join(
        [line.format(page=number) for line in HEADER] + body + [FOOTER])}


def ollama(responses, seen):
    def respond(request):
        payload = json.loads(request.read())
        seen.append(json.loads(payload["messages"][1]["content"]))
        return httpx.Response(200, json={"done": True, "done_reason": "stop", "message": {
            "content": json.dumps({"steps": responses.pop(0)})}})
    return OllamaClient(transport=httpx.MockTransport(respond))


class StepInputTests(unittest.TestCase):
    def test_document_control_rows_are_not_sent_or_used_as_step_starts(self):
        source = [line.format(page=3) for line in HEADER] + ["작성   검토   승인", "`", *WORK, FOOTER]
        data, blocked = prepare_pdf_step_input(rows(source))
        self.assertEqual([row["text"] for row in data["lines"]], WORK)
        self.assertTrue({1, 2, 3, 4, 5, 11} <= blocked)
        self.assertEqual(data["numbered_line_ids"], [6, 9])
        self.assertEqual(data["continuation_line_ids"], [7, 10])

    def test_cover_and_heading_only_batches_skip_inference(self):
        seen = []
        client = ollama([], seen)
        for batch in (["PRACTICE KIT", "SAMPLE WORKS", "연습 키트 조립 지침서."],
                      ["관리번호 QX-01 Rev. 2", "적용모델명 TEST-A 페이지 4 / 9"],
                      ["2", "3", "4"]):
            with self.subTest(batch=batch):
                self.assertEqual(client.run(client_prompt(), rows(batch), Candidates).steps, [])
        self.assertEqual(seen, [])

    def test_spaced_number_needs_a_sentence_to_count_as_a_step(self):
        data, _ = prepare_pdf_step_input(rows(["1  받침 고무   A-10   4", "2  덮개를 닫는다."]))
        self.assertEqual(data["numbered_line_ids"], [2])


class StepGroundingTests(unittest.TestCase):
    def test_remark_between_operations_joins_previous_step_with_verbatim_caution(self):
        data, blocked = prepare_pdf_step_input(rows(WORK))
        steps = Candidates(steps=[
            {"first": 1, "last": 2, "facts": {"title": "1   덮개를 받침 위에 올려놓은", "direction": "덮개 방향"}},
            {"first": 4, "last": 5, "facts": None},
        ]).steps
        first, second = ground_pdf_step_spans(steps, data, blocked)
        self.assertEqual((first.first, first.last, second.first, second.last), (1, 3, 4, 5))
        self.assertEqual(first.facts.caution, "덮개 방향 주의할 것.")
        self.assertEqual(first.facts.direction, "덮개 방향")
        self.assertEqual(first.facts.title, "덮개를 받침 위에 올려놓은")
        self.assertEqual(second.facts.title, "나사와 와셔를 순서대로 받침과")

    def test_verbatim_model_caution_is_kept_and_number_is_removed_from_title(self):
        source = ["2. 고정 상태 확인", "※ 손이 끼지 않도록 주의", "고정 상태를 다시 본다."]
        data, blocked = prepare_pdf_step_input(rows(source))
        steps = Candidates(steps=[{"first": 1, "last": 3, "facts": {
            "title": "2. 고정 상태 확인", "caution": "고정 상태를 다시 본다."}}]).steps
        (step,) = ground_pdf_step_spans(steps, data, blocked)
        self.assertEqual(step.facts.title, "고정 상태 확인")
        self.assertEqual(step.facts.caution, "고정 상태를 다시 본다.")
        steps = Candidates(steps=[{"first": 1, "last": 3, "facts": {"title": "10 고정 상태 확인", "direction": "다."}}]).steps
        self.assertEqual(ground_pdf_step_spans(steps, data, blocked)[0].facts.direction, "")
        self.assertEqual(ground_pdf_step_spans(steps, data, blocked)[0].facts.title, "고정 상태 확인")

    def test_page_analysis_keeps_source_check_and_attaches_remark(self):
        seen = []
        client = ollama([[{"first": 4, "last": 5, "facts": {"title": "1   덮개를 받침 위에 올려놓은"}},
                          {"first": 7, "last": 8, "facts": None}]], seen)
        sections = [page(2, WORK)]
        with patch("Back_end.app.documents.analyze.read_pdf", return_value=(sections, [])):
            _, steps, _ = analyze_pdf(b"%PDF-test", client)
        self.assertEqual([step.locator for step in steps], ["PDF 2쪽 4-6행", "PDF 2쪽 7-8행"])
        self.assertEqual(steps[0].caution, "덮개 방향 주의할 것.")
        self.assertEqual(steps[0].title, "덮개를 받침 위에 올려놓은")
        self.assertFalse(any("제목" in issue for issue in steps[0].issues))
        self.assertEqual([row["id"] for row in seen[0]["lines"]], [4, 5, 6, 7, 8])


def client_prompt():
    from ai.llm.pdf_retrieval import STEP_PROMPT
    return STEP_PROMPT


TORQUE_TABLE = "덮개 조임 | 공구\n7.5 N·m | 토크렌치"


class EvidenceTests(unittest.TestCase):
    def sections(self):
        body = [page(1, ["PRACTICE KIT", "연습 키트 조립 지침서."])]
        body += [page(number, ["공 정 명    덮개 조립.", "위치 (사진)   No   작 업 방 법", *WORK])
                 for number in (2, 3, 4)]
        body.append({"locator": "PDF 2쪽 1번 표", "text": " | 연습 키트 조립 지침서. | 관리번호 | QX-01 | Rev. | 2"})
        body.append({"locator": "PDF 2쪽 2번 표", "text": TORQUE_TABLE})
        body.append({"locator": "PDF 3쪽 1번 표", "text": "공정명 | 덮개 조립.\n볼트 | 4"})
        return body

    def test_repeated_headers_titles_and_document_info_are_not_candidates(self):
        found = str(retrieve_pdf_evidence(self.sections(), "연습 키트 덮개 조임 토크 수치와 단위"))
        for text in ("관리번호", "지침서", "페이지", "Rev"):
            self.assertNotIn(text, found)
        # A target named only in the document title does not support any row.
        self.assertEqual(retrieve_pdf_evidence(self.sections(), "연습 키트 토크 수치와 단위"), [])
        evidence = retrieve_pdf_evidence(self.sections(), "덮개 조임 토크 수치와 단위")
        self.assertEqual([item["locator"] for item in evidence], ["PDF 2쪽 2번 표 2행"])
        self.assertEqual(evidence[0]["header"]["quote"], "덮개 조임 | 공구")

    def test_order_question_uses_operation_rows_not_process_names_or_headings(self):
        evidence = retrieve_pdf_evidence(self.sections(), "작업 순서는?")
        # Each operation spans its wrapped sentence and remark; identical wording on later pages is dropped.
        self.assertEqual([item["locator"] for item in evidence], ["PDF 2쪽 6-8행", "PDF 2쪽 9-10행"])
        self.assertEqual(evidence[0]["quote"], "\n".join(WORK[:3]))
        self.assertEqual(evidence[1]["quote"], "\n".join(WORK[3:]))
        self.assertEqual([item["context"] for item in evidence],
                         [[{"locator": "PDF 2쪽 4행", "quote": "공 정 명    덮개 조립."}]] * 2)

    def test_caution_question_needs_caution_row_and_matching_target(self):
        evidence = retrieve_pdf_evidence(self.sections(), "덮개 작업의 주의사항을 알려줘")
        self.assertEqual({item["quote"] for item in evidence}, {"(덮개 방향 주의할 것.)"})
        # The remark is bound to its process and preceding operation.
        self.assertEqual([item["quote"] for item in evidence[0]["context"]],
                         ["공 정 명    덮개 조립.", WORK[0], WORK[1]])
        self.assertEqual(retrieve_pdf_evidence(self.sections(), "받침 고무 교체 주의사항"), [])

    def test_nearest_sub_heading_is_the_header_and_must_match_the_target(self):
        table = {"locator": "PDF 5쪽 2번 표", "text": "\n".join([
            "공정명 | 덮개 조립", "작업 내용", "1 2 | 덮개를 닫는다.", "덮개 조임 토크 | 공구", "7.5 N·m | 토크렌치"])}
        (item,) = retrieve_pdf_evidence([table], "덮개 조임 토크 단위")
        self.assertEqual(item["locator"], "PDF 5쪽 2번 표 5행")
        self.assertEqual(item["header"], {"locator": "PDF 5쪽 2번 표 4행", "quote": "덮개 조임 토크 | 공구"})
        self.assertEqual(retrieve_pdf_evidence([table], "받침 토크 단위"), [])
        unrelated = {"locator": "PDF 6쪽 2번 표", "text": "공정명 | 받침 조립\n토크 | 공구\n7.5 N·m | 토크렌치"}
        self.assertEqual(retrieve_pdf_evidence([unrelated], "덮개 토크 단위"), [])

    def test_header_or_count_alone_is_not_unit_evidence(self):
        sections = [{"locator": "PDF 1쪽 1번 표", "text": "토크 | 비고\n덮개 | 확인"},
                    {"locator": "PDF 1쪽", "text": "볼트 4\n(TORQUE 작업할 것.)"}]
        self.assertEqual(retrieve_pdf_evidence(sections, "토크 수치와 단위"), [])
        steps = [{"locator": "PDF 2쪽 1번 표", "text": "부품 | 규격\n1 2 | 덮개 50/60Hz 확인 (토크 작업할 것.)"}]
        self.assertEqual(retrieve_pdf_evidence(steps, "덮개 토크 수치와 단위"), [])

    def test_unsupported_question_returns_empty_without_model_call(self):
        client = Mock()
        self.assertEqual(answer_pdf_question(self.sections(), "가상 동위원소 임계값은?", client), [])
        client.run.assert_not_called()
        client.run.return_value = AnswerSelection(evidence_ids=[])
        self.assertEqual(answer_pdf_question(self.sections(), "덮개 조임 토크", client), [])
        client.run.assert_called_once()


def form_table(page, process, part, bolt, value):
    """A synthetic process form: process, part, fasteners, then a torque block."""
    return {"locator": f"PDF {page}쪽 2번 표", "text": "\n".join([
        f"공정명 | {process}", "사용 자재 | 품명 | 수량", f"{process[:4]} | {part} | 1EA",
        "고정 및 체결 자재.", f"{bolt}X20 육각 볼트 | 2EA",
        "BOLT TORQUE | Target Time | TOOL", f"{value} N/M | 1.0분 | 1 | 전동 드릴 | 1", f"2 | {bolt} 토크렌치 | 2"])}


class TableLinkTests(unittest.TestCase):
    def sections(self):
        return [form_table(1, "AA01 + 받침 조립.", "BUS_GROUND", "M10", "27.4"),
                form_table(7, "BB01 + 받침 조립.", "BUS_MAIN BUSBAR-1", "M10", "27.4"),
                form_table(8, "BB01 + 받침 조립.", "BUS_MAIN BUSBAR-1", "M10", "27.4"),
                form_table(9, "BB01 + 받침 조립.", "BUS_MAIN BUSBAR-1", "M8", "13.7"),
                form_table(10, "BB02 + 받침 조립.", "BUS_MAIN BUSBAR-2", "M10", "27.4")]

    def test_korean_english_case_width_and_hyphen_variants_name_the_same_part(self):
        for question in ("부스바 체결 토크", "BUSBAR 토크", "bus-bar 토크", "ＢＵＳＢＡＲ 토크"):
            with self.subTest(question=question):
                pages = {item["locator"].split("쪽")[0] for item in retrieve_pdf_evidence(self.sections(), question)}
                self.assertEqual(pages, {"PDF 7", "PDF 9", "PDF 10"})

    def test_pairs_written_in_the_document_are_used(self):
        sections = [{"locator": "PDF 1쪽", "text": "덮개판(COVER PLATE) 표시를 확인한다."},
                    {"locator": "PDF 2쪽 1번 표", "text": "공정명 | 마감\nCOVER-PLATE 체결 | 공구\n3.4 N·m | 렌치"}]
        evidence = retrieve_pdf_evidence(sections, "덮개판 토크 단위")
        self.assertEqual([item["locator"] for item in evidence], ["PDF 2쪽 1번 표 3행"])

    def test_table_row_is_linked_to_process_part_fastener_header_and_tool(self):
        evidence = retrieve_pdf_evidence(self.sections(), "부스바 토크")
        first = evidence[0]
        self.assertEqual(first["header"]["quote"], "BOLT TORQUE | Target Time | TOOL")
        self.assertEqual([item["quote"] for item in first["context"]], [
            "공정명 | BB01 + 받침 조립.", "BB01 | BUS_MAIN BUSBAR-1 | 1EA", "M10X20 육각 볼트 | 2EA",
            "2 | M10 토크렌치 | 2"])

    def test_values_for_different_conditions_are_all_offered_and_duplicates_only_within_a_process(self):
        evidence = retrieve_pdf_evidence(self.sections(), "부스바 토크 수치와 단위")
        values = [item["quote"].split(" ")[0] for item in evidence]
        self.assertEqual(sorted(set(values)), ["13.7", "27.4"])
        # Page 8 repeats page 7 within the same process; page 10 is another process.
        self.assertEqual([item["locator"] for item in evidence],
                         ["PDF 7쪽 2번 표 7행", "PDF 9쪽 2번 표 7행", "PDF 10쪽 2번 표 7행"])

    def test_stated_size_selects_only_matching_rows(self):
        self.assertEqual([item["locator"] for item in retrieve_pdf_evidence(self.sections(), "M8 볼트 부스바 체결 토크는?")],
                         ["PDF 9쪽 2번 표 7행"])
        self.assertEqual(retrieve_pdf_evidence(self.sections(), "M3 볼트 부스바 체결 토크는?"), [])

    def test_body_caution_and_merged_table_cell_are_kept_once(self):
        sections = [page(2, WORK), {"locator": "PDF 2쪽 2번 표", "text": "공정명 | 덮개 조립\n" + " ".join(WORK)},
                    page(3, ["공 정 명    받침 조립.", "1   받침을 놓는다.", "(손 끼임 주의할 것.)"])]
        evidence = retrieve_pdf_evidence(sections, "덮개 주의사항")
        self.assertEqual([item["locator"] for item in evidence], ["PDF 2쪽 6행"])


class ContinuationTests(unittest.TestCase):
    def sections(self):
        return [page(number, [f"공 정 명    {zone}구역 덮개 조립.", f"1   덮개를 {zone}구역에 놓는다.",
                              f"2   나사를 {zone}구역에서 조인다."]) for number, zone in enumerate("ABCDEFGHIJ", 1)]

    def test_order_question_reaches_the_last_step_across_batches(self):
        batches = pdf_evidence_batches(self.sections(), "작업 순서는?")
        self.assertEqual([len(batch) for batch in batches], [6, 6, 6, 2])
        client = Mock()
        client.run.side_effect = lambda _, payload, __: AnswerSelection(evidence_ids=list(payload["evidence"]))
        result = answer_pdf_question_pages(self.sections(), "작업 순서는?", client)
        self.assertEqual(client.run.call_count, 4)
        self.assertTrue(all(len(call.args[1]["evidence"]) <= 6 for call in client.run.call_args_list))
        self.assertEqual(result["citations"][-1]["locator"], "PDF 10쪽 6행")
        self.assertIsNone(result["next_batch"])

    def test_partial_answer_reports_the_remaining_batches(self):
        client = Mock()
        client.run.return_value = AnswerSelection(evidence_ids=[1])
        result = answer_pdf_question_pages(self.sections(), "작업 순서는?", client, max_calls=2)
        self.assertEqual((result["next_batch"], result["remaining_batches"], result["remaining_candidates"]),
                         (2, 2, 8))
        resumed = answer_pdf_question_pages(self.sections(), "작업 순서는?", client, start=2)
        self.assertIsNone(resumed["next_batch"])


class ExactDuplicateTests(unittest.TestCase):
    def test_same_value_with_different_fastener_length_keeps_each_location(self):
        sections = [form_table(1, "BB01 + 받침 조립.", "BUS_MAIN BUSBAR-1", "M10", "27.4"),
                    form_table(2, "BB01 + 받침 조립.", "BUS_MAIN BUSBAR-1", "M10", "27.4"),
                    form_table(3, "BB01 + 받침 조립.", "BUS_MAIN BUSBAR-1", "M10", "27.4")]
        sections[1]["text"] = sections[1]["text"].replace("M10X20", "M10X30")
        evidence = pdf_evidence_batches(sections, "부스바 토크")
        items = [item for batch in evidence for item in batch]
        self.assertEqual([item["locator"] for item in items], ["PDF 1쪽 2번 표 7행", "PDF 2쪽 2번 표 7행"])
        # Page 3 repeats page 1 exactly, so it is merged but its location is kept.
        self.assertEqual(items[0]["also_at"], ["PDF 3쪽 2번 표 7행"])
        self.assertEqual(retrieve_pdf_evidence(sections, "M10X30 볼트 부스바 토크")[0]["locator"], "PDF 2쪽 2번 표 7행")


class OutlineOrderTests(unittest.TestCase):
    def test_saved_outline_orders_body_and_form_steps_and_cites_every_step(self):
        sections = [page(1, WORK), form_table(2, "BB01 + 받침 조립.", "BUS_MAIN BUSBAR-1", "M10", "27.4")]
        table = sections[1]["text"]
        outline = [{"locator": "PDF 1쪽", "quote": "\n".join(WORK[:3]), "title": "덮개를 받침 위에 올려놓은",
                    "caution": "덮개 방향 주의할 것."},
                   {"locator": "PDF 1쪽", "quote": "\n".join(WORK[3:]), "title": "나사와 와셔"},
                   {"locator": "PDF 2쪽 2번 표", "quote": table, "title": "BB01 + 받침 조립."}]
        client = Mock()
        result = answer_pdf_question_pages(sections, "작업 순서는?", client, outline=outline)
        client.run.assert_not_called()
        self.assertEqual([item["locator"] for item in result["citations"]],
                         ["PDF 1쪽 4-6행", "PDF 1쪽 7-8행", "PDF 2쪽 2번 표 1-8행"])
        self.assertEqual(result["citations"][0]["conditions"], ["주의: 덮개 방향 주의할 것."])
        self.assertEqual((result["candidates"], result["next_batch"]), (3, None))
        client.run.return_value = AnswerSelection(evidence_ids=[1])
        chosen = answer_pdf_question_pages(sections, "받침 조립 순서", client, outline=outline)
        self.assertEqual(chosen["calls"], 1)
        self.assertEqual([item["locator"] for item in chosen["citations"]], ["PDF 2쪽 2번 표 1-8행"])
        moved = outline + [{"locator": "PDF 1쪽", "quote": "원문에 없는 단계"}]
        lost = answer_pdf_question_pages(sections, "작업 순서는?", Mock(), outline=moved)
        self.assertEqual([(item["locator"], item["reason"]) for item in lost["omitted"]], [("PDF 1쪽", "not_located")])


class RepeatedStepOrderTests(unittest.TestCase):
    """A step repeated word for word on several pages is one answer per place in an order answer."""

    def setup(self):
        repeated, other = "1  덮개를 받침 위에 올려놓을 것.", "2  나사를 덮개에 끼울 것."
        sections = [page(1, [repeated]), page(2, [repeated, other]), page(3, [repeated]),
                    form_table(4, "BB01 + 받침 조립.", "BUS_MAIN BUSBAR-1", "M10", "27.4"),
                    form_table(5, "BB01 + 받침 조립.", "BUS_MAIN BUSBAR-1", "M10", "27.4")]
        outline = [{"locator": "PDF 1쪽", "quote": repeated}, {"locator": "PDF 2쪽", "quote": repeated},
                   {"locator": "PDF 2쪽", "quote": other}, {"locator": "PDF 3쪽", "quote": repeated},
                   {"locator": "PDF 4쪽 2번 표", "quote": sections[3]["text"]},
                   {"locator": "PDF 5쪽 2번 표", "quote": sections[4]["text"]}]
        return sections, outline

    def test_order_answer_keeps_every_place_in_document_order(self):
        sections, outline = self.setup()
        client = Mock()
        result = answer_pdf_question_pages(sections, "작업 순서는?", client, outline=outline)
        client.run.assert_not_called()
        locators = [item["locator"] for item in result["citations"]]
        self.assertEqual([locator.split(" ")[1] for locator in locators], ["1쪽", "2쪽", "2쪽", "3쪽", "4쪽", "5쪽"])
        self.assertEqual(len(set(locators)), 6)
        self.assertEqual(result["candidates"], 6)
        self.assertTrue(all(not item.get("also_at") for item in result["citations"]))
        # The same location named twice in the outline is still cited once.
        twice = answer_pdf_question_pages(sections, "작업 순서는?", Mock(), outline=outline + outline[:1])
        self.assertEqual([item["locator"] for item in twice["citations"]], locators)

    def test_order_with_a_part_keeps_places_too(self):
        sections, outline = self.setup()
        plan = pdf_evidence_plan(sections, "BUSBAR 조립 순서", outline)
        items = [item for batch in plan["batches"] for item in batch]
        self.assertTrue(plan["needs_model"])
        self.assertEqual([item["locator"] for item in items], ["PDF 4쪽 2번 표 1-8행", "PDF 5쪽 2번 표 1-8행"])
        self.assertTrue(all("also_at" not in item for item in items))

    def test_fact_lookup_still_merges_exact_repeats(self):
        sections, outline = self.setup()
        items = [item for batch in pdf_evidence_batches(sections, "부스바 토크", outline) for item in batch]
        self.assertEqual([item["locator"] for item in items], ["PDF 4쪽 2번 표 7행"])
        self.assertEqual(items[0]["also_at"], ["PDF 5쪽 2번 표 7행"])


class LongEvidenceTests(unittest.TestCase):
    def test_context_is_trimmed_first_and_an_oversized_quote_is_listed_not_dropped(self):
        rows = ["조건: " + "가" * 790, "공구: " + "나" * 790, "덮개 토크 7.5 N·m", "주의: " + "다" * 790,
                "방향: " + "라" * 790]
        plan = pdf_evidence_plan([{"locator": "PDF 1쪽", "text": "\n".join(rows)}], "덮개 토크")
        kept = next(item for batch in plan["batches"] for item in batch if item["locator"] == "PDF 1쪽 3행")
        self.assertTrue(kept["context_trimmed"])
        self.assertEqual(kept["quote"], "덮개 토크 7.5 N·m")
        # A saved step longer than one call is listed as omitted and counted, never cut or dropped.
        long_step = ["1. 덮개 고정 " + "마" * 700, "바" * 700, "사" * 700, "아" * 700]
        sections = [{"locator": "PDF 2쪽", "text": "\n".join(long_step + ["2. 덮개 확인"])}]
        outline = [{"locator": "PDF 2쪽", "quote": "\n".join(long_step)}, {"locator": "PDF 2쪽", "quote": "2. 덮개 확인"}]
        result = answer_pdf_question_pages(sections, "작업 순서는?", Mock(), outline=outline)
        self.assertEqual([item["locator"] for item in result["omitted"]], ["PDF 2쪽 1-4행"])
        self.assertEqual([item["locator"] for item in result["citations"]], ["PDF 2쪽 5행"])


class ContextLimitTests(unittest.TestCase):
    def test_prompt_near_num_ctx_is_a_model_error_but_plain_runs_are_unchanged(self):
        sections = [{"locator": "PDF 1쪽", "text": "덮개 토크 7.5 N·m"}]
        client = Mock()
        client.run.return_value = AnswerSelection(evidence_ids=[1])
        client.last_usage.return_value = {"prompt_eval_count": 4000, "num_ctx": 4096}
        with self.assertRaises(LocalModelError) as caught:
            answer_pdf_question(sections, "덮개 토크", client)
        self.assertEqual(caught.exception.code, "context")
        client.last_usage.return_value = {"prompt_eval_count": 900, "num_ctx": 4096}
        self.assertEqual(len(answer_pdf_question(sections, "덮개 토크", client)), 1)

    def test_ollama_client_records_usage_per_call(self):
        def respond(request):
            return httpx.Response(200, json={"done": True, "done_reason": "stop", "prompt_eval_count": 4090,
                                             "eval_count": 9, "message": {"content": '{"evidence_ids": [1]}'}})
        client = OllamaClient(transport=httpx.MockTransport(respond))
        self.assertIsNone(client.last_usage())
        self.assertEqual(client.run(ANSWER_PROMPT, {"question": "덮개", "evidence": {}}, AnswerSelection).evidence_ids, [1])
        self.assertEqual(client.last_usage(), {"prompt_eval_count": 4090, "eval_count": 9,
                                               "done_reason": "stop", "num_ctx": 4096})


if __name__ == "__main__":
    unittest.main()
