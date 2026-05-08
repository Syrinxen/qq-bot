#!/usr/bin/env python3
"""Download a JMComic photo/album by ID and export it as PDF."""

from __future__ import annotations

import argparse
import re
import shutil
import sys
import tempfile
from pathlib import Path

import jmcomic


ROOT = Path(__file__).resolve().parent
DEFAULT_OPTION = ROOT / "jmcomic_option.yml"


class AppError(RuntimeError):
    pass


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Use jmcomic to download a photo or album by ID and export it as a PDF."
    )
    parser.add_argument("id", help="Numeric content ID. Defaults to photo mode unless --album is passed.")
    parser.add_argument("-o", "--output", help="Output PDF path.")
    parser.add_argument("--album", action="store_true", help="Treat the ID as an album ID.")
    parser.add_argument("--option", default=str(DEFAULT_OPTION), help="Path to jmcomic option.yml.")
    parser.add_argument("--clean-images", action="store_true", help="Delete downloaded images after PDF generation.")
    return parser.parse_args()


def latest_pdf_after(start_snapshot: set[Path], root: Path) -> Path | None:
    candidates = [path for path in root.glob("*.pdf") if path not in start_snapshot]
    if not candidates:
        return None
    return max(candidates, key=lambda path: path.stat().st_mtime)


def move_pdf(generated: Path, output: Path) -> Path:
    output = output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    if generated.resolve() == output:
        return output
    if output.exists():
        output.unlink()
    shutil.move(str(generated), str(output))
    return output


def remove_download_dir(root: Path) -> None:
    downloads = root / "downloads"
    if downloads.exists():
        shutil.rmtree(downloads, ignore_errors=True)


def replace_or_append_yaml_line(text: str, key: str, value: str) -> str:
    pattern = rf"(?m)^(\s*{re.escape(key)}\s*:\s*).*$"
    replacement = rf"\1{value}"
    if re.search(pattern, text):
        return re.sub(pattern, replacement, text)
    return text.rstrip() + f"\n{key}: {value}\n"


def build_runtime_option(option_path: Path, workspace: Path) -> Path:
    workspace.mkdir(parents=True, exist_ok=True)
    option_text = option_path.read_text(encoding="utf-8")
    option_text = replace_or_append_yaml_line(option_text, "base_dir", "./downloads")
    option_text = replace_or_append_yaml_line(option_text, "pdf_dir", ".")

    runtime_option = workspace / "jmcomic.runtime.option.yml"
    runtime_option.write_text(option_text, encoding="utf-8")
    return runtime_option


def resolve_workspace(content_id: str, output: str | None) -> Path:
    if output:
        return Path(output).resolve().parent
    return Path(tempfile.mkdtemp(prefix=f"jmcomic-{content_id}-", dir=str(ROOT)))


def main() -> int:
    args = parse_args()
    if not re.fullmatch(r"\d+", args.id):
        print("Error: id must be numeric.", file=sys.stderr)
        return 2

    option_path = Path(args.option).resolve()
    if not option_path.exists():
        print(f"Error: option file not found: {option_path}", file=sys.stderr)
        return 2

    workspace = resolve_workspace(args.id, args.output)
    runtime_option = build_runtime_option(option_path, workspace)
    before = set(workspace.glob("*.pdf"))
    option = jmcomic.create_option_by_file(str(runtime_option))

    try:
        if args.album:
            print(f"[jmcomic] download album {args.id}")
            jmcomic.download_album(args.id, option)
        else:
            print(f"[jmcomic] download photo {args.id}")
            jmcomic.download_photo(args.id, option)

        generated = latest_pdf_after(before, workspace)
        if generated is None:
            expected = workspace / f"{args.id}.pdf"
            generated = expected if expected.exists() else None

        if generated is None:
            raise AppError("Download completed, but no generated PDF was found.")

        final_pdf = move_pdf(generated, Path(args.output)) if args.output else generated.resolve()
        if args.clean_images:
            remove_download_dir(workspace)

        print(f"[done] PDF: {final_pdf}")
        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
