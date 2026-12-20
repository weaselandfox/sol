// Acceptance (spec 5, docs/fork/specs/05-emoji-shortcodes.md): Slack-style `:shortcode`
// emoji in the search bar. Fails until spec 5 is built: bunfig.toml keeps it out of normal
// runs until then (see docs/fork/e2e-step3.md, "Acceptance tests"). "Pastes into the app"
// is the recorded `insert` effect, as for the emoji picker.

import { describe, expect, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol();

async function search(query: string) {
	await sol().type(query);
	await sol().settled();
}

describe("spec 5: emoji shortcodes", () => {
	test(":thu shows 👍 first with :thumbsup:, and Enter pastes it", async () => {
		await search(":thu");
		await sol().expectRow(0, { text: "👍" });
		await sol().expectRow(0, { text: ":thumbsup:" });
		await sol().press("enter");
		await sol().expectEffects([{ kind: "insert", text: "👍" }, { kind: "hide" }]);
	});

	test(":+1 shows 👍 and :joy shows 😂", async () => {
		await search(":+1");
		await sol().expectRow(0, { text: "👍" });
		await sol().press("cmd+a");
		await search(":joy");
		await sol().expectRow(0, { text: "😂" });
	});

	test(":tada: (closing colon) selects 🎉 first", async () => {
		await search(":tada:");
		await sol().expectRow(0, { text: "🎉" });
		await sol().press("enter");
		await sol().expectEffects([{ kind: "insert", text: "🎉" }]);
	});

	test(":ok lists 👌 and 👍", async () => {
		await search(":ok");
		const texts = (await sol().tree()).filter((n) => !n.hidden).map((n) => n.text);
		await sol().expectRow(0, { text: /👌|👍/ });
		expect(texts).toContain("👌");
		expect(texts).toContain("👍");
	});

	test("⌘Enter copies the emoji and ⌥Enter copies the shortcode", async () => {
		await search(":tada");
		await sol().expectRow(0, { text: "🎉" });
		await sol().press("cmd+enter");
		await sol().expectEffects([{ kind: "toast" }]);
		expect(await sol().clipboard()).toBe("🎉");
		await sol().show();
		await sol().settled();
		await sol().press("cmd+a");
		await search(":tada");
		await sol().expectRow(0, { text: "🎉" });
		await sol().press("alt+enter");
		await sol().settled();
		expect(await sol().clipboard()).toBe(":tada:");
	});

	test(": and :t show the normal list, not emoji mode", async () => {
		// Emoji mode must exist (so this isn't vacuous)…
		await search(":tada");
		await sol().expectRow(0, { text: ":tada:" });
		// …and not start below two characters.
		for (const query of [":", ":t"]) {
			await sol().press("cmd+a");
			await search(query);
			const texts = (await sol().tree()).filter((n) => !n.hidden).map((n) => n.text);
			expect(texts.some((t) => typeof t === "string" && /^:[a-z0-9_+-]+:$/.test(t))).toBe(false);
		}
	});

	test("with skin tone medium, :wave pastes 👋🏽", async () => {
		await sol().reset({ config: { emojiSkinTone: "medium" } });
		await search(":wave");
		await sol().expectRow(0, { text: "👋🏽" });
		await sol().press("enter");
		await sol().expectEffects([{ kind: "insert", text: "👋🏽" }]);
	});
});
