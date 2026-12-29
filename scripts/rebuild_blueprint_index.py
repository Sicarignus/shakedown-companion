#!/usr/bin/env python3
"""Scannt docs/blueprint/*.md und aktualisiert den Auto-Index in 00_CORE_INDEX.md.

Aktualisiert:
1. Die KB-Größenspalte in der Modul-Routing-Tabelle (falls Dateiname übereinstimmt).
2. Den gesamten Block zwischen <!-- AUTO-INDEX:START --> und <!-- AUTO-INDEX:END -->:
   - Aktuelle Modul-Dateigrößen (KB)
   - Alle ##-Überschriften (sowie #-Kapitel ohne ##-Unterabschnitte) mit Datei:Zeile
   - Alle definierten ADR-xxx-IDs mit Datei:Zeile
   - Alle definierten BUG-xxx-IDs mit Datei:Zeile
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

INDEX_FILENAME = "00_CORE_INDEX.md"
START_MARKER = "<!-- AUTO-INDEX:START -->"
END_MARKER = "<!-- AUTO-INDEX:END -->"

FENCE_RE = re.compile(r"^(`{3,}|~{3,})")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")
ADR_HEADING_RE = re.compile(r"^#{2,4}\s+(ADR-\d+[A-Za-z0-9_-]*)\b")
ADR_TABLE_RE = re.compile(r"^\|\s*\*\*(ADR-\d+[A-Za-z0-9_-]*)\*\*")
BUG_TABLE_RE = re.compile(r"^\|\s*\*\*(BUG-\d+[A-Za-z0-9_-]*)\*\*")
BUG_HEADING_RE = re.compile(r"^#{2,4}\s+(BUG-\d+[A-Za-z0-9_-]*)\b")


def natural_id_key(item: tuple[str, str, int]) -> tuple[int, str, str]:
    entry_id = item[0]
    m = re.match(r"^[A-Z]+-(\d+)(.*)$", entry_id)
    if m:
        return (int(m.group(1)), m.group(2), entry_id)
    return (999999, entry_id, entry_id)


def scan_markdown_file(path: Path) -> tuple[float, list[tuple[int, int, str]], list[tuple[str, str, int]], list[tuple[str, str, int]]]:
    raw = path.read_bytes()
    size_kb = len(raw) / 1024
    lines = raw.decode("utf-8").splitlines()

    headings_all: list[tuple[int, int, str]] = []
    adrs: list[tuple[str, str, int]] = []
    bugs: list[tuple[str, str, int]] = []

    in_fence = False
    fence_char = ""
    fence_len = 0

    for lineno, line in enumerate(lines, start=1):
        stripped = line.lstrip()
        m_fence = FENCE_RE.match(stripped)
        if m_fence:
            tok = m_fence.group(1)
            if not in_fence:
                in_fence = True
                fence_char = tok[0]
                fence_len = len(tok)
            elif tok[0] == fence_char and len(tok) >= fence_len and stripped[len(tok) :].strip() == "":
                in_fence = False
                fence_char = ""
                fence_len = 0
            continue
        if in_fence:
            continue

        m_head = HEADING_RE.match(line)
        if m_head:
            lvl = len(m_head.group(1))
            title = m_head.group(2).strip()
            if lvl in (1, 2):
                headings_all.append((lineno, lvl, title))

        m_adr = ADR_HEADING_RE.match(line) or ADR_TABLE_RE.match(line)
        if m_adr:
            adrs.append((m_adr.group(1), path.name, lineno))

        m_bug = BUG_TABLE_RE.match(line) or BUG_HEADING_RE.match(line)
        if m_bug:
            bugs.append((m_bug.group(1), path.name, lineno))

    # Alle ##-Überschriften übernehmen; #-Überschriften zusätzlich nur, wenn das Kapitel
    # keine eigenen ##-Unterabschnitte besitzt (z. B. #5, #6, #7, #10).
    selected_headings: list[tuple[int, int, str]] = []
    for i, (lineno, lvl, title) in enumerate(headings_all):
        if lvl == 2:
            selected_headings.append((lineno, lvl, title))
        else:
            has_h2_child = False
            for _, next_lvl, _ in headings_all[i + 1 :]:
                if next_lvl == 1:
                    break
                if next_lvl == 2:
                    has_h2_child = True
                    break
            if not has_h2_child:
                selected_headings.append((lineno, lvl, title))

    return size_kb, selected_headings, adrs, bugs


def format_grouped_ids(entries: list[tuple[str, str, int]], per_line: int = 8) -> list[str]:
    if not entries:
        return ["- *(keine gefunden)*"]
    by_file: dict[str, list[tuple[str, int]]] = {}
    for eid, fname, lineno in entries:
        by_file.setdefault(fname, []).append((eid, lineno))
    lines: list[str] = []
    for fname in sorted(by_file):
        items = by_file[fname]
        lines.append(f"**`{fname}`:**")
        chunks = [items[i : i + per_line] for i in range(0, len(items), per_line)]
        for chunk in chunks:
            rendered = " · ".join(f"`{eid}`:L{lineno}" for eid, lineno in chunk)
            lines.append(f"- {rendered}")
    return lines


TABLE_SEP_CELL_RE = re.compile(r"^:?-{1,}:?$")


def _split_table_row(line: str) -> list[str] | None:
    stripped = line.strip()
    if not stripped.startswith("|") or not stripped.endswith("|") or len(stripped) < 2:
        return None
    cells: list[str] = []
    buf: list[str] = []
    i = 1
    end = len(stripped) - 1
    while i < end:
        ch = stripped[i]
        if ch == "\\" and i + 1 < end and stripped[i + 1] == "|":
            buf.append("\\|")
            i += 2
            continue
        if ch == "|":
            cells.append("".join(buf).strip())
            buf = []
            i += 1
            continue
        buf.append(ch)
        i += 1
    cells.append("".join(buf).strip())
    return cells


def _is_table_separator(cells: list[str]) -> bool:
    return bool(cells) and all(TABLE_SEP_CELL_RE.match(c) for c in cells)


def compact_markdown_tables(text: str) -> str:
    """Formatiert Markdown-Tabellen kompakt (`| A | B |` und `|---|---|`) ohne Leerzeichen-Padding."""
    lines = text.split("\n")
    out: list[str] = []
    in_fence = False
    fence_char = ""
    fence_len = 0
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i]
        stripped = line.lstrip()
        m_fence = FENCE_RE.match(stripped)
        if m_fence:
            tok = m_fence.group(1)
            if not in_fence:
                in_fence = True
                fence_char = tok[0]
                fence_len = len(tok)
            elif tok[0] == fence_char and len(tok) >= fence_len and stripped[len(tok) :].strip() == "":
                in_fence = False
                fence_char = ""
                fence_len = 0
            out.append(line)
            i += 1
            continue

        if not in_fence and i + 1 < n:
            hdr_cells = _split_table_row(line)
            sep_cells = _split_table_row(lines[i + 1])
            if hdr_cells is not None and sep_cells is not None and _is_table_separator(sep_cells):
                out.append("| " + " | ".join(hdr_cells) + " |")
                out.append("|" + "|".join("---" for _ in sep_cells) + "|")
                i += 2
                while i < n:
                    row_cells = _split_table_row(lines[i])
                    if row_cells is None:
                        break
                    out.append("| " + " | ".join(row_cells) + " |")
                    i += 1
                continue

        out.append(line)
        i += 1

    return "\n".join(out)


def update_routing_table_sizes(prefix_text: str, file_sizes: dict[str, float]) -> str:
    """Aktualisiert die KB-Spalte in `| `DATEI.md` | 12.34 KB | ... |` automatisch und kompaktiert Tabellen."""
    def repl(match: re.Match[str]) -> str:
        lead, fname, mid, _, tail = match.groups()
        if fname in file_sizes:
            return f"{lead}{fname}{mid}{file_sizes[fname]:.2f} KB{tail}"
        return match.group(0)

    pattern = re.compile(
        r"^(\|\s*`)([^`]+\.md)(`\s*\|\s*)([^|]*?)(\s*\|)",
        re.MULTILINE,
    )
    return compact_markdown_tables(pattern.sub(repl, prefix_text))


def build_auto_index(docs_dir: Path) -> tuple[str, dict[str, float], int, int, int]:
    md_files = sorted(
        p for p in docs_dir.iterdir() if p.is_file() and p.suffix == ".md" and p.name != INDEX_FILENAME
    )

    file_sizes: dict[str, float] = {}
    all_headings: list[tuple[str, int, int, str]] = []
    all_adrs: list[tuple[str, str, int]] = []
    all_bugs: list[tuple[str, str, int]] = []

    for path in md_files:
        size_kb, headings, adrs, bugs = scan_markdown_file(path)
        file_sizes[path.name] = size_kb
        for lineno, lvl, title in headings:
            all_headings.append((path.name, lineno, lvl, title))
        all_adrs.extend(adrs)
        all_bugs.extend(bugs)

    all_adrs.sort(key=natural_id_key)
    all_bugs.sort(key=natural_id_key)

    total_kb = sum(file_sizes.values())
    out: list[str] = []
    out.append(f"## Auto-generierter Detail-Index ({len(md_files)} Module, {total_kb:.2f} KB gesamt)")
    out.append("*(Automatisch via `python scripts/rebuild_blueprint_index.py` — nicht manuell editieren.)*")
    out.append("")

    # Überschriften nach Modul gruppiert inkl. aktueller KB-Größe
    headings_by_file: dict[str, list[tuple[int, int, str]]] = {fname: [] for fname in file_sizes}
    for fname, lineno, lvl, title in all_headings:
        headings_by_file[fname].append((lineno, lvl, title))

    out.append(f"### Modulgrößen & Abschnitte (`##` + eigenständige `#`, {len(all_headings)})")
    for fname, kb in file_sizes.items():
        out.append(f"**`{fname}`** ({kb:.2f} KB):")
        for lineno, lvl, title in headings_by_file[fname]:
            prefix = "#" if lvl == 1 else "##"
            out.append(f"- L{lineno} `{prefix}` {title}")
    out.append("")

    # ADR-IDs
    out.append(f"### ADR-IDs ({len(all_adrs)})")
    out.extend(format_grouped_ids(all_adrs, per_line=8))
    out.append("")

    # BUG-IDs
    out.append(f"### BUG-IDs ({len(all_bugs)})")
    out.extend(format_grouped_ids(all_bugs, per_line=8))

    return compact_markdown_tables("\n".join(out)), file_sizes, len(all_headings), len(all_adrs), len(all_bugs)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Generiert den AUTO-INDEX-Block in docs/blueprint/00_CORE_INDEX.md neu."
    )
    default_root = Path(__file__).resolve().parent.parent
    parser.add_argument("--docs-dir", type=Path, default=default_root / "docs" / "blueprint")
    args = parser.parse_args()

    docs_dir: Path = args.docs_dir
    index_path = docs_dir / INDEX_FILENAME

    if not docs_dir.is_dir():
        print(f"FEHLER: Verzeichnis nicht gefunden: {docs_dir}", file=sys.stderr)
        return 1
    if not index_path.is_file():
        print(f"FEHLER: Index-Datei nicht gefunden: {index_path}", file=sys.stderr)
        return 1

    original_text = index_path.read_text(encoding="utf-8")
    start_pos = original_text.find(START_MARKER)
    end_pos = original_text.find(END_MARKER)

    if start_pos == -1 or end_pos == -1 or end_pos <= start_pos:
        print(
            f"FEHLER: Marker {START_MARKER} / {END_MARKER} fehlen oder sind falsch sortiert in {index_path}.",
            file=sys.stderr,
        )
        return 1

    auto_block, file_sizes, n_headings, n_adrs, n_bugs = build_auto_index(docs_dir)

    before = update_routing_table_sizes(original_text[: start_pos + len(START_MARKER)], file_sizes)
    after = original_text[end_pos:]
    new_text = f"{before}\n{auto_block}\n{after}"

    # Binär schreiben, um LF-Zeilenenden unter Windows beizubehalten
    index_bytes = new_text.encode("utf-8")
    index_path.write_bytes(index_bytes)

    print(
        f"OK: {index_path.name} aktualisiert "
        f"({len(index_bytes)} Bytes / {len(index_bytes)/1024:.2f} KB | "
        f"{len(file_sizes)} Module | {n_headings} Überschriften | {n_adrs} ADRs | {n_bugs} BUGs)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
