// Acceptance (spec 1, docs/fork/specs/01-calculator-separators.md): the calculator reads
// thousands separators and decimal commas, and answers in the style it was asked in.
// Fails until spec 1 is built: bunfig.toml keeps it out of normal runs until then (see
// docs/fork/e2e-step3.md, "Acceptance tests").

import { describe, expect, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol();

/** The temporary result's texts for `query`, once the app has settled. */
async function result(query: string) {
	await sol().type(query);
	await sol().settled();
	return (await sol().textsOf("search-temporary-result")) ?? [];
}

describe("spec 1: calculator separators", () => {
	const rows: [string, string][] = [
		["1,234.5 + 1", "1235.5"],
		["1.234,5 + 1", "1235,5"],
		["1,5 * 2", "3"],
		["1,5 + 1", "2,5"],
		["1.5 + 1", "2.5"],
		["1.000 * 3", "3000"],
		["2,500 / 2", "1250"],
		["0,125 * 8", "1"],
		["1.000.000 / 4", "250000"],
		["1.000 + 2,5", "1002,5"],
		["max(1, 2)", "2"],
	];
	for (const [query, value] of rows) {
		test(`${query} shows ${value}`, async () => {
			expect((await result(query))[0]).toBe(value);
		});
	}

	test("1,5 m to ft converts 1,5 m to 4,92 ft", async () => {
		expect(await result("1,5 m to ft")).toEqual(["M", "1,5", "→", "FT", "4,92"]);
	});

	test("1.5 m to ft converts 1.5 m to 4.92 ft", async () => {
		expect(await result("1.5 m to ft")).toEqual(["M", "1.5", "→", "FT", "4.92"]);
	});

	test("timezone conversion still works", async () => {
		expect(await result("15:00 CET to JST")).toEqual([
			"CET",
			"Sat 19 Dec 15:00",
			"→",
			"JST",
			"Sat 19 Dec 23:00",
		]);
	});
});
