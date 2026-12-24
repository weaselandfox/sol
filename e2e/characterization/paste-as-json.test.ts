// Characterization: Paste as JSON, and with it pasting into the frontmost app, as Sol behaves
// today. The text to paste is typed in the search field and copied from there.

import { describe, expect, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol();

/** Copies `text`, then finds Paste as JSON and runs it; returns the mark from before it ran. */
async function pasteAsJson(text: string) {
	await sol().type(text, "insert");
	await sol().press("cmd+a");
	await sol().press("cmd+c");
	expect(await sol().clipboard()).toBe(text);
	await sol().type("paste as json", "insert"); // over the selected text
	await sol().expectRow(0, { text: "Paste as JSON" });
	const mark = await sol().effectsMark();
	await sol().press("enter");
	return mark;
}

describe("Paste as JSON", () => {
	test("pastes the copied JSON formatted, and hides @smoke", async () => {
		const mark = await pasteAsJson('{"a":1}');
		const formatted = '{\n  "a": 1\n}';
		await sol().expectEffects(
			[
				{ kind: "hide" },
				{ kind: "paste", text: formatted },
				{ kind: "toast", variant: "success", text: "Pasted!" },
			],
			{ since: mark },
		);
		expect(await sol().clipboard()).toBe(formatted);
	});

	test("pastes text that isn't JSON as it is, and says so", async () => {
		const mark = await pasteAsJson("{a:1");
		await sol().expectEffects(
			[
				{ kind: "hide" },
				{ kind: "paste", text: "{a:1" },
				{ kind: "toast", variant: "error", text: "Not a valid JSON" },
			],
			{ since: mark },
		);
	});
});
