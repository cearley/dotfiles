#!/usr/bin/env python3
"""skillspector-triage — mechanical half of the skillspector-triage skill: every step that
doesn't require judgment (running skillspector, pairing each finding with its correct
suppression hash, formatting the final baseline file). The agent does the judgment half
(reading source, deciding false-positive vs. genuine) between `extract` and `build`.

`skillspector baseline --output -` emits an ordered list of {hash, rule_id, file} with no
line/column, in an order that does NOT match `skillspector scan --format json`'s richer
`issues` list (verified empirically: two independent invocations against the same skill
mismatched at 95 of 98 positions). So the two can't be zipped by index. Instead: generate one
full-suppress baseline, then for each entry, remove just that one and re-scan with the
reduced baseline -- the single finding that resurfaces unambiguously identifies which rich
finding that specific hash suppresses (confirmed by removing entry 0 against a real skill and
watching exactly one specific finding, at its exact file:line, resurface).

Usage:
    skillspector-triage.py extract <skill-path-or-name> --output <findings.json>
    skillspector-triage.py build <findings.json> <decisions.json> --name <skill-name> \
        --output <baseline.yaml.tmpl> [--source <installed-path>]

`decisions.json`: {"<hash>": {"keep_baseline": bool, "reason": "<text>"}, ...}, one entry per
finding in findings.json -- written by the agent between the two steps.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess  # noqa: S404 -- PATH-resolved skillspector CLI, trusted, same as skillspector_utils.py
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

CLAUDE_SKILLS_DIR = Path.home() / ".claude" / "skills"
LOCAL_REPORT = Path.home() / ".claude" / ".skillspector-reports" / "claude-skills.json"


def _resolve_from_local_report(name: str) -> Path | None:
    if not LOCAL_REPORT.is_file():
        return None
    report = json.loads(LOCAL_REPORT.read_text())
    for skill in report.get("skills", []):
        if skill.get("name") == name:
            source = skill.get("skill", {}).get("source")
            if source:
                return Path(source)
    return None


def resolve_skill_path(name_or_path: str) -> Path:
    """A real path is used as-is; a bare name is looked up under ~/.claude/skills first,
    then (for a plugin/marketplace-scoped name not installed there) in the last local scan
    report's recorded source path."""
    candidate = Path(name_or_path).expanduser()
    if candidate.exists():
        return candidate
    direct = CLAUDE_SKILLS_DIR / name_or_path
    if direct.is_dir():
        return direct
    from_report = _resolve_from_local_report(name_or_path)
    if from_report is not None:
        return from_report
    raise SystemExit(f"Could not resolve a skill path for {name_or_path!r}")


def _run_skillspector(*args: str) -> str:
    cmd = ["skillspector", *args]  # noqa: S607 -- PATH-resolved by design
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)  # noqa: S603
    if proc.returncode not in (0, 1):  # 1 = elevated risk verdict, not a scan failure
        raise RuntimeError(f"skillspector {' '.join(args)} failed (exit {proc.returncode}): {proc.stderr}")
    return proc.stdout


def _isolate_one(skill_path: Path, baseline_full: dict[str, Any], index: int) -> dict[str, Any]:
    """Suppress every fingerprint except `index`, re-scan, and return the single finding that
    resurfaces -- the one that fingerprint suppresses."""
    fingerprints = baseline_full["fingerprints"]
    reduced = {**baseline_full, "fingerprints": fingerprints[:index] + fingerprints[index + 1 :]}
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
        json.dump(reduced, handle)
        tmp_path = handle.name
    try:
        stdout = _run_skillspector("scan", str(skill_path), "--no-llm", "--format", "json", "--baseline", tmp_path)
    finally:
        os.unlink(tmp_path)
    resurfaced = json.loads(stdout).get("issues", [])
    if len(resurfaced) != 1:
        fp = fingerprints[index]
        raise RuntimeError(
            f"isolating fingerprint {index} ({fp['rule_id']} in {fp['file']}) resurfaced "
            f"{len(resurfaced)} finding(s), expected exactly 1 -- skillspector behavior may "
            "have changed between the scan and baseline calls"
        )
    return resurfaced[0]


def extract(skill_path: Path, workers: int) -> dict[str, Any]:
    scan = json.loads(_run_skillspector("scan", str(skill_path), "--no-llm", "--format", "json"))
    issues = scan.get("issues", [])
    baseline_full = json.loads(
        _run_skillspector("baseline", str(skill_path), "--no-llm", "--output", "-", "--reason", "PLACEHOLDER")
    )
    fingerprints = baseline_full.get("fingerprints", [])
    if len(issues) != len(fingerprints):
        raise RuntimeError(
            f"scan found {len(issues)} issue(s) but baseline has {len(fingerprints)} "
            "fingerprint(s) -- skillspector version drift?"
        )

    def _isolate(index: int) -> dict[str, Any]:
        return _isolate_one(skill_path, baseline_full, index)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        resurfaced = list(pool.map(_isolate, range(len(fingerprints))))

    findings: list[dict[str, Any]] = []
    for fp, issue in zip(fingerprints, resurfaced, strict=True):
        location = issue.get("location", {})
        if fp["rule_id"] != issue.get("id") or fp["file"] != location.get("file"):
            raise RuntimeError(
                f"fingerprint/finding mismatch after isolation: {fp} vs {issue.get('id')}@{location.get('file')}"
            )
        findings.append(
            {
                "hash": fp["hash"],
                "rule_id": fp["rule_id"],
                "file": fp["file"],
                "start_line": location.get("start_line"),
                "start_column": location.get("start_column"),
                "severity": issue.get("severity"),
                "confidence": issue.get("confidence"),
                "finding": issue.get("finding"),
                "explanation": issue.get("explanation"),
                "remediation": issue.get("remediation"),
                "code_snippet": issue.get("code_snippet"),
            }
        )
    findings.sort(key=lambda f: (f["file"], f["start_line"] or 0))
    return {"scanner_version": baseline_full.get("scanner_version"), "findings": findings}


