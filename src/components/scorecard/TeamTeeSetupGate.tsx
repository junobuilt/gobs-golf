"use client";

// Team-card tee setup gate (team-card-tee-setup, 2026-12).
//
// Texas Scramble / Alternate Shot teams score on the TEAM card, which had no
// setup step — so a team that opened it directly never got a tee or a course
// handicap, and the round was silently scored on gross (round 322). This gate
// mirrors the individual scorecard's Tee Selection / START ROUND step:
//
//   - shown when any member has no tee OR no course handicap (and the round
//     isn't complete) — decided by the page, see `needsTeamTeeSetup`;
//   - one card per member: name, Handicap Index, tee buttons pre-selected to
//     `tee_id ?? preferred_tee_id ?? DEFAULT_TEE_ID`;
//   - a member with no HI gets the scorecard's temp-HI "Apply". There is NO
//     "play gross" option — these formats are net-only — so START ROUND stays
//     disabled until every member has an HI (→ a course handicap);
//   - one tap on START ROUND commits every member through the shared
//     `commitPlayerTee` helper (the only tee-commit CH calculation).
//
// Common case: open the card → tap START ROUND → scoring.
//
// Sized for the 60–80 floor (frontend-design skill): text ≥ 14px, tap targets
// ≥ 48px; verified at 360×760 (Z Fold cover screen).

import { useState } from "react";
import { DEFAULT_TEE_ID, TEE_COLORS } from "@/lib/tees";
import {
  commitPlayerTee,
  saveTempHandicapIndex,
  type TeeRating,
} from "@/lib/round/commitPlayerTee";

const T = {
  navy: "#0c3057",
  ink: "#1e293b",
  muted: "#475569", // AA on white for 14px body
  line: "#e2e8f0",
  card: "#ffffff",
  warnBg: "#fef9c3",
  warnLine: "#fcd34d",
  warnInk: "#78350f",
  errBg: "#fef2f2",
  errLine: "#fca5a5",
  errInk: "#a32d2d",
  disabled: "#cbd5e1",
  unselectedRing: "#cbd5e1", // visible edge for the near-white White tee button
};

export type GateTee = TeeRating & { color: string };

export type GateMember = {
  rpId: number;
  playerId: number;
  name: string;
  handicapIndex: number | null; // round_players.handicap_index_snapshot
  teeId: number | null;
  preferredTeeId: number | null;
  courseHandicap: number | null;
};

// The page shows the gate while the round is open and any member is missing a
// tee or a course handicap. CH as well as tee: a member whose tee is set but who
// has no HI would otherwise have no way to reach the temp-HI entry, leaving the
// team stuck with Submit blocked.
export function needsTeamTeeSetup(
  members: ReadonlyArray<Pick<GateMember, "teeId" | "courseHandicap">>,
  isRoundComplete: boolean,
): boolean {
  if (isRoundComplete) return false;
  return members.some((m) => m.teeId == null || m.teeId === 0 || m.courseHandicap == null);
}

