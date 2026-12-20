// OS smoke (spec 0 § C, step 7; docs/fork/e2e-step7.md): what the contract tests can't reach,
// through real macOS input on a GitHub-hosted runner: the global hotkey, typing that arrives
// as key events, focus loss, and Sol pasting into another app with a posted ⌘V.
//
// CI only. OS-SMOKE-GUARD: `../driver/os` refuses to load anywhere but a GitHub-hosted runner,
// `bunfig.toml` leaves `e2e/os/` out of every normal run, and `scripts/e2e-os.sh test` (how CI
// runs this file) prints a skip anywhere else. Never run it on a developer's Mac.
//
// One Sol and one TextEdit document for the whole file; each test leaves the panel hidden and
// TextEdit frontmost.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as os from "../driver/os";

const TEST_MS = 60_000;

beforeAll(async () => {
	await os.openTextEdit();
	await os.launchSol();
}, 120_000);

afterAll(() => os.quitAll());

/** Opens the panel with the global hotkey and empties its search field. */
async function openSearch() {
	await os.pressKey(os.KEY.space, ["option"]);
	await os.expectPanel(os.SEARCH_PLACEHOLDER);
	await os.pressKey(os.KEY.a, ["command"]);
	await os.pressKey(os.KEY.delete);
	await os.expectPanel(os.SEARCH_PLACEHOLDER, "");
}

describe("OS smoke", () => {
	test("⌥Space, the global hotkey, hides and shows the panel", async () => {
		// Sol shows its panel when it starts.
		await os.expectPanel(os.SEARCH_PLACEHOLDER);
		await os.pressKey(os.KEY.space, ["option"]);
		await os.expectPanelHidden();
		await os.pressKey(os.KEY.space, ["option"]);
		await os.expectPanel(os.SEARCH_PLACEHOLDER);
		await os.pressKey(os.KEY.space, ["option"]);
		await os.expectPanelHidden();
		expect(await os.frontmost()).toBe("TextEdit");
	}, TEST_MS);

	test("typed keys reach the search field; Enter copies the result to the system clipboard", async () => {
		await os.setClipboard("os smoke: before");
		await openSearch();
		await os.typeText("1234*3");
		await os.expectPanel(os.SEARCH_PLACEHOLDER, "1234*3");
		await os.pressKey(os.KEY.return);
		await os.expectPanelHidden();
		expect(await os.clipboard()).toContain("3702");
		// The panel never took the keys from TextEdit's document.
		expect(await os.textEditText()).toBe("");
	}, TEST_MS);

	test("another app coming to the front hides the panel", async () => {
		await openSearch();
		await os.activate("Finder");
		await os.expectPanelHidden();
		await os.activate("TextEdit");
	}, TEST_MS);

	test("Paste as JSON pastes into TextEdit, the frontmost app", async () => {
		await os.setClipboard('{"os":"smoke","n":1}');
		await openSearch();
		await os.typeText("paste as json");
		await os.expectPanel(os.SEARCH_PLACEHOLDER, "paste as json");
		await os.pressKey(os.KEY.return);
		await os.expectPanelHidden();
		await os.expectTextEdit('{\n  "os": "smoke",\n  "n": 1\n}');
	}, TEST_MS);
});