def _folded(text: str, indent: str) -> str:
    """YAML `>-` folded scalar, matching the existing baseline files' exact formatting."""
    wrapped: list[str] = []
    line = indent
    for word in text.split():
        if len(line) + len(word) + 1 > 88 and line != indent:
            wrapped.append(line)
            line = indent
        line = f"{line}{word} "
    if line.strip():
        wrapped.append(line.rstrip())
    return "\n".join(wrapped)


def build(
    findings: list[dict[str, Any]],
    scanner_version: str,
    decisions: dict[str, dict[str, Any]],
    name: str,
    source: str | None,
) -> str:
    kept: list[tuple[dict[str, Any], str]] = []
    left_open: list[tuple[dict[str, Any], str]] = []
    for finding in findings:
        decision = decisions.get(finding["hash"])
        if decision is None:
            raise SystemExit(
                f"No decision recorded for hash {finding['hash']} ({finding['rule_id']} in {finding['file']})"
            )
        (kept if decision["keep_baseline"] else left_open).append((finding, decision["reason"]))

    today = dt.date.today().isoformat()
    header: list[str] = [f"# SkillSpector baseline for the {name} skill"]
    if source:
        header.append(f"# ({source}).")
    header.append(f"# Every suppressed entry below was manually verified against source on {today} and")
    header.append("# confirmed a false positive from `skillspector scan --no-llm` substring/pattern matching.")
    if left_open:
        header.append("# Intentionally NOT suppressed, so they still surface on future scans:")
        for finding, reason in left_open:
            header.append(f"#   - {finding['rule_id']} ({finding['file']}) — {reason}")

    lines = [*header, "version: 2", f'scanner_version: "{scanner_version}"', "rules: []", "fingerprints:"]
    for finding, reason in kept:
        lines.append(f"  - hash: {finding['hash']}")
        lines.append(f"    rule_id: {finding['rule_id']}")
        lines.append(f"    file: {finding['file']}")
        lines.append("    reason: >-")
        lines.append(_folded(reason, "      "))
        lines.append("")
    guard_open = '{{- if and (eq .chezmoi.os "darwin") (has "ai" .tags) -}}'
    guard_close = "{{ end -}}"
    return "\n".join([guard_open, *lines, guard_close, ""])


def verify(skill_path: Path, baseline_path: Path) -> dict[str, Any]:
    stdout = _run_skillspector(
        "scan", str(skill_path), "--no-llm", "--format", "json", "--baseline", str(baseline_path)
    )
    return json.loads(stdout)


def _cmd_extract(args: argparse.Namespace) -> None:
    skill_path = resolve_skill_path(args.skill)
    result = extract(skill_path, args.workers)
    Path(args.output).write_text(json.dumps(result, indent=2))
    print(f"Wrote {len(result['findings'])} finding(s) for {skill_path} to {args.output}", file=sys.stderr)


def _cmd_build(args: argparse.Namespace) -> None:
    extracted = json.loads(Path(args.findings).read_text())
    decisions = json.loads(Path(args.decisions).read_text())
    rendered = build(extracted["findings"], extracted["scanner_version"], decisions, args.name, args.source)
    Path(args.output).write_text(rendered)
    print(f"Wrote {args.output}", file=sys.stderr)


def _cmd_verify(args: argparse.Namespace) -> None:
    skill_path = resolve_skill_path(args.skill)
    result = verify(skill_path, Path(args.baseline))
    assessment = result.get("risk_assessment", {})
    print(f"severity={assessment.get('severity')} recommendation={assessment.get('recommendation')}")
    print(f"score={assessment.get('score')}")
    for issue in result.get("issues", []):
        location = issue.get("location", {})
        print(f"  - {issue.get('id')} {location.get('file')}:{location.get('start_line')}")
    print(f"suppressed_count={result.get('suppressed_count')}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    subparsers = parser.add_subparsers(dest="command", required=True)

    extract_parser = subparsers.add_parser(
        "extract", help="Scan a skill and pair every finding with its suppression hash."
    )
    extract_parser.add_argument("skill", help="A skill name (resolved under ~/.claude/skills) or an installed path.")
    extract_parser.add_argument("--output", required=True, help="Where to write the findings JSON.")
    extract_parser.add_argument("--workers", type=int, default=os.cpu_count() or 4)
    extract_parser.set_defaults(func=_cmd_extract)

    build_parser = subparsers.add_parser("build", help="Build the final baseline .yaml.tmpl from reviewed decisions.")
    build_parser.add_argument("findings", help="Path to the findings JSON from `extract`.")
    build_parser.add_argument("decisions", help="Path to the agent's per-finding decisions JSON.")
    build_parser.add_argument("--name", required=True, help="Skill name, used in the header comment.")
    build_parser.add_argument("--source", default=None, help="Skill's installed source path, for the header comment.")
    build_parser.add_argument("--output", required=True, help="Where to write the rendered baseline.yaml.tmpl.")
    build_parser.set_defaults(func=_cmd_build)

    verify_parser = subparsers.add_parser("verify", help="Re-scan a skill with a rendered baseline applied.")
    verify_parser.add_argument("skill", help="A skill name (resolved under ~/.claude/skills) or an installed path.")
    verify_parser.add_argument("baseline", help="Path to the rendered baseline YAML/JSON.")
    verify_parser.set_defaults(func=_cmd_verify)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
