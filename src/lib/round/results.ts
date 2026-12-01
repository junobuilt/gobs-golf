// Shared data layer for the round-results surface (round summary page +
// /leaderboard live/complete view). Owns the engine call, F9/B9 split, player
// roll-up (including Stableford points), and team ranking. Pure async — no
// React imports. Consumers wrap the call in their own useEffect.
//
// Flights Track, Session 3: rankings are computed PER FLIGHT. Output carries an
// ordered `flightSections` array (each flight's format + ranked TeamRows) plus a
// round-wide `individualRankings` list (the canonical, displayed order — never
// re-sorted in the view). Single-flight rounds resolve to exactly one section
// whose teams are byte-identical to the pre-flights flat list, and every
// additive field collapses to today's behavior.

import { supabase } from "@/lib/supabase";
import {
  getHandicapStrokes,
  computeAdjustedHoleScores,
  getStablefordPoints,
  mergePointTable,
  STABLEFORD_STANDARD_POINTS,
  GOBS_STABLEFORD_POINTS,
} from "@/lib/scoring";
import type { HoleInfo, Format, FormatConfig } from "@/lib/scoring";
import { getPlayingCourseHandicap, getHandicapAllowance, isTeamCardFormat, getScoringBasis } from "@/lib/format/helpers";
import {
  getFlightsForRound,
  getTeamFlightMap,
  getTeamAllowanceOverrides,
  effectiveTeamConfig,
} from "@/lib/flights/resolve";
import {
  holesCompleteForTeam,
  isStablefordFormat,
} from "@/lib/leaderboard/rank";
import {
  rankAndFormatTeams,
  type RankedFormattedTeam,
} from "@/lib/leaderboard/rankAndFormat";
import { getDisplayName, type PlayerLike } from "@/lib/players/displayName";
import { loadTeamScores } from "@/lib/round/teamScoresIo";
import { buildTeamScoreMap } from "@/lib/round/teamScores";
import {
  buildEnginePerTeam,
  individualTeamTotal,
  teamCardScalars,
} from "@/lib/round/teamTotals";

const F9 = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const B9 = [10, 11, 12, 13, 14, 15, 16, 17, 18] as const;

export type PlayerRow = {
  rpId: number;
  // F.1 fix: players.id (NOT round_players.id) — lets the History list, which is
  // now a projection of loadRoundResults, map teams → player ids for its filter.
  playerId: number;
  displayName: string;
  grossTotal: number;
  // Best-N: signed net delta vs par-of-played. Stableford: absolute points sum.
  // Used by the in-team-expanded player row for the colored performance display.
  netValue: number;
  // Best-N: absolute net stroke total (engine `perPlayer.netTotal`). Stableford:
  // equals `netValue` (points sum). Used by the cross-team Individual Rankings
  // section for sort + display.
  netTotal: number;
  // Flights S3: ALWAYS the allowance-adjusted absolute net STROKE total (engine
  // `perPlayer.netTotal`, format-agnostic) — even for Stableford, where
  // `netTotal` above carries points instead. The mixed-format round-wide
  // Individual Rankings ranks by this. 0 for team-card roster rows.
  netStrokes: number;
  holesPlayed: number;
  // 18-length arrays. scores: strokes or null. par: hole par (uses player tee).
  scores: (number | null)[];
  par: number[];
  // Wave 1A: GHIN Adjusted (Net Double Bogey-capped) per-hole scores, 18-length.
  // ALWAYS computed at 100% handicap (raw course_handicap), ignoring the round's
  // handicap allowance by design. Read-only / display-only — never feeds
  // competition net, ranking, or payouts.
  adjScores: (number | null)[];
  // 2026-06-09: per-hole handicap stroke allocation (0/1/2…), 18-length, from
  // the allowance-ADJUSTED playing CH + each hole's stroke index — the SAME
  // source the net engine scores on. Display-only: feeds PlayerHoleGrid's dot
  // row on summary/leaderboard. All-zeros for team-card roster rows.
  strokeAllocation: number[];
  // D.1: NULL = played all 18 (or hasn't dropped). 1..17 = walked off after
  // that hole. Drives the "Left after hole N" badge and the mid-round
  // dropout merge with a blind_draws fill in PlayerHoleGrid.
  droppedAfterHole: number | null;
  // F.1 Part 5: the round's STORED (raw, 100%) course handicap from
  // round_players.course_handicap. Display-only — the expanded player row on
  // RoundResultsView renders the allowance-adjusted PLAYING CH via
  // getPlayingCourseHandicap(courseHandicap, formatConfig) so the number
  // matches the scorecard on allowance rounds. NULL for players missing a CH.
  // (Carried on team-card roster rows too, though those never expand per-player.)
  courseHandicap: number | null;
};

// D.1: one blind-draw fill on a short team. Display layer (RoundResultsView,
// read-only scorecard) reads this to render the 🎲 caption, the merged
// PlayerHoleGrid for mid-round dropouts, and the pseudo-player row for
// round-start fills.
export type BlindDrawFill = {
  drawnPlayerId: number;
  drawnPlayerName: string;
  fromTeamNumber: number;
  holeRangeStart: number; // 1 for full-18 fill, N+1 for mid-round dropout
  holeRangeEnd: number;   // always 18
  // 18-length gross-score array for the drawn player. Consumer slices to
  // the fill range when merging with a dropout's partial scores.
  drawnPlayerScores: (number | null)[];
  // 18-length per-hole par array for the drawn player's tee. Used by
  // BlindDrawPseudoPlayerSection to pass real pars to PlayerHoleGrid.
  drawnPlayerPar: number[];
  // D.1 hotfix follow-up: drawn player's aggregate contribution to the
  // short team for the fill range. Format-aware:
  //   - Best-N (net or gross basis): signed delta vs par-in-range using
  //     the drawn player's own engine output. Same convention as
  //     PlayerRow.netValue. Gross basis simply runs the engine with the
  //     player's course_handicap zeroed.
  //   - Stableford: absolute sum of points awarded across the range.
  // View renders via formatPlayerNet(value, format) prefixed with
  // "Net"/"Gross" per the round's scoring_basis (Stableford label is
  // baked into formatPlayerNet's "X pts" output).
  drawnPlayerNetValue: number;
};

