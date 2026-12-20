// Characterization (spec 0, step 3): the calculator, unit and timezone conversion, and
// copying a result, as Sol behaves today. Specs 1 (number formats) and 2 (copy only the
// result) change some of this on purpose; their PRs update the tests marked "Today:".
// No test here depends on the machine's time zone: every conversion names both zones.

import { describe, expect, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol();

/** Replaces the query and returns the temporary result's texts (undefined: no result). */
async function result(query: string) {
	await sol().press("cmd+a");
	await sol().type(query);
	await sol().settled();
	return sol().textsOf("search-temporary-result");
}

describe("calculator", () => {
	test("an expression shows its value above the results, with the expression @smoke", async () => {
		await sol().type("2+2");
		await sol().expectElement("search-temporary-result", { text: "4" });
		expect(await sol().textsOf("search-temporary-result")).toEqual(["4", "2+2"]);
	});

	test("operators and functions", async () => {
		expect(await result("2^10")).toEqual(["1024", "2^10"]);
		expect(await result("10 / 3")).toEqual(["3.333333333333", "10 / 3"]);
		expect(await result("sqrt(16)")).toEqual(["4", "sqrt(16)"]);
		expect(await result("max(1, 2)")).toEqual(["2", "max(1, 2)"]);
		expect(await result("1/0")).toEqual(["Infinity", "1/0"]);
	});

	test("decimal points and decimal commas that are unambiguous", async () => {
		expect(await result("1.5 + 1")).toEqual(["2.5", "1.5 + 1"]);
		expect(await result("1,5 + 1")).toEqual(["2,5", "1,5 + 1"]);
		expect(await result("1,5 * 2")).toEqual(["3", "1,5 * 2"]);
		expect(await result("1.234,5 + 1")).toEqual(["1235,5", "1.234,5 + 1"]);
	});

	test("Today: thousands separators are misread or give no result (spec 1)", async () => {
		// A comma before three digits is read as a decimal comma, a point as a decimal point.
		expect(await result("2,500 / 2")).toEqual(["1,25", "2,500 / 2"]);
		expect(await result("1.000 * 3")).toEqual(["3", "1.000 * 3"]);
		// Mixed or repeated separators give no result at all.
		expect(await result("1,234.5 + 1")).toBeUndefined();
		expect(await result("1.000.000 / 4")).toBeUndefined();
	});
});

describe("unit and timezone conversion", () => {
	test("Today: a unit conversion shows both sides, at full precision (spec 1)", async () => {
		await sol().type("1 m to ft");
		await sol().expectElement("search-temporary-result", { text: "3.28084" });
		expect(await sol().textsOf("search-temporary-result")).toEqual([
			"M",
			"1",
			"→",
			"FT",
			"3.28084",
		]);
	});

	test("Today: units of length, mass and temperature, with `to` and `in`, at full precision (spec 1)", async () => {
		expect(await result("100 km in miles")).toEqual(["KM", "100", "→", "MI", "62.137121"]);
		expect(await result("5 kg to lb")).toEqual(["KG", "5", "→", "LB", "11.023122"]);
		expect(await result("100 c to f")).toEqual(["C", "100", "→", "F", "212"]);
		expect(await result("32 f to c")).toEqual(["F", "32", "→", "C", "0"]);
		expect(await result("1.5 m to ft")).toEqual(["M", "1.5", "→", "FT", "4.92126"]);
	});

	test("Today: a decimal comma in a unit conversion is dropped (spec 1)", async () => {
		expect(await result("1,5 m to ft")).toEqual(["M", "15", "→", "FT", "49.2126"]);
	});

	test("a time converts between two named zones, on the fixture's date", async () => {
		expect(await result("15:00 CET to JST")).toEqual([
			"CET",
			"Sat 19 Dec 15:00",
			"→",
			"JST",
			"Sat 19 Dec 23:00",
		]);
	});

	test("currencies are not converted; the query falls through to fuzzy search", async () => {
		expect(await result("10 usd to eur")).toBeUndefined();
	});
});

describe("copying a result", () => {
	test("Today: Enter copies the value with the expression, toasts and hides (spec 2) @smoke", async () => {
		await sol().type("2+2");
		await sol().expectElement("search-temporary-result", { text: "4" });
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "hide" },
			{ kind: "toast", variant: "success", text: "Copied to clipboard" },
		]);
		expect(await sol().clipboard()).toBe("4 (2+2)");
	});

	test("Today: a unit conversion copies the whole equation, at full precision (specs 1 and 2)", async () => {
		await sol().type("1 m to ft");
		await sol().expectElement("search-temporary-result", { text: "3.28084" });
		await sol().press("enter");
		await sol().expectEffects([{ kind: "toast", text: "Copied to clipboard" }]);
		expect(await sol().clipboard()).toBe("1 m = 3.28084 ft");
	});

	test("Today: a timezone conversion copies both sides (spec 2)", async () => {
		await sol().type("15:00 CET to JST");
		await sol().expectElement("search-temporary-result", { text: "Sat 19 Dec 23:00" });
		await sol().press("enter");
		await sol().expectEffects([{ kind: "toast", text: "Copied to clipboard" }]);
		expect(await sol().clipboard()).toBe("Sat 19 Dec 15:00 CET = Sat 19 Dec 23:00 JST");
	});

	test("Today: `ip` shows the address and copies it with its label (spec 2)", async () => {
		await sol().type("ip");
		await sol().expectElement("search-temporary-result", { text: "192.0.2.1" });
		await sol().press("enter");
		await sol().expectEffects([{ kind: "toast", text: "Copied to clipboard" }]);
		expect(await sol().clipboard()).toBe("192.0.2.1 (IP)");
	});
});
