// Protocol tests (spec 0, step 2): every command of e2e/PROTOCOL.md does what it says, and
// every isolation seam records instead of acting on the user's session. They drive Sol only
// through the driver and assert only on what a user could observe: the tree, the clipboard
// and recorded effects.

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { decodePng, type Fixture, setupSol } from "./driver";
import { coverage } from "./driver/coverage";

const sol = setupSol();

const SCRIPTS: Fixture = {
	scripts: {
		"hello.sh": "# name: Hello Shell\n# icon: 👋\necho hello from a test\n",
		"note.applescript":
			'# name: Note AppleScript\ndisplay notification "hello from a test"\n',
	},
};

const FLIGHT_PAGE =
	'<html><body><a class="result__snippet" href="#">KL1234 on time, departs 10:15, terminal 2, gate D5</a></body></html>';

describe("element identifiers", () => {
	test("the search input, rows, temporary result and footer have stable ids", async () => {
		await sol().expectElement("search-input");
		await sol().type("2+2");
		await sol().expectRow(0, { text: "4" });
		await sol().expectElement("search-temporary-result", { text: "4" });
		await sol().expectElement("search-footer", { text: "Select" });
		await sol().press("cmd+a");
		await sol().type("safari");
		await sol().expectRow(0, { text: "Safari" });
		await sol().expectGone("search-temporary-result");
	});
});

describe("reset", () => {
	test("leaves a query, a copied result and effects behind", async () => {
		await sol().type("3*3");
		await sol().expectRow(0, { text: "9" });
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "hide" },
			{ kind: "toast", text: /Copied/ },
		]);
		// "9 (3*3)" today, "9" under spec 2.
		expect(await sol().clipboard()).toMatch(/^9( |$)/);
	});

	test("fails when test errors arrive after the previous test ended", async () => {
		// Not waited for: both lookups fail after this point, as if the test had ended.
		await sol().type("KL1234", "insert");
		await expect(sol().reset()).rejects.toThrow(
			/after the previous test ended[\s\S]*duckduckgo[\s\S]*google/,
		);
	});

	test("starts the next test from the ready state", async () => {
		expect(await sol().effects()).toEqual([]);
		expect(await sol().clipboard()).toBeNull();
		expect(await sol().textsOf("search-input")).toEqual([""]);
		expect(await sol().textsOf("search-row-0")).toBeUndefined();
		const window = await sol().window();
		expect(window.visible && window.inputFocused).toBe(true);
	});

	test("applies the fixture's app list instead of /Applications", async () => {
		await sol().reset({
			apps: [{ name: "Zebra Notes", path: "/Applications/Zebra Notes.app" }],
		});
		await sol().type("zebra");
		await sol().expectRow(0, { text: "Zebra Notes" });
		await sol().reset();
		await sol().type("zebra");
		await sol().settled();
		expect((await sol().textsOf("search-row-0")) ?? []).not.toContain(
			"Zebra Notes",
		);
	});
});

describe("reset after a hidden panel", () => {
	// Showing the panel makes the app save its config; reset shows it before writing the
	// fixture, so the previous test's settings can't overwrite the next fixture's.
	test("a reset after a hidden panel loads the fixture's settings, not the previous ones", async () => {
		await sol().reset({ config: { searchEngine: "duckduckgo" } });
		await sol().type("qwxzv");
		await sol().settled();
		await sol().press("enter");
		await sol().expectEffects([{ kind: "openURL", url: "https://duckduckgo.com/?q=qwxzv" }, { kind: "hide" }]);
		await sol().reset(); // the panel is hidden now
		await sol().type("qwxzv");
		await sol().settled();
		await sol().press("enter");
		await sol().expectEffects([{ kind: "openURL", url: "https://google.com/search?q=qwxzv" }]);
	});
});

