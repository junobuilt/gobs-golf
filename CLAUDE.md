# CLAUDE.md — GOBS Golf Project Briefing

This file is read automatically by Claude Code at the start of every session.
It contains everything needed to work on this project without re-briefing.

Working directory is `/Users/jonyang/Projects/gobs-golf` (shown as
`gobs-tournament` in the Claude Code app).

---

## What this app is

GOBS Golf is a web-based scoring and league management app for a private golf
league of ~50 players (aged 60-80) who play weekly at Semiahmoo Golf & Country
Club in Washington State. The app replaces a manual spreadsheet system.

The primary admin user is Thomas (the owner's son). Players access the app on
their phones during rounds to enter scores. No app store distribution — web/PWA
only.

---

## Canonical project documents

Consult these at the start of any session:

- **[ROADMAP.md](./ROADMAP.md)** — source of truth for *what* to build. Phase
  list, item statuses, locked decisions, open questions. Read before
  taking on feature work.
- **[GOBS_Game_Rules_v1.pdf](./GOBS_Game_Rules_v1.pdf)** — source of truth for
  *how* scoring works. Game formats, handicap application, blind draw,
  money allocation. Read before changing scoring logic or display.
- **[DATA_PROTECTION.md](./DATA_PROTECTION.md)** — standing register of what
  protects GOBS data from loss (PREVENT/RECOVER items R1–R10), created after
  the 2026-07-27 round-loss incident. Update it whenever a data-protection item
  changes status (`⬜`/`🟡`/`✅`/`🔵`/`❌`) or a new decision is logged.

---

## Working principles for this project

### Ask — don't interrupt

**Ask ALL clarifying questions through the chat reply path. Do NOT use
`AskUserQuestion` or any interactive desktop prompt.** Those open a blocking
modal on the desktop that freezes a mobile session. Use a plain text reply
with the question instead. This is a standing rule: Claude Code never uses
interactive desktop prompts while Jonathan may be on mobile — route every
question to the chat reply. (Reconfirmed 2026-08-03, S1; Dispatch wording
removed 2026-12-01 — Dispatch is being retired.)

**When relaying specs, ask all clarifying questions in the chat reply. Never use `AskUserQuestion` or any interactive desktop prompt.**
(Restated 2026-08-11, admin-clear-hole.)

### Deletion gate (iron-clad)

**No deletion of any data — rounds, round_players, scores, tournament
matches, DB rows, or files — may be executed via MCP, SQL, or any tool
without Jonathan's explicit prior review and written go-ahead.** Always
surface exactly what will be deleted (IDs, counts, scope) and wait for
approval before proceeding. This applies to cleanup/test-data sweeps and to
any drop/delete migration. When in doubt, treat it as a deletion and ask.
(Added 2026-07-28, after the 2026-07-27 round-loss incident; see
[DATA_PROTECTION.md](./DATA_PROTECTION.md).)

### Plan-first protocol
For any code change beyond a one-line typo fix:
1. Show the plan before writing code (files, what each change does, hypothesis)
2. Wait for approval
3. Implement
4. Show the diff grouped by item, line by line
5. List anything considered but not changed (out of scope)
6. Run verification (npm test, tsc --noEmit)
7. Commit and push to origin/master

### Anti-drift rules
- Do not refactor unrelated code, even in files being touched
- Do not "clean up" formatting, comments, imports, or styling outside scope
- Do not modify items in ROADMAP.md's "Decisions Locked" section
- If a bug is found while working, log it but do not fix
- If the existing math has subtle bugs, STOP and report rather than silently
  changing behavior

### Commit and push together
"Commit" without push leaves changes in local repo only. Always push to
origin/master unless explicitly told otherwise.

### Confession is mandatory
At the end of every plan or implementation, list:
- What you considered changing but did not (out of scope)
- Bugs/oddities flagged but not fixed
- Any drift from the explicit prompt scope (font sizes, margins, etc.)

### Verification scales with risk
- Schema changes: verify against live data before commit
- Math changes: snapshot test against existing production data
- UI changes: type-check + manual screenshot
- Refactors: snapshot test + unit tests
- **Green means vitest AND Playwright AND `tsc --noEmit` — a session may not
  report "green" on vitest alone.** (Lesson: a Flights Session-1 change moved
  format reads to a new table but only the e2e mock lacked the seed, so vitest
  passed while Playwright was silently red until Session 2 caught it. When a
  change touches data-layer query shapes or any surface an e2e drives, run the
  Playwright suite too before claiming green.)

### STATUS.md maintenance
At the end of every working session, before signing off, update `STATUS.md`
at the repo root. This is non-negotiable — `STATUS.md` is the canonical
session-handoff artifact. Use the exact template defined in `STATUS.md`
itself. Commit it as part of your final commit, or as a separate trailing
commit titled `chore: update STATUS.md`. Push before signing off. If you
forget, the next session will start with stale state and waste time.

`STATUS.md` is auto-published by GitHub Pages (source = `master`, path = `/`)
at `https://junobuilt.github.io/gobs-golf/STATUS.md`. A fresh session should
fetch it alongside `ROADMAP.md` before doing anything else.

---
## Tech stack

- **Frontend:** Next.js (App Router), TypeScript, React
- **Database:** Supabase (Postgres)
- **Hosting:** Vercel (auto-deploys from master branch)
- **Repo:** https://github.com/junobuilt/gobs-golf

---

## Workflow rules

- **First action of every session: `git fetch origin`.** Before making any
  claim about what is or isn't on master — what's shipped, what production
  is running, whether a feature exists yet — fetch the remote. Local
  `master` can be stale by many commits without warning. Asserting state
  from local refs alone has produced wrong answers in the past (e.g.,
  "PR 1 + PR 2 are not on master" when they were already in production).
  No exceptions: fetch first, then read.
- **Always commit directly to master.** Do not create feature branches or pull
  requests unless explicitly asked.
- **Always pull latest master before making changes:**
  `git pull --ff-only` or `git fetch origin && git rebase origin/master`
- **One focused change per session.** Don't bundle unrelated fixes.
- **Show the relevant code before changing it.** Read first, plan second, edit
  third.
- **Run `tsc --noEmit` after every change** to catch type errors before
  committing.
- **After completing changes, confirm each item was addressed.** If anything
  was skipped, say so explicitly.
- **Claude Code runs the Bash tool (bash), NOT PowerShell.** Do not use
  PowerShell here-string syntax (`@'...'@`) in bash commands — it leaks
  literal `@` characters (bit us on commit messages twice). Use bash
  heredocs (`<<'EOF' ... EOF`) for multi-line content.
- **Relayed migration SQL (dry-run or apply) must be fully self-contained.**
  When handing migration SQL to the user to relay via the Supabase-MCP chat,
  inline every statement verbatim — no file-reference placeholders or "paste
  the function body from migration X here" stubs — because the MCP relay path
  cannot read repo files.
- **Regenerate `schema.sql` after every migration, in the same commit.**
  Batching migrations makes harmless formatting diffs look like real drift.
  (Added 2026-08-11, admin-clear-hole — note: that branch shipped no migration,
  so nothing to regenerate there; this is the standing rule going forward.)

- **`schema.sql` IS CURRENTLY STALE — last regenerated 2026-06-18, missing
  migrations 031–043.** `npm run db:backup` is PowerShell-only
  (`scripts/backup-db.ps1`), so it CANNOT run on the dev Mac — a session working
  there physically cannot honor the rule above. **Do not silently skip it:** say
  so in the commit message and the session summary, as `043_backup_pin_named_holders`
  did. Clearing this needs one `npm run db:backup` run on a Windows machine,
  after which `supabase/schema.sql` should be committed on its own. Until then,
  treat `schema.sql` as a 2026-06-18 snapshot, NOT as current prod — and per rule
  #9 below, read the deployed definition when reasoning about any
  `CREATE OR REPLACE` object.

---

## Database schema (Supabase)

### players
| column | type | notes |
|--------|------|-------|
| id | integer | primary key |
| full_name | text | |
| display_name | text | short name shown on scorecard |
| handicap_index | numeric | nullable — some players missing |
| is_active | boolean | deactivate don't delete |

### tees
| column | type | notes |
|--------|------|-------|
| id | integer | primary key |
| color | text | Blue, White, Yellow, White/Yellow Combo |
| slope_rating | numeric | |
| course_rating | numeric | |
| par | integer | |
| sort_order | integer | |

White/Yellow Combo is tee id=4. Uses estimated rating 67.6 / slope 120 until
official number obtained from pro shop.

### holes
| column | type | notes |
|--------|------|-------|
| id | integer | primary key |
| tee_id | integer | FK → tees |
| hole_number | integer | 1–18 |
| par | integer | |
| yardage | integer | |
| stroke_index | integer | handicap allocation 1–18 |

### rounds
| column | type | notes |
|--------|------|-------|
| id | integer | primary key |
| played_on | date | |
| course_id | integer | |
| is_complete | boolean | |
| created_at | timestamp | |

### round_players
| column | type | notes |
|--------|------|-------|
| id | integer | primary key |
| round_id | integer | FK → rounds |
| player_id | integer | FK → players |
| tee_id | integer | FK → tees |
| team_number | integer | 0 = unassigned |
| course_handicap | numeric | calculated at time of round |

### scores
| column | type | notes |
|--------|------|-------|
| id | integer | primary key |
| round_player_id | integer | FK → round_players |
| hole_number | integer | 1–18 |
| strokes | integer | |

### league_settings
| column | type | notes |
|--------|------|-------|
| key | text | primary key |
| value | text | stored as string |

Keys in use: `show_leaderboard`, `show_weekly_winners`, `two_ball_scoring`,
`buy_in_amount` (default "10")

*(The legacy `played_with_matrix` view was DROPPED in migration `015_drop_played_with_matrix_view.sql` with the Phase E6 admin Played-With redesign — 2026-06-06. All Played-With surfaces now compute from `round_players` via `src/lib/playedWith/compute.ts`. Its schema entry was removed from this doc 2026-06-09.)*

---

## Database backup procedure

`npm run db:backup` (`scripts/backup-db.ps1`, PowerShell) is the on-demand,
free-tier production snapshot. It is **read-only** against prod (`pg_dump` only
SELECTs — never restores or writes) and prompts for the Session Pooler
connection string as a SecureString (held in memory, never logged). It produces
**two distinct artifacts in one run**:

1. **`backups/gobs_<timestamp>.dump`** — the full schema **+ data** snapshot
   (`pg_dump --format=custom`). **Gitignored** (data must not enter the repo).
   This is the *operational snapshot* — **copy it off the laptop to Google
   Drive** (see `docs/BACKUP_RESTORE.md`) so a restore is possible if the laptop
   or the free-tier project is lost.
2. **`supabase/schema.sql`** — schema-only, regenerated from that same dump
   (`pg_restore --schema-only`, no second prod hit). This is the *recovery
   artifact* and the **only one committed to git**. It captures structure
   (tables, functions, RLS, constraints) — no rows.

**When to re-run:** re-backup **only when prod has actually changed.**
- A **migration applied to prod** (new/changed function, table, column,
  constraint) → re-run so `schema.sql` reflects it, then commit `schema.sql`.
  (Migrations applied via the Supabase MCP don't auto-update `schema.sql`; it
  lags until the next backup — hence folds like the 019/020/021 catch-ups.)
- **Prod data changed** in a way worth a restore point → re-run for a fresh
  `.dump` to Google Drive (the committed `schema.sql` won't change if only data
  moved).
- Don't re-run for app-code/test changes — they don't touch the DB.

Verify a dump restores with `npm run db:restore-test` (`scripts/restore-test.ps1`).
Full runbook: `docs/BACKUP_RESTORE.md`.

---

## Design system

### Colors
- Topbar background: `#0b2d50` (deep navy)
- Hero section background: `#0e4270` (mid navy)
- Page background: `#f2f1ed` (warm off-white)
- Primary CTA button: `#e8a800` (yellow), text `#1a1a1a`
- Secondary/green button: `#276e34`
- Danger button: `#8c2424` or outline `#c0392b`
- Stats row: white cards (`#fff`) with `0.5px solid #e4e4e4` border on
  `#f2f1ed` background — never inside the navy hero

### Typography
- Font: Inter (Google Fonts), `-apple-system` fallback
- Weights: 400 regular, 500 medium, 600 semibold, 700 bold
- Never use condensed or stiff fonts

### Components
- Cards: white bg, `0.5px solid #e4e4e4`, `border-radius: 10px`
- Tabs: white bg, `#0b2d50` active underline, horizontally scrollable on mobile
- Dangerous action modal: warning icon, plain-English description, Cancel +
  Confirm buttons, Confirm has 1.5s delay before tappable

### Team color system (12 colors, assigned in order)
```
Team 1:  border #276e34,  bg #f3faf5,  pill bg #e4f5e9,  pill text #276e34
Team 2:  border #b87020,  bg #fdf7ee,  pill bg #fdeedd,  pill text #8c5010
Team 3:  border #aaaaaa,  bg #f8f8f8,  pill bg #efefef,   pill text #888888
Team 4:  border #1a6fa8,  bg #eef5fc,  pill bg #deeefa,  pill text #1a5a8c
Team 5:  border #8b2fc9,  bg #f6eefe,  pill bg #eeddf8,  pill text #6a1fa8
Team 6:  border #c0392b,  bg #fdf0ee,  pill bg #fde0dc,  pill text #9a2a20
Team 7:  border #1a8c7a,  bg #eef8f6,  pill bg #d8f2ed,  pill text #136858
Team 8:  border #c47d00,  bg #fef9ee,  pill bg #fdf0cc,  pill text #9a6000
Team 9:  border #2b5ba8,  bg #eef1fa,  pill bg #dde4f8,  pill text #1e3f80
Team 10: border #a04020,  bg #faf0eb,  pill bg #f5ddd0,  pill text #7a2e14
Team 11: border #5a7a20,  bg #f2f7e8,  pill bg #e4efd0,  pill text #3e5a14
Team 12: border #6a4a9a,  bg #f4f0fa,  pill bg #e8dff5,  pill text #4e2e7a
```
TEAM_COLORS is defined in `src/lib/teamColors.ts` and imported wherever needed.

---

## App structure

```
src/app/
  page.tsx                    — Homepage (today's scorecards)
  layout.tsx                  — Root layout, global nav
  admin/
    page.tsx                  — Admin shell, loads settings
    tabs/
      RoundSetup.tsx          — Round setup (three-state flow)
      Players.tsx             — Player management
      PlayedWith.tsx          — Played-with matrix
      Money.tsx               — Money tracker
      History.tsx             — Historical rounds
      Settings.tsx            — League settings + toggles
  scorecard/
    page.tsx                  — Hole-by-hole score entry
  summary/
    page.tsx                  — Round summary
  leaderboard/
    page.tsx                  — Season leaderboard
  players/
    [id]/page.tsx             — Individual player profile
src/lib/
  teamColors.ts               — TEAM_COLORS constant (shared)
  supabase.ts                 — Supabase client
```

---

## Admin panel — three-state flow (RoundSetup.tsx)

**State 1 — No round today:**
Empty state with yellow "+ Create today's round" CTA. No other buttons.

**State 2 — Round active (default view when round exists):**
Shows today's scorecard cards color-coded by team number. Yellow "Edit teams"
button at bottom. Red outline "Delete round" button below that. No prompting
to assign teams — just shows current state.
Triggered when: round exists for today AND any round_players have team_number > 0.

**State 3 — Edit mode (activated by tapping "Edit teams"):**
- Navy edit banner with yellow "Done ✓" to exit
- Sticky unassigned players pool bar (position: sticky, background #1a5a8c)
- Autosave: every assignment writes immediately to Supabase
- Undo toast: 5 seconds, yellow "Undo" text, reverses last action
- Bottom sheet for team assignment on mobile
- No "Update teams" button — autosave replaces it

---

## Scorecard — ball selection logic

- Always select best 2 net scores as Ball 1 and Ball 2
- Recalculate on every score change
- If exactly 2 players tie for lowest: both get Ball 1 / Ball 2, no Tied badge
- "Tied" badge only appears when 3+ players share the same net score
- When tied: show amber note "X ties for Ball 2 — tap to override"
- All-par tie: assign Ball 1 / Ball 2 to first two players by roster order

---
## Locked patterns

Patterns the codebase reuses across surfaces. When you're building a new
surface that touches the same problem space, port the pattern rather than
inventing a new one.

### Per-player write queue
When a UI surface writes to `round_players` rows in response to user taps
(check-in, team assignment, Manage Team, etc.), port the queue pattern
from `src/app/admin/tabs/RoundSetup.tsx` — see the May 10 session log
entry "admin read + write-race fix" in ROADMAP.md for context.

Shape:
- `useRef<Map<player_id, Promise<void>>>` keyed by player_id
- `enqueuePlayerWrite(playerId, fn)` chains the write onto that player's
  promise so writes for the same player serialize, while cross-player
  writes still run in parallel
- `drainWrites()` awaits all queued writes; call it before any route
  change, reload, or sheet close that depends on the writes being
  durable

Why: rapid tap patterns (check player in → assign to team) can fire
INSERT and UPDATE near-simultaneously. Without serialization the UPDATE
can match 0 rows silently and team assignments are lost.

Surfaces using this pattern: `RoundSetup.tsx`, `src/app/page.tsx` (team
formation), `src/app/scorecard/page.tsx` (Manage Team).

---

### Date-mock requirement for tests

Any test that exercises code calling `todayLocal()` or `yesterdayLocal()`
from `src/lib/date.ts` **must** pin the date via `vi.mock('@/lib/date')`.

```ts
vi.mock("@/lib/date", () => ({
  todayLocal: () => "2026-05-20",
  yesterdayLocal: () => "2026-05-19",
}));
```

Why: without the mock, tests pass on the day they are written (the real
`todayLocal()` matches the hardcoded test fixture), then silently fail on
every subsequent day. Caught 2026-05-20 when `page-team-formation.test.tsx`
started failing after the `3b5c5e0` commit — the test had been written the
same day as the fixture and no mock was added.

Surfaces affected: any component or hook that reads today's round date
(`page.tsx` homepage, `leaderboard/page.tsx`, `admin/tabs/RoundSetup.tsx`,
`round/active/page.tsx`) and any test that renders
or calls those surfaces.

---

### List/detail ranking parity (F.1)

The History list rows (`src/lib/round/loadRoundsList.ts` →
`HistoryRoundList.tsx`) and the round detail (`RoundResultsView.tsx`) must show
the SAME team rank, total string (`−4` / `E` / `12 pts`), and place (`T2 of 8`)
for a given round. They stay in sync because BOTH read from one shared core:

- **Team total math** lives once in `src/lib/round/teamTotals.ts`
  (`buildEnginePerTeam` + `individualTeamTotal` for individual formats,
  `teamCardScalars` for team-card). `loadRoundResults` AND `loadRoundsList`
  both call these — neither recomputes a team total.
- **Rank + total-string + place** come from `rankAndFormatTeams`
  (`src/lib/leaderboard/rankAndFormat.ts`), which composes the existing
  `rankTeams` (`leaderboard/rank.ts`) + `formatTeamTotal` (`format/copy.ts`).
  `LoadedRoundResults.teams` is `RankedFormattedTeam<TeamRow>[]`, so the view
  reads `team.totalLabel` directly.

NEVER reimplement ranking or total formatting inside a loader or component —
call `rankAndFormatTeams` (or compose `rankTeams`/`formatTeamTotal`). A
divergence here is the render-layer drift class unit tests miss; the cross-loader
parity test in `tests/lib/round/loadRoundsList.test.ts` is the guard.

---

### Handicap display: HI / CH / PH and the `ChPh` component

Three distinct numbers — keep them straight:
- **HI** (Handicap Index) — portable, `players.handicap_index` (per-round snapshot
  `round_players.handicap_index_snapshot`).
- **CH** (Course Handicap) — raw, allowance-independent, `round_players.course_handicap`.
- **PH** (Playing Handicap) — `CH × allowance%`, rounded, via
  `getPlayingCourseHandicap(course_handicap, formatConfig)`. **PH = CH at 100%.**
  PH is the number that drives stroke dots + net (always has). CH is the reference.

When showing CH and PH together (scorecard meta row + tee-setup card, History
drill-in expanded player row, profile round-history rows) render
**`src/components/handicap/ChPh.tsx`** — the single source for the `CH {raw} ·
PH {playing}` literal + the "accent PH orange (`#c2410c`) when PH ≠ CH" rule.
Don't hand-roll the format per surface (it drifted before; that's why ChPh
exists). The "Player Allowance at N%" caption under the format chip is hidden at
100% by design (allowance only matters when reduced).

---

### Golden-master the scoring engine

`tests/lib/round/goldenMaster.test.ts` freezes the canonical `loadRoundResults`
output for a set of real finalized prod rounds (`tests/fixtures/goldenRounds/`),
spanning the engine paths (2-Ball best-2, Best Ball best-1, GOBS Stableford,
blind draw, override holes, mixed tees). Each round is **independently anchored**
before its snapshot is trusted: every player's gross total is reconstructed from
the raw fixture scores (pure summation, no engine — the check the History list
lacked when TD33 shipped), and round 171's net ranking is anchored to its locked
`round_payouts`.

**Any change touching the scoring engine** (`src/lib/round/results.ts`,
`src/lib/round/teamTotals.ts`, `src/lib/scoring/*`, `src/lib/leaderboard/rank*`)
**must run these goldens and, if a known round's snapshot legitimately changes,
regenerate it (`vitest -u`) AND explain in the commit message WHY that known
round changed.** A silently-updated golden defeats the purpose. If the change is
supposed to be display-only / refactor-only, the goldens must stay byte-for-byte
identical. Fixtures were exported read-only from prod via the Supabase MCP; CI
never touches prod.

---

### Format / config / allowance ownership = the flight, via `src/lib/flights/resolve.ts`

As of the Flights track (migration `022`, 2026-05-26) a round's **format**,
**format-behavior config keys** (`scoring_basis`, `basis`, `best_n`,
`point_values`, `override_holes`, `handicap_allowance`, `team_ball_count`), and
**format lock** live on the round's **flight**, not on `rounds`. The round is a
container; `submitted_teams` is the only config key that stays round-level.

**Never read `rounds.format` / the flight-level `format_config` keys /
`rounds.format_locked_at`.** They are frozen legacy columns (a later cleanup
migration drops them). Resolve through `src/lib/flights/resolve.ts`:
`getPrimaryFlightForRound(roundId)` for single-round surfaces,
`getPrimaryFlightByRound(roundIds)` for batch readers, `getFlightForTeam` when a
team's flight matters (its module-header default rule: no `flight_teams` row →
the round's first flight). Writes target the flight too (FormatPicker save,
format-lock stamping, allowance save); `ensureRoundShell` creates the primary
Flight A so every round has exactly one flight. The single allowance accessor is
still `getPlayingCourseHandicap` / `getHandicapAllowance` (`format/helpers.ts`) —
the flight only supplies the `FormatConfig` they read; do not add a second
allowance computation.

