// Acceptance (spec 4, docs/fork/specs/04-frecency-fuzzy-ranking.md): frecency ranking and
// word-start, initials and letters-in-order matching, without typo matching. Fails until
// spec 4 is built: bunfig.toml keeps it out of normal runs until then (see
// docs/fork/e2e-step3.md, "Acceptance tests").
//
// Usage data comes in today's state.json format (`frequencies`, `selectionTimestamps`), which
// spec 4 must migrate, or from openings made through the UI with the clock moved.

import { describe, expect, test } from "bun:test";
import { setupSol } from "../driver";

const NOTION = "file:///Applications/Notion%20Calendar.app/";
const CALENDAR = "file:///System/Applications/Calendar.app/";
const CALCULATOR = "file:///System/Applications/Calculator.app/";
const NOW = Date.parse("2026-12-19T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const sol = setupSol({
	apps: [
		{ name: "Calendar", path: "/System/Applications/Calendar.app" },
		{ name: "Calculator", path: "/System/Applications/Calculator.app" },
		{ name: "Notion Calendar", path: "/Applications/Notion Calendar.app" },
	],
	state: {
		// Notion Calendar opened 20 times this week; Calendar and Calculator rarely.
		frequencies: { [NOTION]: 20, [CALENDAR]: 1, [CALCULATOR]: 1 },
		selectionTimestamps: { [NOTION]: NOW - DAY, [CALENDAR]: NOW - 60 * DAY, [CALCULATOR]: NOW - 80 * DAY },
	},
});

async function search(query: string) {
	await sol().show();
	await sol().settled();
	await sol().press("cmd+a");
	await sol().type(query);
	await sol().settled();
}

/** The names of the listed rows, top first. */
async function rows(): Promise<string[]> {
	const names: string[] = [];
	for (let i = 0; ; i++) {
		const texts = await sol().textsOf(`search-row-${i}`);
		if (!texts) return names;
		names.push(texts[0]);
	}
}

describe("spec 4: frecency and matching", () => {
	test("cal puts the much-used Notion Calendar first", async () => {
		await search("cal");
		await sol().expectRow(0, { text: "Notion Calendar" });
	});

	test("nc (initials) puts Notion Calendar first", async () => {
		await search("nc");
		await sol().expectRow(0, { text: "Notion Calendar" });
	});

	test("ncal (letters in order) lists Notion Calendar", async () => {
		await search("ncal");
		expect(await rows()).toContain("Notion Calendar");
	});

	test("calnedar finds no calendar app: no typo matching", async () => {
		await search("calnedar");
		// Spec 3 may add a web-search row, so only the apps are checked.
		const names = await rows();
		expect(names).not.toContain("Calendar");
		expect(names).not.toContain("Notion Calendar");
	});

	test("an item opened once yesterday ranks below one opened every day this month", async () => {
		await sol().reset({
			apps: [
				{ name: "Notes Max", path: "/Applications/Notes Max.app" },
				{ name: "Notes Pro", path: "/Applications/Notes Pro.app" },
			],
		});
		async function open(name: string, day: number) {
			await sol().clock({ set: `2026-12-${String(day).padStart(2, "0")}T09:00:00Z` });
			await search(name);
			await sol().expectRow(0, { text: name });
			const mark = await sol().effectsMark();
			await sol().press("enter");
			await sol().expectEffects([{ kind: "openFile" }], { since: mark });
		}
		// Notes Pro every day from the 1st to the 17th; Notes Max once, yesterday (the 18th).
		for (let day = 1; day <= 17; day++) await open("Notes Pro", day);
		await open("Notes Max", 18);
		await sol().clock({ set: "2026-12-19T10:00:00Z" });
		await search("notes");
		expect((await rows()).slice(0, 2)).toEqual(["Notes Pro", "Notes Max"]);
	}, 30_000);

	test("a never-opened exact match ranks above never-opened partial matches", async () => {
		await sol().reset({
			apps: [
				{ name: "Calculator Plus", path: "/Applications/Calculator Plus.app" },
				{ name: "Calculator", path: "/System/Applications/Calculator.app" },
				{ name: "Graphing Calculator", path: "/Applications/Graphing Calculator.app" },
			],
		});
		await search("calculator");
		expect((await rows())[0]).toBe("Calculator");
	});
});
