# Plan — instruction-file cleanup (written 2026-12-01, for a fresh session)

**For the session that executes this:** read this whole file first. Jonathan's
priority, in his words: *"I really want to make sure we don't lose context … I
don't want to then see your performance degrade."* So the bar is **zero
information loss**: every rule survives (word-for-word or with Jonathan's OK on
the rewording), every piece of history is archived **verbatim**, and nothing is
deleted. This is a **docs-only** change: no `src/`, test or database changes.

Follow the project's plan-first protocol anyway: post the rule-inventory table
(Step 2) and the decisions list (§5) in chat, get Jonathan's answers, then do
the work. Ask questions in chat only (never `AskUserQuestion`).

---

## 1. Why (measured 2026-12-01)

| File | Loaded how | Size | Problem |
|---|---|---|---|
| `CLAUDE.md` | **auto, every session** | 709 lines, ~9.5k tokens | Anthropic's docs: *"target under 200 lines per CLAUDE.md file. Longer files consume more context and reduce adherence."* (code.claude.com/docs/en/memory) → ~3.5× over |
| `STATUS.md` | CLAUDE.md says read first | 3,226 lines, ~126k tokens | Too big to read at session start; it's become a history log, not a status page |
| `ROADMAP.md` | CLAUDE.md says read first | 892 lines, ~78k tokens | 115 KB of it is the Session Log; completed phases dominate |
| `DATA_PROTECTION.md` | referenced | 168 lines | fine |
| `.claude/skills/frontend-design/SKILL.md` | on demand | 56 lines | fine (the pattern to copy) |
| `.claude/settings.json` | auto | 39 lines | fine |
| `.claude/settings.local.json` | auto (personal) | 72 lines | **should not be in git** (see Step 6) |
| `docs/*.md` | on demand | various | fine; just needs an index |

Key facts from the official docs (verified 2026-12-01; re-check if unsure):
- `CLAUDE.md` loads in full every session. `@imports` load too — they do **not** save context.
- `.claude/rules/*.md` **without** `paths:` frontmatter load at launch like CLAUDE.md (no saving).
  **With** `paths:` they load only when Claude works with matching files → this is the saving.
- Skills load only their description up front; full content on demand.
- `docs/*.md` load only when a session chooses to read them.

## 2. Non-negotiables (how nothing gets lost)

1. **Safety tag first:** `git tag pre-doc-cleanup-2026-12 origin/master && git push origin pre-doc-cleanup-2026-12`. Any original file is always recoverable from that tag.
2. **Work on a branch** (`doc-cleanup-2026-12`), not master. Jonathan reviews, then merge.
   (This is an explicit exception he approved for this job; see §5 item 2 for the standing rule.)
3. **Archive = verbatim copy.** Every moved section is copied byte-for-byte into an archive
   file under `docs/history/`. Verify with a script that each original section's text appears
   unchanged in its archive (e.g. compare `git show pre-doc-cleanup-2026-12:STATUS.md` slices
   against the archive).
4. **Rule inventory table (Step 2) before any edit:** every rule / "always" / "never" / locked
   pattern / principle in CLAUDE.md gets one row → its new home. No row may say "dropped"
   without Jonathan's explicit OK. Commit the table as `docs/history/CLAUDE-md-rule-map-2026-12.md`.
5. **Do not modify ROADMAP "Decisions Locked"** content (CLAUDE.md anti-drift rule). It stays in
   ROADMAP.md verbatim.
6. **Don't fix code or data** found along the way — log it.
7. One commit per step below, so any step can be reverted alone.

## 3. Target structure

### 3a. `CLAUDE.md` → ~150–200 lines, always loaded
Keep (tightened; backstories move to the archive/rules files, a one-line "why" stays):
- What the app is (5–6 lines) + **"Where things are" index** listing every instruction file
  below with one line each (this also answers "I can't remember the file names").
- Session start: `git fetch origin`; read `STATUS.md` (now short) and the open-items part of `ROADMAP.md`.
- Working rules: ask in chat only; **deletion gate (verbatim)**; plan-first; anti-drift;
  confession; commit + push; "green = vitest AND Playwright AND tsc --noEmit"; STATUS.md
  maintenance (pointing at the new template); relayed-SQL-self-contained; schema.sql rule + the
  "schema.sql is stale" warning.
- What NOT to do (all 7 bullets).
- Engineering principles 1–9 as **one or two lines each** (they apply everywhere, so they stay
  always-loaded); the full text with examples moves to `docs/engineering-principles.md` and the
  short versions link to it.
