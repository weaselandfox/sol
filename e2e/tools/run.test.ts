// The run wrapper (scripts/e2e-run.sh → e2e/tools/run.ts): its arguments, the -t patterns of the
// quarantine split, and whole runs over a fixture test file that needs no app
// (fixtures/split.fixture.ts): random order a seed reproduces, quarantined failures reported but
// not gating, an expired quarantine refusing to run.

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { localToday } from "./quarantine";
import { blockingPattern, inScope, parseArgs, quarantinePattern, readJunit } from "./run";

const REPO = resolve(import.meta.dir, "../..");
const FIXTURE = "e2e/tools/fixtures/split.fixture.ts";
const FLAKY = { file: FIXTURE, test: "split > flaky (fails)", issue: "https://github.com/weaselandfox/sol/issues/1", since: localToday() };

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
	const dir = mkdtempSync(join(tmpdir(), "sol-e2e-run-test-"));
	dirs.push(dir);
	return dir;
}

/** Runs the wrapper on the fixture with this quarantine; returns its exit code and output. */
function run(quarantine: unknown[], extra: string[] = []) {
	const dir = folder();
	const file = join(dir, "quarantine.json");
	writeFileSync(file, JSON.stringify(quarantine));
	const result = spawnSync(
		"./scripts/e2e-run.sh",
		["--quarantine", file, "--artifacts", join(dir, "artifacts"), ...extra, `./${FIXTURE}`],
		{ cwd: REPO, encoding: "utf8" },
	);
	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const bunName = (fullName: string) => fullName.split(" > ").join(" ");

describe("arguments", () => {
	test("its own options are taken out; the rest goes to bun test; e2e by default", () => {
		const options = parseArgs(["--seed", "42", "-t", "@smoke", "--timeout", "9000", "e2e/characterization"]);
		expect(options).toMatchObject({
			seed: 42,
			namePattern: "@smoke",
			bunArgs: ["--timeout", "9000", "e2e/characterization"],
			paths: ["e2e/characterization"],
		});
		expect(parseArgs([]).bunArgs).toEqual(["e2e"]);
		expect(parseArgs(["--seed=7", "--test-name-pattern=x"]).seed).toBe(7);
		expect(parseArgs(["--rerun-each", "20"]).bunArgs).toEqual(["--rerun-each", "20", "e2e"]);
	});

	test("refuses retries and bad seeds", () => {
		expect(() => parseArgs(["--retry", "2"])).toThrow(/no retries/);
		expect(() => parseArgs(["--retry=2"])).toThrow(/no retries/);
		expect(() => parseArgs(["--seed", "x"])).toThrow(/whole number/);
	});

	test("a quarantined test is in scope when its file is among the selected paths", () => {
		expect(inScope(FLAKY, ["e2e"])).toBe(true);
		expect(inScope(FLAKY, [`./${FIXTURE}`])).toBe(true);
		expect(inScope(FLAKY, ["e2e/characterization/"])).toBe(false);
	});
});

describe("the quarantine split's -t patterns", () => {
	const other = { ...FLAKY, test: "search > Enter opens (the app)" };
	const names = ["split flaky (fails)", "search Enter opens (the app)", "split order a @smoke", "split flaky (fails) too"];
	const selected = (pattern: string | undefined) => names.filter((name) => (pattern ? new RegExp(pattern).test(name) : true));

	test("the blocking run leaves exactly the quarantined tests out", () => {
		expect(blockingPattern(undefined, [])).toBeUndefined();
		expect(selected(blockingPattern(undefined, [FLAKY, other]))).toEqual(["split order a @smoke", "split flaky (fails) too"]);
		expect(selected(blockingPattern("@smoke", [FLAKY]))).toEqual(["split order a @smoke"]);
		expect(blockingPattern("@smoke", [])).toBe("@smoke");
	});

	test("the quarantine run runs exactly them, within the user's -t", () => {
		expect(selected(quarantinePattern(undefined, [FLAKY, other]))).toEqual([bunName(FLAKY.test), bunName(other.test)]);
		expect(selected(quarantinePattern("Enter", [FLAKY, other]))).toEqual([bunName(other.test)]);
	});
});

describe("runs", () => {
	test("random order: the printed seed reproduces it; a failing test fails the run", () => {
		const first = run([], ["--seed", "1234"]);
		const second = run([], ["--seed", "1234"]);
		const order = (output: string) => [...output.matchAll(/^ran (\w)$/gm)].map((m) => m[1]).join("");
		expect(first.output).toContain("seed 1234");
		expect(first.output).toContain("--seed=1234");
		expect(order(first.output)).toHaveLength(6);
		expect(order(second.output)).toBe(order(first.output));
		expect(first.status).toBe(1);
		expect(first.output).toContain("e2e run: FAILED");
		expect(first.output).toContain("failed: e2e/tools/fixtures/split.fixture.ts > split > flaky (fails)");
		const other = run([], ["--seed", "99"]);
		const orders = new Set([order(first.output), order(other.output), order(run([], ["--seed", "5"]).output)]);
		expect(orders.size).toBeGreaterThan(1); // different seeds, different orders
	});

	test("a quarantined test still runs, apart, and its failure doesn't fail the run", () => {
		const { status, output } = run([FLAKY]);
		expect(output).toContain("quarantined (non-blocking): 1 test(s)");
		expect(output).toContain("quarantined: 1 ran, 1 failed (not gating)");
		expect(output).toContain(`failed (quarantined, ${FLAKY.issue}): `);
		expect(output).toMatch(/tests: 6, failed: 0/);
		expect(status).toBe(0);
	});

	test("an expired or malformed quarantine stops the run before it starts", () => {
		const expired = run([{ ...FLAKY, since: "2020-01-01" }]);
		expect(expired.status).toBe(1);
		expect(expired.output).toContain("fix or remove the test");
		expect(expired.output).toContain("nothing ran");
		expect(expired.output).not.toContain("$ bun test");
		expect(run([{ ...FLAKY, issue: "" }]).output).toContain("no issue");
	});

	test("refuses --retry", () => {
		const result = spawnSync("./scripts/e2e-run.sh", ["--retry", "1"], { cwd: REPO, encoding: "utf8" });
		expect(result.status).toBe(2);
		expect(result.stderr).toContain("no retries");
	});
});

describe("JUnit report", () => {
	test("failures carry their full names, describes outermost first", () => {
		const dir = folder();
		const file = join(dir, "junit.xml");
		writeFileSync(
			file,
			`<testsuites><testsuite name="a.test.ts">
<testcase name="ok" classname="outer" time="0.1" file="e2e/a.test.ts" />
<testcase name="filtered out" classname="outer" time="0" file="e2e/a.test.ts"><skipped /></testcase>
<testcase name="bad &amp; worse" classname="inner &gt; outer" time="0.3" file="e2e/a.test.ts"><failure type="AssertionError" /></testcase>
</testsuite></testsuites>`,
		);
		const report = readJunit(file);
		expect(report.tests).toBe(2);
		expect(report.failures).toEqual([{ file: "e2e/a.test.ts", name: "outer > inner > bad & worse" }]);
		expect(report.times.map(Math.round)).toEqual([100, 300]);
	});
});