export type TeamRow = {
  id: number; // team_number
  name: string;
  rosterDisplay: string;
  // Best-N: team delta vs teamPar (signed). Stableford: absolute points.
  // null ONLY for a NET team-card team with a missing member course handicap
  // (team-card-tee-setup): it is unranked and renders "Missing handicap" —
  // never a net number. Individual formats always carry a number.
  total: number | null;
  rawTeamScore: number;
  teamPar: number;
  thru: number;
  f9Total: number | null; // delta or absolute pts; null if no F9 hole has team score
  b9Total: number | null;
  players: PlayerRow[];
  // D.1: empty when this team had no fills. Multiple fills ordered to match
  // the engine's draw order (round-start first, then dropouts by ascending
  // dropout hole). Roster rendering uses this list to lay out 🎲 captions.
  blindDraws: BlindDrawFill[];
  // Flights S3 (additive): the flight this team plays in. Single-flight rounds
  // carry the primary flight here; existing consumers ignore both fields.
  flightId: number;
  flightName: string;
  // Wave 1B: present ONLY for team-card rounds (Shambles). The team's 18-hole
  // row — `scores[i]` is the hole's summed team total (or null), `par[i]` the
  // course par — for the summary/leaderboard expand, which shows ONE team row
  // instead of per-player rows. Undefined for individual formats. Additive:
  // existing consumers ignore it. For team-card rounds `players` is still
  // populated (the roster) but score-less (holesPlayed 0), so payout headcount
  // and the per-player surfaces behave correctly without reading this field.
  teamGrid?: { scores: (number | null)[]; par: number[] };
  // Phase 1C: present ONLY for NET team-card formats (Texas Scramble /
  // Alternate Shot). `teamHandicap` is the single deduction off the team gross
  // (computeTeamHandicap on members' raw CHs); `teamNet` = rawTeamScore −
  // teamHandicap (the absolute net stroke total). The ranked headline `total`
  // is the net delta vs par. Additive: existing consumers (incl. the payout
  // track, which reads `rank` + `players.length`) ignore both fields.
  // null (not absent) when a member's course handicap is missing.
  teamHandicap?: number | null;
  teamNet?: number | null;
  // Per-team allowance override (additive — per the TeamRow frozen-contract
  // memo): `effectiveAllowance` is the % this team's nets/dots/PH were scored
  // under (its override if set, else the flight default); `allowanceOverridden`
  // is true only when an explicit per-team override is in effect. Display
  // surfaces read these (drill-in PH + override marker); ranking/payout ignore
  // them (they read the already-scored `total` / `rank`). Present only for
  // INDIVIDUAL formats (team-card formats don't apply allowance).
  effectiveAllowance?: number;
  allowanceOverridden?: boolean;
};

// Flights S3: one ordered flight section. `teams` are ranked WITHIN the flight
// under the flight's own format. Single-flight rounds produce exactly one
// section whose `teams` equal the pre-flights flat ranked list.
export type FlightSection = {
  flightId: number;
  flightName: string;
  format: Format;
  formatConfig: FormatConfig;
  formatLocked: boolean;
  teams: Array<RankedFormattedTeam<TeamRow>>;
};

// Flights S3: how the round-wide Individual Rankings list is displayed + ordered.
//   best_n      — one non-team-card flight, best-N: Gross/Net(strokes), net asc.
//   stableford  — one non-team-card flight, Stableford: "N pts", points desc.
//   net_strokes — 2+ non-team-card flights with DIFFERING formats: rank every
//                 individual-format player by net STROKES (each under their own
//                 flight's allowance), Gross/Net(strokes) display, strokes asc.
export type IndividualRankingsMode = "best_n" | "stableford" | "net_strokes";

// Flights S3: one row of the canonical round-wide Individual Rankings, already
// ordered + skip-tie ranked in results.ts. The view renders these verbatim.
export type IndividualRankingRow = {
  rpId: number;
  playerId: number;
  displayName: string;
  teamName: string;
  flightId: number;
  grossTotal: number;
  netStrokes: number;
  // Stableford points sum for this player; meaningful only in "stableford"
  // mode (0 otherwise). Display-only.
  points: number;
  rank: number;
};

export type LoadedRoundResults = {
  playedOn: string;
  isComplete: boolean;
  roundId: number;
  // Back-compat: the PRIMARY flight's format / config / lock. Multi-flight
  // rounds read per-section format from `flightSections`; this stays the
  // primary so single-flight consumers (FormatChip header, single-flight
  // payout) are unchanged.
  format: Format;
  formatConfig: FormatConfig;
  formatLocked: boolean;
  // Flat ranked team list = every section's teams concatenated in flight
  // sort_order. For multi-flight rounds team `rank` is PER FLIGHT (rank 1
  // repeats per flight); there is no synthetic round-wide team rank.
  teams: Array<RankedFormattedTeam<TeamRow>>;
  // Flights S3 (additive): ordered flight sections. Length 1 for single-flight.
  flightSections: FlightSection[];
  // Flights S3 (additive): canonical round-wide Individual Rankings order.
  individualRankings: IndividualRankingRow[];
  individualRankingsMode: IndividualRankingsMode;
  maxThru: number;
};

export type LoadRoundResultsOutcome =
  | { status: "ok"; data: LoadedRoundResults }
  | { status: "missing_round" }
  | { status: "missing_format" };

