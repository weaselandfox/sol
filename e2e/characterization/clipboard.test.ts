// Characterization (spec 0, step 3): clipboard history, as Sol behaves today, bugs included
// (marked "Today:"). Copies come from copying a calculator result; `settled` runs the
// app's clipboard check, so a copy is in the history without waiting for its 1 s poller.

import { describe, expect, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol();

/** Replaces the query, from the search field (showing the panel and leaving any widget). */
async function search(query: string) {
	await sol().show();
	await sol().settled();
	await sol().press("cmd+a");
	await sol().type(query);
	await sol().settled();
}

async function copyResult(query: string) {
	await search(query);
	const mark = await sol().effectsMark();
	await sol().press("enter");
	await sol().expectEffects([{ kind: "toast", text: "Copied to clipboard" }], { since: mark });
}

async function openHistory() {
	await search("clipboard manager");
	await sol().expectRow(0, { text: "Clipboard Manager" });
	await sol().press("enter");
	await sol().settled();
}

/** The history's entries, newest first (each list row shows its text twice: label and text). */
async function entries(): Promise<string[]> {
	const texts = (await sol().tree()).filter((n) => !n.hidden && n.text).map((n) => n.text as string);
	const rows: string[] = [];
	for (let i = 0; i + 1 < texts.length && texts[i] === texts[i + 1]; i += 2) rows.push(texts[i]);
	return rows;
}

describe("clipboard history", () => {
	test("Today: an empty history shows an empty-list marker", async () => {
		await openHistory();
		await sol().waitForText("[ ]");
		await sol().waitForText("Paste");
	});

	test("copies are listed newest first; Enter pastes the selected one and hides @smoke", async () => {
		await copyResult("2+2");
		await copyResult("3*3");
		await openHistory();
		await sol().waitForText("9 (3*3)");
		expect(await entries()).toEqual(["9 (3*3)", "4 (2+2)"]);
		const mark = await sol().effectsMark();
		await sol().press("enter");
		await sol().expectEffects([{ kind: "hide" }, { kind: "paste", text: "9 (3*3)" }], { since: mark });
		expect(await sol().clipboard()).toBe("9 (3*3)");
	});

	test("typing filters the history; Enter pastes the match and moves it to the top", async () => {
		await copyResult("2+2");
		await copyResult("3*3");
		await copyResult("5*5");
		await openHistory();
		await sol().type("2+2");
		await sol().settled();
		expect(await entries()).toEqual(["2+2", "4 (2+2)"]); // the field, then the one match
		const mark = await sol().effectsMark();
		await sol().press("enter");
		await sol().expectEffects([{ kind: "paste", text: "4 (2+2)" }], { since: mark });
		await openHistory();
		expect(await entries()).toEqual(["4 (2+2)", "25 (5*5)", "9 (3*3)"]);
	});

	test("Today: ⇧⌫ on a filtered list deletes the unfiltered list's item, and a query character", async () => {
		await copyResult("2+2");
		await copyResult("3*3");
		await copyResult("5*5");
		await openHistory();
		await sol().type("3*3");
		await sol().settled();
		await sol().press("shift+backspace");
		await sol().settled();
		// The key also reaches the field.
		expect(await entries()).toEqual(["3*", "9 (3*3)"]);
		await sol().press("cmd+a");
		await sol().press("backspace");
		await sol().settled();
		// The selected match was 9 (3*3), but the newest copy (25) went.
		expect(await entries()).toEqual(["9 (3*3)", "4 (2+2)"]);
	});
});
