// Characterization (spec 0, step 3): features that use the network, against replayed
// responses: translate, and the flight lookup. An unrecorded request fails and is a test
// error, which is how the flight test sees every request made.

import { describe, expect, test } from "bun:test";
import { setupSol, waitFor } from "../driver";

/** A batchexecute response as Google Translate sends it, translating to `text`. */
function translation(text: string, from: string): string {
	const inner = JSON.stringify([null, [[["", null, null, null, null, [[text]]]], null, null, from], from]);
	const outer = JSON.stringify([["wrb.fr", "MkEWBc", inner, null, null, null, "generic"]]);
	return `)]}'\n\n${outer.length}${outer}`;
}

const BATCH = "^https://translate\\.google\\.com/_/TranslateWebserverUi/data/batchexecute\\?";
/** The target language inside the form-encoded request body (`…,\"de\",true]…`). */
const to = (language: string) => `%5C%22${language}%5C%22%2Ctrue`;

const sol = setupSol({
	network: [
		{ method: "GET", url: "https://translate.google.com", body: "<html></html>" },
		{ method: "POST", urlRegex: BATCH, bodyRegex: to("en"), body: translation("Hello world", "de") },
		{ method: "POST", urlRegex: BATCH, bodyRegex: to("de"), body: translation("Hallo Welt", "de") },
	],
});

describe("translate", () => {
	test("⇧Enter translates the query into both languages; Enter copies the selected one @smoke", async () => {
		await sol().type("hallo welt");
		await sol().settled();
		await sol().press("shift+enter");
		await sol().waitForText("Hallo Welt");
		await sol().waitForText("Hello world");
		// Both results, each with its language (the first language, en, selected).
		const texts = (await sol().tree()).filter((n) => !n.hidden && n.text).map((n) => n.text);
		expect(texts).toContain("en");
		expect(texts).toContain("de");
		await sol().press("down");
		await sol().press("enter");
		await sol().expectEffects([{ kind: "hide" }]);
		expect(await sol().clipboard()).toBe("Hallo Welt");
		// No toast, unlike copying a calculator result.
		expect((await sol().effects()).map((e) => e.kind)).not.toContain("toast");
	});

	test("Down wraps around the two results", async () => {
		await sol().type("hallo welt");
		await sol().settled();
		await sol().press("shift+enter");
		await sol().waitForText("Hallo Welt");
		await sol().press("down");
		await sol().press("down");
		await sol().press("enter");
		await sol().expectEffects([{ kind: "hide" }]);
		expect(await sol().clipboard()).toBe("Hello world");
	});
});

describe("flight lookup", () => {
	test("Today: typing a flight number asks the web once per prefix that parses as one", async () => {
		await sol().type("KL1234");
		// Each of KL12, KL123 and KL1234 asks DuckDuckGo, then (no recording here, so it
		// fails) Google. KL and KL1 ask nothing.
		const errors = await waitFor(async () => {
			const found = await sol().errors();
			return found.length >= 6 ? found : undefined;
		}, "six unrecorded requests");
		await sol().settled();
		const requests = (await sol().errors(true)).map((e) => `${e.method} ${e.url}`);
		expect(requests.length).toBe(errors.length);
		expect(requests.sort()).toEqual([
			"GET https://duckduckgo.com/html/?q=KL12+flight+status+gate+terminal+departure+time",
			"GET https://duckduckgo.com/html/?q=KL123+flight+status+gate+terminal+departure+time",
			"GET https://duckduckgo.com/html/?q=KL1234+flight+status+gate+terminal+departure+time",
			"GET https://www.google.com/search?q=KL12+flight+status+gate+terminal+departure+time&hl=en",
			"GET https://www.google.com/search?q=KL123+flight+status+gate+terminal+departure+time&hl=en",
			"GET https://www.google.com/search?q=KL1234+flight+status+gate+terminal+departure+time&hl=en",
		]);
		await sol().expectGone("search-temporary-result");
	});
});
