// Playwright test fixtures + synthetic data for the GOBS Golf E2E suite.
//
// Every test gets a fresh in-memory MockDb wired to the page's BrowserContext
// (see installSupabaseMock). Tests seed it via `seed(db, {...})` BEFORE the
// first navigation. On teardown the fixture fails the test if any request
// leaked to production (assertNoProdHits) — the prod-safety backstop.

import { test as base, expect } from "@playwright/test";
import { MockDb, SeedData, Row, installSupabaseMock, assertNoProdHits } from "./supabaseMock";

// Match the app's todayLocal() (src/lib/date.ts): local calendar date.
export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ── Synthetic roster (independently-known values; NOT sourced from prod) ─────
// Includes a same-first-name pair (Wayne Hill / Wayne Vale) so name
// disambiguation ("Wayne H" / "Wayne V") is exercised by the render layer.
export const PLAYERS = {
  adam: { id: 1, full_name: "Adam Apple", display_name: "Adam Apple", handicap_index: 10, is_active: true, preferred_tee_id: 1 },
  betty: { id: 2, full_name: "Betty Birch", display_name: "Betty Birch", handicap_index: 12, is_active: true, preferred_tee_id: 1 },
  carl: { id: 3, full_name: "Carl Cedar", display_name: "Carl Cedar", handicap_index: 8, is_active: true, preferred_tee_id: 1 },
  dora: { id: 4, full_name: "Dora Date", display_name: "Dora Date", handicap_index: 15, is_active: true, preferred_tee_id: 1 },
  wayneH: { id: 5, full_name: "Wayne Hill", display_name: "Wayne Hill", handicap_index: 9, is_active: true, preferred_tee_id: 1 },
  wayneV: { id: 6, full_name: "Wayne Vale", display_name: "Wayne Vale", handicap_index: 11, is_active: true, preferred_tee_id: 1 },
} as const;

export const ALL_PLAYERS = Object.values(PLAYERS);

export const SEASON = { id: 1, name: "2026 Season", is_active: true, status: "active" };

export const TODAY_ROUND_ID = 100;

/**
 * A round dated today with a pre-existing team layout:
 *   Team 1: Adam Apple, Betty Birch
 *   Team 2: Carl Cedar
 * Dora, Wayne Hill, Wayne Vale are NOT yet in the round (unassigned pool).
 * This shape drives the silent_join / confirm_join / mixed_teams scenarios.
 */
export function seedTodayRoundWithTeams(): SeedData {
  const today = todayLocal();
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    rounds: [{ id: TODAY_ROUND_ID, played_on: today, is_complete: false, season_id: SEASON.id }],
    round_players: [
      { id: 1001, round_id: TODAY_ROUND_ID, player_id: PLAYERS.adam.id, team_number: 1, tee_id: 1, handicap_index_snapshot: 10 },
      { id: 1002, round_id: TODAY_ROUND_ID, player_id: PLAYERS.betty.id, team_number: 1, tee_id: 1, handicap_index_snapshot: 12 },
      { id: 1003, round_id: TODAY_ROUND_ID, player_id: PLAYERS.carl.id, team_number: 2, tee_id: 1, handicap_index_snapshot: 8 },
    ],
    scores: [],
  };
}

/**
 * A fully-set-up team scorecard round (format picked, tees assigned) so the
 * scorecard page reaches its main render. `withScore` controls whether Team 1
 * already has a score (used to prove Manage Team now STAYS visible mid-round —
 * showManageTeam = !isRoundComplete, A2.5 gate removed 2026-06-09).
 */
export function seedScorecardRound(opts: { roundId: number; withScore: boolean }): SeedData {
  const today = todayLocal();
  const scores = opts.withScore
    ? [{ id: 9001, round_id: opts.roundId, round_player_id: 5001, hole_number: 1, strokes: 4 }]
    : [];
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    tees: [{ id: 1, color: "White", slope_rating: 120, course_rating: 70, par: 72, sort_order: 1 }],
    holes: [],
    rounds: [
      {
        id: opts.roundId,
        played_on: today,
        is_complete: false,
        season_id: SEASON.id,
        format: "2_ball",
        format_config: { basis: "net", best_n: 2, override_holes: [], submitted_teams: [] },
        format_locked_at: `${today}T00:00:00Z`,
      },
    ],
    round_players: [
      { id: 5001, round_id: opts.roundId, player_id: PLAYERS.adam.id, team_number: 1, tee_id: 1, course_handicap: 10, handicap_index_snapshot: 10 },
      { id: 5002, round_id: opts.roundId, player_id: PLAYERS.betty.id, team_number: 1, tee_id: 1, course_handicap: 12, handicap_index_snapshot: 12 },
    ],
    scores,
  };
}

