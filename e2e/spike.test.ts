// Spike (spec 0, step 1): decides the bridge's input path. Proves that the E2E build runs
// without taking focus, that typed keys reach the real text field through the app's own
// key handling, that the result can be read back from the view tree, and that two
// instances run side by side.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Sol, waitFor } from "./driver";

/** Name of the frontmost app and the general pasteboard's change count (not its contents). */
function hostState() {
	const asn = Bun.spawnSync(["lsappinfo", "front"]).stdout.toString().trim();
	const info = Bun.spawnSync(["lsappinfo", "info", "-only", "name", asn]).stdout.toString();
	const front = info.match(/"([^"]+)"/)?.[1] ?? "";
	if (!front) throw new Error(`could not read the frontmost app: ${info}`);
	const pasteboard = Bun.spawnSync([
		"osascript", "-l", "JavaScript", "-e",
		'ObjC.import("AppKit"); $.NSPasteboard.generalPasteboard.changeCount',
	]).stdout.toString().trim();
	return { front, pasteboard };
}

const timings: Record<string, number> = {};
async function timed<T>(name: string, run: () => Promise<T>): Promise<T> {
	const start = performance.now();
	try {
		return await run();
	} finally {
		timings[name] = Math.round(performance.now() - start);
	}
}

describe("spike", () => {
	let a: Sol;
	let b: Sol;
	const before = hostState();

	beforeAll(async () => {
		[a, b] = await timed("launch two instances", () => Promise.all([Sol.launch(), Sol.launch()]));
	}, 30_000);

	afterAll(async () => {
		await Promise.all([a?.quit(), b?.quit()]);
		console.log("timings (ms):", JSON.stringify(timings));
	});

	test("the panel shows without becoming key or activating the app", async () => {
		await a.show();
		const window = await a.window();
		expect(window.visible).toBe(true);
		expect(window.key).toBe(false);
		expect(window.appActive).toBe(false);
	});

	test("2+2 typed through the key handler shows 4", async () => {
		await a.show();
		await timed("type 2+2", () => a.type("2+2"));
		await timed("4 in tree", () => a.waitForText("4"));
		const input = (await a.tree()).find((n) => n.text === "2+2");
		expect(input).toBeDefined();
	});

	test("a second instance is independent", async () => {
		await b.show();
		await b.type("3*3");
		await b.waitForText("9");
		expect((await b.tree()).some((n) => n.text === "2+2")).toBe(false);
		expect((await a.tree()).some((n) => n.text === "3*3")).toBe(false);
	});

	test("Escape goes through the native key handler", async () => {
		await a.show();
		const since = (await a.effects()).at(-1)?.seq ?? 0;
		await a.press(53);
		// Sol hides on Escape; the bridge records the hide as an effect.
		await waitFor(async () => ((await a.effects(since)).some((e) => e.kind === "hide") ? true : undefined), "hide");
		expect((await a.window()).visible).toBe(false);
	});

	test("the user's focus and clipboard are untouched", () => {
		expect(hostState()).toEqual(before);
	});
});
