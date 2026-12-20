"""Local visual inspection of untrusted PDF page crops."""
from pathlib import Path
from io import BytesIO
import re
from typing import Literal

from PIL import Image, ImageChops, ImageFilter
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ai.llm.local import LocalModelError

PROMPT = Path(__file__).resolve().parents[3] / "ai/prompts/vision.md"
IDENTIFIER = re.compile(r"(?<![A-Za-z0-9])[A-Z]{1,8}\d{1,5}(?:[._-][A-Z0-9]+)*(?![A-Za-z0-9])")


class VisualFinding(BaseModel):
    model_config = ConfigDict(extra="ignore", strict=True)
    image_kind: Literal["cad", "photo", "mixed", "other", "uncertain"]
    description: str = Field(max_length=400)
    labels: list[str] = Field(default_factory=list, max_length=12)

    @field_validator("labels", mode="before")
    @classmethod
    def limit_labels(cls, value):
        if value is None:
            return []
        if isinstance(value, str):
            value = [value]
        if isinstance(value, list) and all(isinstance(item, str) for item in value):
            return list(dict.fromkeys(item.strip() for item in value if item.strip()))[:12]
        return value

    @field_validator("image_kind", mode="before")
    @classmethod
    def normalize_kind(cls, value):
        if isinstance(value, str):
            value = value.strip().lower()
            return {"diagram": "cad", "cad/3d": "cad", "photograph": "photo",
                    "unknown": "uncertain"}.get(value, value)
        return value

    @field_validator("description", mode="before")
    @classmethod
    def limit_description(cls, value):
        return value.strip()[:400] if isinstance(value, str) else value


def marked_regions(image):
    """Locate high-saturation red marks in the page crop as review candidates."""
    with Image.open(BytesIO(image)) as original:
        preview = original.convert("RGB")
        preview.thumbnail((1280, 1280))
        red, green, blue = preview.split()
        mask = ImageChops.multiply(red.point(lambda x: 255 if x >= 200 else 0),
                                   green.point(lambda x: 255 if x <= 100 else 0))
        mask = ImageChops.multiply(mask, blue.point(lambda x: 255 if x <= 100 else 0))
        mask = mask.filter(ImageFilter.MaxFilter(3))
        width, height = mask.size
        pixels = bytearray(mask.tobytes())
    boxes = []
    for seed, value in enumerate(pixels):
        if not value:
            continue
        pixels[seed] = 0
        stack = [seed]
        left = right = seed % width
        top = bottom = seed // width
        count = 0
        while stack:
            index = stack.pop()
            x, y = index % width, index // width
            left, right = min(left, x), max(right, x)
            top, bottom = min(top, y), max(bottom, y)
            count += 1
            for neighbor in (index-1 if x else -1, index+1 if x < width-1 else -1,
                             index-width if y else -1, index+width if y < height-1 else -1):
                if neighbor >= 0 and pixels[neighbor]:
                    pixels[neighbor] = 0
                    stack.append(neighbor)
        if count >= 12 and max(right-left, bottom-top) >= 5:
            boxes.append((count, [left/width, top/height, (right-left+1)/width, (bottom-top+1)/height]))
    return [box for _, box in sorted(boxes, key=lambda value: value[0], reverse=True)[:16]]


def source_labels(labels, source):
    """Keep visibly reported identifiers backed by the source page text."""
    compact = " ".join(source.casefold().split())
    result = []
    for label in labels:
        label = " ".join(label.split())
        if (not label or len(label) > 100
                or re.fullmatch(r"\d+(?:[.,]\d+)?\s*(?:EA|개|PCS?|N[·/]M)?", label, re.I)
                or label.rstrip(".") in {"고정 및 체결 자재", "수량", "품명", "규격", "공정명"}):
            continue
        token = re.compile(r"(?<![\w])" + re.escape(label.casefold()) + r"(?![\w])")
        if token.search(compact):
            result.append(label)
    return result


def inspect_image(client, image, *, source="", candidates=()):
    with Image.open(BytesIO(image)) as original:
        preview = original.convert("RGB")
        preview.thumbnail((896, 896))
        buffer = BytesIO()
        preview.save(buffer, format="JPEG", quality=90)
    data = {"task": "inspect visible image only", "source_candidates": list(candidates)[:20]}
    try:
        result = client.run_image(PROMPT, data, buffer.getvalue(), VisualFinding)
    except LocalModelError as exc:
        if exc.code not in {"schema", "incomplete", "response", "http_500"}:
            raise
        preview.thumbnail((640, 640))
        buffer = BytesIO()
        preview.save(buffer, format="JPEG", quality=90)
        try:
            result = client.run_image(PROMPT, {**data, "retry": "Return exactly the three JSON fields."},
                                      buffer.getvalue(), VisualFinding)
        except LocalModelError as retry_error:
            if retry_error.code not in {"schema", "incomplete", "response", "http_500"}:
                raise
            preview.thumbnail((512, 512))
            buffer = BytesIO()
            preview.save(buffer, format="JPEG", quality=85)
            result = client.run_image(PROMPT, {"task": "Classify the visible image. Return only image_kind, description, labels. Use [] if no label is clear."},
                                      buffer.getvalue(), VisualFinding)
    finding = result.model_dump()
    finding["has_photo"] = result.image_kind in {"photo", "mixed"}
    finding["has_diagram"] = result.image_kind in {"cad", "mixed"}
    reported = list(dict.fromkeys([*result.labels, *IDENTIFIER.findall(result.description)]))
    finding["verified_labels"] = source_labels(reported, source)
    finding["regions"] = marked_regions(image)
    return finding


def inspect_assets(assets, folder, client, *, sections=(), steps=()):
    if client is None:
        return
    unavailable = False
    for asset in assets:
        if unavailable:
            asset["vision"] = {"status": "unavailable"}
            continue
        image = None
        try:
            location = asset["locator"]
            source = "\n".join(part["text"] for part in sections
                               if part["locator"] == location or part["locator"].startswith(location + " "))
            parts = list(dict.fromkeys(step["part"] for step in steps
                                      if step["image"] == asset["name"] and step.get("part")))
            parts = list(dict.fromkeys([*parts, *IDENTIFIER.findall(source)]))
            image = (folder / asset["name"]).read_bytes()
            asset["vision"] = {"status": "review", **inspect_image(
                client, image, source=source, candidates=parts)}
        except LocalModelError as exc:
            asset["vision"] = {"status": "unavailable", "reason": exc.code}
            if image is not None:
                asset["vision"]["regions"] = marked_regions(image)
            unavailable = exc.code in {"connection", "missing_model", "http_404", "http_500"}
        except OSError:
            asset["vision"] = {"status": "unavailable", "reason": "image_read"}
