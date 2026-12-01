// team-card-tee-setup (2026-12) — no silent zero for a NET team-card team whose
// member has no course handicap, across every surface that reads it:
//   1. cross-surface: the team card's header handicap (computeTeamHandicap on
//      the members' CHs — the exact call team-card/page.tsx makes) === the
//      results engine's `teamHandicap` (teamCardScalars), on a NON-DEFAULT
//      3-player fixture whose answer is not 0;
//   2. results/leaderboard: the missing-CH team has null handicap/net/total,
//      renders "Missing handicap" / "Unranked", and sorts LAST;
//   3. History list (teamsOnly projection) agrees with the detail;
//   4. payouts refuse to persist rather than pay a partial/gross ranking.
//
// NEGATIVE CONTROL: Team 2 (the one missing a CH) has the LOWER gross. Under the
// old null→0 coalesce its handicap became 3 and it ranked FIRST, so these
// assertions fail on the pre-fix code (verified by reverting teamHandicap.ts).

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { FakeData } from "../../components/fake-supabase";

const fakeRef = vi.hoisted(() => ({ current: null as any }));
vi.mock("@/lib/supabase", () => ({
  get supabase() {
    return fakeRef.current;
  },
}));

import { FakeSupabase } from "../../components/fake-supabase";
import { loadRoundResults, loadRoundTeamsOnly } from "@/lib/round/results";
import { computeTeamHandicap } from "@/lib/scoring/teamHandicap";
import { computeAndPersistRoundPayouts } from "@/lib/payouts/persistRoundPayouts";
import { MISSING_HANDICAP_LABEL, UNRANKED_PLACE_LABEL } from "@/lib/format/copy";

// 18 par-4 holes (par 72).
//   Team 1 CHs [24, 9, 14] (seeded unsorted) → asc [9,14,24]:
//     0.2*9 + 0.15*14 + 0.1*24 = 1.8 + 2.1 + 2.4 = 6.3 → HCP 6
//     gross 18×4 = 72 → net 66 → delta −6
//   Team 2 CHs [5, null, 20] → HCP null (missing). gross 6×3 + 12×4 = 66.
//     Old code: [5,0,20] → 0.2*0 + 0.15*5 + 0.1*20 = 2.75 → 3 → net 63 → −9,
//     which ranked FIRST (ahead of Team 1's −6). New: unranked, last.
//   Team 3 all CHs AND tees null (round-322 shape) → gross 18×3 = 54. With no
//     tee it also has no par, so it carries no comparable total either way.
const TEAM1_CHS = [24, 9, 14];

function seed(): FakeData {
  const holes = [];
  for (let n = 1; n <= 18; n++) {
    holes.push({ id: n, tee_id: 1, hole_number: n, par: 4, yardage: 350, stroke_index: n });
  }
  const teamScores: any[] = [];
  let tsId = 1;
  for (let n = 1; n <= 18; n++) {
    teamScores.push({ id: tsId++, round_id: 1, team_number: 1, hole_number: n, ball_index: 1, strokes: 4 });
    teamScores.push({ id: tsId++, round_id: 1, team_number: 2, hole_number: n, ball_index: 1, strokes: n <= 6 ? 3 : 4 });
    teamScores.push({ id: tsId++, round_id: 1, team_number: 3, hole_number: n, ball_index: 1, strokes: 3 });
  }
  const rp = (id: number, playerId: number, team: number, ch: number | null) => ({
    id, round_id: 1, player_id: playerId, tee_id: ch == null ? null : 1, team_number: team,
    course_handicap: ch, dropped_after_hole: null,
  });
  const player = (id: number, name: string) => ({
    id, full_name: name, display_name: name, handicap_index: 10, preferred_tee_id: 1, is_active: true,
  });
  return {
    rounds: [{
      id: 1, played_on: "2026-12-01", course_id: 1, is_complete: true,
      format: "texas_scramble",
      format_config: { basis: "net", scoring_basis: "net", override_holes: [] },
      format_locked_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z",
    }],
    tees: [{ id: 1, color: "White", slope_rating: 113, course_rating: 72, par: 72, sort_order: 1 }],
    holes,
    round_players: [
      rp(101, 201, 1, TEAM1_CHS[0]), rp(102, 202, 1, TEAM1_CHS[1]), rp(103, 203, 1, TEAM1_CHS[2]),
      rp(104, 204, 2, 5), rp(105, 205, 2, null), rp(106, 206, 2, 20),
      rp(107, 207, 3, null), rp(108, 208, 3, null), rp(109, 209, 3, null),
    ],
    players: [
      player(201, "Al A"), player(202, "Bo B"), player(203, "Cy C"),
      player(204, "Di D"), player(205, "Ed E"), player(206, "Fay F"),
      player(207, "Gus G"), player(208, "Hal H"), player(209, "Ike I"),
    ],
    scores: [],
    team_scores: teamScores,
  };
}

