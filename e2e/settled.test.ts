// `settled` waits for the input the app has received even while the main thread is too busy
// to pass it on to JS (the settled flake: docs/fork/e2e-step5.md). This app runs with the E2E
// build's knob SOL_E2E_BUSY_AFTER_INPUT_MS: after each key or typed text its main run loop
// stays busy that long, as under heavy load, so React Native holds the text field's change
// events back. Reading straight after `settled` must still show the typed text's result, and
// a key pressed after typed text must act on that text. A second app runs with
// SOL_E2E_BUSY_LOGIC_AFTER_INPUT_MS: after each key or typed text its JS thread stays busy
// that long, so what reaches JS meanwhile waits in its queue (the search flake). In both,
// hiding and showing the panel must keep their order with the text typed before and after.
// The other apps stay busy, or block their main thread, past the input deadline
// (SOL_E2E_INPUT_DEADLINE_MS, SOL_E2E_BLOCK_AFTER_INPUT_MS, SOL_E2E_BLOCK_BEFORE_INPUT_MS).

import { describe, expect, test } from "bun:test";
import { type Sol, setupSol } from "./driver";

const BUSY_MS = 300;

/**
 * Types, hides the panel (with `hide`, or with Escape, the app hiding itself), shows it and
 * types again without waiting. The hide clears the query, so only the text typed after it is
 * left, as when a user does the same. Escape reaches the same synchronous
 * `solNative.hideWindow()` in keystroke.store.ts as Enter launching an app (the CI failure),
 * so this covers that path without launching anything.
 */
async function typeHideShowType(sol: Sol, hideWith: "hide" | "escape") {
	await sol.type("cal");
	if (hideWith === "hide") await sol.hide();
	else await sol.press("escape");
	await sol.show();
	await sol.type("x");
	await sol.settled();
	expect((await sol.textsOf("search-input"))?.[0]).toBe("x");
	expect((await sol.window()).visible).toBe(true);
}

describe("settled while the main thread is busy", () => {
	const sol = setupSol({}, { env: { SOL_E2E_BUSY_AFTER_INPUT_MS: String(BUSY_MS) } });

	test("typed text is handled and on screen before settled replies", async () => {
		const queries: [string, string[]][] = [
			["2+2", ["4", "2+2"]],
			["3*3", ["9", "3*3"]],
			["5 kg to lb", ["KG", "5", "→", "LB", "11.023122"]],
		];
		for (const [query, result] of queries) {
			await sol().press("cmd+a");
			await sol().type(query);
			const ms = await sol().settled();
			expect(await sol().textsOf("search-temporary-result")).toEqual(result);
			// Not vacuous: the knob held the typed text back for most of BUSY_MS.
			expect(ms).toBeGreaterThanOrEqual(BUSY_MS / 2);
		}
	}, 15_000);

	test("a key pressed after typed text acts on that text", async () => {
		await sol().type("2+2");
		await sol().settled();
		await sol().press("cmd+a");
		await sol().type("3*3");
		// No settled: Enter copies whatever result the app's logic has seen by then.
		await sol().press("enter");
		await sol().expectEffects([{ kind: "toast", text: "Copied to clipboard" }]);
		expect(await sol().clipboard()).toBe("9 (3*3)");
	}, 15_000);

	test("hide and show keep their order with the text typed around them", async () => {
		await typeHideShowType(sol(), "hide");
	}, 15_000);

	test("the app's own hide (Escape) keeps its order with the text typed around it", async () => {
		await typeHideShowType(sol(), "escape");
	}, 15_000);
});

describe("input while the app's logic is busy", () => {
	const sol = setupSol({}, { env: { SOL_E2E_BUSY_LOGIC_AFTER_INPUT_MS: String(BUSY_MS) } });

	test("hide and show keep their order with the text typed around them", async () => {
		await typeHideShowType(sol(), "hide");
	}, 15_000);

	test("the app's own hide (Escape) keeps its order with the text typed around it", async () => {
		await typeHideShowType(sol(), "escape");
	}, 15_000);
});

const DEADLINE_MS = 1000;

describe("input the app can't take before the deadline", () => {
	const sol = setupSol(
		{},
		{ env: { SOL_E2E_BUSY_AFTER_INPUT_MS: String(3 * DEADLINE_MS), SOL_E2E_INPUT_DEADLINE_MS: String(DEADLINE_MS) } },
	);

	test("fails, says why, and is never delivered late", async () => {
		await sol().type("ab");
		// The main thread is now busy for three deadlines.
		await expect(sol().type("cd")).rejects.toThrow(/^type not delivered: .*main run loop did not go idle.* within 1/);
		await expect(sol().press("escape")).rejects.toThrow(/^key not delivered: /);
		await sol().settled();
		expect((await sol().textsOf("search-input"))?.[0]).toBe("ab");
		expect((await sol().window()).visible).toBe(true);
	}, 15_000);
});

describe("input while the main thread is blocked past the deadline", () => {
	const BLOCK_MS = 3 * DEADLINE_MS;
	const env = (knob: string) => ({ env: { [knob]: String(BLOCK_MS), SOL_E2E_INPUT_DEADLINE_MS: String(DEADLINE_MS) } });

	describe("blocked when it arrives", () => {
		const sol = setupSol({}, env("SOL_E2E_BLOCK_AFTER_INPUT_MS"));

		test("fails while the thread is still blocked, and is never delivered late", async () => {
			await sol().type("ab");
			const start = performance.now();
			// Together, so all of them arrive, and expire, well within the block.
			const results = await Promise.allSettled([sol().type("cd"), sol().press("escape"), sol().hide()]);
			expect(performance.now() - start).toBeLessThan(BLOCK_MS);
			expect(results.map((result) => (result.status === "rejected" ? result.reason.message : "delivered"))).toEqual(
				["type", "key", "hide"].map((cmd) => expect.stringMatching(new RegExp(`^${cmd} not delivered: .* within 1`))),
			);
			await sol().settled();
			expect((await sol().textsOf("search-input"))?.[0]).toBe("ab");
			expect((await sol().window()).visible).toBe(true);
		}, 15_000);
	});

	describe("blocked while the app catches up", () => {
		const sol = setupSol({}, env("SOL_E2E_BLOCK_BEFORE_INPUT_MS"));

		test("fails while the thread is still blocked, and is never delivered late", async () => {
			const before = await sol().textsOf("search-input");
			const start = performance.now();
			await expect(sol().type("ab")).rejects.toThrow(/^type not delivered: .*answer to caughtUp.* within 1/);
			expect(performance.now() - start).toBeLessThan(BLOCK_MS);
			await sol().settled();
			expect(await sol().textsOf("search-input")).toEqual(before);
		}, 15_000);
	});
});
