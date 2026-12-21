// Characterization (spec 0, step 3): clipboard history, as Sol behaves today, bugs included
// (marked "Today:"). Copies come from copying a calculator result; `settled` runs the
// app's clipboard check, so a copy is in the history without waiting for its 1 s poller.
// What a result copies is read back, not written out: calculator.test.ts checks that text.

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

/** Copies the calculator's result for `query` and returns the text copied. */
async function copyResult(query: string): Promise<string> {
	await search(query);
	const mark = await sol().effectsMark();
	await sol().press("enter");
	await sol().expectEffects([{ kind: "toast", text: "Copied to clipboard" }], { since: mark });
	const copied = await sol().clipboard();
	expect(copied).toBeString();
	return copied as string;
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
		const four = await copyResult("2+2");
		const nine = await copyResult("3*3");
		await openHistory();
		await sol().waitForText(nine);
		expect(await entries()).toEqual([nine, four]);
		const mark = await sol().effectsMark();
		await sol().press("enter");
		await sol().expectEffects([{ kind: "hide" }, { kind: "paste", text: nine }], { since: mark });
		expect(await sol().clipboard()).toBe(nine);
	});

	test("typing filters the history; Enter pastes the match and moves it to the top", async () => {
		const four = await copyResult("2+2");
		const nine = await copyResult("3*3");
		const twentyFive = await copyResult("5*5");
		await openHistory();
		await sol().type(four);
		await sol().settled();
		expect(await entries()).toEqual([four, four]); // the field, then the one match
		const mark = await sol().effectsMark();
		await sol().press("enter");
		await sol().expectEffects([{ kind: "paste", text: four }], { since: mark });
		await openHistory();
		expect(await entries()).toEqual([four, twentyFive, nine]);
	});

	test("Today: ⇧⌫ on a filtered list deletes the unfiltered list's item, and a query character", async () => {
		const four = await copyResult("2+2");
		// A result of three digits, so the filter still matches it alone with one character gone.
		const gross = await copyResult("12*12");
		await copyResult("5*5");
		await openHistory();
		await sol().type(gross);
		await sol().settled();
		await sol().press("shift+backspace");
		await sol().settled();
		// The key also reaches the field (shown first).
		expect(await entries()).toEqual([gross.slice(0, -1), gross]);
		await sol().press("cmd+a");
		await sol().press("backspace");
		await sol().settled();
		// The selected match was the 12*12 copy, but the newest copy (5*5) went.
		expect(await entries()).toEqual([gross, four]);
	});
});