describe("team-card missing handicap — no silent zero", () => {
  beforeEach(() => {
    fakeRef.current = new FakeSupabase(seed());
  });

  it("cross-surface: team card header handicap === results teamHandicap (non-default, ≠ 0)", async () => {
    const outcome = await loadRoundResults(1);
    if (outcome.status !== "ok") throw new Error("expected ok");
    const t1 = outcome.data.teams.find(t => t.id === 1)!;
    // The team card computes its header exactly like this (team-card/page.tsx).
    const cardHandicap = computeTeamHandicap("texas_scramble", TEAM1_CHS);
    expect(cardHandicap).toBe(6);
    expect(t1.teamHandicap).toBe(cardHandicap);
    expect(t1.teamNet).toBe(66);
    expect(t1.total).toBe(-6);
  });

  it("a team missing ANY member CH has null handicap/net/total and the shared labels", async () => {
    const outcome = await loadRoundResults(1);
    if (outcome.status !== "ok") throw new Error("expected ok");
    for (const id of [2, 3]) {
      const t = outcome.data.teams.find(x => x.id === id)!;
      expect(t.teamHandicap).toBeNull();
      expect(t.teamNet).toBeNull();
      expect(t.total).toBeNull();
      expect(t.totalLabel).toBe(MISSING_HANDICAP_LABEL);
      expect(t.placeLabel).toBe(UNRANKED_PLACE_LABEL);
      // Gross is still real data and still shown.
      expect(t.rawTeamScore).toBe(id === 2 ? 66 : 54);
    }
  });

  it("missing-handicap teams sort LAST; the scored team is 1st (negative control: Team 2 would have won under the old null→0)", async () => {
    const outcome = await loadRoundResults(1);
    if (outcome.status !== "ok") throw new Error("expected ok");
    const order = outcome.data.teams.map(t => t.id);
    expect(order[0]).toBe(1);
    expect(order.slice(1).sort()).toEqual([2, 3]);
    const t1 = outcome.data.teams[0];
    expect(t1.rank).toBe(1);
    expect(t1.totalLabel).toBe("−6");
    expect(t1.placeLabel).toBe("1st of 3");
  });

  it("History list (teamsOnly) agrees with the detail for every team", async () => {
    const full = await loadRoundResults(1);
    const lite = await loadRoundTeamsOnly(1);
    if (full.status !== "ok" || lite.status !== "ok") throw new Error("expected ok");
    for (const t of full.data.teams) {
      const l = lite.data.teams.find(x => x.teamNumber === t.id)!;
      expect(l.total).toBe(t.total);
      expect(l.totalLabel).toBe(t.totalLabel);
      expect(l.placeLabel).toBe(t.placeLabel);
      expect(l.rank).toBe(t.rank);
    }
  });

  it("payouts refuse to persist (no RPC) while any team's handicap is missing", async () => {
    const res = await computeAndPersistRoundPayouts(1);
    expect(res.status).toBe("skipped");
    if (res.status === "skipped") expect(res.reason).toBe("missing_team_handicap_teams_2_3");
    expect(fakeRef.current.rpcCalls.filter((c: any) => c.name === "persist_round_payouts")).toHaveLength(0);
  });
});
