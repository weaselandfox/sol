// `settled` waits for the input the app has received even while the main thread is too busy
// to pass it on to JS (the settled flake: docs/fork/e2e-step5.md). This app runs with the E2E
// build's knob SOL_E2E_BUSY_AFTER_INPUT_MS: after each key or typed text its main run loop
// stays busy that long, as under heavy load, so React Native holds the text field's change
// events back. Reading straight after `settled` must still show the typed text's result, and
// a key pressed after typed text must act on that text.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Sol } from "./driver";

const BUSY_MS = 300;

describe("settled while the main thread is busy", () => {
	let sol: Sol;

	beforeAll(async () => {
		sol = await Sol.launch({ env: { SOL_E2E_BUSY_AFTER_INPUT_MS: String(BUSY_MS) } });
	}, 30_000);

	afterAll(async () => {
		await sol?.quit();
	});

	beforeEach(async () => {
		await sol.reset();
	});

	test("typed text is handled and on screen before settled replies", async () => {
		const queries: [string, string[]][] = [
			["2+2", ["4", "2+2"]],
			["3*3", ["9", "3*3"]],
			["5 kg to lb", ["KG", "5", "→", "LB", "11.023122"]],
		];
		for (const [query, result] of queries) {
			await sol.press("cmd+a");
			await sol.type(query);
			const ms = await sol.settled();
			expect(await sol.textsOf("search-temporary-result")).toEqual(result);
			// Not vacuous: the knob held the typed text back for most of BUSY_MS.
			expect(ms).toBeGreaterThanOrEqual(BUSY_MS / 2);
		}
		await sol.expectNoErrors();
	}, 15_000);

	test("a key pressed after typed text acts on that text", async () => {
		await sol.type("2+2");
		await sol.settled();
		await sol.press("cmd+a");
		await sol.type("3*3");
		// No settled: Enter copies whatever result the app's logic has seen by then.
		await sol.press("enter");
		await sol.expectEffects([{ kind: "toast", text: "Copied to clipboard" }]);
		expect(await sol.clipboard()).toBe("9 (3*3)");
		await sol.expectNoErrors();
	}, 15_000);
});