// 18 par-4 holes on tee 1 with stroke index 1..18 in hole order. Par-4-flat +
// SI == hole number makes stroke allocation and par sums trivially predictable
// for the display assertions (a CH-N player gets a stroke on holes SI<=N%18...).
function flatPar4Holes(idBase: number): Row[] {
  return Array.from({ length: 18 }, (_, i) => ({
    id: idBase + i,
    tee_id: 1,
    hole_number: i + 1,
    par: 4,
    yardage: 350,
    stroke_index: i + 1,
  }));
}

/**
 * Wave 1B follow-up — a Shambles round (individual best-ball NET, relaxed close)
 * for the INDIVIDUAL scorecard surface (`/round/[id]/scorecard?team=N`). A
 * 4-player Team 1 on tee 1, 18 flat par-4 holes. Carl carries course_handicap 18
 * → exactly one stroke on every hole, so his NET can beat an equal GROSS — the
 * fixture proves the team score is best-NET (not gross/average) on the test hole.
 * `scores` lets each scenario seed exactly the holes it asserts on; `isComplete`
 * + `ballCount` parameterize the finalize and count-1/count-2 cases.
 */
export function seedShamblesRound(opts: {
  roundId: number;
  ballCount: 1 | 2;
  scores?: Row[];
  isComplete?: boolean;
}): SeedData {
  const today = todayLocal();
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    // slope 113 / rating == par 72 makes computeCourseHandicap(snapshot) ===
    // snapshot, so the scorecard's LT1 self-heal (recompute CH from snapshot on
    // load) is a no-op and the seeded course_handicap stays put.
    tees: [{ id: 1, color: "White", slope_rating: 113, course_rating: 72, par: 72, sort_order: 1 }],
    holes: flatPar4Holes(7100),
    rounds: [
      {
        id: opts.roundId,
        played_on: today,
        is_complete: !!opts.isComplete,
        season_id: SEASON.id,
        format: "shambles",
        format_config: {
          basis: "net",
          scoring_basis: "net",
          team_ball_count: opts.ballCount,
          override_holes: [],
          submitted_teams: [],
        },
        format_locked_at: opts.scores && opts.scores.length ? `${today}T00:00:00Z` : null,
      },
    ],
    round_players: [
      { id: 8001, round_id: opts.roundId, player_id: PLAYERS.adam.id, team_number: 1, tee_id: 1, course_handicap: 0, handicap_index_snapshot: 0 },
      { id: 8002, round_id: opts.roundId, player_id: PLAYERS.betty.id, team_number: 1, tee_id: 1, course_handicap: 0, handicap_index_snapshot: 0 },
      { id: 8003, round_id: opts.roundId, player_id: PLAYERS.carl.id, team_number: 1, tee_id: 1, course_handicap: 18, handicap_index_snapshot: 18 },
      { id: 8004, round_id: opts.roundId, player_id: PLAYERS.dora.id, team_number: 1, tee_id: 1, course_handicap: 0, handicap_index_snapshot: 0 },
    ],
    scores: opts.scores ?? [],
  };
}

/**
 * Par Competition — match play vs the course (individual best-net selection
 * mapped to ±1/0/−1 per hole; relaxed close like Shambles). A 4-player Team 1 on
 * tee 1, 18 flat par-4 holes. Carl carries course_handicap 18 → exactly one
 * stroke per hole, so his NET can beat an equal GROSS — proving best-NET (not
 * gross) selection. `scores` seeds exactly the holes a scenario asserts on;
 * `isComplete` parameterizes the finalize case. slope 113 / rating == par keeps
 * the seeded course_handicap stable (LT1 self-heal is a no-op).
 */
