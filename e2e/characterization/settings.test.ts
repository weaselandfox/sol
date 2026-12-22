// Characterization (spec 0, step 3): settings, and what persists under the config root
// across a relaunch, as Sol behaves today.

import { describe, expect, test } from "bun:test";
import { setupSol, waitFor } from "../driver";

const sol = setupSol();

async function search(query: string) {
	await sol().show();
	await sol().settled();
	await sol().press("cmd+a");
	await sol().type(query);
	await sol().settled();
}

async function openSettings() {
	await search("sol settings");
	await sol().expectRow(0, { text: "Sol Settings" });
	await sol().press("enter");
	await sol().waitForText("Search Engine");
}

/** Waits until the dropdown has closed on `engine`: it shows that one, not `other`. */
async function engineShown(engine: string, other: string) {
	await waitFor(async () => {
		const texts = (await sol().tree()).filter((n) => !n.hidden).map((n) => n.text);
		return texts.includes(engine) && !texts.includes(other) ? true : undefined;
	}, `the search engine dropdown to show ${engine} only`);
}

async function webSearch(query: string) {
	await search(query);
	const mark = await sol().effectsMark();
	await sol().press("enter");
	return sol().expectEffects([{ kind: "openURL" }], { since: mark });
}

describe("settings", () => {
	test("the search engine is chosen from a dropdown in General", async () => {
		await openSettings();
		await sol().click({ text: "Google" });
		await sol().waitForText("DuckDuckGo");
		await sol().click({ text: "DuckDuckGo" });
		await engineShown("DuckDuckGo", "Google");
		await sol().press("escape");
		await sol().settled();
		const [opened] = await webSearch("qwxzv");
		expect(opened.url).toBe("https://duckduckgo.com/?q=qwxzv");
	});

	test("Add folder shows a folder picker (recorded, answered as cancelled)", async () => {
		await openSettings();
		await sol().click({ text: "Add folder" });
		await sol().expectEffects([{ kind: "filePicker", panel: "open" }]);
	});

	test("Calendars offers to grant calendar access, and hides Sol for the macOS prompt", async () => {
		await openSettings();
		await sol().click({ text: "Calendars" });
		await sol().waitForText("Grant calendar access");
		const mark = await sol().effectsMark();
		await sol().click({ text: "Grant calendar access" });
		await sol().expectEffects([{ kind: "requestCalendarAccess" }, { kind: "hide" }], { since: mark });
	});

	test("settings, quick links and the scratchpad survive a relaunch @relaunch", async () => {
		// The search engine, through the settings.
		await openSettings();
		await sol().click({ text: "Google" });
		await sol().waitForText("DuckDuckGo");
		await sol().click({ text: "DuckDuckGo" });
		await engineShown("DuckDuckGo", "Google");
		await sol().press("escape");
		// A quick link, through its form.
		await search("create quick link");
		await sol().press("enter");
		await sol().expectElement("quick-link-name", { text: "" });
		await sol().settled(); // the Name field has taken the focus
		await sol().type("My Docs");
		await sol().click("quick-link-link");
		await sol().type("https://docs.example.com");
		await sol().click({ text: "Create" });
		await sol().expectElement("search-input", { text: "" }); // back to search
		// A scratchpad note.
		await search("scratchpad");
		await sol().press("enter");
		await sol().settled();
		await sol().type("remember the milk");
		await sol().waitForText("remember the milk");
		await sol().press("escape");
		await sol().settled();

		await sol().relaunch();

		const [opened] = await webSearch("qwxzv");
		expect(opened.url).toBe("https://duckduckgo.com/?q=qwxzv");
		await search("my docs");
		await sol().expectRow(0, { text: "My Docs" });
		await search("scratchpad");
		await sol().press("enter");
		await sol().waitForText("remember the milk");
	}, 30_000);
});