describe("click", () => {
	test("clicks a button by its text and focuses a field by its id, without taking focus", async () => {
		await sol().type("create quick link");
		await sol().expectRow(0, { text: "Create Quick Link" });
		await sol().press("enter");
		await sol().expectElement("quick-link-name", { text: "" });
		await sol().settled(); // the Name field has taken the focus
		await sol().type("Docs");
		await sol().click("quick-link-link");
		await sol().type("https://docs.example.com");
		await sol().expectElement("quick-link-link", { text: "https://docs.example.com" });
		await sol().expectElement("quick-link-name", { text: "Docs" });
		await sol().click({ text: "Create" });
		await sol().expectElement("search-input", { text: "" });
		const window = await sol().window();
		expect(window.key).toBe(false);
		expect(window.appActive).toBe(false);
	});

	test("fails for an element that isn't there", async () => {
		await expect(sol().click({ text: "No Such Button" })).rejects.toThrow(/no visible element/);
		await expect(sol().click("no-such-id")).rejects.toThrow(/no visible element/);
	});
});

describe("settled", () => {
	test("returns once the typed query's result is in the tree", async () => {
		await sol().type("6*7");
		await sol().settled();
		expect(await sol().textsOf("search-temporary-result")).toContain("42");
	});
});

describe("keys", () => {
	test("⌘A and ⌘C in the field copy its text; ⌘V pastes it back", async () => {
		await sol().type("hello world");
		await sol().press("cmd+a");
		await sol().press("cmd+c");
		expect(await sol().clipboard()).toBe("hello world");
		await sol().press("backspace");
		await sol().expectElement("search-input", { text: "" }); // the field itself, now empty
		await sol().press("cmd+v");
		await sol().expectElement("search-input", { text: "hello world" });
	});
});

describe("recorded instead of performed", () => {
	test("opening a URL", async () => {
		await sol().type("example.com");
		await sol().expectRow(0, { text: "Open URL" });
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "openURL", url: "https://example.com" },
			{ kind: "hide" },
		]);
	});

	test("a web search (⌘Enter)", async () => {
		await sol().type("sol launcher");
		await sol().settled();
		await sol().press("cmd+enter");
		await sol().expectEffects([
			{
				kind: "openURL",
				url: /^https:\/\/google\.com\/search\?q=sol(\+|%20)launcher/,
			},
		]);
	});

	test("opening an app", async () => {
		await sol().type("safari");
		await sol().expectRow(0, { text: "Safari" });
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "openFile", path: /\/Applications\/Safari\.app\/?$/ },
		]);
	});

	test("running a shell script", async () => {
		await sol().reset(SCRIPTS);
		await sol().type("hello shell");
		await sol().expectRow(0, { text: "Hello Shell" });
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "shell", script: /echo hello from a test/ },
		]);
	});

	test("running an AppleScript", async () => {
		await sol().reset(SCRIPTS);
		await sol().type("note applescript");
		await sol().expectRow(0, { text: "Note AppleScript" });
		await sol().press("enter");
		await sol().expectEffects([
			{
				kind: "appleScript",
				source: /display notification "hello from a test"/,
			},
		]);
	});

	test("a window-manager command", async () => {
		await sol().type("resize window to right-half");
		await sol().expectRow(0, { text: "Resize window to right-half" });
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "windowManager", command: "moveHalf", argument: "right" },
		]);
	});

	test("a modal alert", async () => {
		await sol().type("check for sol updates");
		await sol().expectRow(0, { text: "Check for Sol updates" });
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "alert", message: "Updates are off in this fork" },
		]);
		// The main thread is free: the app still answers.
		await sol().settled();
	});

	test("the IP address, without asking for location access", async () => {
		await sol().type("ip", "insert");
		await sol().expectElement("search-temporary-result", { text: "192.0.2.1" });
	});

	test("Hide/Restore Notch", async () => {
		await sol().type("hide/restore notch");
		await sol().expectRow(0, { text: "Hide/Restore Notch" });
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "hideNotch" },
			{ kind: "toast", text: "Notch hidden" },
		]);
	});
});

describe("network", () => {
	test("a request without a recording fails and is reported as a test error", async () => {
		await sol().type("KL1234", "insert");
		// Sol tries DuckDuckGo, then Google: both fail, and both are reported.
		await sol().expectErrors([
			{ kind: "network", url: /^https:\/\/duckduckgo\.com\/html\/\?q=KL1234/ },
			{ kind: "network", url: /^https:\/\/www\.google\.com\/search\?q=KL1234/ },
		]);
	});

	test("a recorded response is replayed", async () => {
		await sol().reset({
			network: [
				{
					method: "GET",
					urlRegex: "^https://duckduckgo\\.com/html/\\?q=KL1234",
					body: FLIGHT_PAGE,
				},
			],
		});
		await sol().type("KL1234", "insert");
		await sol().expectElement("search-temporary-result", { text: /ON TIME/ });
		await sol().expectElement("search-temporary-result", { text: /D5/ });
	});
});

