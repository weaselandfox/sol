// Hiding Sol and bringing it back while the app is still busy. A hide clears the query; text
// typed after Sol is shown again must stay, although the app may handle that text before it
// handles the hide (docs/fork/e2e-step5.md, "The app's guard"). The app takes input as it
// arrives here (SOL_E2E_INPUT_AT_ONCE), as from a user, and after each key or typed text its
// logic stays busy for BUSY_MS, so all of a test's steps reach it while it is behind.

import { describe, expect, test } from "bun:test";
import { setupSol, waitFor } from "../driver";

const BUSY_MS = 300;

describe("reopening Sol while the app is busy", () => {
	const sol = setupSol(
		{},
		{ env: { SOL_E2E_INPUT_AT_ONCE: "1", SOL_E2E_BUSY_LOGIC_AFTER_INPUT_MS: String(BUSY_MS) } },
	);

	/** Waits until the key pressed before it has hidden Sol. */
	const hidden = () =>
		waitFor(async () => ((await sol().window()).visible ? undefined : true), "the panel to hide");

	/**
	 * In the real app each hide tells the logic twice that Sol is hidden: hiding takes the keyboard
	 * from the panel, which then hides once more. Here the panel never has the keyboard, so the
	 * test hides it a second time.
	 */
	const hideAgain = () => sol().hide();

	async function expectQuery(query: string) {
		await sol().settled();
		expect((await sol().textsOf("search-input"))?.[0]).toBe(query);
		expect((await sol().window()).visible).toBe(true);
	}

	test("after Escape, the field holds only what is typed next", async () => {
		await sol().type("cal");
		await sol().press("escape");
		await hidden();
		await hideAgain();
		await sol().show();
		await sol().type("saf");
		await expectQuery("saf");
		await sol().expectRow(0, { text: "Safari" }); // the query, not only the field
	});

	/**
	 * Presses `key`, which hides Sol, with the last letter of "cal" still on its way to the app's
	 * logic. The app is busy with the key before (⌘1, which does nothing) when both arrive, so the
	 * letter waits behind `key`, and what is typed after the hide joins it, ahead of the hide.
	 */
	async function hideWithTextOnItsWay(key: string) {
		await sol().type("ca");
		await sol().settled();
		await sol().press("cmd+1");
		await sol().press(key);
		await sol().type("l");
		await hidden();
	}

	test("after Escape, text typed next isn't wiped when the app sees it before the hide", async () => {
		await hideWithTextOnItsWay("escape");
		await hideAgain();
		await sol().show();
		await sol().type("saf");
		await expectQuery("saf");
		await sol().expectRow(0, { text: "Safari" }); // the query, not only the field
	});

	test("the same after Enter launched an app", async () => {
		await hideWithTextOnItsWay("enter");
		await sol().expectEffects([{ kind: "openFile", path: /Cal/ }, { kind: "hide" }]);
		await hideAgain();
		await sol().show();
		await sol().type("saf");
		await expectQuery("saf");
		await sol().expectRow(0, { text: "Safari" }); // the query, not only the field
	});

	test("without typing, the field is empty: Escape", async () => {
		await sol().type("cal");
		await sol().press("escape");
		await hidden();
		await hideAgain();
		await sol().show();
		await expectQuery("");
		await sol().press("cmd+z"); // undo doesn't bring the old text back either
		await expectQuery("");
	});

	test("without typing, the field is empty: the global hotkey or a click elsewhere", async () => {
		await sol().type("cal");
		await sol().settled();
		await sol().hide();
		await hideAgain();
		await sol().show();
		await expectQuery("");
	});

	test("a calculator result's query is kept", async () => {
		await sol().type("2+2");
		await sol().settled();
		await sol().press("escape");
		await hidden();
		await hideAgain();
		await sol().show();
		await expectQuery("2+2");
		expect(await sol().textsOf("search-temporary-result")).toEqual(["4", "2+2"]);
	});
});
