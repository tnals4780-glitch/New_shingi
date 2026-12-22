import io
import unittest
from unittest.mock import Mock

from PIL import Image, ImageDraw

from Back_end.app.agents.vision import VisualFinding, inspect_image, marked_regions, source_labels
from ai.llm.local import LocalModelError


def marked_image():
    image = Image.new("RGB", (300, 200), "white")
    draw = ImageDraw.Draw(image)
    draw.rectangle((40, 30, 90, 70), outline="red", width=3)
    draw.ellipse((200, 100, 250, 160), outline="red", width=3)
    data = io.BytesIO()
    image.save(data, format="PNG")
    return data.getvalue()


class VisionTests(unittest.TestCase):
    def test_red_annotations_are_independent_normalized_regions(self):
        boxes = marked_regions(marked_image())
        self.assertEqual(len(boxes), 2)
        for cx, cy in ((65/300, 50/200), (225/300, 130/200)):
            self.assertTrue(any(x <= cx <= x+w and y <= cy <= y+h for x,y,w,h in boxes))

    def test_only_labels_supported_by_source_are_retained(self):
        self.assertEqual(source_labels(["XX3", "XX4", "4EA", "XX30"], "XX30 XX4 4EA"), ["XX4", "XX30"])

    def test_schema_failure_retries_with_smaller_image(self):
        client = Mock()
        client.run_image.side_effect = [
            LocalModelError("schema", code="schema"),
            VisualFinding(image_kind="cad", description="XX4 도면", labels=["XX4", "XX8"])
        ]
        result = inspect_image(client, marked_image(), source="XX4")
        self.assertEqual(client.run_image.call_count, 2)
        self.assertEqual(result["verified_labels"], ["XX4"])
        self.assertEqual(result["image_kind"], "cad")

    def test_decode_minor_format_variations_without_inventing_values(self):
        value = VisualFinding.model_validate({
            "image_kind": "CAD", "description": "도면", "labels": None, "extra": "ignore"
        }, strict=True)
        self.assertEqual((value.image_kind, value.labels), ("cad", []))
