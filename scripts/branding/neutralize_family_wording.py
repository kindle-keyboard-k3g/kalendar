"""Replace the family/group wording in user-visible UI strings with neutral terms.

Purpose:  Remove "família"/"familiar" from text the user reads in the PWA, login/consent
          pages, PWA manifest and the Kindle screen. Identifiers (familyId, Family model,
          /v1/admin/families routes, upsertFamilyProvider, ...) are NOT touched.
          Rationale: docs/adr/0002-product-rename-kalendar.md (product must not
          assume a family or group use case).
Inputs:   --apply  write changes (default is a dry run that only reports).
          --root   repository root (default: two levels above this script).
Env vars: none.
Output:   outputs/neutralize_family_wording/<YYYY-MM-DD_HHMMSS>.md (per-file replacement counts).
Example:  python scripts/branding/neutralize_family_wording.py            # dry run
          python scripts/branding/neutralize_family_wording.py --apply    # write
"""

from __future__ import annotations

import argparse
import datetime as dt
import pathlib
import sys

# Literal (old, new) pairs applied to the files listed in TARGET_FILES.
RULES: list[tuple[str, str]] = [
    # Kindle screen: header text (scale is restored to 4 for the shorter label).
    ('centered(74, 3, "KALENDAR  /  PAINEL FAMILIAR", 68);', 'centered(74, 4, "KALENDAR  /  PAINEL", 68);'),
    # PWA manifest.
    ('name: "Kindle Kalendar — Porta-Retratos Familiar"', 'name: "Kindle Kalendar — Porta-Retratos"'),
    ("Painel familiar para organizar fotos", "Painel para organizar fotos"),
    # Shell.
    ("<title>Painel Familiar — Kalendar</title>", "<title>Painel — Kalendar</title>"),
    ("Kalendar • Porta-Retratos Familiar", "Kalendar • Porta-Retratos"),
    ("Verificando sessão da família", "Verificando sessão da conta"),
    ("Conecte-se com a conta da família", "Conecte-se com a sua conta"),
    ("carregar os dados da família.", "carregar os dados da conta."),
    ('<span class="brand-title">Kalendar • Família</span>', '<span class="brand-title">Kalendar • Conta</span>'),
    ("Aparelhos e Família", "Aparelhos e conta"),
    ('id="family-badge" class="badge">Família</span>', 'id="family-badge" class="badge">Conta</span>'),
    ("Envie até 8 fotos da família", "Envie até 8 fotos"),
    ('aria-label="Provedores de conteúdo da família"', 'aria-label="Provedores de conteúdo"'),
    ("Um administrador da família pode vincular", "Um administrador da conta pode vincular"),
    ('aria-label="Membros da família"', 'aria-label="Usuários da conta"'),
    ("<h2>Membros da família</h2>", "<h2>Usuários da conta</h2>"),
    ("Nenhum Kindle ativo na família.", "Nenhum Kindle ativo na conta."),
    ("operam somente dentro da família autorizada", "operam somente dentro da conta autorizada"),
    # Client script.
    ('"Aparelhos e Família"', '"Aparelhos e conta"'),
    ("Selecione uma família para gerenciar provedores.", "Selecione uma conta para gerenciar provedores."),
    ('"Ex.: familia"', '"Ex.: fotos"'),
    ('currentFamily.name : "Família";', 'currentFamily.name : "Conta";'),
    # Login and consent pages.
    ("Use o mesmo e-mail da família.", "Use o mesmo e-mail da sua conta."),
    ("Entrar na conta da família", "Entrar na sua conta"),
    ('placeholder="familia@exemplo.com"', 'placeholder="nome@exemplo.com"'),
    ("cadastrada na família e tente novamente.", "cadastrada na conta e tente novamente."),
    ("aparelhos da sua família.", "aparelhos da sua conta."),
    ("Identificação da sessão familiar.", "Identificação da sessão."),
    # Server messages shown to the user.
    ('"Sessão familiar obrigatória para Google"', '"Sessão obrigatória para Google"'),
    ('"Acesso ao provedor exige administrador da família"', '"Acesso ao provedor exige administrador da conta"'),
]

TARGET_FILES = [
    "core/src/Frame.cpp",
    "server/src/pwa/manifest.ts",
    "server/src/pwa/shell.ts",
    "server/src/pwa/client.ts",
    "server/src/login-pages.ts",
    "server/src/providers/google.ts",
]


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
    """Write the run log under outputs/neutralize_family_wording/ and return its path."""
    stamp = dt.datetime.now().strftime("%Y-%m-%d_%H%M%S")
    target = root / "outputs" / "neutralize_family_wording" / f"{stamp}.md"
    target.parent.mkdir(parents=True, exist_ok=True)
    lines = [f"# Neutralize family wording — {'apply' if apply else 'dry run'} — {stamp}", ""]
    total = 0
    for relative, counts in rows:
        for old, count in counts.items():
            total += count
            lines.append(f"- `{relative}`: {count}× `{old}`")
    lines += ["", f"Total replacements: {total}"]
    target.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return target


def main() -> int:
    parser = argparse.ArgumentParser(description="Replace family wording in user-visible strings.")
    parser.add_argument("--apply", action="store_true", help="write changes instead of reporting only")
    parser.add_argument("--root", type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2])
    args = parser.parse_args()

    rows: list[tuple[str, dict[str, int]]] = []
    for relative in TARGET_FILES:
        path = args.root / relative
        if not path.exists():
            print(f"missing: {relative}", file=sys.stderr)
            return 1
        counts = rewrite(path, args.apply)
        if counts:
            rows.append((relative, counts))
    report = write_report(args.root, rows, args.apply)
    print(f"Report: {report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