export function seedParCompetitionRound(opts: {
  roundId: number;
  scores?: Row[];
  isComplete?: boolean;
}): SeedData {
  const today = todayLocal();
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    tees: [{ id: 1, color: "White", slope_rating: 113, course_rating: 72, par: 72, sort_order: 1 }],
    holes: flatPar4Holes(7600),
    rounds: [
      {
        id: opts.roundId,
        played_on: today,
        is_complete: !!opts.isComplete,
        season_id: SEASON.id,
        format: "par_competition",
        format_config: {
          basis: "net",
          scoring_basis: "net",
          override_holes: [],
          submitted_teams: [],
        },
        format_locked_at: opts.scores && opts.scores.length ? `${today}T00:00:00Z` : null,
      },
    ],
    round_players: [
      { id: 8601, round_id: opts.roundId, player_id: PLAYERS.adam.id, team_number: 1, tee_id: 1, course_handicap: 0, handicap_index_snapshot: 0 },
      { id: 8602, round_id: opts.roundId, player_id: PLAYERS.betty.id, team_number: 1, tee_id: 1, course_handicap: 0, handicap_index_snapshot: 0 },
      { id: 8603, round_id: opts.roundId, player_id: PLAYERS.carl.id, team_number: 1, tee_id: 1, course_handicap: 18, handicap_index_snapshot: 18 },
      { id: 8604, round_id: opts.roundId, player_id: PLAYERS.dora.id, team_number: 1, tee_id: 1, course_handicap: 0, handicap_index_snapshot: 0 },
    ],
    scores: opts.scores ?? [],
  };
}

/**
 * Phase 1C — a NET team-card Texas Scramble round. ONE team of 2:
 *   Adam course_handicap 10, Betty course_handicap 20.
 *   Scramble 2p team handicap = 0.35*10 + 0.15*20 = 3.5 + 3 = 6.5 → 7 (.5 up).
 * When `fullScores` is set, all 18 holes get a team ball of 4 → gross 72,
 * net = 72 − 7 = 65, net delta vs par = 65 − 72 = −7. slope 113 / rating == par
 * keeps the seeded CHs stable (no LT1 mutation on this surface).
 */
export function seedScrambleRound(opts: {
  roundId: number;
  fullScores?: boolean;
  isComplete?: boolean;
}): SeedData {
  const today = todayLocal();
  const teamScores: Row[] = opts.fullScores
    ? Array.from({ length: 18 }, (_, i) => ({
        id: 8500 + i,
        round_id: opts.roundId,
        team_number: 1,
        hole_number: i + 1,
        ball_index: 1,
        strokes: 4,
      }))
    : [];
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    tees: [{ id: 1, color: "White", slope_rating: 113, course_rating: 72, par: 72, sort_order: 1 }],
    holes: flatPar4Holes(7300),
    rounds: [
      {
        id: opts.roundId,
        played_on: today,
        is_complete: !!opts.isComplete,
        season_id: SEASON.id,
        format: "texas_scramble",
        format_config: { basis: "net", scoring_basis: "net", override_holes: [], submitted_teams: [] },
        format_locked_at: `${today}T00:00:00Z`,
      },
    ],
    round_players: [
      { id: 8201, round_id: opts.roundId, player_id: PLAYERS.adam.id, team_number: 1, tee_id: 1, course_handicap: 10, handicap_index_snapshot: 10 },
      { id: 8202, round_id: opts.roundId, player_id: PLAYERS.betty.id, team_number: 1, tee_id: 1, course_handicap: 20, handicap_index_snapshot: 20 },
    ],
    team_scores: teamScores,
    scores: [],
  };
}

/**
 * team-card-tee-setup — a live Texas Scramble round whose Team 1 opened the team
 * card directly: NO tee and NO course handicap on any member (the round 399 /
 * 322 prod shape). Three players so the team handicap is a non-trivial weighted
 * value. Tee 1 "White" is slope 113 / rating 72 / par 72, so CH = round(HI):
 *   HIs 9 / 14 / 24 → CHs 9 / 14 / 24 → Scramble 3p asc 0.2*9 + 0.15*14 + 0.1*24
 *   = 6.3 → team handicap 6.
 * Tee 2 "Blue" exists so the picker shows a real choice. Hole 1 is a PAR 5 so
 * the header proves real par loaded (the pre-fix card showed "PAR ?").
 * `missingHiForCarl` nulls Carl's HI snapshot to drive the temp-HI path.
 * `isComplete` = a finished round still missing CHs (the round 322 shape).
 */