export default function TeamTeeSetupGate(props: {
  teamLabel: string;
  members: GateMember[];
  tees: GateTee[];
  onStarted: (committed: GateMember[]) => void;
}) {
  const { teamLabel, members, tees, onStarted } = props;

  const [selected, setSelected] = useState<Record<number, number>>(() =>
    Object.fromEntries(
      members.map((m) => [m.rpId, m.teeId || m.preferredTeeId || DEFAULT_TEE_ID]),
    ),
  );
  const [hiByRp, setHiByRp] = useState<Record<number, number | null>>(() =>
    Object.fromEntries(members.map((m) => [m.rpId, m.handicapIndex])),
  );
  const [tempInput, setTempInput] = useState<Record<number, string>>({});
  const [applying, setApplying] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const missingHi = members.filter((m) => hiByRp[m.rpId] == null);
  const canStart = missingHi.length === 0 && !saving;

  const applyTempHi = async (m: GateMember) => {
    const raw = (tempInput[m.rpId] ?? "").trim();
    const value = parseFloat(raw);
    if (raw === "" || isNaN(value)) return;
    setApplying(m.rpId);
    setError(null);
    try {
      const err = await saveTempHandicapIndex({
        rpId: m.rpId, playerId: m.playerId, handicapIndex: value,
      });
      if (err) {
        setError(`Couldn't save ${m.name}'s Handicap Index. Check your signal and tap Apply again.`);
        return;
      }
      setHiByRp((prev) => ({ ...prev, [m.rpId]: value }));
    } finally {
      setApplying(null);
    }
  };

  const startRound = async () => {
    if (!canStart) return;
    setSaving(true);
    setError(null);
    try {
      const commits = members.map((m) => {
        const tee = tees.find((t) => t.id === selected[m.rpId]);
        if (!tee) return null;
        return { m, tee, commit: commitPlayerTee({ rpId: m.rpId, tee, handicapIndex: hiByRp[m.rpId] }) };
      });
      if (commits.some((c) => c == null)) {
        setError("A selected tee couldn't be found. Reload the page and try again.");
        return;
      }
      const errors = await Promise.all(commits.map((c) => c!.commit.saved));
      if (errors.some((e) => e != null)) {
        setError("Couldn't save the tees. Check your signal and tap START ROUND again.");
        return;
      }
      onStarted(
        commits.map((c) => ({
          ...c!.m,
          teeId: c!.tee.id,
          handicapIndex: hiByRp[c!.m.rpId],
          courseHandicap: c!.commit.courseHandicap,
        })),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="team-tee-setup"
      style={{ padding: "16px", paddingBottom: "100px", maxWidth: "500px", margin: "0 auto", fontFamily: "sans-serif" }}
    >
      <h2 style={{ textAlign: "center", color: T.navy, fontWeight: 900, fontSize: "1.5rem", margin: "4px 0" }}>
        Tee Selection
      </h2>
      <p style={{ textAlign: "center", fontSize: "15px", color: T.muted, margin: "0 0 20px" }}>
        Confirm tees for {teamLabel}
      </p>

      {members.map((m) => {
        const hi = hiByRp[m.rpId];
        const noHi = hi == null;
        const applyDisabled = (tempInput[m.rpId] ?? "").trim() === "" || applying === m.rpId;
        return (
          <div
            key={m.rpId}
            data-testid={`setup-member-${m.rpId}`}
            style={{
              background: T.card, padding: "16px", borderRadius: "16px", marginBottom: "14px",
              border: `1px solid ${noHi ? T.warnLine : T.line}`,
            }}
          >
            <div style={{ fontWeight: 900, fontSize: "18px", color: T.ink }}>{m.name}</div>
            <div style={{ fontSize: "15px", color: T.muted, margin: "2px 0 12px" }}>
              Handicap Index: {hi ?? "Not on file"}
            </div>

            {noHi && (
              <div style={{
                background: T.warnBg, border: `1px solid ${T.warnLine}`, borderRadius: "10px",
                padding: "10px 12px", marginBottom: "12px",
              }}>
                <div style={{ fontSize: "15px", fontWeight: 700, color: T.warnInk, marginBottom: "8px" }}>
                  No handicap on file for {m.name}. Enter one to start.
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    aria-label={`Handicap Index for ${m.name}`}
                    placeholder="Handicap Index"
                    value={tempInput[m.rpId] ?? ""}
                    onChange={(e) => setTempInput((prev) => ({ ...prev, [m.rpId]: e.target.value }))}
                    style={{
                      flex: 1, minWidth: 0, minHeight: "48px", padding: "8px 12px", borderRadius: "8px",
                      border: `1px solid ${T.warnLine}`, fontSize: "16px", fontFamily: "sans-serif",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => void applyTempHi(m)}
                    disabled={applyDisabled}
                    style={{
                      minHeight: "48px", minWidth: "80px", padding: "8px 16px", borderRadius: "8px", border: "none",
                      background: applyDisabled ? T.disabled : T.navy, color: "white",
                      fontSize: "16px", fontWeight: 700, cursor: applyDisabled ? "default" : "pointer",
                    }}
                  >
                    {applying === m.rpId ? "Saving…" : "Apply"}
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: "flex", gap: "8px" }}>
              {tees.map((t) => {
                const isSelected = selected[m.rpId] === t.id;
                const colors = TEE_COLORS[t.color] || { bg: "#ccc", text: "#000" };
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelected((prev) => ({ ...prev, [m.rpId]: t.id }))}
                    style={{
                      flex: 1, minWidth: 0, minHeight: "56px", padding: "6px 4px", borderRadius: "12px",
                      fontSize: "14px", fontWeight: 800, lineHeight: 1.15,
                      // Fixed border width on both states so selecting never shifts
                      // layout. Unselected stays full-colour (no fading — it must read
                      // outdoors); the selected tee gets the navy ring + a ✓.
                      border: `3px solid ${isSelected ? T.navy : T.unselectedRing}`,
                      background: colors.bg, color: colors.text,
                      cursor: "pointer",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {isSelected ? `✓ ${t.color}` : t.color}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      {error && (
        <div
          role="alert"
          style={{
            background: T.errBg, border: `1px solid ${T.errLine}`, color: T.errInk, borderRadius: "10px",
            padding: "12px 14px", fontSize: "15px", fontWeight: 600, textAlign: "center", marginBottom: "12px",
          }}
        >
          {error}
        </div>
      )}

      <button
        type="button"
        data-testid="team-start-round"
        onClick={() => void startRound()}
        disabled={!canStart}
        style={{
          width: "100%", minHeight: "60px", padding: "18px", borderRadius: "16px", border: "none",
          background: canStart ? T.navy : T.disabled, color: "white",
          fontWeight: 900, fontSize: "1.1rem", marginTop: "8px",
          cursor: canStart ? "pointer" : "not-allowed",
        }}
      >
        {saving ? "Starting…" : "START ROUND →"}
      </button>
      {missingHi.length > 0 && (
        <p
          data-testid="start-round-blocked"
          style={{ margin: "10px 0 0", textAlign: "center", fontSize: "15px", color: T.muted }}
        >
          {`Enter a Handicap Index for ${missingHi.map((m) => m.name).join(" and ")} to start. ` +
            "The team handicap can't be worked out without one."}
        </p>
      )}
    </div>
  );
}
