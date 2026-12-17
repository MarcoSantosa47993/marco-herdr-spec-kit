# Verification cards: a kit that remembers how to prove a change worked

## Problem Statement
How might we make the kit ask how to prove each change worked after merge, remember the answer,
and use that track record to recommend who merges?

## Recommended Direction
One **check card** and one script per lesson, stored on the person's machine, matched to tasks when
the plan is written. The person approves every card. Merge advice can be lowered by the evidence,
never raised by it. Auto-merge is only ever recommended; the person's answer is the authority, as
today.

Profiles stay as the rules the person writes. Cards are what the kit has learned.

The spec agent also asks one plain question, "how will we know this worked live?". It matches no
cards (repos and paths are not known yet), but the answer gives the planner a head start.

### A card
`~/.config/herdr-spec-kit/kb/checks/<name>.md`, with its script beside it.

```
---
type: check
status: approved            # draft | approved | retired
tags: [argocd, eks]
trigger:
  repos: [github.com/<org>/<controller-repo>]
  paths: ["internal/argocd/**", "api/**/labels*.go"]
  when: "changes which labels the controller copies to the Argo CD cluster secret"
run: argocd-cluster-label.sh
params: [cluster_secret, key, value, expect_appsets]   # expect_appsets may be "none"
merge_advice: ask           # set by the person
---
```

Checks are usually several steps, so the steps live in the script and the task line calls it with
`verify cmd:`. The script prints one line per step, `STEP n <name>: pass|fail|unknown <observed>`,
and exits 0, 1 or 75 as `verify` does today. Scripts keep the kit domain-agnostic, are readable,
and work from any agent CLI.

### Worked example: a cluster label that drives ApplicationSets
All read-only.

1. **Access.** Can the context list secrets in the `argocd` namespace? If not, exit 75.
2. **Label propagated.** Every 15 s for up to 10 min:
   `kubectl get secret -n argocd -l "argocd.argoproj.io/secret-type=cluster,$key=$value" -o name`
   includes the cluster's secret.
3. **Selector users.** Find every ApplicationSet whose selectors use `$key`, including selectors
   inside matrix and merge generators, and compare with `expect_appsets`. Expected none and found
   none passes. A difference in either direction fails: the plan's assumption was wrong.
4. **Selector applied.** For each expected ApplicationSet, wait up to 5 min for its Application for
   this cluster to exist (or to be gone, for a removed label), with no `ErrorOccurred` condition.
5. **Optional.** `argocd app wait <apps> --sync --health`.

The next environment's task carries `needs T<n>@verified`.

### In planning
For each PR task, in the same batched question as `merge never|ask|auto`: the matching card with its
steps and history, or "how do we verify this?". A new answer becomes a draft card.

Confidence is a level backed by evidence, never a model's self-rating, shown with raw counts:
- **proven:** an approved card that failed before a merge and passed after one.
- **approved, unproven:** never run live.
- **guess:** steps the planner wrote; they need the person's yes before they are wired in.

Advice is `auto` only if the person set the card's `merge_advice: auto`, the check is proven and a
`@verified` edge gates the next environment. A miss in the last 5 runs lowers it to `ask`, with the
reason.

### Matching
A `checks --repo R --paths a,b --tags t` subcommand of `profiles.py`: repo, then path globs, then
tags. Drafts are ignored. Tag-only matches are labelled "possible". It runs once task scopes are
known, and the plan always names the card it used.

### Misses and mistakes
- `cmd_verify` appends facts (card, task, result, before or after merge, date) to
  `kb/history.jsonl`.
- At the end of a run with verify tasks, ask once whether anything broke that the checks missed.
- A miss, or a check that was itself wrong, drafts a card or a change in `kb/drafts/` for approval.

### Secret safety
The kube context is read-only. Card scripts read secrets only by name, label selector or
`.metadata`; a lint rejects `-o yaml|json` and `.data`. Drafts never run.

## What Already Exists
`verify cmd:`, `needs T<n>@verified` and exit 75 as unknown; `merge never|ask|auto` with one batched
question; `pr.toml` that only tightens it; profile discovery and frontmatter parsing; read-only
after-merge guidance in the example GitOps profile.

## MVP Scope
1. The card format and matching.
2. The spec agent's one question.
3. The planner shows matches or asks, and drafts the card and script from the answer.
4. A trial run before merge, which must exit 1. Exit 0 means the check proves nothing; 75 means it
   cannot be evaluated.
5. The history log.

Asking about misses at the end of a run comes next.

## Key Assumptions to Validate
- [ ] Repo and path triggers catch the changes that matter (a label can also change through a values
      file elsewhere). Replay the last ~20 merged PRs against the triggers.
- [ ] The check fails before the change: run it with a value not yet set (exit 1) and with the
      current one (exit 0).
- [ ] The wait times are right: time one real change from merge to label to Application.
- [ ] One batched question is not tiring: count questions and edits over the next 5 plans.
- [ ] Drafted cards need only small edits: track the first 3.

## Not Doing (and Why)
- Auto-merge earned from a track record: the person only wants recommendations.
- Model-rated confidence: it is not evidence.
- A step language: a script does it.
- A shared or team knowledge base: one person on one machine for now.
- Embeddings or semantic search, and a free-form journal: notes become untriaged prompt bloat.
- Writing to clusters.

## Open Questions
- A card's `merge_advice` and `pr.toml` can disagree; presumably the stricter wins.
- A change that removes nothing observable (a refactor) has no check that fails before merge. Is
  "approved, unproven" enough for it?
