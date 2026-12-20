// Spike (spec 0, step 1): decides the bridge's input path. Proves that the E2E build runs
// without taking focus, that typed keys reach the real text field through the app's own
// key handling, that the result can be read back from the view tree, and that two
// instances run side by side. Each test sets up what it checks, so they pass in any order
// (spec 0, step 5: random order).

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Sol, waitFor, watchFrontmost } from "./driver";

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
	const frontmost = watchFrontmost();

	beforeAll(async () => {
		const launched = await timed("launch two instances", () => Promise.allSettled([Sol.launch(), Sol.launch()]));
		const started = launched.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
		const failed = launched.find((r) => r.status === "rejected");
		if (failed) {
			await Promise.all(started.map((sol) => sol.quit()));
			throw failed.reason;
		}
		[a, b] = started;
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

	/** Shows the panel with `query` as the only text in the search field. */
	async function query(sol: Sol, text: string) {
		await sol.show();
		await sol.settled();
		await sol.press("cmd+a");
		await sol.type(text);
	}

	test("2+2 typed through the key handler shows 4", async () => {
		await a.show();
		await a.settled();
		await a.press("cmd+a");
		await timed("type 2+2", () => a.type("2+2"));
		await timed("4 in tree", () => a.waitForText("4"));
		expect((await a.tree()).some((n) => n.text === "2+2")).toBe(true);
	});

	test("a second instance is independent", async () => {
		await query(a, "2+2");
		await a.waitForText("4");
		await query(b, "3*3");
		await b.waitForText("9");
		expect((await b.tree()).some((n) => n.text === "2+2")).toBe(false);
		expect((await a.tree()).some((n) => n.text === "3*3")).toBe(false);
	});

	test("Enter copies the result to the app's own clipboard and hides", async () => {
		await query(a, "2+2");
		await a.waitForText("4");
		const since = (await a.effects()).at(-1)?.seq ?? 0;
		await a.press("enter");
		const copied = await waitFor(async () => (await a.clipboard()) ?? undefined, "the clipboard");
		expect(copied).toContain("4");
		expect(await b.clipboard()).toBeNull();
		// The toast and the hide reach the app on different threads, in either order.
		await waitFor(async () => {
			const kinds = (await a.effects(since)).map((e) => e.kind);
			return kinds.includes("hide") && kinds.includes("toast") ? true : undefined;
		}, "toast and hide");
		expect((await a.window()).visible).toBe(false);
	});

	test("Escape goes through the native key handler", async () => {
		await b.show();
		const since = (await b.effects()).at(-1)?.seq ?? 0;
		await b.press("escape");
		await waitFor(async () => ((await b.effects(since)).some((e) => e.kind === "hide") ? true : undefined), "hide");
		expect((await b.window()).visible).toBe(false);
	});

	test("neither instance ever became the frontmost app or got a key window", async () => {
		// Drives both itself, so it checks something wherever the random order puts it; the
		// watcher has run since the file loaded.
		await query(a, "1+1");
		await a.waitForText("2");
		await query(b, "2*3");
		await b.waitForText("6");
		expect((await a.window()).key || (await b.window()).key).toBe(false);
		const seen = await frontmost.stop();
		expect(seen.has(a.pid)).toBe(false);
		expect(seen.has(b.pid)).toBe(false);
	});
});