export async function loadRoundResults(
  roundId: number,
): Promise<LoadRoundResultsOutcome> {
  const { data: round } = await supabase
    .from("rounds")
    .select("id, played_on, is_complete")
    .eq("id", roundId)
    .single();

  if (!round) return { status: "missing_round" };

  // Format ownership lives on flights (Session 1). The PRIMARY flight (lowest
  // sort_order) drives the back-compat top-level format / config / lock and the
  // missing_format guard; per-flight rankings read each flight's own format
  // below. Session 3 makes this surface flight-aware.
  const flights = await getFlightsForRound(roundId); // sort_order ascending
  const primary = flights[0] ?? null;
  const format = (primary?.format ?? null) as Format | null;
  const formatConfig = (primary?.format_config ?? null) as FormatConfig | null;
  const formatLockedAt = primary?.format_locked_at ?? null;
  if (!format || !formatConfig) return { status: "missing_format" };

  const emptyResult = (teams: Array<RankedFormattedTeam<TeamRow>>): LoadedRoundResults => ({
    playedOn: round.played_on,
    isComplete: round.is_complete,
    roundId,
    format,
    formatConfig,
    formatLocked: formatLockedAt != null,
    teams,
    flightSections: [],
    individualRankings: [],
    individualRankingsMode: "best_n",
    maxThru: 0,
  });

  const { data: rps } = await supabase
    .from("round_players")
    .select(`
      id, player_id, team_number, tee_id, course_handicap, dropped_after_hole,
      players ( display_name, full_name )
    `)
    .eq("round_id", roundId)
    .gt("team_number", 0)
    .order("team_number");

  if (!rps || rps.length === 0) {
    return { status: "ok", data: emptyResult([]) };
  }
  // Stable non-null binding so the per-flight builder closures (called later)
  // keep the narrowing TS drops across closure boundaries.
  const rpsRows = rps as any[];

  // Render-time disambiguating names ("Wayne H" / "Wayne V"). The universe is
  // ALL active players, not just this round's roster, so a player's short name
  // is identical here and on every other surface. Derived from full_name only
  // (display_name is intentionally ignored, per the locked naming convention).
  const { data: activePlayerRows } = await supabase
    .from("players")
    .select("id, full_name, is_active")
    .eq("is_active", true);
  const activeRoster: PlayerLike[] = (activePlayerRows ?? []) as PlayerLike[];
  const nameFor = (playerId: number, fullName: string | null | undefined): string => {
    const fn = fullName ?? "";
    if (!fn) return "?";
    return getDisplayName({ id: playerId, full_name: fn }, activeRoster);
  };

  // D.1: load blind-draw fills for this round. Returns [] for any round that
  // either hasn't been finalized yet or had no short teams. Joined with
  // players to display the drawn player's name.
  const { data: blindDrawRows } = await supabase
    .from("blind_draws")
    .select(`
      short_team_number, drawn_player_id, hole_range_start, hole_range_end,
      players ( display_name, full_name )
    `)
    .eq("round_id", roundId)
    .order("id");

  // playerId -> { rpId, teamNumber, teeId, displayName }. Used to look up
  // the drawn player's round_players row for their score array, par array,
  // and own team_number ("from Team N" caption).
  const playerLookup: Record<number, {
    rpId: number; teamNumber: number; teeId: number; displayName: string;
  }> = {};
  (rps as any[]).forEach(rp => {
    const playerRow = Array.isArray(rp.players) ? rp.players[0] : rp.players;
    playerLookup[rp.player_id as number] = {
      rpId: rp.id as number,
      teamNumber: rp.team_number as number,
      teeId: rp.tee_id as number,
      displayName: nameFor(rp.player_id as number, playerRow?.full_name),
    };
  });

  const rpIds = (rps as any[]).map(r => r.id as number);
  const { data: allScores } = await supabase
    .from("scores")
    .select("round_player_id, hole_number, strokes")
    .in("round_player_id", rpIds);

  const scoresByRpId: Record<number, Record<number, number>> = {};
  allScores?.forEach((s: any) => {
    if (!scoresByRpId[s.round_player_id]) scoresByRpId[s.round_player_id] = {};
    scoresByRpId[s.round_player_id][s.hole_number] = s.strokes;
  });

  const teeIds = [...new Set((rps as any[]).map(r => r.tee_id).filter(Boolean))] as number[];
  const holesByTee: Record<number, HoleInfo[]> = {};
  for (const teeId of teeIds) {
    const { data: h } = await supabase
      .from("holes")
      .select("hole_number, par, stroke_index")
      .eq("tee_id", teeId)
      .order("hole_number");
    holesByTee[teeId] = (h || []).map((row: any) => ({
      holeNumber: row.hole_number,
      par: row.par,
      strokeIndex: row.stroke_index,
    }));
  }

  const teamMap: Record<number, any[]> = {};
  (rps as any[]).forEach(rp => {
    const tn = rp.team_number as number;
    if (!teamMap[tn]) teamMap[tn] = [];
    teamMap[tn].push(rp);
  });

  // Flights S3: resolve every assigned team to its flight (canonical default
  // rule lives in getTeamFlightMap). Single-flight rounds map every team to the
  // primary flight, so the grouping below produces one section identical to the
  // old flat output.
  const teamFlightMap = await getTeamFlightMap(roundId);

  // Per-team handicap-allowance overrides (team_number → %). Threaded into the
  // engine so an overridden team's nets/dots/fills use its effective allowance,
  // and surfaced on each TeamRow for display. Empty for rounds with no overrides
  // → every effective config IS the flight config → byte-identical (golden-safe).
  const teamAllowanceOverrides = await getTeamAllowanceOverrides(roundId);

  // Team-card team scores are scored at the TEAM level in `team_scores`. Load
  // once iff any flight is a team-card format (matches the old single-branch
  // cost — individual-only rounds make no extra query).
  const anyTeamCard = flights.some(f => f.format && isTeamCardFormat(f.format as Format));
  const tsMap = anyTeamCard ? buildTeamScoreMap(await loadTeamScores(roundId)) : null;

  // ── Per-flight team-row builders ────────────────────────────────────────────
  // Each takes a teamMap SUBSET (the teams resolved to one flight) + that
  // flight's format/config. The bodies are verbatim ports of the pre-flights
  // single-branch code, so a subset == the whole teamMap reproduces it exactly.

  function buildTeamCardTeamRows(
    subset: Record<number, any[]>,
    fmt: Format,
    flightId: number,
    flightName: string,
  ): TeamRow[] {
    return Object.entries(subset).map(([teamNumStr, teamPlayers]) => {
      const teamNum = parseInt(teamNumStr);
      const firstTeeId = (teamPlayers as any[])[0]?.tee_id as number;
      const teamHoles = holesByTee[firstTeeId] || [];

      const {
        rawTeamScore, teamPar, total, thru, teamHandicap, teamNet, gridScores, gridPar,
      } = teamCardScalars({ format: fmt, teamNum, teamPlayers, teamHoles, tsMap: tsMap! });

      const legTotal = (holes: ReadonlyArray<number>): number | null => {
        let scoreSum = 0, parSum = 0, any = false;
        for (const h of holes) {
          const t = gridScores[h - 1];
          if (t == null) continue;
          scoreSum += t;
          parSum += gridPar[h - 1];
          any = true;
        }
        return any ? scoreSum - parSum : null;
      };

      const rosterDisplay = (teamPlayers as any[]).map((rp: any) => {
        const playerRow = Array.isArray(rp.players) ? rp.players[0] : rp.players;
        return nameFor(rp.player_id as number, playerRow?.full_name);
      }).join(" · ");

      // Roster rows, score-less. holesPlayed 0 → excluded from the cross-team
      // Individual Rankings; players.length still gives payout headcount/teamSize.
      const players: PlayerRow[] = (teamPlayers as any[]).map((rp: any) => {
        const playerRow = Array.isArray(rp.players) ? rp.players[0] : rp.players;
        return {
          rpId: rp.id as number,
          playerId: rp.player_id as number,
          displayName: nameFor(rp.player_id as number, playerRow?.full_name),
          grossTotal: 0,
          netValue: 0,
          netTotal: 0,
          netStrokes: 0,
          holesPlayed: 0,
          scores: Array.from({ length: 18 }, () => null),
          par: gridPar.slice(),
          adjScores: Array.from({ length: 18 }, () => null),
          strokeAllocation: Array.from({ length: 18 }, () => 0),
          droppedAfterHole: rp.dropped_after_hole ?? null,
          courseHandicap: rp.course_handicap ?? null,
        };
      });

      return {
        id: teamNum,
        name: `Team ${teamNum}`,
        rosterDisplay,
        total,
        rawTeamScore,
        teamPar,
        thru,
        f9Total: legTotal(F9),
        b9Total: legTotal(B9),
        players,
        blindDraws: [],
        flightId,
        flightName,
        teamGrid: { scores: gridScores, par: gridPar },
        teamHandicap,
        teamNet,
      };
    });
  }

  function buildIndividualTeamRows(
    subset: Record<number, any[]>,
    fmt: Format,
    cfg: FormatConfig,
    flightId: number,
    flightName: string,
  ): TeamRow[] {
    const isStableford = isStablefordFormat(fmt);
    // Par Competition's per-hole engine teamScore is ALREADY the ±1/0/−1 record
    // value (no par reference) — so, like Stableford, its leg totals must NOT
    // subtract par, and its headline total is the summed record (teamParAtScored
    // is 0 by engine contract). Distinct from isStableford because the per-player
    // axis stays net-strokes (handled by the best-N netValue branch below).
    const isParCompetition = fmt === "par_competition";

    // D.1 hotfix follow-up: precompute engine + par lookup per team in a first
    // pass so the second pass can do cross-team lookups when computing each
    // blind-draw fill's contribution (the drawn player's engine output lives on
    // their OWN team). F.1: this pass lives in teamTotals.ts so the History list
    // loader scores every round through the identical path.
    const enginePerTeam = buildEnginePerTeam({
      format: fmt, formatConfig: cfg, teamMap: subset, holesByTee, scoresByRpId,
      blindDrawRows, rps: rpsRows, playerLookup, teamAllowanceOverrides,
    });

    return Object.entries(subset).map(([teamNumStr, teamPlayers]) => {
      const teamNum = parseInt(teamNumStr);
      // Team-effective config: flight config + this team's allowance override (if
      // any). Drives this team's stroke dots + the receiving-team blind-draw fill
      // display. No override → identical to `cfg`.
      const teamAllowanceOverride = teamAllowanceOverrides.get(teamNum) ?? null;
      const teamCfg = (effectiveTeamConfig(cfg, teamAllowanceOverride) ?? cfg) as FormatConfig;
      const firstTeeId = teamPlayers[0]?.tee_id as number;
      const teamHoles = holesByTee[firstTeeId] || [];
      const cache = enginePerTeam[teamNum];
      const result = cache.engine;
      const parByHole = cache.parByHole;
      // Headline total from the shared single definition (see teamTotals.ts).
      // Best-N: delta vs par (blindDrawTotal 0). Stableford: points incl. fills.
      const { rawTeamScore, teamPar, total } = individualTeamTotal(cache);

      // F9 / B9 leg split from engine perHole + blindDrawPerHole. Best-N:
      // legTotal = legScore - legPar accumulated across scored holes (blind-
      // draw contribution is 0 in best-N). Stableford: legPar always 0 →
      // legTotal collapses to absolute leg points = team points on this nine
      // + blind-draw points on this nine.
      function legTotal(holes: ReadonlyArray<number>): number | null {
        let scoreSum = 0;
        let parSum = 0;
        let any = false;
        for (const hole of result.perHole) {
          if (!holes.includes(hole.holeNumber)) continue;
          if (hole.result.teamScore == null) continue;
          scoreSum += hole.result.teamScore;
          // Best-N legs are a net delta (subtract par per contributing ball).
          // Stableford (points) and Par Competition (record) leave the per-hole
          // value as-is — no par subtraction.
          if (!isStableford && !isParCompetition) {
            parSum += (parByHole[hole.holeNumber] ?? 0) *
              hole.result.contributingPlayerIds.length;
          }
          any = true;
        }
        for (const hn of holes) {
          const bd = result.blindDrawPerHole[hn];
          if (bd == null) continue;
          scoreSum += bd;
          any = true;
        }
        return any ? scoreSum - parSum : null;
      }

      const requiredIds = teamPlayers.map((rp: any) => rp.id as number);
      const thru = holesCompleteForTeam(scoresByRpId, requiredIds);

      const rosterDisplay = teamPlayers.map((rp: any) => {
        const playerRow = Array.isArray(rp.players) ? rp.players[0] : rp.players;
        return nameFor(rp.player_id as number, playerRow?.full_name);
      }).join(" · ");

      const players: PlayerRow[] = teamPlayers.map((rp: any) => {
        const rpScores = scoresByRpId[rp.id] || {};
        const playerHoles = holesByTee[rp.tee_id] || teamHoles;
        const par: number[] = Array.from({ length: 18 }, (_, i) =>
          playerHoles.find(h => h.holeNumber === i + 1)?.par ?? 0
        );
        const scores: (number | null)[] = Array.from({ length: 18 }, (_, i) =>
          rpScores[i + 1] ?? null
        );
        // Wave 1A: GHIN adjusted scores at 100% handicap (raw CH). Stroke index
        // is null for any hole missing tee data → the helper passes that hole's
        // actual score through (no fabricated cap).
        const strokeIndexes: (number | null)[] = Array.from({ length: 18 }, (_, i) =>
          playerHoles.find(h => h.holeNumber === i + 1)?.strokeIndex ?? null
        );
        const adjScores = computeAdjustedHoleScores(scores, par, strokeIndexes, rp.course_handicap);

        // 2026-06-09: per-hole stroke dots from the allowance-adjusted playing CH
        // (the engine's scoring input) + each hole's stroke index. Holes missing
        // tee data → 0 dots. Uses the team-effective config so an overridden
        // team's dots match its overridden net.
        const playingCH = getPlayingCourseHandicap(rp.course_handicap, teamCfg);
        const strokeAllocation: number[] = strokeIndexes.map(si =>
          si == null ? 0 : getHandicapStrokes(playingCH, si),
        );

        const enginePlayer = result.perPlayer.find(p => p.playerId === String(rp.id));
        const grossTotal = enginePlayer?.grossTotal ?? 0;
        const netTotalStrokes = enginePlayer?.netTotal ?? 0;
        const holesPlayed = enginePlayer?.holesPlayed ?? 0;

        let netValue: number;
        if (isStableford) {
          let pts = 0;
          for (const hole of result.perHole) {
            const pp = hole.result.perPlayer.find(p => p.playerId === String(rp.id));
            if (pp?.points != null) pts += pp.points;
          }
          netValue = pts;
        } else {
          let parOfPlayed = 0;
          for (let i = 0; i < 18; i++) {
            if (scores[i] != null) parOfPlayed += par[i];
          }
          netValue = netTotalStrokes - parOfPlayed;
        }

        const playerRow = Array.isArray(rp.players) ? rp.players[0] : rp.players;
        const displayName = nameFor(rp.player_id as number, playerRow?.full_name);

        const netTotal = isStableford ? netValue : netTotalStrokes;

        return {
          rpId: rp.id as number,
          playerId: rp.player_id as number,
          displayName,
          grossTotal,
          netValue,
          netTotal,
          // Flights S3: net STROKES is the engine's format-agnostic netTotal,
          // regardless of the display `netTotal` above.
          netStrokes: netTotalStrokes,
          holesPlayed,
          scores,
          par,
          adjScores,
          strokeAllocation,
          droppedAfterHole: rp.dropped_after_hole ?? null,
          courseHandicap: rp.course_handicap ?? null,
        };
      });

      // D.1: fills for this team (matched by short_team_number). Drawn player's
      // 18-score array comes from the same scoresByRpId map already built —
      // looked up via player_id → round_players.id.
      const blindDraws: BlindDrawFill[] = (blindDrawRows ?? [])
        .filter((bd: any) => bd.short_team_number === teamNum)
        .map((bd: any) => {
          const drawnPlayerId = bd.drawn_player_id as number;
          const lookup = playerLookup[drawnPlayerId];
          const drawnPlayerRow = Array.isArray(bd.players) ? bd.players[0] : bd.players;
          const drawnPlayerName = drawnPlayerRow?.full_name
            ? nameFor(drawnPlayerId, drawnPlayerRow.full_name)
            : (lookup?.displayName ?? "?");
          const drawnScoresMap = lookup ? (scoresByRpId[lookup.rpId] || {}) : {};
          const drawnPlayerScores: (number | null)[] = Array.from(
            { length: 18 },
            (_, i) => drawnScoresMap[i + 1] ?? null,
          );
          const holeRangeStart = bd.hole_range_start as number;
          const holeRangeEnd = bd.hole_range_end as number;

          const drawnPlayerPar: number[] = (() => {
            const drawnHoles = lookup ? (holesByTee[lookup.teeId] || []) : [];
            return Array.from({ length: 18 }, (_, i) =>
              drawnHoles.find(h => h.holeNumber === i + 1)?.par ?? 4
            );
          })();

          // D.1 hotfix follow-up: aggregate the drawn player's contribution
          // to the short team over the fill range. SAME-FLIGHT draws read the
          // drawn player's OWN-team engine output (their team is in THIS flight's
          // enginePerTeam, scored under this flight's format/allowance).
          // Per-team allowance override: when the RECEIVING team (teamNum) has an
          // override, the fill must score under the receiving team's effective
          // allowance (NOT the drawn player's own team's) — so we fall through to
          // the self-contained recompute below using teamCfg. With no override the
          // same-flight engine read is unchanged (golden-safe).
          let drawnPlayerNetValue = 0;
          const drawnCache = (lookup && teamAllowanceOverride == null)
            ? enginePerTeam[lookup.teamNumber]
            : undefined;
          if (lookup && drawnCache) {
            const drawnRpIdStr = String(lookup.rpId);
            let scoreSum = 0;
            let parSum = 0;
            for (let h = holeRangeStart; h <= holeRangeEnd; h++) {
              const holeEngine = drawnCache.engine.perHole.find(p => p.holeNumber === h);
              if (!holeEngine) continue;
              const pp = holeEngine.result.perPlayer.find(p => p.playerId === drawnRpIdStr);
              if (!pp) continue;
              if (isStableford) {
                if (pp.points != null) scoreSum += pp.points;
              } else if (isParCompetition) {
                // Drawn player's RECORD over the range: net vs hole par → ±1/0/−1.
                if (pp.netScore != null) {
                  const par = drawnCache.parByHole[h] ?? 0;
                  scoreSum += pp.netScore < par ? 1 : pp.netScore === par ? 0 : -1;
                }
              } else if (pp.netScore != null) {
                scoreSum += pp.netScore;
                parSum += drawnCache.parByHole[h] ?? 0;
              }
            }
            drawnPlayerNetValue = (isStableford || isParCompetition) ? scoreSum : scoreSum - parSum;
          } else if (lookup) {
            // Flights S4 — CROSS-FLIGHT fill: the drawn player's team is in
            // ANOTHER flight, so it is not in THIS (receiving) flight's
            // enginePerTeam. Recompute the fill value self-contained under the
            // RECEIVING flight's format + allowance, using the drawn player's own
            // tee — the SAME inputs buildEnginePerTeam fed the engine for the
            // team-total scoring (locked decision: fill scored under the
            // receiving flight). The same-flight branch above is untouched, so no
            // existing (single-flight) golden moves.
            const drawnRp = rpsRows.find(r => r.id === lookup.rpId);
            const drawnHoles = holesByTee[lookup.teeId] || [];
            const useGross = getScoringBasis(teamCfg) === "gross";
            // Receiving team's EFFECTIVE allowance (its override if set, else the
            // flight default) — NOT the flight's, NOT the fill player's own team's.
            const receivingPlayingCH = useGross
              ? 0
              : getPlayingCourseHandicap(drawnRp?.course_handicap ?? null, teamCfg);
            const table = fmt === "gobs_stableford"
              ? mergePointTable(GOBS_STABLEFORD_POINTS, (teamCfg as any).point_values)
              : STABLEFORD_STANDARD_POINTS;
            let scoreSum = 0;
            let parSum = 0;
            for (let h = holeRangeStart; h <= holeRangeEnd; h++) {
              const gross = drawnPlayerScores[h - 1];
              if (gross == null) continue;
              const hole = drawnHoles.find(dh => dh.holeNumber === h);
              const si = hole?.strokeIndex ?? null;
              const par = hole?.par ?? 0;
              const net = gross - (si == null ? 0 : getHandicapStrokes(receivingPlayingCH, si));
              if (isStableford) {
                scoreSum += getStablefordPoints(net, par, table);
              } else if (isParCompetition) {
                // Record over the range under the receiving flight's allowance.
                scoreSum += net < par ? 1 : net === par ? 0 : -1;
              } else {
                scoreSum += net;
                parSum += par;
              }
            }
            drawnPlayerNetValue = (isStableford || isParCompetition) ? scoreSum : scoreSum - parSum;
          }

          return {
            drawnPlayerId,
            drawnPlayerName,
            fromTeamNumber: lookup?.teamNumber ?? 0,
            holeRangeStart,
            holeRangeEnd,
            drawnPlayerScores,
            drawnPlayerPar,
            drawnPlayerNetValue,
          };
        });

      return {
        id: teamNum,
        name: `Team ${teamNum}`,
        rosterDisplay,
        total,
        rawTeamScore,
        teamPar,
        thru,
        f9Total: legTotal(F9),
        b9Total: legTotal(B9),
        players,
        blindDraws,
        flightId,
        flightName,
        effectiveAllowance: getHandicapAllowance(teamCfg),
        allowanceOverridden: teamAllowanceOverride != null,
      };
    });
  }

  // ── Orchestrate per flight, in sort_order ───────────────────────────────────
  const flightSections: FlightSection[] = [];
  for (const flight of flights) {
    const fFmt = (flight.format ?? null) as Format | null;
    const fCfg = (flight.format_config ?? null) as FormatConfig | null;
    if (!fFmt || !fCfg) continue; // unchosen flight (with or without teams) → no section

    const subset: Record<number, any[]> = {};
    for (const [tnStr, players] of Object.entries(teamMap)) {
      const tn = parseInt(tnStr);
      if (teamFlightMap.get(tn)?.id === flight.id) subset[tn] = players;
    }
    if (Object.keys(subset).length === 0) continue; // empty flight → no section

    const rows = isTeamCardFormat(fFmt)
      ? buildTeamCardTeamRows(subset, fFmt, flight.id, flight.name)
      : buildIndividualTeamRows(subset, fFmt, fCfg, flight.id, flight.name);

    flightSections.push({
      flightId: flight.id,
      flightName: flight.name,
      format: fFmt,
      formatConfig: fCfg,
      formatLocked: flight.format_locked_at != null,
      teams: rankAndFormatTeams(rows, fFmt),
    });
  }

  const teams = flightSections.flatMap(s => s.teams);
  const maxThru = teams.reduce((m, t) => Math.max(m, t.thru), 0);

  // ── Round-wide Individual Rankings (canonical order) ────────────────────────
  // Only non-team-card flights contribute (team-card roster rows have no
  // individual scores). Mode: one format → today's per-format behavior; 2+
  // DIFFERING individual formats → rank everyone by net strokes.
  const indivSections = flightSections.filter(s => !isTeamCardFormat(s.format));
  const distinctIndivFormats = new Set(indivSections.map(s => s.format));
  const individualRankingsMode: IndividualRankingsMode =
    distinctIndivFormats.size >= 2
      ? "net_strokes"
      : distinctIndivFormats.size === 1 && isStablefordFormat([...distinctIndivFormats][0])
        ? "stableford"
        : "best_n";

  // Flatten in section order → ranked-team order → roster order. For single-
  // flight rounds this matches the pre-flights view's `teams.flatMap(...)`
  // exactly, so the order is byte-identical.
  const indivRaw: IndividualRankingRow[] = [];
  for (const section of indivSections) {
    const sectionStableford = isStablefordFormat(section.format);
    for (const team of section.teams) {
      for (const p of team.players) {
        if (p.holesPlayed > 0 && p.droppedAfterHole == null) {
          indivRaw.push({
            rpId: p.rpId,
            playerId: p.playerId,
            displayName: p.displayName,
            teamName: team.name,
            flightId: section.flightId,
            grossTotal: p.grossTotal,
            netStrokes: p.netStrokes,
            points: sectionStableford ? p.netValue : 0,
            rank: 0, // assigned below
          });
        }
      }
    }
  }

  const sortValue = (r: IndividualRankingRow): number =>
    individualRankingsMode === "stableford" ? r.points : r.netStrokes;
  const decorated = indivRaw.map((row, idx) => ({ row, idx }));
  decorated.sort((a, b) => {
    const diff = individualRankingsMode === "stableford"
      ? b.row.points - a.row.points // points: higher wins
      : a.row.netStrokes - b.row.netStrokes; // strokes: lower wins
    if (diff !== 0) return diff;
    return a.idx - b.idx;
  });
  const individualRankings: IndividualRankingRow[] = [];
  for (let i = 0; i < decorated.length; i++) {
    const row = decorated[i].row;
    const prev = i > 0 ? decorated[i - 1].row : null;
    const isTieWithPrev = prev !== null && sortValue(prev) === sortValue(row);
    const rank = isTieWithPrev ? individualRankings[i - 1].rank : i + 1;
    individualRankings.push({ ...row, rank });
  }

  return {
    status: "ok",
    data: {
      playedOn: round.played_on,
      isComplete: round.is_complete,
      roundId,
      format,
      formatConfig,
      formatLocked: formatLockedAt != null,
      teams,
      flightSections,
      individualRankings,
      individualRankingsMode,
      maxThru,
    },
  };
}