---

### Money read screens read canonical payout data only

**Money read screens** (admin Money: By Player, By Round) read canonical
persisted payout data only — `round_payouts` + `fund_balances`/`fund_transactions`
via `loadWinnings.ts`, per-player net = Σ team `per_player` − Σ `rounds.buy_in`.
**Never recompute** payouts/fund math in a read screen; agreement is asserted
EQUAL across By Player drill ↔ By Round ↔ persisted `round_payouts`
(`tests/lib/payouts/crossSurface.test.ts`). Skims ($1 HiO/$2 BFB) come from
`winningsMoney.ts` constants, never inlined. The whole `/admin/*` tree is
middleware-gated — NO money figure may render on any player-facing surface
(home / leaderboard / summary / profile).

---

### Team recommendation engine: multi-start, `pickBetter`, determinism

The I6 engine (`src/lib/teamRecommend/recommend.ts`) is **multi-start** as of
2026-06-18. `recommendTeams` runs `SEED_COUNT` (=5) starting drafts —
`snakeDraft` (#1, the original single-seed behavior), `noveltyGreedySeed` (#2),
then random restarts — each through the SAME per-seed pipeline (`optimizeFromSeed`:
spread-min if over band → novelty-within-band local search, balance is a hard
guardrail) and keeps the best via `pickBetter`. Snake is seed #1, so the chosen
output **can only match or beat** the old engine.

- **`pickBetter` selection order (canonical — do not reorder):** (1) in-band
  beats out-of-band; (2) among in-band, lowest `repeats`; (3) tie → lowest
  `spread`; (4) still tied → the earlier seed in fixed order (deterministic);
  (5) if NONE in-band → lowest `spread` (fallback, matches the old single-seed
  behavior). Implemented as a left-to-right reduce over the fixed seed order, so
  `pickBetter(best, cur)` returns `best` on a tie.
- **Determinism rule:** the RNG parent seed is `hash(round_id)` when a round id
  is supplied, else `hash(sorted player IDs)`, **XOR the re-roll `nonce`** (the
  modal's `seedCounter`). Same input + same nonce ⟹ identical teams; re-roll
  (nonce++) ⟹ a different-but-deterministic draft. `deriveSeeds` pulls the snake
  sub-seed first so `recommendTeamsSnakeOnly` (the never-worse test baseline)
  shares seed #1 exactly. A `seed` field overrides the parent for tests.
- **Result is structured numbers only** (`spread`/`repeats`/`seeds`/`metBand`);
  the engine emits NO prose. User-facing "Why these teams?" copy is built by
  `buildNotes` (`src/lib/teamRecommend/notes.ts`) off that same result object —
  plain-language, name-free, ≤3 lines. Single source of truth: never recompute
  spread/repeats in the modal or notes; read the result. Cross-surface equality
  is guarded in `tests/lib/teamRecommend/recommend.test.ts` (§6.4).
- **Band default stays 2.5** (`DEFAULT_TOL` in the modal); the backtest band is
  3.0 but the user-facing default is unchanged.

---

### Tournament cup verdict = `cupOutcome()` (SSOT)

The win/retain/in-progress verdict is owned by ONE pure helper,
`cupOutcome()` in `src/lib/tournament/cup.ts`. Every surface's cup-state
caption/banner reads it — never a positional or static label (the go-live P0
bug was a static "holder retains" caption in `PointsBar` that ignored the
points). Inputs: points per side, **live `holder_side` from the DB** (never
assume Canada; may be null), `total` (current match count), `decided`.
**Dynamic thresholds** off the current count — `winLine = total/2 + 0.5`,
`retainLine = total/2`; never hardcode 8 / 4.5 / 4. **Evaluation order:**
`CHALLENGER_WINS` (challenger ≥ winLine) → `HOLDER_WINS` (holder ≥ winLine =
outright majority) → `HOLDER_RETAINS` (challenger's max-reachable
`challenger + remaining×1 < winLine`; a live match can still yield a full
point) → else `IN_PROGRESS`. It can decide EARLY (clinch with dead rubbers
live) — do NOT lock scoring on decision. Null holder = outright win only, a tie
stays undecided. Guarded by the acceptance table in `cup.test.ts` and the
cross-surface verdict-equality test in `tournament-cup-surfaces.test.tsx`.

### Greensomes team handicap = 60/40

Greensomes (tournament alternate-shot) team handicap = **60% of the LOWER
course handicap + 40% of the higher**, rounded to a whole number
(`Math.round`). It is `greensomesTeamHandicap()` in `matchplay.ts` — the sole
path (the old half-of-combined convention was removed). Both the engine and
every display/preview read this one function; never reimplement it.

### Team-card tee + CH: shared tee-commit helper; team handicap is null, never 0

Team-card formats (Texas Scramble / Alternate Shot) set tee + course handicap
through the shared tee-commit helper (`commitPlayerTee`,
`src/lib/round/commitPlayerTee.ts`) via the team-card setup gate
(`TeamTeeSetupGate`) — the same helper the individual scorecard's START ROUND
and I14 change-tee use; never compute a tee-commit CH anywhere else. **Team
handicap is `null` (never 0) when any member CH is missing**:
`computeTeamHandicap` returns null, `teamCardScalars` / `TeamRow.total` carry
`number | null`, ranking sorts null last (unranked), every surface shows
`MISSING_HANDICAP_LABEL` ("Missing handicap"), and payouts refuse to persist.
(Added 2026-12-01, team-card-tee-setup — round 322 was silently scored on gross
by the old null→0 coalesce.)

### CC routes ALL questions to chat (mobile)

Standing rule (restated): Claude Code never uses `AskUserQuestion` or any
interactive desktop prompt — those block a mobile session and never reach
Jonathan. Route every clarifying question to the chat reply.

---

## Dangerous action pattern

Used consistently for: deactivate player, edit completed round, end round
early, remove player from round, move player between teams, change handicap
mid-round, change tee mid-round.

Pattern: tap → modal with warning icon → plain-English description → Cancel +
Confirm → Confirm button has 1.5s delay before tappable → "Cannot be undone"
where appropriate.

---

## Known issues / in-progress (as of May 20, 2026)

---

## What NOT to do

- Never create branches or PRs unless explicitly asked
- Never hardcode the $10 buy-in amount — read from league_settings
- Never delete players — deactivate only (is_active = false)
- Never render stats row inside the navy hero div
- Never use the Toggle component from RoundSetup — it was removed. Toggles
  live only in Settings.tsx
- Never bundle multiple unrelated changes in one commit
- Never skip the tsc --noEmit check

---

## AI workflow patterns

Jonathan is learning AI-assisted-dev patterns. When you notice a fit, proactively suggest:

---

## Engineering principles for CC sessions

These were surfaced during 2026-05-22's historical-data-import session and apply broadly. Treat them as binding rules when planning and writing code, not just suggestions.

### 1. Writes must audit all reads

When changing what column a query writes, filters, or sorts by, grep for every downstream consumer of that column before shipping. The 2026-05-22 session had three separate bugs from this blind spot (HI label reading wrong column, tee.course_id filter returning NULL silently, created_at sort across 4 tables). For each column being written or modified: list which UI surfaces, queries, and sort orders read it, and verify each is correct under the change. The audit pass should be explicit in the plan, not implicit.

### 2. Supabase PostgREST fails silently

The Supabase client returns "successful" empty/unfiltered/unsorted results when the API shape is wrong (e.g., wrong column name, wrong `referencedTable` semantics on 1:1 vs 1:N joins, missing required filters). Don't trust unit tests against a mocked client alone — the mock might encode your mental model of the API rather than PostgREST's actual behavior.

For any code touching Supabase queries: include a smoke check that verifies the live data shape matches expectations, OR add an explicit comment in the test explaining how the mock matches PostgREST's actual runtime behavior (not the documented intent). When PostgREST silently returns the wrong shape, the error surfaces as a confusing UX bug days later — much harder to diagnose than a clear runtime exception.

### 3. Test fixtures must not accidentally pass

When writing a test for an ordering, filtering, or transformation behavior, the input fixture must be in a state where the code under test must do real work for the assertion to pass. Specifically:

- For sort tests: seed data in the WRONG order so the test fails without the sort code running.
- For filter tests: seed at least one row that should be excluded by the filter.
- For transform tests: seed input that differs from expected output.

A test whose fixture already satisfies the assertion before the code runs is a confirmation-bias trap. The 2026-05-22 round-sort test passed initially because the mocked Supabase response was already in correct order — the sort code could have been a no-op and the test would still have passed. Verify negative-control (the test fails with the code removed) for every new behavioral test.

### 4. Player-default questions: assume DB row, not code

When a spec says "player X is hardcoded to do Y" (default tee, default format, default anything), the default assumption is that Y is stored in a per-row column on `players`, not in code. The `players.preferred_tee_id` pattern shipped 2026-05-10 is the existing template: code reads `player.preferred_tee_id ?? DEFAULT_TEE_ID` generically; the per-player exception lives in the DB row. Always verify the source before proposing edits — `grep` the codebase for the player's name, and query the DB for the value. The 2026-05-24 Jeff Irvin spec said "Wayne is hardcoded to White tees"; reality was `players.preferred_tee_id = 2` for Wayne Vincent (id=55), with Wayne Hashimoto (id=45) actually NULL. The fix was a single SQL UPDATE on Jeff's row, no code change. Plan-first protocol caught this; binary-typo-fix-style edits would have created phantom code.

### 5. Mid-round CH-affecting edits must recompute CH in their own handler

Any edit that changes a player's Course Handicap mid-round (HI edit → D2.6 `saveEditHi`; tee change → I14 `confirmChangeTee`/`updatePlayerTee`) must recompute `course_handicap = computeCourseHandicap(...)` **explicitly inside its handler** and write it to the row + local state. The LT1 self-heal (`scorecard/page.tsx` load) that reconciles stored vs computed CH only fires **on mount**, not on a data change — so relying on it to fix a stale CH after an in-session edit silently leaves the wrong value until the next reload. Display CH/dots via `getPlayingCourseHandicap` (never a raw `course_handicap` read when an allowance < 100 is in effect).

### 6. Single source of truth for derived values

No surface (History list, summary, leaderboard, player profile, payouts) **recomputes** a value another surface owns — it **reads the canonical engine output**: team scores/rankings from `loadRoundResults` / `results.ts` (whose internals live in `teamTotals.ts` + `rankAndFormatTeams`), payouts from `round_payouts`. If you find yourself computing a score / handicap / payout that already exists elsewhere, **stop — read it**.

This includes the **data fetch**, not just the math. A surface that re-runs the canonical engine but feeds it its *own* differently-shaped query can still diverge — that is exactly how the F.1 History list shipped wrong winners (2026-06-09): it reused the engine but batch-fetched all scores in one `.in()`, which hit Supabase's **1000-row API cap** (5k+ score rows in prod) and silently dropped the newest rounds' scores. The fix made the list a **projection of `loadRoundResults` per round** (each round's fetch is small + complete). Performance is solved by **selecting LESS of the canonical result** (e.g. a future `teamsOnly` mode), NEVER by a parallel calculation or a parallel fetch. Mind Supabase's default 1000-row response cap on ANY un-paginated `.in()`/`.select()` over a large table.

### 7. Cross-surface agreement tests

Any value shown in two or more places gets a test asserting the surfaces are **equal**, not merely that each renders. "A number rendered" is not a passing bar — "the number matches the canonical source" is. And the fixture must be at **realistic scale / shape**: the F.1 cross-loader parity test passed while prod was broken because it seeded ~144 score rows — far under the 1000-row cap that caused the bug. Seed enough (or structure the test) so the failure mode can actually occur.

**A parity test is only as good as its fixture. When a new input is added to a shared calculation, seed the existing parity fixtures with a non-default value for it, or the test will pass by agreeing on the default.** (2026-08-12, allowance-recompute fix: `shotgunCrossSurface.test.ts` already asserted `recomputeState === loader.state`, but every fixture carried no `handicap_allowance`, so both paths ran at 100% and agreed while prod's 90% four-ball match detail read `5&4` against a true `3&1`. Adding a 90% fixture — one whose outcome actually differs at 90% vs 100% — is what turned the latent assertion into a live guard.)

### 8. Designed ≠ works — verify before claiming

Claims that a feature *works* (vs. is *designed*) require verification: read the actual code path, cite a behavior-asserting test, or run it. Architectural classification — "it's in the relaxed family," "it routes through the shared finalize," "the helper handles that" — is **never** proof of behavior. The Spec 2 bug is the canonical example: Par Competition was *classified* as a relaxed-close format and *assumed* to draw, but `finalize_round_relaxed` contained zero draw logic — the design was sound and the behavior was absent. If you have not verified, label the claim **"unverified"** rather than stating it as fact.

### 9. CREATE OR REPLACE: the deployed definition is the source of truth

For any DB object that is mutated by `CREATE OR REPLACE` (functions, views) rather than versioned only by additive migrations, **the authoritative definition is what is deployed to prod, NOT the latest repo migration file.** A migration file shows the state *as of that migration*; a later `CREATE OR REPLACE` (possibly applied via the Supabase MCP relay, which does not touch repo files) can supersede it, and `supabase/schema.sql` lags until the next `db:backup`. Before reasoning about or porting (e.g. into the e2e mock) such an object's behavior, read the deployed definition (`pg_get_functiondef` / the relayed contract), or explicitly note you are matching a relayed contract rather than the repo file. Repo↔prod drift here is a silent-divergence class.
