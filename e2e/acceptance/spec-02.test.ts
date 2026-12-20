// Acceptance (spec 2, docs/fork/specs/02-copy-only-the-result.md): Enter on a result copies
// only the result. Fails until spec 2 is built: bunfig.toml keeps it out of normal runs until
// then (see docs/fork/e2e-step3.md, "Acceptance tests"). The unit conversion row expects
// spec 1's rounding (3.28), so build spec 1 first.

import { describe, expect, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol();

/** Types `query`, waits for its result, presses Enter and returns what was copied. */
async function copy(query: string, shown: string) {
	await sol().type(query);
	await sol().expectElement("search-temporary-result", { text: shown });
	await sol().press("enter");
	// Toast and hide as today.
	await sol().expectEffects([
		{ kind: "toast", variant: "success", text: "Copied to clipboard" },
		{ kind: "hide" },
	]);
	return sol().clipboard();
}

describe("spec 2: copy only the result", () => {
	test("Enter on 2+2 copies exactly 4", async () => {
		expect(await copy("2+2", "4")).toBe("4");
	});

	test("Enter on 1 m to ft copies 3.28 ft", async () => {
		expect(await copy("1 m to ft", "FT")).toBe("3.28 ft");
	});

	test("Enter on a timezone conversion copies the right value and label", async () => {
		expect(await copy("15:00 CET to JST", "Sat 19 Dec 23:00")).toBe("Sat 19 Dec 23:00 JST");
	});

	test("Enter on ip copies only the address", async () => {
		expect(await copy("ip", "192.0.2.1")).toBe("192.0.2.1");
	});
});
