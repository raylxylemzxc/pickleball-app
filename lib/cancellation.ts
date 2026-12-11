// The cancel_booking SQL function enforces the same number of hours: change them together.
export const CANCELLATION_CUTOFF_HOURS = 8;

/** The last moment a player can cancel is just before this instant. */
export function cancellationDeadline(startMs: number) {
  return startMs - CANCELLATION_CUTOFF_HOURS * 3_600_000;
}

/** Exactly at the cutoff counts as past it, as in cancel_booking. */
export function isPastCancellationCutoff(startMs: number, now: number) {
  return now >= cancellationDeadline(startMs);
}
