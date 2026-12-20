// Fails on purpose, for e2e/artifacts.test.ts: each test fails a different way and must leave its
// failure artifacts. Never part of a normal run (not named *.test.ts); run it alone with
// `bun test ./e2e/tools/fixtures/failing.fixture.ts`. Runs in this order (no --randomize): the
// second test kills the app, so the third one's reset fails.

import { expect, test } from "bun:test";
import { setupSol } from "../../driver";

const sol = setupSol();

test("an expectation fails", async () => {
	await sol().type("2+2");
	await sol().expectRow(0, { text: "4" });
	expect(await sol().clipboard()).toBe("never this");
});

test("the app dies", async () => {
	await sol().type("5*5");
	await sol().expectRow(0, { text: "25" });
	process.kill(sol().pid, "SIGKILL");
	await sol().expectRow(0, { text: "26" });
});

test("a test after the app died", async () => {
	expect(await sol().textsOf("search-input")).toEqual([""]);
});
