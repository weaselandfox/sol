// Characterization (spec 0, step 3): the scratchpad, as Sol behaves today. Its note persists
// in state.json (`note`); the settings test checks that it survives a relaunch.

import { describe, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol();

async function openScratchpad() {
	await sol().show();
	await sol().settled();
	await sol().press("cmd+a");
	await sol().type("scratchpad");
	await sol().expectRow(0, { text: "Scratchpad" });
	await sol().press("enter");
	await sol().settled();
}

describe("scratchpad", () => {
	test("typing writes the note; Enter is a new line; Escape hides and keeps it", async () => {
		await openScratchpad();
		await sol().type("line one");
		await sol().press("enter");
		await sol().type("line two");
		await sol().waitForText("line one\nline two");
		await sol().press("escape");
		await sol().expectEffects([{ kind: "hide" }]);
		await openScratchpad();
		await sol().waitForText("line one\nline two");
	});

	test("the note is read from the config root", async () => {
		await sol().reset({ state: { note: "from the fixture" } });
		await openScratchpad();
		await sol().waitForText("from the fixture");
	});
});