export function seedScrambleSetupRound(opts: { roundId: number; missingHiForCarl?: boolean; isComplete?: boolean }): SeedData {
  const today = todayLocal();
  const holes = flatPar4HolesForTee(7600, 1).map((h) => (h.hole_number === 1 ? { ...h, par: 5 } : h));
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    tees: [
      { id: 1, color: "White", slope_rating: 113, course_rating: 72, par: 72, sort_order: 1 },
      { id: 2, color: "Blue", slope_rating: 130, course_rating: 74, par: 72, sort_order: 0 },
    ],
    holes: [...holes, ...flatPar4HolesForTee(7700, 2)],
    rounds: [
      {
        id: opts.roundId,
        played_on: today,
        is_complete: !!opts.isComplete,
        season_id: SEASON.id,
        format: "texas_scramble",
        format_config: { basis: "net", scoring_basis: "net", override_holes: [], submitted_teams: [] },
        format_locked_at: null,
      },
    ],
    round_players: [
      { id: 8601, round_id: opts.roundId, player_id: PLAYERS.adam.id, team_number: 1, tee_id: null, course_handicap: null, handicap_index_snapshot: 9 },
      { id: 8602, round_id: opts.roundId, player_id: PLAYERS.betty.id, team_number: 1, tee_id: null, course_handicap: null, handicap_index_snapshot: 14 },
      { id: 8603, round_id: opts.roundId, player_id: PLAYERS.carl.id, team_number: 1, tee_id: null, course_handicap: null, handicap_index_snapshot: opts.missingHiForCarl ? null : 24 },
    ],
    team_scores: [],
    scores: [],
  };
}

/**
 * Phase 1C — an Alternate Shot round whose Team 1 has THREE players (invalid:
 * Alt-Shot is 2-person only). Drives the team-card surface's exactly-2 finalize
 * guard (warning banner + blocked Submit).
 */
export function seedAltShotBadTeam(opts: { roundId: number }): SeedData {
  const today = todayLocal();
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    tees: [{ id: 1, color: "White", slope_rating: 113, course_rating: 72, par: 72, sort_order: 1 }],
    holes: flatPar4Holes(7400),
    rounds: [
      {
        id: opts.roundId,
        played_on: today,
        is_complete: false,
        season_id: SEASON.id,
        format: "alternate_shot",
        format_config: { basis: "net", scoring_basis: "net", override_holes: [], submitted_teams: [] },
        format_locked_at: `${today}T00:00:00Z`,
      },
    ],
    round_players: [
      { id: 8301, round_id: opts.roundId, player_id: PLAYERS.adam.id, team_number: 1, tee_id: 1, course_handicap: 10, handicap_index_snapshot: 10 },
      { id: 8302, round_id: opts.roundId, player_id: PLAYERS.betty.id, team_number: 1, tee_id: 1, course_handicap: 20, handicap_index_snapshot: 20 },
      { id: 8303, round_id: opts.roundId, player_id: PLAYERS.carl.id, team_number: 1, tee_id: 1, course_handicap: 8, handicap_index_snapshot: 8 },
    ],
    team_scores: [],
    scores: [],
  };
}

/**
 * Wave 1A — a NET round (2-ball) with a SINGLE player at a known raw course
 * handicap and a populated 18-hole grid, so the scorecard renders stroke dots,
 * net, and the GHIN-adjusted grid. One player keeps the dot count + expand
 * control unambiguous. Adam carries course_handicap 20: at 80% allowance his
 * playing strokes are round(16) = 16 → on hole 1 (SI 1) he gets 1 stroke
 * (scaled) vs 2 (raw), and the GHIN cap uses the raw 20. Hole 1 gross 10 makes
 * the allowance-scaled net (9) and the 100% GHIN-adjusted score (8) distinct.
 */
