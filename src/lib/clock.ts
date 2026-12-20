// Fork: where Sol's code reads the current time instead of `Date.now()` or `new Date()`
// (docs/fork/specs/00-e2e-test-suite.md), so the e2e build can freeze it (src/testing/,
// which also points luxon's `DateTime.now()` here) and time-dependent code can be tested.

let frozenAt: number | null = null;

/** Milliseconds since the epoch, like `Date.now()`. */
export function now(): number {
	return frozenAt ?? Date.now();
}

/** The current time as a `Date`, like `new Date()`. */
export function nowDate(): Date {
	return new Date(now());
}

/** Freezes the clock at `ms` since the epoch; `null` goes back to the real clock. */
export function freezeClock(ms: number | null): void {
	frozenAt = ms;
}
