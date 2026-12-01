// THE single tee-commit path (team-card-tee-setup, 2026-12).
//
// Setting a player's tee for a round means writing BOTH `round_players.tee_id`
// and the `course_handicap` derived from it. That pair used to be computed
// inline in the individual scorecard only, so the team card (Texas Scramble /
// Alternate Shot) — which had no setup step — left tee + CH NULL and the round
// was silently scored on gross (round 322).
//
// Every surface that commits a tee goes through `commitPlayerTee`:
//   - individual scorecard START ROUND / tee tap (`updatePlayerTee`)
//   - I14 mid-round change-tee (`confirmChangeTee` → `updatePlayerTee`)
//   - the team-card setup gate (`TeamTeeSetupGate`)
// so there is exactly one place the tee-commit CH is computed (CLAUDE.md
// engineering rule #6 — single source of truth).

import { supabase } from "@/lib/supabase";
import { computeCourseHandicap } from "@/lib/scoring";

export type TeeRating = {
  id: number;
  slope_rating: number;
  course_rating: number;
  par: number;
};

export type TeeCommit = {
  // Computed synchronously, so a caller can update its local state immediately
  // (optimistic, as the scorecard always has) without waiting for the write.
  courseHandicap: number | null;
  // Resolves to the write's error message, or null on success.
  saved: Promise<string | null>;
};

// Commit `tee` for one round_players row. `handicapIndex` is the HI in effect
// for this round (the round_players snapshot, or a just-applied temp HI); null →
// course_handicap is written as null (computeCourseHandicap's contract), which
// the team card treats as "Missing handicap", never as 0.
export function commitPlayerTee(args: {
  rpId: number;
  tee: TeeRating;
  handicapIndex: number | null;
}): TeeCommit {
  const { rpId, tee, handicapIndex } = args;
  const courseHandicap = computeCourseHandicap(
    handicapIndex, tee.slope_rating, tee.course_rating, tee.par,
  );
  const saved = (async () => {
    const { error } = await supabase
      .from("round_players")
      .update({ tee_id: tee.id, course_handicap: courseHandicap })
      .eq("id", rpId);
    return error ? error.message : null;
  })();
  return { courseHandicap, saved };
}

// Temp HI for a player with no Handicap Index on file — the same writes the
// individual scorecard's "Apply" makes: this round's snapshot, plus the player
// record (best-effort) so it carries to future rounds. Course handicap is NOT
// computed here; the caller commits the tee through `commitPlayerTee`, keeping
// the tee-commit CH calculation in one place.
export async function saveTempHandicapIndex(args: {
  rpId: number;
  playerId: number;
  handicapIndex: number;
}): Promise<string | null> {
  const { rpId, playerId, handicapIndex } = args;
  const { error } = await supabase
    .from("round_players")
    .update({ handicap_index_snapshot: handicapIndex })
    .eq("id", rpId);
  if (error) return error.message;
  await supabase.from("players").update({ handicap_index: handicapIndex }).eq("id", playerId);
  return null;
}
