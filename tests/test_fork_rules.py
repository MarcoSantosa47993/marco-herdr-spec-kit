"""This fork's own rules, so that a merge from upstream cannot drop them unnoticed: no push without the
person's yes, and no model attribution in commits or PRs."""

import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "skills", "run", "scripts"))

import driver  # noqa: E402
import hsk  # noqa: E402


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


class ForkRules(unittest.TestCase):
    def test_fix_message_stops_before_the_push(self):
        self.assertIn("Push approval: pending", driver.FIX_MESSAGE)
        self.assertIn("--status blocked", driver.FIX_MESSAGE)
        self.assertIn("{note}", driver.FIX_MESSAGE)

    def test_no_script_tells_a_worker_to_commit_and_push(self):
        self.assertNotIn("commit and push", read("skills", "run", "scripts", "driver.py"))

    def test_pr_rule_turn_never_pushes(self):
        self.assertIn("Never push", driver.PR_RULE_MESSAGE)

    def test_skills_ask_for_push_approval(self):
        self.assertIn("Never push without explicit approval", read("skills", "build", "SKILL.md"))
        self.assertIn("Push approval: pending", read("skills", "run", "SKILL.md"))

    def test_workers_start_without_attribution(self):
        for advisor in (None, "opus"):
            self.assertEqual(hsk.worker_settings(advisor)["attribution"],
                             {"commit": "", "pr": "", "sessionUrl": False})


if __name__ == "__main__":
    unittest.main()
