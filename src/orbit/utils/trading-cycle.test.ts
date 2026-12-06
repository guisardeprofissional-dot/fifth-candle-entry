import { describe, expect, it } from "vitest";
import {
  createCycleAnchor,
  getCycleSnapshot,
  getTimeframeMinutes,
} from "./trading-cycle";

describe("trading cycle clock calculations", () => {
  it("maps the supported named intervals", () => {
    expect(getTimeframeMinutes("M1")).toBe(1);
    expect(getTimeframeMinutes("M5")).toBe(5);
    expect(getTimeframeMinutes("M15")).toBe(15);
  });

  it("anchors the first boundary after a start exactly on a boundary", () => {
    const anchor = createCycleAnchor("M1", 0);
    expect(anchor.intervalMs).toBe(60_000);
    expect(anchor.firstBoundaryMs).toBe(60_000);
  });

  it("rounds a non-boundary start up to the next boundary", () => {
    const anchor = createCycleAnchor("M5", 61_000);
    expect(anchor.intervalMs).toBe(300_000);
    expect(anchor.firstBoundaryMs).toBe(300_000);
  });

  it("reports the first target entry and its expiry", () => {
    const anchor = createCycleAnchor("M1", 0);
    const snapshot = getCycleSnapshot(anchor, 0);

    expect(snapshot.targetEntrySyncedMs).toBe(240_000);
    expect(snapshot.expirationSyncedMs).toBe(300_000);
    expect(snapshot.cycleCandleIndex).toBe(1);
    expect(snapshot.secondsUntilEntry).toBe(240);
  });

  it("advances the five-candle block without repeating the prior entry", () => {
    const anchor = createCycleAnchor("M1", 0);
    const snapshot = getCycleSnapshot(anchor, 300_000);

    expect(snapshot.cycleCandleIndex).toBe(1);
    expect(snapshot.targetEntrySyncedMs).toBe(540_000);
    expect(snapshot.expirationSyncedMs).toBe(600_000);
  });

  it("never reports negative countdown values", () => {
    const anchor = createCycleAnchor("M1", 0);
    const snapshot = getCycleSnapshot(anchor, 900_000);

    expect(snapshot.secondsUntilEntry).toBeGreaterThanOrEqual(0);
    expect(snapshot.candleSecondsRemaining).toBeGreaterThanOrEqual(0);
  });
});
