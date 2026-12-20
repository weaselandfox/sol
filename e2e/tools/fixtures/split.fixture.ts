// For e2e/tools/run.test.ts: no app, one test that fails unless SPLIT_FIXTURE_PASS=1 (the one the
// tests quarantine), and named tests that print themselves so a seed's order can be compared.
// Never part of a normal run (not named *.test.ts).

import { describe, expect, test } from "bun:test";

describe("split", () => {
	test("flaky (fails)", () => {
		expect(process.env.SPLIT_FIXTURE_PASS).toBe("1");
	});
	for (const name of ["a", "b", "c", "d", "e", "f"]) {
		test(`order ${name}`, () => {
			console.log(`ran ${name}`);
			expect(name).toBeTruthy();
		});
	}
});