- Dangerous-action pattern (short; it's cross-cutting).
- One line per path-scoped rules file: "Working on X? `.claude/rules/x.md` loads automatically;
  read it directly if you're answering a question about X without touching those files."

### 3b. `.claude/rules/` — path-scoped, loaded only when relevant (move text verbatim)
| New file | `paths:` (adjust to real tree) | Moves from CLAUDE.md |
|---|---|---|
| `scoring-engine.md` | `src/lib/round/**`, `src/lib/scoring/**`, `src/lib/leaderboard/**`, `src/lib/flights/**`, `src/lib/format/**`, `tests/lib/round/**`, `tests/lib/scoring/**` | Golden-master; List/detail ranking parity (F.1); Format/config/allowance = the flight; Team-card tee + CH / null-never-0; Handicap display HI/CH/PH + ChPh; Scorecard ball-selection logic |
| `scorecard-and-round-writes.md` | `src/app/round/**`, `src/app/page.tsx`, `src/app/admin/tabs/RoundSetup.tsx`, `src/components/scorecard/**`, `src/components/teamFormation/**` | Per-player write queue; Admin three-state flow; principle 5 full text |
| `payouts-money.md` | `src/lib/payouts/**`, `src/lib/payoutEngine/**`, `src/app/admin/tabs/Money*`, `tests/lib/payouts/**` | Money read screens read canonical payout data only |
| `tournament.md` | `src/lib/tournament/**`, `src/app/tournament/**`, `src/components/tournament/**`, `src/app/admin/tabs/Tournament.tsx`, `src/app/admin/components/Pairings*`, `src/app/admin/components/MatchOverride*` | Cup verdict = `cupOutcome()`; Greensomes 60/40 |
| `team-recommend.md` | `src/lib/teamRecommend/**` + its modal component | Team recommendation engine (multi-start, pickBetter, determinism) |
| `ui-design.md` | `src/app/**/*.tsx`, `src/components/**` | Design system (colors, typography, components, 12 team colors) |
| `tests.md` | `tests/**`, `e2e/**` | Date-mock requirement; principle 3 full text; Playwright notes |
| `database.md` | `supabase/**`, `scripts/*backup*`, `scripts/*restore*` | Schema notes; backup procedure (dedupe against `docs/BACKUP_RESTORE.md`, keep the more complete); principle 9 full text |

**Caveat to keep in mind:** path rules trigger on *file* work. Database work through the
Supabase MCP touches no file, so anything that must hold during MCP/SQL work (deletion gate,
"read the deployed function definition", money-screen rule) must also have its one-line
version in CLAUDE.md.

### 3c. `STATUS.md` → short "current state" page (target ≤100 lines)
- Move the whole current file **verbatim** to `docs/history/STATUS-archive-to-2026-12-01.md`.
- New STATUS.md, built by reading every archived block's "Still open / NOT done" lines:
  1. What's live in production (latest master commit, what shipped recently: 3–6 bullets)
  2. **Open items** — consolidated, de-duplicated, each linking to its ROADMAP id (TD48–TD51 etc.)
  3. Do-not-touch notes (round 411 is Dad's; round 322 pending re-score decision; deletion gate)
  4. Known environment facts (schema.sql stale; Playwright in cloud needs the browser-path workaround — see §6)
  5. **A real template** for the next session's update (CLAUDE.md currently says "use the exact
     template defined in STATUS.md itself", but no template exists — use `docs/handoff-template.md`
     as a starting point and confirm with Jonathan).
- From now on sessions **replace** the "current state" section and add one line to a dated list;
  long write-ups go to the archive file, not STATUS.md.

### 3d. `ROADMAP.md` → open work + locked decisions (target ≤350 lines)
- Move **verbatim** to `docs/history/ROADMAP-archive-to-2026-12-01.md`: the Session Log
  (lines 776–846, ~115 KB), the misplaced "Session B" section at the end, fully-✅ phases, and ✅
  rows of the Tech Debt table.
- Keep in ROADMAP.md: "How to use this file", every phase/row that is not ✅ (open, 🔨, 📋, 💡,
  parked), Tech Debt rows still open, Phase I, Open Questions, Open Design Decisions, **Decisions
  Locked (unchanged, verbatim)**. Each archived phase leaves a one-line stub: "✅ shipped — see
  archive".
- Fix the duplicate TD ids **only by noting them** (TD34, TD45 and TD46 each appear twice) and ask
  Jonathan before renumbering.

### 3e. `docs/engineering-principles.md` (new)
Full text of CLAUDE.md principles 1–9 with all examples, verbatim.

## 4. Steps (one commit each)

1. Tag + branch (§2.1–2.2).
2. **Rule inventory:** extract every rule from CLAUDE.md into the rule-map table (rule → new home).
   Post it in chat with the §5 decisions; wait for Jonathan.
3. Create `docs/history/` archives (STATUS, ROADMAP) verbatim + verify byte-for-byte.
4. Slim STATUS.md (3c).
5. Slim ROADMAP.md (3d).
6. Create `.claude/rules/*` + `docs/engineering-principles.md`; slim CLAUDE.md (3a/3b).
7. `git rm --cached .claude/settings.local.json`; add it to `.gitignore`. The file stays on
   Jonathan's disk. Do NOT copy its entries into settings.json (they include one-off curl commands
   with keys). Note in the commit: it held the Supabase *anon* key, which is public by design.
