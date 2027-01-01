"""Unit tests for the Python skillspector scan tooling's pure-logic pieces.

Run:  uv run --with pytest python -m pytest tests/test_skillspector_utils.py -q

Each .tmpl is rendered once per module (via tests/run-template, this machine's real chezmoi
data) into a temp file and loaded by path.
skillspector_utils is pre-registered in sys.modules before the two scripts are loaded, so
their own `sys.path.insert(~/.local/lib)` + `from skillspector_utils import ...` resolves to
this freshly-rendered copy regardless of what (if anything) is actually deployed there.

Only offline-safe behavior is covered here: the real skillspector/git/claude are never invoked.
_resolve_spec's clone path, run_bounded_parallel and a successful scan_and_summarize are
exercised live by running the real tools instead, not by this file.
"""

from __future__ import annotations

import importlib.machinery
import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
RUN_TEMPLATE = ROOT / "tests" / "run-template"
LIB_TMPL = ROOT / "home" / "dot_local" / "lib" / "skillspector_utils.py.tmpl"
SKILLS_TMPL = ROOT / "home" / "dot_local" / "bin" / "executable_scan-claude-plugin-skills.tmpl"
MARKETPLACES_TMPL = ROOT / "home" / "dot_local" / "bin" / "executable_scan-claude-plugin-marketplaces.tmpl"


def _render(template: Path, tmp_path: Path, name: str) -> Path:
    rendered = subprocess.run(
        [str(RUN_TEMPLATE), str(template)],
        capture_output=True,
        text=True,
        check=True,
        timeout=30,
    ).stdout
    out = tmp_path / name
    out.write_text(rendered)
    return out


def _load(path: Path, module_name: str):
    spec = importlib.util.spec_from_loader(module_name, importlib.machinery.SourceFileLoader(module_name, str(path)))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = mod
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module", autouse=True)
def stub_skillspector(tmp_path_factory):
    """The cache key includes `skillspector --version`; a stub means the real tool isn't needed."""
    stub = tmp_path_factory.mktemp("stub-bin") / "skillspector"
    stub.write_text("#!/bin/sh\necho skillspector-stub 0.0.0\n")
    stub.chmod(0o755)
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("PATH", str(stub.parent), prepend=os.pathsep)
        yield


@pytest.fixture(scope="module")
def lib(tmp_path_factory):
    tmp_path = tmp_path_factory.mktemp("skillspector-lib")
    path = _render(LIB_TMPL, tmp_path, "skillspector_utils.py")
    return _load(path, "skillspector_utils")


@pytest.fixture(scope="module")
def skills_tool(lib, tmp_path_factory):
    tmp_path = tmp_path_factory.mktemp("skillspector-skills")
    path = _render(SKILLS_TMPL, tmp_path, "scan_claude_plugin_skills.py")
    return _load(path, "scan_claude_plugin_skills")


@pytest.fixture(scope="module")
def marketplaces_tool(lib, tmp_path_factory):
    tmp_path = tmp_path_factory.mktemp("skillspector-marketplaces")
    path = _render(MARKETPLACES_TMPL, tmp_path, "scan_claude_plugin_marketplaces.py")
    return _load(path, "scan_claude_plugin_marketplaces")


class TestCacheKey:
    def test_identical_content_yields_identical_key(self, lib, tmp_path):
        a, b = tmp_path / "a", tmp_path / "b"
        a.mkdir()
        b.mkdir()
        (a / "SKILL.md").write_text("hello")
        (b / "SKILL.md").write_text("hello")
        assert lib.cache_key(a) == lib.cache_key(b)

    def test_content_change_invalidates_the_key(self, lib, tmp_path):
        before = lib.cache_key(tmp_path)
        (tmp_path / "SKILL.md").write_text("hello")
        after_add = lib.cache_key(tmp_path)
        (tmp_path / "SKILL.md").write_text("changed")
        after_edit = lib.cache_key(tmp_path)
        assert before != after_add != after_edit

    def test_git_metadata_is_excluded_from_the_key(self, lib, tmp_path):
        # Regression test: git rewrites .git/index and .git/logs/* with local clone
        # timestamps on every clone of the same commit, which must not affect the key.
        (tmp_path / "SKILL.md").write_text("content")
        git_dir = tmp_path / ".git" / "logs"
        git_dir.mkdir(parents=True)
        (git_dir / "HEAD").write_text("timestamp A")
        before = lib.cache_key(tmp_path)
        (git_dir / "HEAD").write_text("a completely different timestamp B")
        after = lib.cache_key(tmp_path)
        assert before == after

    def test_baseline_file_content_affects_the_key(self, lib, tmp_path):
        (tmp_path / "SKILL.md").write_text("content")
        baseline = tmp_path / "baseline.yaml"
        baseline.write_text("rule: one")
        with_baseline_a = lib.cache_key(tmp_path, baseline)
        baseline.write_text("rule: two")
        with_baseline_b = lib.cache_key(tmp_path, baseline)
        without_baseline = lib.cache_key(tmp_path)
        assert with_baseline_a != with_baseline_b
        assert with_baseline_a != without_baseline

    def test_missing_baseline_file_is_ignored(self, lib, tmp_path):
        (tmp_path / "SKILL.md").write_text("content")
        missing = tmp_path / "does-not-exist.yaml"
        assert lib.cache_key(tmp_path, missing) == lib.cache_key(tmp_path)


