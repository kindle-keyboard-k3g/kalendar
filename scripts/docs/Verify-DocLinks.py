"""Check relative Markdown links and documentation reachability from CLAUDE.md.

Inputs: repository Markdown files; no external credentials or network requests.
Outputs: outputs/doc-links/<timestamp>.json.
Example: python scripts/docs/Verify-DocLinks.py
"""

import datetime
import json
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[2]
LINK = re.compile(r"\[[^\]\n]+\]\(<?([^\s)>]+)>?(?:\s+\"[^\"]*\")?\)")


def local_links(document):
    for match in LINK.finditer(document.read_text(encoding="utf-8")):
        target = urlsplit(match.group(1))
        if target.scheme or target.netloc or not target.path:
            continue
        yield (document.parent / unquote(target.path)).resolve()


def reachable_documents(entry):
    visited = set()
    pending = [entry]
    missing = []
    while pending:
        document = pending.pop()
        if document in visited:
            continue
        visited.add(document)
        for target in local_links(document):
            if not target.exists():
                missing.append({"document": str(document.relative_to(ROOT)), "target": str(target)})
            elif target.suffix.lower() == ".md" and target.is_file() and target.is_relative_to(ROOT):
                pending.append(target)
    return visited, missing


def main():
    visited, missing = reachable_documents((ROOT / "CLAUDE.md").resolve())
    documented = set((ROOT / "docs").rglob("*.md"))
    orphans = sorted(str(path.relative_to(ROOT)) for path in documented - visited)
    result = {"checkedDocuments": len(visited), "missingLinks": missing, "unreachableDocuments": orphans}
    directory = ROOT / "outputs" / "doc-links"
    directory.mkdir(parents=True, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
    output = directory / (stamp + ".json")
    output.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(output)
    if missing or orphans:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
