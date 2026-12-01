// E2E (display-layer) — the team-card spine.
//
// Shambles was rebuilt into an individual best-ball NET format (routes to
// `/round/[id]/scorecard`; the `/team-card` surface rejects it) — the first two
// tests guard that. Phase 1C made the spine LIVE for the two NET team-card
// formats (Texas Scramble, Alternate Shot): one team ball per hole, net via a
// team-handicap deduction, finalize via finalize_round_team_card. The remaining
// tests cover routing, the NET headline + Gross·HCP·Net caption, the
// submit→finalize path, and the Alternate Shot exactly-2 guard.

import {
  test,
  expect,
  seed,
  seedShamblesRound,
  seedScrambleRound,
  seedAltShotBadTeam,
  seedScrambleSetupRound,
} from "./support/fixtures";

test("homepage links a Shambles team to /scorecard, not /team-card", async ({ page, db }) => {
  seed(db, seedShamblesRound({ roundId: 600, ballCount: 1 }));
  await page.goto("/");

  await expect(page.locator('a[href="/round/600/scorecard?team=1"]')).toHaveCount(1);
  await expect(page.locator('a[href="/round/600/team-card?team=1"]')).toHaveCount(0);
});

test("the team-card surface rejects a Shambles round", async ({ page, db }) => {
  seed(db, seedShamblesRound({ roundId: 601, ballCount: 1 }));
  await page.goto("/round/601/team-card?team=1");

  // The surface guards on isTeamCardFormat — Shambles falls through to the
  // "this round uses an individual scorecard" fallback.
  await expect(page.getByText("Not a team-card round")).toBeVisible();
  await expect(page.getByText("This round uses an individual scorecard.")).toBeVisible();
});

// ── Phase 1C: NET team-card formats (Texas Scramble, Alternate Shot) ──────────

test("homepage links a Texas Scramble team to /team-card", async ({ page, db }) => {
  seed(db, seedScrambleRound({ roundId: 610 }));
  await page.goto("/");

  await expect(page.locator('a[href="/round/610/team-card?team=1"]')).toHaveCount(1);
  await expect(page.locator('a[href="/round/610/scorecard?team=1"]')).toHaveCount(0);
});

test("Scramble team-card shows the NET headline + Gross·HCP·Net caption", async ({ page, db }) => {
  // All 18 team balls = 4 → gross 72, team HCP 7 (6.5 rounds up), net 65,
  // net delta vs par −7.
  seed(db, seedScrambleRound({ roundId: 611, fullScores: true }));
  await page.goto("/round/611/team-card?team=1");

  // NET delta headline (U+2212 minus).
  await expect(page.getByTestId("summary-delta")).toHaveText("−7");
  await expect(page.getByTestId("summary-gross")).toHaveText("72");
  const caption = page.getByTestId("summary-net-caption");
  await expect(caption).toContainText("Gross 72");
  await expect(caption).toContainText("HCP 7");
  await expect(caption).toContainText("Net 65");
});

test("Scramble: a fully-scored team submits → finalize → round complete", async ({ page, db }) => {
  seed(db, seedScrambleRound({ roundId: 612, fullScores: true }));
  await page.goto("/round/612/team-card?team=1");

  const submit = page.getByRole("button", { name: "Submit Final Scores" });
  await expect(submit).toBeEnabled();
  await submit.click();

  // DangerModal confirm has a 1.5s delay before it becomes tappable. Exact
  // match so this targets the modal's "Submit" and not "Submit Final Scores".
  const confirm = page.getByRole("button", { name: "Submit", exact: true });
  await expect(confirm).toBeEnabled({ timeout: 3000 });
  await confirm.click();

  await expect(page.getByText("Round complete")).toBeVisible();
  await expect
    .poll(() => db.rpcCalls.some((c) => c.name === "finalize_round_team_card"))
    .toBe(true);
});

test("Alternate Shot blocks Submit on a non-2-player team", async ({ page, db }) => {
  seed(db, seedAltShotBadTeam({ roundId: 613 }));
  await page.goto("/round/613/team-card?team=1");

  await expect(page.getByTestId("altshot-team-size-warning")).toBeVisible();
  await expect(page.getByTestId("altshot-team-size-warning")).toContainText("exactly 2 players");
  await expect(page.getByRole("button", { name: "Submit Final Scores" })).toBeDisabled();
});

// ── team-card-tee-setup: the team card's own Tee Selection / START ROUND ─────
// Fixture: 3-player Scramble team with NO tee and NO course handicap (the prod
// round 399 / 322 shape). HIs 9/14/24 on White (slope 113, rating 72, par 72)
// → CHs 9/14/24 → team handicap 6. Hole 1 is a par 5.