class TestFindSkillManifests:
    def test_finds_uppercase_manifest_recursively(self, lib, tmp_path):
        nested = tmp_path / "skills" / "my-skill"
        nested.mkdir(parents=True)
        (nested / "SKILL.md").write_text("# skill")
        found = list(lib.find_skill_manifests(tmp_path))
        assert found == [nested / "SKILL.md"]

    def test_lowercase_skill_md_is_not_a_manifest(self, lib, tmp_path):
        # Regression test: this machine's default case-insensitive APFS still matches
        # "skill.md" for a plain rglob("SKILL.md") unless case_sensitive=True is passed
        # explicitly -- a lowercase file like a plugin's commands/skill.md must be excluded.
        real = tmp_path / "skills" / "my-skill"
        real.mkdir(parents=True)
        (real / "SKILL.md").write_text("# skill")
        commands = tmp_path / "commands"
        commands.mkdir()
        (commands / "skill.md").write_text("# not a skill manifest")
        found = list(lib.find_skill_manifests(tmp_path))
        assert found == [real / "SKILL.md"]


class TestColorForRecommendation:
    def test_known_recommendations_map_to_a_color(self, lib):
        assert lib.color_for_recommendation("SAFE") != ""
        assert lib.color_for_recommendation("CAUTION") != ""
        assert lib.color_for_recommendation("DO_NOT_INSTALL") != ""

    def test_unknown_or_missing_recommendation_maps_to_empty(self, lib):
        assert lib.color_for_recommendation("SOMETHING_ELSE") == ""
        assert lib.color_for_recommendation(None) == ""


class TestBaseline:
    def test_prefix_defaults_to_empty_string(self, lib, tmp_path):
        baseline = lib.Baseline(tmp_path)
        assert baseline.directory == tmp_path
        assert baseline.prefix == ""


class TestSkillLineTriagePointer:
    """A4: once a flagged skill's finding is surfaced, the summary line should point at the
    skillspector-triage skill -- not just show a bare severity/recommendation."""

    @staticmethod
    def _skill(recommendation):
        return {
            "skill": {"name": "some-skill"},
            "risk_assessment": {"severity": "MEDIUM", "recommendation": recommendation, "score": 40},
            "issues": [{"id": "X1"}],
        }

    @pytest.mark.parametrize("recommendation", ["CAUTION", "DO_NOT_INSTALL"])
    def test_pointer_present_for_flagged_recommendations(self, lib, tmp_path, recommendation):
        _, line = lib._skill_line(self._skill(recommendation), tmp_path, tmp_path / "report.json", None)
        assert "skillspector-triage" in line

    def test_pointer_absent_for_safe(self, lib, tmp_path):
        _, line = lib._skill_line(self._skill("SAFE"), tmp_path, tmp_path / "report.json", None)
        assert "skillspector-triage" not in line