export function seedNetRoundWithHoles(opts: { roundId: number; allowance: number }): SeedData {
  const today = todayLocal();
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    // slope 113 / rating == par keeps computeCourseHandicap(snapshot) == snapshot
    // so the LT1 self-heal leaves Adam's seeded course_handicap (20) untouched.
    tees: [{ id: 1, color: "White", slope_rating: 113, course_rating: 72, par: 72, sort_order: 1 }],
    holes: flatPar4Holes(7200),
    rounds: [
      {
        id: opts.roundId,
        played_on: today,
        is_complete: false,
        season_id: SEASON.id,
        format: "2_ball",
        format_config: {
          basis: "net",
          scoring_basis: "net",
          best_n: 2,
          override_holes: [],
          submitted_teams: [],
          handicap_allowance: opts.allowance,
        },
        format_locked_at: `${today}T00:00:00Z`,
      },
    ],
    round_players: [
      { id: 8101, round_id: opts.roundId, player_id: PLAYERS.adam.id, team_number: 1, tee_id: 1, course_handicap: 20, handicap_index_snapshot: 20 },
    ],
    scores: [{ id: 9300, round_player_id: 8101, hole_number: 1, strokes: 10 }],
  };
}

// 18 par-4 holes for an ARBITRARY tee id (SI 1..18 in hole order). Used by the
// two-tee I14 fixture so each tee has its own holes row set.
function flatPar4HolesForTee(idBase: number, teeId: number): Row[] {
  return Array.from({ length: 18 }, (_, i) => ({
    id: idBase + i,
    tee_id: teeId,
    hole_number: i + 1,
    par: 4,
    yardage: 350,
    stroke_index: i + 1,
  }));
}

/**
 * I14 — a live (not complete) NET round with ONE player (Adam) on Tee A and a
 * SECOND tee available, for the mid-round Change-tee flow. Both tees keep
 * slope/rating chosen so the recompute is a clean hand-derived golden:
 *   - Tee A "White" (id 1): slope 113 / rating 72 / par 72 → CH = round(20) = 20.
 *   - Tee B "Blue"  (id 2): slope 132 / rating 74 / par 72 → CH = 25.
 * Adam's HI snapshot is 20 and seeded course_handicap is 20 (Tee A); the LT1
 * self-heal recomputes 20 on Tee A (stable, no mutation). A gross 6 sits on
 * hole 3 (SI 3): at CH 20 he gets 1 stroke there (net 5); at CH 25 he gets 2
 * (net 4) — so the tee change visibly recomputes net.
 */
export function seedTwoTeeRound(opts: { roundId: number }): SeedData {
  const today = todayLocal();
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    tees: [
      { id: 1, color: "White", slope_rating: 113, course_rating: 72, par: 72, sort_order: 1 },
      { id: 2, color: "Blue", slope_rating: 132, course_rating: 74, par: 72, sort_order: 2 },
    ],
    holes: [...flatPar4HolesForTee(7000, 1), ...flatPar4HolesForTee(7100, 2)],
    rounds: [
      {
        id: opts.roundId,
        played_on: today,
        is_complete: false,
        season_id: SEASON.id,
        format: "2_ball",
        format_config: {
          basis: "net",
          scoring_basis: "net",
          best_n: 2,
          override_holes: [],
          submitted_teams: [],
        },
        format_locked_at: `${today}T00:00:00Z`,
      },
    ],
    round_players: [
      { id: 8201, round_id: opts.roundId, player_id: PLAYERS.adam.id, team_number: 1, tee_id: 1, course_handicap: 20, handicap_index_snapshot: 20 },
    ],
    scores: [{ id: 9400, round_id: opts.roundId, round_player_id: 8201, hole_number: 3, strokes: 6 }],
  };
}

/** Empty world: active roster + active season, but NO round today. */
export function seedNoRoundToday(): SeedData {
  return {
    players: ALL_PLAYERS,
    seasons: [SEASON],
    league_settings: [{ key: "buy_in_amount", value: "10" }],
    rounds: [],
    round_players: [],
    scores: [],
  };
}

/** Load a seed into an existing MockDb (replacing current contents). */
export function seed(db: MockDb, data: SeedData): void {
  const fresh = new MockDb(data);
  db.tables = fresh.tables;
  db.rpcCalls.length = 0;
}

// ── The fixture ─────────────────────────────────────────────────────────────
type Fixtures = {
  db: MockDb;
};

export const test = base.extend<Fixtures>({
  db: async ({ context }, use) => {
    const db = new MockDb();
    await installSupabaseMock(context, db);
    await use(db);
    // PROD SAFETY BACKSTOP: fail the test if anything reached the prod ref.
    assertNoProdHits(db);
  },
});

export { expect };