test("(a) a team with no tees sees the setup gate, not the scoring card", async ({ page, db }) => {
  seed(db, seedScrambleSetupRound({ roundId: 620 }));
  await page.goto("/round/620/team-card?team=1");

  await expect(page.getByTestId("team-tee-setup")).toBeVisible();
  await expect(page.getByText("Confirm tees for Team 1")).toBeVisible();
  for (const name of ["Adam Apple", "Betty Birch", "Carl Cedar"]) {
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  }
  // Pre-selected to each player's preferred tee (White).
  await expect(page.getByTestId("setup-member-8601").getByRole("button", { name: "White" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("team-start-round")).toBeEnabled();
  // No scoring / submit while setup is pending.
  await expect(page.getByRole("button", { name: "Submit Final Scores" })).toHaveCount(0);
});

test("(b) START ROUND writes tee + CH for every member; header shows the team handicap and real par", async ({ page, db }) => {
  seed(db, seedScrambleSetupRound({ roundId: 621 }));
  await page.goto("/round/621/team-card?team=1");

  await page.getByTestId("team-start-round").click();

  await expect(page.getByTestId("team-handicap-header")).toHaveText("Net — team handicap 6");
  await expect(page.getByText("PAR 5 • 350 YDS")).toBeVisible();

  const rows = () => db.tables.round_players.filter((r) => r.round_id === 621);
  await expect.poll(() => rows().map((r) => [r.tee_id, r.course_handicap])).toEqual([
    [1, 9], [1, 14], [1, 24],
  ]);

  // Reload: setup is complete, so the card opens straight to scoring.
  await page.reload();
  await expect(page.getByTestId("team-tee-setup")).toHaveCount(0);
  await expect(page.getByTestId("team-handicap-header")).toHaveText("Net — team handicap 6");
});

test("(b2) a changed tee is honored: Adam on Blue → his CH and the team handicap recompute", async ({ page, db }) => {
  // Blue: slope 130 / rating 74 / par 72 → Adam round(9*130/113 + 2) = round(12.35) = 12.
  // Team CHs 12/14/24 → 0.2*12 + 0.15*14 + 0.1*24 = 6.9 → 7.
  seed(db, seedScrambleSetupRound({ roundId: 622 }));
  await page.goto("/round/622/team-card?team=1");

  await page.getByTestId("setup-member-8601").getByRole("button", { name: "Blue" }).click();
  await page.getByTestId("team-start-round").click();

  await expect(page.getByTestId("team-handicap-header")).toHaveText("Net — team handicap 7");
  await expect.poll(() => {
    const adam = db.tables.round_players.find((r) => r.id === 8601);
    return [adam?.tee_id, adam?.course_handicap];
  }).toEqual([2, 12]);
});

test("(c) a member with no HI blocks START ROUND until a temp HI is applied", async ({ page, db }) => {
  seed(db, seedScrambleSetupRound({ roundId: 623, missingHiForCarl: true }));
  await page.goto("/round/623/team-card?team=1");

  const start = page.getByTestId("team-start-round");
  await expect(start).toBeDisabled();
  await expect(page.getByTestId("start-round-blocked")).toHaveText(
    "Enter a Handicap Index for Carl Cedar to start. The team handicap can't be worked out without one.",
  );
  // Net-only formats: no "play gross" escape hatch.
  await expect(page.getByText("or play gross")).toHaveCount(0);

  await page.getByLabel("Handicap Index for Carl Cedar").fill("30");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(start).toBeEnabled();
  await start.click();

  // CHs 9/14/30 → 0.2*9 + 0.15*14 + 0.1*30 = 6.9 → 7.
  await expect(page.getByTestId("team-handicap-header")).toHaveText("Net — team handicap 7");
  await expect.poll(() => {
    const carl = db.tables.round_players.find((r) => r.id === 8603);
    return [carl?.handicap_index_snapshot, carl?.tee_id, carl?.course_handicap];
  }).toEqual([30, 1, 30]);
  expect(db.tables.players.find((p) => p.id === 3)?.handicap_index).toBe(30);
});

test("(d) Submit can't be reached while any member has no course handicap", async ({ page, db }) => {
  // Live round: the gate stands in front of the card, so there is no Submit.
  seed(db, seedScrambleSetupRound({ roundId: 624, missingHiForCarl: true }));
  await page.goto("/round/624/team-card?team=1");
  await expect(page.getByTestId("team-tee-setup")).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit Final Scores" })).toHaveCount(0);
  expect(db.rpcCalls.some((c) => c.name === "finalize_round_team_card")).toBe(false);
});

test("(d2) a finished round with missing CHs shows 'Missing handicap' — no gate, no net number", async ({ page, db }) => {
  // The round 322 shape: complete, nobody has a tee or CH. Finished rounds are
  // frozen, so no setup gate; the header must not show a number.
  seed(db, seedScrambleSetupRound({ roundId: 625, isComplete: true }));
  await page.goto("/round/625/team-card?team=1");
  await expect(page.getByTestId("team-tee-setup")).toHaveCount(0);
  await expect(page.getByTestId("team-handicap-header")).toHaveText("Net — team handicap Missing handicap");
  await expect(page.getByRole("button", { name: "Submit Final Scores" })).toHaveCount(0);
});

test("setup gate fits a 360×760 phone (Z Fold cover): no sideways scroll, big tap targets", async ({ page, db }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  seed(db, seedScrambleSetupRound({ roundId: 626, missingHiForCarl: true }));
  await page.goto("/round/626/team-card?team=1");
  await expect(page.getByTestId("team-tee-setup")).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const teeBtn = await page.getByTestId("setup-member-8601").getByRole("button", { name: "White" }).boundingBox();
  expect(teeBtn!.height).toBeGreaterThanOrEqual(44);
  expect(teeBtn!.width).toBeGreaterThanOrEqual(44);

  // Selecting a tee must not shift the layout (fixed-width border on both states).
  const before = await page.getByTestId("team-start-round").boundingBox();
  await page.getByTestId("setup-member-8601").getByRole("button", { name: "Blue" }).click();
  const after = await page.getByTestId("team-start-round").boundingBox();
  expect(after!.y).toBe(before!.y);

  await page.screenshot({ path: "test-results/team-tee-setup-360.png", fullPage: true });
});