class TestSkillLineBaselineRecheckSeverityGate:
    """Regression test: the recheck used to fire only for CRITICAL; widened to include HIGH
    too, so a correctly-triaged baseline for a HIGH-severity skill actually gets consulted."""

    @staticmethod
    def _skill(severity):
        return {
            "skill": {"name": "some-skill"},
            "risk_assessment": {"severity": severity, "recommendation": "DO_NOT_INSTALL", "score": 80},
            "issues": [{"id": "X1"}],
        }

    @pytest.mark.parametrize("severity", ["CRITICAL", "HIGH"])
    def test_recheck_fires_for_critical_and_high(self, lib, tmp_path, monkeypatch, severity):
        baseline_dir = tmp_path / "baselines"
        baseline_dir.mkdir()
        (baseline_dir / "some-skill.yaml").write_text("version: 2\n")
        calls = []
        monkeypatch.setattr(lib, "_rescan_with_baseline", lambda *a, **k: calls.append(a) or None)
        lib._skill_line(self._skill(severity), tmp_path, tmp_path / "report.json", lib.Baseline(baseline_dir))
        assert len(calls) == 1

    @pytest.mark.parametrize("severity", ["MEDIUM", "LOW"])
    def test_recheck_does_not_fire_below_high(self, lib, tmp_path, monkeypatch, severity):
        baseline_dir = tmp_path / "baselines"
        baseline_dir.mkdir()
        (baseline_dir / "some-skill.yaml").write_text("version: 2\n")
        calls = []
        monkeypatch.setattr(lib, "_rescan_with_baseline", lambda *a, **k: calls.append(a) or None)
        lib._skill_line(self._skill(severity), tmp_path, tmp_path / "report.json", lib.Baseline(baseline_dir))
        assert len(calls) == 0


class TestFailedScan:
    def test_previous_report_is_not_shown_or_cached(self, lib, tmp_path, capsys):
        # The stub skillspector prints a line and writes no report, like a failed scan.
        scan_path = tmp_path / "scanned"
        scan_path.mkdir()
        report = tmp_path / "report.json"
        report.write_text('{"risk_severity": "LOW", "risk_recommendation": "SAFE", "skills": []}')
        lib.scan_and_summarize(label="demo", scan_path=scan_path, report_path=report)
        err = capsys.readouterr().err
        assert "the scan failed" in err
        assert "skillspector-stub" in err
        assert "SAFE" not in err
        assert not report.with_name("report.json.cachekey").exists()


class TestLoadExcludedSuffixes:
    def test_only_at_prefixed_lines_are_kept(self, skills_tool, tmp_path, monkeypatch):
        exclude_file = tmp_path / "exclude.txt"
        exclude_file.write_text("# comment\n\n@claude-plugins-official\nanthropics/skills\n@chezmoi-personal\n")
        monkeypatch.setattr(skills_tool, "EXCLUDE_FILE", exclude_file)
        assert skills_tool._load_excluded_suffixes() == ["@claude-plugins-official", "@chezmoi-personal"]

    def test_missing_file_yields_no_exclusions(self, skills_tool, tmp_path, monkeypatch):
        monkeypatch.setattr(skills_tool, "EXCLUDE_FILE", tmp_path / "does-not-exist.txt")
        assert skills_tool._load_excluded_suffixes() == []


class TestResolveInstallPath:
    def test_missing_install_path_is_skipped(self, skills_tool, tmp_path):
        plugin = {"id": "foo@bar", "installPath": str(tmp_path / "does-not-exist")}
        assert skills_tool._resolve_install_path(plugin, set()) is None

    def test_missing_fields_are_skipped(self, skills_tool, tmp_path):
        assert skills_tool._resolve_install_path({"installPath": str(tmp_path)}, set()) is None
        assert skills_tool._resolve_install_path({"id": "foo@bar"}, set()) is None

    def test_duplicate_id_and_path_pair_is_skipped_on_second_sight(self, skills_tool, tmp_path):
        plugin = {"id": "foo@bar", "installPath": str(tmp_path)}
        seen: set[tuple[str, str]] = set()
        first = skills_tool._resolve_install_path(plugin, seen)
        second = skills_tool._resolve_install_path(plugin, seen)
        assert first == ("foo@bar", tmp_path.resolve())
        assert second is None


