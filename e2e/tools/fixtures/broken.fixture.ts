// For e2e/tools/run.test.ts: a test file that fails to load, which a run must report as a
// failure even when every other selected test is quarantined. Never part of a normal run (not
// named *.test.ts).

import { test } from "bun:test";

test("registered before the error", () => {});

throw new Error("load failure (on purpose)");
