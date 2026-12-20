// Acceptance (spec 3, docs/fork/specs/03-no-results-state.md): a query without results
// shows a web-search row instead of `[ ]`. Fails until spec 3 is built: bunfig.toml keeps it
// out of normal runs until then (see docs/fork/e2e-step3.md, "Acceptance tests").

import { describe, expect, test } from "bun:test";
import { setupSol, waitFor } from "../driver";

const sol = setupSol();

async function texts() {
	return (await sol().tree()).filter((n) => !n.hidden && n.text).map((n) => n.text);
}

describe("spec 3: no-results state", () => {
	test('no matches: one selected row "Search Google for …"; Enter searches and hides', async () => {
		await sol().type("qwxzv");
		await sol().expectRow(0, { text: 'Search Google for "qwxzv"' });
		await sol().expectGone("search-row-1");
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "openURL", url: "https://google.com/search?q=qwxzv" },
			{ kind: "hide" },
		]);
	});

	test("the row follows the engine chosen in the settings", async () => {
		await sol().type("sol settings");
		await sol().expectRow(0, { text: "Sol Settings" });
		await sol().press("enter");
		await sol().waitForText("Search Engine");
		await sol().click({ text: "Google" });
		await sol().waitForText("DuckDuckGo");
		await sol().click({ text: "DuckDuckGo" });
		// The dropdown closes and shows the chosen engine only.
		await waitFor(async () => {
			const shown = await texts();
			return shown.includes("DuckDuckGo") && !shown.includes("Google") ? true : undefined;
		}, "the search engine dropdown to show DuckDuckGo only");
		await sol().press("escape");
		await sol().settled();
		await sol().show();
		await sol().settled();
		await sol().type("qwxzv");
		await sol().expectRow(0, { text: 'Search DuckDuckGo for "qwxzv"' });
		await sol().press("enter");
		await sol().expectEffects([{ kind: "openURL", url: "https://duckduckgo.com/?q=qwxzv" }]);
	});

	test("with matches there is no fallback row, and ⌘Enter still searches the web", async () => {
		await sol().type("safari");
		await sol().expectRow(0, { text: "Safari" });
		// The fallback row must exist for a query without matches (so this isn't vacuous)…
		await sol().press("cmd+a");
		await sol().type("qwxzv");
		await sol().expectRow(0, { text: /^Search .* for "qwxzv"$/ });
		// …and not for one with matches.
		await sol().press("cmd+a");
		await sol().type("safari");
		await sol().expectRow(0, { text: "Safari" });
		expect((await texts()).some((t) => /^Search .* for "/.test(t as string))).toBe(false);
		await sol().press("cmd+enter");
		await sol().expectEffects([{ kind: "openURL", url: "https://google.com/search?q=safari" }]);
	});

	test("no [ ] anywhere in the search list", async () => {
		await sol().type("qwxzv");
		await sol().expectRow(0, { text: /^Search .* for "qwxzv"$/ });
		expect(await texts()).not.toContain("[ ]");
	});
});