class TestBuildUnit:
    def _plugin_dir(self, tmp_path, name):
        install_path = tmp_path / name
        (install_path / "skills" / "my-skill").mkdir(parents=True)
        (install_path / "skills" / "my-skill" / "SKILL.md").write_text("# skill")
        return install_path

    def test_no_manifest_within_depth_yields_none(self, skills_tool, tmp_path):
        install_path = tmp_path / "empty"
        install_path.mkdir()
        unit = skills_tool._build_unit("foo@bar", install_path, "default", tmp_path)
        assert unit is None

    def test_distinct_install_paths_never_collide_on_report_filename(self, skills_tool, tmp_path):
        # Regression test: a plugin_id with multiple installed versions (different
        # scope/project pins) must get distinct report paths, or whichever scanned
        # last silently invalidates every other version's cache entry.
        path_a = self._plugin_dir(tmp_path, "version-a")
        path_b = self._plugin_dir(tmp_path, "version-b")
        unit_a = skills_tool._build_unit("oh-my-claudecode@omc", path_a, "default", tmp_path)
        unit_b = skills_tool._build_unit("oh-my-claudecode@omc", path_b, "default", tmp_path)
        assert unit_a is not None
        assert unit_b is not None
        assert unit_a["report_path"] != unit_b["report_path"]

    def test_report_filename_is_deterministic_for_the_same_install_path(self, skills_tool, tmp_path):
        install_path = self._plugin_dir(tmp_path, "version-a")
        unit_1 = skills_tool._build_unit("oh-my-claudecode@omc", install_path, "default", tmp_path)
        unit_2 = skills_tool._build_unit("oh-my-claudecode@omc", install_path, "default", tmp_path)
        assert unit_1["report_path"] == unit_2["report_path"]


class TestLoadExcludedSpecsForMarketplaces:
    def test_at_and_comment_lines_are_excluded(self, marketplaces_tool, tmp_path, monkeypatch):
        exclude_file = tmp_path / "exclude.txt"
        exclude_file.write_text("# comment\n\n@claude-plugins-official\nanthropics/skills\nanthropics/claude-plugins-official\n")
        monkeypatch.setattr(marketplaces_tool, "EXCLUDE_FILE", exclude_file)
        assert marketplaces_tool._load_excluded_specs() == {"anthropics/skills", "anthropics/claude-plugins-official"}

    def test_missing_file_yields_no_exclusions(self, marketplaces_tool, tmp_path, monkeypatch):
        monkeypatch.setattr(marketplaces_tool, "EXCLUDE_FILE", tmp_path / "does-not-exist.txt")
        assert marketplaces_tool._load_excluded_specs() == set()


class TestContainersFor:
    def test_flat_catalog_yields_one_container_the_root_itself(self, marketplaces_tool, tmp_path):
        for name in ("skill-one", "skill-two"):
            skill_dir = tmp_path / name
            skill_dir.mkdir()
            (skill_dir / "SKILL.md").write_text("# skill")
        assert marketplaces_tool._containers_for(tmp_path) == [tmp_path]

    def test_one_nesting_of_skills_per_sub_plugin_yields_one_container_each(self, marketplaces_tool, tmp_path):
        for plugin in ("plugin-a", "plugin-b"):
            skill_dir = tmp_path / plugin / "skills" / "some-skill"
            skill_dir.mkdir(parents=True)
            (skill_dir / "SKILL.md").write_text("# skill")
        containers = marketplaces_tool._containers_for(tmp_path)
        assert containers == sorted([tmp_path / "plugin-a" / "skills", tmp_path / "plugin-b" / "skills"])

    def test_manifest_directly_at_root_is_clamped_to_root(self, marketplaces_tool, tmp_path):
        (tmp_path / "SKILL.md").write_text("# skill")
        assert marketplaces_tool._containers_for(tmp_path) == [tmp_path]


class TestUnitsForMarketplace:
    def test_spec_is_sanitized_into_the_report_filename(self, marketplaces_tool, tmp_path):
        (tmp_path / "SKILL.md").write_text("# skill")
        report_dir = tmp_path / "reports"
        units = marketplaces_tool._units_for_marketplace("owner/repo-name", tmp_path, report_dir)
        assert len(units) == 1
        assert units[0]["report_path"] == report_dir / "owner_repo_name-1.json"

    def test_multiple_containers_get_increasing_indices(self, marketplaces_tool, tmp_path):
        for plugin in ("plugin-a", "plugin-b"):
            skill_dir = tmp_path / plugin / "skills" / "some-skill"
            skill_dir.mkdir(parents=True)
            (skill_dir / "SKILL.md").write_text("# skill")
        report_dir = tmp_path / "reports"
        units = marketplaces_tool._units_for_marketplace("owner/repo", tmp_path, report_dir)
        indices = sorted(int(u["report_path"].stem.rsplit("-", 1)[1]) for u in units)
        assert indices == [1, 2]
