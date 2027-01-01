#!/usr/bin/env python3
"""Render a coloured scorecard .ansi file to PNG, matching the demo terminal style."""
from __future__ import annotations

import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ANSI = re.compile(r"\x1b\[([0-9;]*)m")
BG = (13, 17, 23)
FG = (230, 237, 243)
COLORS = {
    "fail": (255, 123, 114),
    "warn": (210, 153, 34),
    "pass": (63, 185, 80),
    "na": (139, 148, 158),
}
FONT_PATH = "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Regular.ttf"
BOLD_PATH = "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf"
WRAP = 118


def parse_ansi(text: str) -> list[list[tuple[str, str, bool]]]:
    rows: list[list[tuple[str, str, bool]]] = []
    for raw in text.splitlines():
        spans: list[tuple[str, str, bool]] = []
        color = "fg"
        bold = False
        pos = 0
        for match in ANSI.finditer(raw):
            if match.start() > pos:
                spans.append((raw[pos : match.start()], color, bold))
            codes = match.group(1)
            if codes in ("", "0"):
                color, bold = "fg", False
            else:
                parts = codes.split(";")
                if "1" in parts:
                    bold = True
                if "31" in parts:
                    color = "fail"
                elif "33" in parts:
                    color = "warn"
                elif "32" in parts:
                    color = "pass"
                elif "2" in parts:
                    color = "na"
            pos = match.end()
        if pos < len(raw):
            spans.append((raw[pos:], color, bold))
        rows.append(spans or [("", "fg", False)])
    return rows


def wrap_row(spans: list[tuple[str, str, bool]]) -> list[list[tuple[str, str, bool]]]:
    text = "".join(span[0] for span in spans)
    if len(text) <= WRAP:
        return [spans]
    wrapped: list[list[tuple[str, str, bool]]] = []
    current: list[tuple[str, str, bool]] = []
    width = 0
    indent = "      " if text.startswith("      ") else ""
    first = True
    for chunk, color, bold in spans:
        remaining = chunk
        while remaining:
            limit = WRAP if first else WRAP - len(indent)
            take = min(len(remaining), max(1, limit - width))
            if take < len(remaining):
                split = remaining.rfind(" ", 0, take + 1)
                if split > 0:
                    take = split + 1
            piece = remaining[:take]
            remaining = remaining[take:]
            if not first and width == 0 and indent:
                current.append((indent, color, bold))
                width += len(indent)
            current.append((piece, color, bold))
            width += len(piece)
            if remaining:
                wrapped.append(current)
                current = []
                width = 0
                first = False
    if current:
        wrapped.append(current)
    return wrapped


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: render-scorecard-png.py <scorecard.ansi> <out.png>")
    src = Path(sys.argv[1]).read_text(encoding="utf8")
    font = ImageFont.truetype(FONT_PATH, 16)
    bold = ImageFont.truetype(BOLD_PATH, 16)
    rows = []
    for spans in parse_ansi(src):
        rows.extend(wrap_row(spans))
    line_h = 24
    pad_x, pad_y = 28, 24
    width = pad_x * 2 + max((sum(font.getlength(s[0]) for s in row) for row in rows), default=400)
    height = pad_y * 2 + line_h * max(len(rows), 1)
    image = Image.new("RGB", (int(width) + 8, height), BG)
    draw = ImageDraw.Draw(image)
    y = pad_y
    for row in rows:
        x = pad_x
        for text, color, is_bold in row:
            fill = COLORS.get(color, FG)
            face = bold if is_bold else font
            draw.text((x, y), text, font=face, fill=fill)
            x += face.getlength(text)
        y += line_h
    image.save(sys.argv[2], "PNG")


if __name__ == "__main__":
    main()