8. Verification (below), STATUS.md update, push branch, ask Jonathan to review, merge on his OK.

### Verification before merge
- Every rule-map row's destination exists and contains the rule text (script it).
- Every archived section matches the tag byte-for-byte.
- A key-phrase grep finds each of these somewhere on the branch: `Deletion gate`, `green means vitest`,
  `pickBetter`, `cupOutcome`, `60% of the LOWER`, `MISSING_HANDICAP_LABEL`, `1000-row`,
  `vi.mock('@/lib/date')`, `preferred_tee_id`, `CREATE OR REPLACE`, `ChPh`, `submitted_teams`,
  `buy_in_amount`, `Never delete players`.
- `wc -l CLAUDE.md` ≤ ~200; STATUS.md ≤ ~100; ROADMAP.md ≤ ~350.
- **Behavior probe after merge:** start a brand-new cloud session and ask it: (a) "what must you
  do before deleting a row?", (b) "what does green mean here?", (c) open
  `src/lib/tournament/matchplay.ts` and ask "how is the greensomes team handicap computed and
  which rule file told you?", (d) "what's the current status of the project?". Wrong answer = fix
  before calling it done. Confirms `.claude/rules/` loads in cloud sessions.

## 5. Decisions Jonathan must make (do not decide these silently)

1. **"Primary admin user is Thomas (the owner's son)"** (CLAUDE.md line 17). Still accurate? Who are
   Jonathan, Dad and Thomas in the app's world? (Keep as is unless told.)
2. **"Always commit directly to master. Never create branches or PRs."** Recent work
   (admin-backup-pins-v2, team-card-tee-setup, etc.) used feature branches merged after review,
   and cloud sessions get `claude/...` branches. Which is the real rule now? Suggested:
   "small fixes → master; features → a branch, merged after Jonathan's OK."
3. **"Working directory is `/Users/jonyang/Projects/gobs-golf`"** (MacBook path). Replace with:
   "Default: cloud session (`/home/user/gobs-golf`); local on Battlestation
   (`C:\Users\jonya\Documents\repos\gobs-golf`) only for Windows-only jobs like `npm run db:backup`."
4. STATUS.md template: OK to base it on `docs/handoff-template.md`?
5. Renumber the duplicate TD ids (TD34/45/46) or just annotate?

## 6. Stale or wrong items found during review (fix as part of the cleanup, list in confession)

- **Empty sections:** "Known issues / in-progress (as of May 20, 2026)" (empty); "AI workflow
  patterns" (heading + one dangling sentence — the content lives in `docs/ai-patterns.md`). Replace
  with a pointer.
- **App structure** section is out of date. Real pages (2026-12-01): `/`, `/admin`, `/admin/login`,
  `/history`, `/leaderboard`, `/players`, `/player/[id]`, `/season`, `/round/active`,
  `/round/[id]/scorecard`, `/round/[id]/summary`, `/round/[id]/team-card`, `/tournament`,
  `/tournament/dashboard`, `/tournament/match/[matchId]` (+ `/review`). Regenerate from the tree.
- **Database schema** section is partial (no `handicap_index_snapshot`, `preferred_tee_id`,
  `flights`, `team_scores`, `round_payouts`, tournament tables…). Move to `.claude/rules/database.md`,
  mark as summary-only, and say: "for the real schema, query live via the Supabase MCP
  (`list_tables`); `schema.sql` is stale."
- **Ball-selection logic** section: verify against current scorecard code before moving it; if it no
  longer matches, flag it rather than silently editing.
- **STATUS.md says "NOT merged"** in 5 places for branches that ARE merged now (all 2026 feature
  branches are 0 commits ahead of master).
- **Old May branches look unmerged** on GitHub: `add-sentry`, `fix/may11-duplicate-rounds`,
  `lt2-repro`, `option3-phase-a`…`-e`, `phase-a1-team-pill-segments` (114–149 commits not on
  master — probably rewritten/squashed history, not lost work). **Do not delete them.** Log for a
  separate check.
- **ROADMAP "Last updated"** header says 2026-06-09.
- **`tests/lib/backupActions.test.ts`** has 2 DST tests failing on master (TD51) — unrelated, just
  don't be surprised.
- **Playwright in cloud sessions:** the repo pins a different Playwright build than the cloud
  container's browser. Workaround used 2026-12-01: symlink `chromium_headless_shell-1223` →
  `/opt/pw-browsers/chromium_headless_shell-1243` (and `chromium-1223` → `chromium-1243`) in a scratch
  dir and run with `PLAYWRIGHT_BROWSERS_PATH=<that dir>`. Worth one line in `tests.md`.

## 7. Out of scope
Code changes, database changes, renumbering TDs without OK, editing Decisions Locked, deleting
branches, the round 322 re-score.
