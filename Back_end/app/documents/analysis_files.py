"""Read and write private analysis snapshots as UTF-8 JSON."""
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

from Back_end.app.documents.extract import InputError


def approved_analysis_path(files: Path, manual_id: str, revision: int) -> Path:
    return files / manual_id / "approved" / str(revision) / "analysis.json"


def approved_payload(manual, revision, reviewed, steps):
    return {
        "analysis_id": manual["id"], "process": manual["process"], "version": manual["version"],
        "filename": manual["filename"], "status": "approved", "mode": manual["mode"],
        "created": manual["created"], "revision": revision, "reviewed": reviewed,
        "sections": manual["sections"], "outline": steps, "warnings": [],
    }


def load_approved_analysis(files, manual, snapshot):
    revision = manual["revision"]
    try:
        expected = approved_payload(manual, revision, snapshot["reviewed"], json.loads(snapshot["outline"]))
        path = approved_analysis_path(files, manual["id"], revision)
        if path.is_symlink() or not path.resolve().is_relative_to(files.resolve()):
            raise InputError("승인본 JSON 경로가 올바르지 않습니다.")
        try:
            raw = path.read_text(encoding="utf-8")
        except FileNotFoundError:
            # Older approvals predate JSON export. Restore the matching approved revision.
            save_analysis(path, expected)
            raw = path.read_text(encoding="utf-8")
        analysis = json.loads(raw)
    except (OSError, ValueError) as exc:
        if isinstance(exc, InputError):
            raise
        raise InputError("승인본 JSON을 읽거나 복원할 수 없습니다. 파일을 확인하세요.") from None

    if json.dumps(analysis, sort_keys=True) != json.dumps({"schema_version": 1, **expected}, sort_keys=True):
        raise InputError("승인본 JSON이 현재 승인 리비전과 다릅니다. 원문을 검수한 후 다시 승인하세요.")
    return analysis


def save_analysis(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8",
                                suffix=".tmp", delete=False) as stream:
            temporary = Path(stream.name)
            json.dump({"schema_version": 1, **payload}, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