// ── S4 perf: teamsOnly projection for the History LIST ──────────────────────
// A SEPARATE, lightweight path. It reuses the EXACT SSOT total + rank helpers
// loadRoundResults uses (buildEnginePerTeam / individualTeamTotal /
// teamCardScalars / rankAndFormatTeams), so every team's rank / total /
// totalLabel / placeLabel is identical to the full path BY CONSTRUCTION — proven
// by tests/lib/round/teamsOnly.test.ts. It SKIPS all per-player detail the
// mini-leaderboard never renders (adjusted scores, stroke dots, per-player nets,
// Individual Rankings, blind-draw value recompute), and it accepts the round-
// INVARIANT roster + holes so the list fetches those ONCE, not once per round.
// The full loadRoundResults above is untouched (goldens + loadRoundsList parity
// stay byte-identical).

export type TeamsOnlyTeamLine = {
  teamNumber: number; // team_number
  name: string; // "Team N"
  rosterDisplay: string; // disambiguated short names, " · "-joined
  playerIds: number[]; // players.id on this team — drives the player filter
  rank: number; // PER FLIGHT (same as loadRoundResults)
  total: number | null; // null = team-card team with a missing handicap (unranked)
  totalLabel: string; // "−4" / "E" / "12 pts" — identical to the detail headline
  placeLabel: string; // "6th of 8" / "T2 of 8"
};

