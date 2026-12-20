"""Apply the Kalendar (Kindle Kalendar) user-facing rename to the tracked sources.

Purpose:  Replace product-facing `k4` strings with `Kalendar` / `Kindle Kalendar`.
          Technical contracts (K4P1, K4_* env vars, /mnt/us/extensions/k4 paths,
          k4-kindler client id, k4:: C++ namespace) are intentionally NOT touched.
          See docs/adr/0002-product-rename-kalendar.md for the full tier map.
Inputs:   --apply  write changes (default is a dry run that only reports).
          --root   repository root (default: two levels above this script).
Env vars: none.
Output:   outputs/rebrand_kalendar/<YYYY-MM-DD_HHMMSS>.md (per-file replacement counts).
Example:  python scripts/branding/rebrand_kalendar.py            # dry run
          python scripts/branding/rebrand_kalendar.py --apply    # write
"""

from __future__ import annotations

import argparse
import datetime as dt
import pathlib
import sys

# Literal (old, new) pairs. Order matters: longer phrases first.
RULES: list[tuple[str, str]] = [
    ("@author Kalendar contributors", "@author Kalendar contributors"),
    ("Implementation-Vendor: Kalendar contributors", "Implementation-Vendor: Kalendar contributors"),
    ("<author>Kalendar contributors</author>", "<author>Kalendar contributors</author>"),
    ("<title>Entrar — Kalendar</title>", "<title>Entrar — Kalendar</title>"),
    ("<title>Permissões de acesso — Kalendar</title>", "<title>Permissões de acesso — Kalendar</title>"),
    ("<title>Painel Familiar — Kalendar</title>", "<title>Painel Familiar — Kalendar</title>"),
    ("Kalendar • ", "Kalendar • "),
    ("Abra o Kalendar no Kindle", "Abra o Kalendar no Kindle"),
    ("servidor Kalendar", "servidor Kalendar"),
    ("Kalendar Operate Visual System", "Kalendar Operate Visual System"),
    ("Kalendar Dashboard PWA", "Kalendar Dashboard PWA"),
    ("the Kalendar HTTP process", "the Kalendar HTTP process"),
    ('"Kalendar server ready"', '"Kalendar server ready"'),
    ("Kalendar declarative ContentInput", "Kalendar declarative ContentInput"),
    ("device-only Kalendar bearer", "device-only Kalendar bearer"),
    ("private Kalendar device", "private Kalendar device"),
    ("the Kalendar RFC 8628", "the Kalendar RFC 8628"),
    ("the Kalendar device grant", "the Kalendar device grant"),
    ("Parse only the known fields of the Kalendar RFC 8628", "Parse only the known fields of the Kalendar RFC 8628"),
    ("Device authorization messages exchanged with the Kalendar server", "Device authorization messages exchanged with the Kalendar server"),
    ('new McpServer({ name: "kalendar"', 'new McpServer({ name: "kalendar"'),
    ('aria-label="Kalendar"', 'aria-label="Kalendar"'),
    ('name: "Kindle Kalendar — Porta-Retratos Familiar"', 'name: "Kindle Kalendar — Porta-Retratos Familiar"'),
    ('short_name: "Kalendar"', 'short_name: "Kalendar"'),
    ('const SHELL_CACHE = "kalendar-shell-v4"', 'const SHELL_CACHE = "kalendar-shell-v4"'),
    (
        '.filter(key => (key.startsWith("k4-") || key.startsWith("kalendar-")) && key !== SHELL_CACHE)',
        '.filter(key => (key.startsWith("k4-") || key.startsWith("kalendar-")) && key !== SHELL_CACHE)',
    ),
    ('"KALENDAR  /  PAINEL FAMILIAR"', '"KALENDAR  /  PAINEL FAMILIAR"'),
    ("Implementation-Title: Kindle Kalendar", "Implementation-Title: Kindle Kalendar"),
    ('"name": "Kindle Kalendar"', '"name": "Kindle Kalendar"'),
    ('"name": "Iniciar Kalendar (Sem Framework)"', '"name": "Iniciar Kalendar (Sem Framework)"'),
    ('"name": "Iniciar Kalendar"', '"name": "Iniciar Kalendar"'),
    ("<name>Kindle Kalendar</name>", "<name>Kindle Kalendar</name>"),
    ("# Kindle Kalendar — Painel E-Ink Smart", "# Kindle Kalendar — Painel E-Ink Smart"),
]

# Directories/files searched. Vendored skills, migrations and binary assets are excluded.
SCOPE_DIRS = ["server/src", "server/test", "core", "platform", "tests", "scripts", "wrapper-kindlet/res", "wrapper-kindlet/kual", "wrapper-kindlet/src"]
SCOPE_FILES = ["README.md"]
TEXT_SUFFIXES = {".ts", ".tsx", ".js", ".mjs", ".cpp", ".hpp", ".h", ".c", ".java", ".json", ".xml", ".md", ".py", ".ps1", ".sh", ".html", ".css", ".MF", ".yaml", ".yml", ".txt"}
SKIP_PARTS = {"node_modules", "dist", "build", "migrations", ".claude", ".agents", ".agent", ".codex", "outputs", "tmp"}


def collect_files(root: pathlib.Path) -> list[pathlib.Path]:
    """Return text files in the configured scope, skipping generated and vendored folders."""
    found: list[pathlib.Path] = []
    for relative in SCOPE_DIRS:
        base = root / relative
        if not base.exists():
            continue
        for path in base.rglob("*"):
            if path.is_file() and path.suffix in TEXT_SUFFIXES and not SKIP_PARTS & set(path.parts):
                found.append(path)
    found.extend(root / name for name in SCOPE_FILES if (root / name).exists())
    return sorted(set(found))


def rewrite(path: pathlib.Path, apply: bool) -> dict[str, int]:
    """Count (and optionally apply) every rule against one file."""
    text = path.read_text(encoding="utf-8", newline="")
    counts: dict[str, int] = {}
    for old, new in RULES:
        occurrences = text.count(old)
        if occurrences:
            counts[old] = occurrences
            text = text.replace(old, new)
    if counts and apply:
        path.write_text(text, encoding="utf-8", newline="")
    return counts


def write_report(root: pathlib.Path, rows: list[tuple[str, dict[str, int]]], apply: bool) -> pathlib.Path:
    """Write the run log under outputs/rebrand_kalendar/ and return its path."""
    stamp = dt.datetime.now().strftime("%Y-%m-%d_%H%M%S")
    target = root / "outputs" / "rebrand_kalendar" / f"{stamp}.md"
    target.parent.mkdir(parents=True, exist_ok=True)
    lines = [f"# Rebrand Kalendar — {'apply' if apply else 'dry run'} — {stamp}", ""]
    total = 0
    for relative, counts in rows:
        for old, count in counts.items():
            total += count
            lines.append(f"- `{relative}`: {count}× `{old}`")
    lines += ["", f"Total replacements: {total}"]
    target.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return target


def main() -> int:
    parser = argparse.ArgumentParser(description="Apply the Kalendar rename to user-facing strings.")
    parser.add_argument("--apply", action="store_true", help="write changes instead of reporting only")
    parser.add_argument("--root", type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2])
    args = parser.parse_args()

    rows: list[tuple[str, dict[str, int]]] = []
    for path in collect_files(args.root):
        counts = rewrite(path, args.apply)
        if counts:
            rows.append((path.relative_to(args.root).as_posix(), counts))
    report = write_report(args.root, rows, args.apply)
    print(f"Report: {report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
