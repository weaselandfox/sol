// Fails on purpose, for e2e/artifacts.test.ts: a wait that outlasts bun's time limit must still
// leave failure artifacts (bun kills the app it started when a test times out, so they hold the
// logs and the last commands). Never part of a normal run (not named *.test.ts).

import { test } from "bun:test";
import { setupSol } from "../../driver";

const sol = setupSol();

test("a wait outlasts bun's time limit", async () => {
	await sol().type("3*3");
	await sol().waitForText("never shown", 600);
}, 300);
