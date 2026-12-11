import { describe, expect, it } from "vitest";
import { cancellationDeadline, isPastCancellationCutoff } from "@/lib/cancellation";

describe("cancellation cutoff", () => {
  const start = Date.parse("2026-12-11T20:00:00+08:00");
  const cutoff = Date.parse("2026-12-11T12:00:00+08:00");

  it("puts the deadline 8 hours before the start", () => {
    expect(cancellationDeadline(start)).toBe(cutoff);
  });

  it("is past from exactly 8 hours before the start", () => {
    expect(isPastCancellationCutoff(start, cutoff - 1)).toBe(false);
    expect(isPastCancellationCutoff(start, cutoff)).toBe(true);
    expect(isPastCancellationCutoff(start, cutoff + 1)).toBe(true);
  });
});
