import { afterEach, expect, test } from "bun:test";
import { freezeClock, now, nowDate } from "./clock";

afterEach(() => freezeClock(null));

test("now follows the real clock by default", () => {
	const before = Date.now();
	const value = now();
	expect(value).toBeGreaterThanOrEqual(before);
	expect(value).toBeLessThanOrEqual(Date.now());
});

test("a frozen clock stays put until it is unfrozen", () => {
	freezeClock(Date.UTC(2026, 11, 19, 10));
	expect(now()).toBe(Date.UTC(2026, 11, 19, 10));
	expect(nowDate().toISOString()).toBe("2026-12-19T10:00:00.000Z");
	freezeClock(null);
	expect(Math.abs(now() - Date.now())).toBeLessThan(1000);
});
