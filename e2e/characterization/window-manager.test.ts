// Characterization (spec 0, step 3): window-manager commands, as Sol behaves today. The E2E
// build records each command (`windowManager`) instead of moving the frontmost app's window.

import { describe, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol();

/** Runs the item with this exact name and expects Sol to hide and record `command`. */
async function run(name: string, command: string, argument?: string) {
	await sol().show();
	await sol().settled();
	await sol().press("cmd+a");
	await sol().type(name);
	await sol().expectRow(0, { text: name });
	const mark = await sol().effectsMark();
	await sol().press("enter");
	await sol().expectEffects(
		[{ kind: "hide" }, { kind: "windowManager", command, ...(argument ? { argument } : {}) }],
		{ since: mark },
	);
}

describe("window manager", () => {
	test("halves and full screen @smoke", async () => {
		await run("Resize window to left-half", "moveHalf", "left");
		await run("Resize window to right-half", "moveHalf", "right");
		await run("Resize window to top-half", "moveHalf", "top");
		await run("Resize window to bottom-half", "moveHalf", "bottom");
		await run("Resize window to full-screen", "fullscreen");
	});

	test("quarters, thirds and two-thirds", async () => {
		await run("Resize window to top-left", "moveQuarter", "topLeft");
		await run("Resize window to bottom-right", "moveQuarter", "bottomRight");
		await run("Resize window to left third", "moveThird", "left");
		await run("Resize window to center third", "moveThird", "center");
		await run("Resize window to right third", "moveThird", "right");
		await run("Resize window to left two-thirds", "moveTwoThirds", "left");
		await run("Resize window to right two-thirds", "moveTwoThirds", "right");
	});

	test("centre, screens and spaces", async () => {
		await run("Move window to center", "center");
		await run("Move window to next screen", "moveToNextScreen");
		await run("Move window to previous screen", "moveToPrevScreen");
		await run("Move window to next space", "moveToNextSpace");
		await run("Move window to previous space", "moveToPreviousSpace");
	});
});