export type TeamsOnlyFlightSection = {
  flightId: number;
  flightName: string;
  format: Format;
  teams: TeamsOnlyTeamLine[]; // ranked within the flight, ascending rank
};

export type LoadedRoundTeamsOnly = {
  playedOn: string;
  format: Format; // PRIMARY flight format
  hasBlindDraws: boolean;
  teams: TeamsOnlyTeamLine[]; // flat, section-ordered
  sections: TeamsOnlyFlightSection[];
};

export type LoadRoundTeamsOnlyOutcome =
  | { status: "ok"; data: LoadedRoundTeamsOnly }
  | { status: "missing_round" }
  | { status: "missing_format" };

// Round-INVARIANT reads the History list hoists and injects once. Omitted (e.g.
// the parity test, which calls by roundId) → each is fetched here.
export interface TeamsOnlyInjected {
  activeRoster?: PlayerLike[];
  holesByTee?: Record<number, HoleInfo[]>;
}

export async function loadRoundTeamsOnly(
  roundId: number,
  injected?: TeamsOnlyInjected,
): Promise<LoadRoundTeamsOnlyOutcome> {
  const { data: round } = await supabase
    .from("rounds")
    .select("id, played_on, is_complete")
    .eq("id", roundId)
    .single();
  if (!round) return { status: "missing_round" };

  const flights = await getFlightsForRound(roundId); // sort_order ascending
  const primary = flights[0] ?? null;
  const format = (primary?.format ?? null) as Format | null;
  const formatConfig = (primary?.format_config ?? null) as FormatConfig | null;
  if (!format || !formatConfig) return { status: "missing_format" };

  const { data: rps } = await supabase
    .from("round_players")
    .select(`
      id, player_id, team_number, tee_id, course_handicap, dropped_after_hole,
      players ( display_name, full_name )
    `)
    .eq("round_id", roundId)
    .gt("team_number", 0)
    .order("team_number");
  const rpsRows = (rps ?? []) as any[];
  if (rpsRows.length === 0) {
    return {
      status: "ok",
      data: { playedOn: round.played_on, format, hasBlindDraws: false, teams: [], sections: [] },
    };
  }

  // Round-invariant roster (for disambiguated display names): injected by the
  // list, else fetched here. Same shape/filter as the full path's roster read.
  let activeRoster = injected?.activeRoster;
  if (!activeRoster) {
    const { data: activePlayerRows } = await supabase
      .from("players")
      .select("id, full_name, is_active")
      .eq("is_active", true);
    activeRoster = (activePlayerRows ?? []) as PlayerLike[];
  }
  const roster = activeRoster;
  const nameFor = (playerId: number, fullName: string | null | undefined): string => {
    const fn = fullName ?? "";
    if (!fn) return "?";
    return getDisplayName({ id: playerId, full_name: fn }, roster);
  };

  // blind_draws — fetched because they FEED team totals (buildEnginePerTeam) and
  // drive hasBlindDraws. The expensive per-fill drawnPlayerNetValue recompute the
  // full path does is NOT needed here (the list shows no per-player detail).
  const { data: blindDrawRows } = await supabase
    .from("blind_draws")
    .select("short_team_number, drawn_player_id, hole_range_start, hole_range_end")
    .eq("round_id", roundId)
    .order("id");

  const playerLookup: Record<number, {
    rpId: number; teamNumber: number; teeId: number; displayName: string;
  }> = {};
  rpsRows.forEach((rp) => {
    const playerRow = Array.isArray(rp.players) ? rp.players[0] : rp.players;
    playerLookup[rp.player_id as number] = {
      rpId: rp.id as number,
      teamNumber: rp.team_number as number,
      teeId: rp.tee_id as number,
      displayName: nameFor(rp.player_id as number, playerRow?.full_name),
    };
  });

  const rpIds = rpsRows.map((r) => r.id as number);
  const { data: allScores } = await supabase
    .from("scores")
    .select("round_player_id, hole_number, strokes")
    .in("round_player_id", rpIds);
  const scoresByRpId: Record<number, Record<number, number>> = {};
  allScores?.forEach((s: any) => {
    if (!scoresByRpId[s.round_player_id]) scoresByRpId[s.round_player_id] = {};
    scoresByRpId[s.round_player_id][s.hole_number] = s.strokes;
  });

  // Holes: injected (every tee, once for the list) or fetched per this round's tees.
  let holesByTee = injected?.holesByTee;
  if (!holesByTee) {
    holesByTee = {};
    const teeIds = [...new Set(rpsRows.map((r) => r.tee_id).filter(Boolean))] as number[];
    for (const teeId of teeIds) {
      const { data: h } = await supabase
        .from("holes")
        .select("hole_number, par, stroke_index")
        .eq("tee_id", teeId)
        .order("hole_number");
      holesByTee[teeId] = (h || []).map((row: any) => ({
        holeNumber: row.hole_number, par: row.par, strokeIndex: row.stroke_index,
      }));
    }
  }
  const holes = holesByTee;

  const teamMap: Record<number, any[]> = {};
  rpsRows.forEach((rp) => {
    const tn = rp.team_number as number;
    (teamMap[tn] ??= []).push(rp);
  });

  const teamFlightMap = await getTeamFlightMap(roundId);
  const teamAllowanceOverrides = await getTeamAllowanceOverrides(roundId);

  const anyTeamCard = flights.some((f) => f.format && isTeamCardFormat(f.format as Format));
  const tsMap = anyTeamCard ? buildTeamScoreMap(await loadTeamScores(roundId)) : null;

  const rosterDisplayFor = (teamPlayers: any[]): string =>
    teamPlayers.map((rp) => {
      const playerRow = Array.isArray(rp.players) ? rp.players[0] : rp.players;
      return nameFor(rp.player_id as number, playerRow?.full_name);
    }).join(" · ");

  // Lite row: only `.total` (from the SSOT helper) + the list fields. Ranking
  // reads nothing else (rankTeams sorts by `.total`), so this ranks identically.
  type LiteRow = {
    id: number; name: string; rosterDisplay: string; playerIds: number[]; total: number | null;
  };

  const sections: TeamsOnlyFlightSection[] = [];
  for (const flight of flights) {
    const fFmt = (flight.format ?? null) as Format | null;
    const fCfg = (flight.format_config ?? null) as FormatConfig | null;
    if (!fFmt || !fCfg) continue;

    const subset: Record<number, any[]> = {};
    for (const [tnStr, players] of Object.entries(teamMap)) {
      const tn = parseInt(tnStr);
      if (teamFlightMap.get(tn)?.id === flight.id) subset[tn] = players;
    }
    if (Object.keys(subset).length === 0) continue;

    let rows: LiteRow[];
    if (isTeamCardFormat(fFmt)) {
      rows = Object.entries(subset).map(([tnStr, teamPlayers]) => {
        const teamNum = parseInt(tnStr);
        const firstTeeId = (teamPlayers as any[])[0]?.tee_id as number;
        const teamHoles = holes[firstTeeId] || [];
        const { total } = teamCardScalars({ format: fFmt, teamNum, teamPlayers, teamHoles, tsMap: tsMap! });
        return {
          id: teamNum, name: `Team ${teamNum}`, rosterDisplay: rosterDisplayFor(teamPlayers),
          playerIds: (teamPlayers as any[]).map((rp) => rp.player_id as number), total,
        };
      });
    } else {
      const enginePerTeam = buildEnginePerTeam({
        format: fFmt, formatConfig: fCfg, teamMap: subset, holesByTee: holes,
        scoresByRpId, blindDrawRows: blindDrawRows ?? null, rps: rpsRows,
        playerLookup, teamAllowanceOverrides,
      });
      rows = Object.entries(subset).map(([tnStr, teamPlayers]) => {
        const teamNum = parseInt(tnStr);
        const { total } = individualTeamTotal(enginePerTeam[teamNum]);
        return {
          id: teamNum, name: `Team ${teamNum}`, rosterDisplay: rosterDisplayFor(teamPlayers),
          playerIds: (teamPlayers as any[]).map((rp) => rp.player_id as number), total,
        };
      });
    }

    const ranked = rankAndFormatTeams(rows, fFmt);
    sections.push({
      flightId: flight.id,
      flightName: flight.name,
      format: fFmt,
      teams: ranked.map((t) => ({
        teamNumber: t.id, name: t.name, rosterDisplay: t.rosterDisplay, playerIds: t.playerIds,
        rank: t.rank, total: t.total, totalLabel: t.totalLabel, placeLabel: t.placeLabel,
      })),
    });
  }

  const teams = sections.flatMap((s) => s.teams);
  return {
    status: "ok",
    data: {
      playedOn: round.played_on,
      format,
      hasBlindDraws: (blindDrawRows ?? []).length > 0,
      teams,
      sections,
    },
  };
}
