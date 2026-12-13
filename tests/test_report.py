"""Tests for what a control room reads about a run: the coordinator's terminal and runs/<key>/run.json.

Run from the repo root: python3 -m unittest discover -s tests -v
"""

import json
import os
import subprocess
import sys
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "skills", "run", "scripts"))
import ledger  # noqa: E402
import tasks  # noqa: E402
import test_hsk_run  # noqa: E402  (the module, so its tests are not collected again here)
from test_hsk import write  # noqa: E402

LINE = "repo %s · tier haiku · effort low · gate cmd:true · status pending"


class RunMeta(unittest.TestCase):
    setUp = test_hsk_run.Run.setUp
    rules = test_hsk_run.Run.rules
    tasksfile = test_hsk_run.Run.tasksfile
    report = test_hsk_run.Run.report
    handoff = test_hsk_run.Run.handoff
    hsk = test_hsk_run.Run.hsk

    def plan(self):
        path = os.path.join(self.plans, "p-plan.md")
        write(path, "---\nstatus: draft\n---\n\n# Plan\n")
        return path

    def coordinator(self):
        return [r for r in self.e.registry("p") if r["role"] == "coordinator" and not r.get("close")]

    def meta_path(self):
        return os.path.join(self.e.state, "herdr-spec-kit", "runs", "p", "run.json")

    def meta(self):
        with open(self.meta_path()) as f:
            return json.load(f)

    def expected(self, spec=None, repos=(".",)):
        return {"tasks_file": self.tasks, "spec": spec,
                "repos": sorted(os.path.normpath(os.path.join(self.spec_dir, r)) for r in repos)}

    def test_coordinator_record_carries_its_terminal(self):
        self.hsk("approve", "plan", self.plan(), env={"HC_TERMINAL_ID": "t42"})
        self.assertEqual([r.get("term") for r in self.coordinator()], ["t42"])

    def test_no_term_key_without_a_terminal(self):
        for value in (None, ""):
            self.hsk("approve", "plan", self.plan(), env={"HC_TERMINAL_ID": value})
        records = self.coordinator()
        self.assertTrue(records)
        for r in records:
            self.assertNotIn("term", r)

    def test_unknown_program_coordinator_has_term_and_open_until(self):
        self.hsk("approve", "plan", self.plan(), env={"HC_TERMINAL_ID": "t42", "CLAUDE_CODE_SESSION_ID": None})
        [r] = self.coordinator()
        self.assertEqual((r["program"], r["term"]), ("unknown", "t42"))
        self.assertIn("until", r)
        self.assertIsNone(r["until"])

    def test_pause_writes_run_json(self):
        self.tasksfile([LINE % "b", LINE % ".", LINE % "b"])
        self.hsk("pause", self.tasks)
        self.assertEqual(self.meta(), self.expected(repos=(".", "b")))

    def test_run_json_names_the_spec_file_when_there_is_one(self):
        spec = os.path.join(self.spec_dir, "specs", "p-spec.md")
        write(spec, "# Spec\n")
        self.tasksfile([LINE % "."])
        self.hsk("pause", self.tasks)
        self.assertEqual(self.meta(), self.expected(spec=spec))

    def test_approve_plan_writes_run_json(self):
        self.tasksfile([LINE % "."])
        self.hsk("approve", "plan", self.plan(), "--tasks")
        self.assertEqual(self.meta(), self.expected())

    def test_approve_plan_without_a_usable_tasks_file_writes_none(self):
        self.hsk("approve", "plan", self.plan())
        self.assertFalse(os.path.exists(self.meta_path()))
        write(self.tasks, "---\nstatus: draft\n---\n\n- [ ] no id here\n")
        self.hsk("approve", "plan", self.plan())
        self.assertFalse(os.path.exists(self.meta_path()))

    def test_unchanged_run_json_is_not_rewritten_and_a_changed_one_is(self):
        self.tasksfile([LINE % "."])
        self.hsk("pause", self.tasks)
        os.utime(self.meta_path(), (1, 1))
        self.hsk("pause", self.tasks)
        self.assertEqual(os.stat(self.meta_path()).st_mtime, 1)
        self.tasksfile([LINE % "b"])
        self.hsk("pause", self.tasks)
        self.assertEqual(self.meta(), self.expected(repos=("b",)))

    def test_dispatch_answer_tick_and_resume_each_write_run_json(self):
        self.tasksfile([LINE % "."])
        self.rules([{"on": "run", "status": "working"}])
        for args, words in ((("dispatch", self.tasks, "T1"), None), (("answer", self.tasks, "T1"), "yes\n"),
                            (("tick", self.tasks), None), (("resume", self.tasks), None)):
            if os.path.exists(self.meta_path()):
                os.unlink(self.meta_path())
            self.hsk(*args, stdin=words)
            self.assertTrue(os.path.exists(self.meta_path()), args[0])

    def test_a_run_json_that_cannot_be_written_does_not_break_the_command(self):
        self.tasksfile([LINE % "."])
        os.makedirs(self.meta_path())
        self.assertEqual(self.hsk("pause", self.tasks), {"ok": True, "paused": True})

    def test_record_run_starts_no_subprocess(self):
        self.tasksfile([LINE % "."])
        with mock.patch.dict(os.environ, {"XDG_STATE_HOME": self.e.state}), \
                mock.patch.object(subprocess, "Popen", side_effect=AssertionError("subprocess")):
            ledger.record_run(tasks.TasksFile(self.tasks))
            self.assertEqual(ledger.read_run_meta("p"), self.expected())
            self.assertIsNone(ledger.read_run_meta("other"))


if __name__ == "__main__":
    unittest.main()