describe("clipboard history", () => {
	// Leaving a widget swaps the search field in: settle before typing into it.
	/** Copies the calculator's result for `query` and returns the text copied. */
	async function copyResult(query: string, result: string): Promise<string> {
		await sol().show();
		await sol().settled();
		await sol().press("cmd+a");
		await sol().type(query);
		await sol().expectRow(0, { text: result });
		const mark = await sol().effectsMark();
		await sol().press("enter");
		await sol().expectEffects([{ kind: "toast", text: /Copied/ }], { since: mark });
		return (await sol().clipboard()) ?? "";
	}

	async function openHistory() {
		await sol().show();
		await sol().settled();
		await sol().press("cmd+a");
		await sol().type("clipboard manager");
		await sol().expectRow(0, { text: "Clipboard Manager" });
		await sol().press("enter");
	}

	test("keeps two different copies made while the clock is frozen", async () => {
		const four = await copyResult("2+2", "4");
		await openHistory();
		await sol().waitForText(four); // `settled` ran the app's clipboard check
		await sol().press("escape");
		await sol().settled();
		const nine = await copyResult("3*3", "9");
		expect(nine).not.toBe(four);
		await openHistory();
		await sol().waitForText(nine);
		await sol().waitForText(four);
	});
});

describe("clock", () => {
	test("an invalid fixture time is a test error", async () => {
		await sol().reset({ clock: "not a time" });
		await sol().expectErrors([
			{ kind: "js", message: /invalid time in e2e\/clock\.json/ },
		]);
	});

	test("the fixture's time is the app's time, and the bridge can move it", async () => {
		await sol().reset({ clock: "2026-12-19T10:00:00Z" });
		await sol().type("10:00 PST");
		await sol().expectElement("search-temporary-result", {
			text: "Sat 19 Dec 10:00",
		});
		await sol().clock({ set: "2027-03-03T10:00:00Z" });
		await sol().press("cmd+a");
		await sol().type("10:00 PST");
		await sol().expectElement("search-temporary-result", {
			text: "Wed 03 Mar 10:00",
		});
	});
});

describe("screenshot", () => {
	test("returns a PNG of the panel", async () => {
		await sol().type("2+2");
		await sol().settled();
		const shot = await sol().screenshot();
		expect([...shot.png.subarray(0, 8)]).toEqual([
			0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
		]);
		const image = decodePng(shot.png);
		expect([image.width, image.height]).toEqual([shot.width, shot.height]);
		// Drawn content, not a blank panel: text edges and the highlighted row give many colors.
		const colors = new Set<number>();
		const pixels = new DataView(image.rgba.buffer);
		for (let i = 0; i < image.rgba.length; i += 4)
			colors.add(pixels.getUint32(i));
		expect(colors.size).toBeGreaterThan(50);
	});
});

describe("coverage", () => {
	test("lists the source files run since the last reset, and writes the native profile", async () => {
		const profile = join(sol().configRoot, "coverage-test.profraw");
		await coverage(sol(), { reset: true });
		await sol().type("2+2");
		await sol().expectRow(0, { text: "4" });
		const typed = await coverage(sol(), { reset: true, profile });
		expect(typed.instrumented.js || typed.instrumented.native).toBe(true);
		if (typed.instrumented.js) expect(typed.files.length).toBeGreaterThan(0);
		if (typed.instrumented.native) {
			expect(typed.profile).toBe(profile);
			expect(existsSync(profile)).toBe(true);
		}
		// Nothing typed since: (much) less ran. An implementation without JS coverage lists none.
		const idle = await coverage(sol());
		if (typed.instrumented.js) expect(idle.files.length).toBeLessThan(typed.files.length);
		else expect(idle.files).toEqual([]);
	});

	test("refuses a profile path that isn't absolute", async () => {
		await expect(coverage(sol(), { profile: "relative.profraw" })).rejects.toThrow("absolute");
	});
});
