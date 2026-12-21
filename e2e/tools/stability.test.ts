// The stability ledger (e2e/affected/stability.ts): when a test counts as proven, what a run's
// report adds to it, and which tests a check burns in. No app, no e2e run.

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildInputs, knownApp, testedInputs } from "../affected/app";
import type { JUnitTest } from "../affected/map";
import {
	afterReport,
	afterRun,
	byPasses,
	type Entry,
	type Ledger,
	progress,
	readLedger,
	unprovenTests,
	versionOf,
	writeLedger,
} from "../affected/stability";
import { type ParsedTest, parseTests } from "../affected/tests";

const pass = (passes: number) => ({ passes, failures: 0 });
const fail = (failures: number, passes = 0) => ({ passes, failures });

/** The entry after these runs: passes and failures, the version, the app. */
function after(...runs: [{ passes: number; failures: number }, string, string][]): Entry {
	let entry: Entry | undefined;
	for (const [count, version, app] of runs) entry = afterRun(entry, version, count, app);
	return entry as Entry;
}

describe("the rules", () => {
	test("20 passes in a row prove a test, also spread over runs and apps", () => {
		expect(after([pass(1), "v1", "A"])).toMatchObject({ passes: 1, needed: 20, failed: false });
		expect(after([pass(1), "v1", "A"], [pass(19), "v1", "B"])).toMatchObject({ passes: 20, needed: 20, failed: false });
	});

	test("a failure starts the count again; alone it may be the code's fault, so 20 passes still do", () => {
		const broken = after([pass(25), "v1", "A"], [fail(1), "v1", "B"]);
		expect(broken).toMatchObject({ passes: 0, needed: 20, failed: true });
		expect(afterRun(broken, "v1", pass(19), "C")).toMatchObject({ passes: 19, needed: 20, failed: true });
		expect(afterRun(broken, "v1", pass(20), "C")).toMatchObject({ passes: 20, needed: 20, failed: false });
	});

	test("passed and failed on one build, in any order: flaky, 100 passes", () => {
		const flaky = { passes: 0, needed: 100, failed: true };
		expect(after([fail(1, 19), "v1", "A"])).toMatchObject(flaky);
		expect(after([pass(1), "v1", "A"], [fail(1), "v1", "A"])).toMatchObject(flaky);
		expect(after([pass(20), "v1", "A"], [fail(1), "v1", "A"])).toMatchObject(flaky);
		expect(after([fail(1), "v1", "A"], [pass(20), "v1", "A"])).toMatchObject({ passes: 20, needed: 100, failed: true });
	});

	test("a flaky test proven by 100 passes stays stable on later passes, and the next proof takes 20 again", () => {
		const flaky = after([fail(1), "v1", "A"], [pass(1), "v1", "A"]);
		expect(afterRun(flaky, "v1", pass(98), "A")).toMatchObject({ passes: 99, needed: 100, failed: true });
		const stable = afterRun(flaky, "v1", pass(99), "A");
		expect(stable).toMatchObject({ passes: 100, needed: 20, failed: false });
		expect(afterRun(stable, "v1", pass(1), "A")).toMatchObject({ passes: 101, needed: 20, failed: false });
		expect(afterRun(stable, "v2", pass(1), "A")).toMatchObject({ passes: 1, needed: 20, failed: false });
	});

	test("a test proven after a failure stays stable when it passes on the failing build later", () => {
		const proven = after([fail(1), "v1", "A"], [pass(20), "v1", "B"]);
		expect(afterRun(proven, "v1", pass(1), "A")).toMatchObject({ passes: 21, needed: 20, failed: false });
	});

	test("an edit starts again; a flaky test's 100 passes and its failure carry over", () => {
		expect(after([pass(20), "v1", "A"], [pass(1), "v2", "A"])).toMatchObject({ version: "v2", passes: 1, needed: 20, failed: false });
		const flaky = after([fail(1, 1), "v1", "A"]);
		expect(afterRun(flaky, "v2", pass(20), "A")).toMatchObject({ passes: 20, needed: 100, failed: true });
		// Broken, then fixed in the test itself on the same app: not flaky.
		expect(after([fail(1), "v1", "A"], [pass(20), "v2", "A"])).toMatchObject({ passes: 20, needed: 20, failed: false });
	});
});

test("a driver or fixture edit is another build to record on, but no reason to build the app again", () => {
	const repo = mkdtempSync(join(tmpdir(), "sol-tested-inputs-"));
	try {
		const git = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", ...args], { cwd: repo });
		const write = (path: string, text: string) => {
			mkdirSync(dirname(join(repo, path)), { recursive: true });
			writeFileSync(join(repo, path), text);
		};
		for (const path of ["src/a.ts", "e2e/driver/index.ts", "e2e/fixtures/default/config.json", "e2e/a.test.ts"]) write(path, "1");
		git("init", "-q");
		git("add", ".");
		expect(git("commit", "-qm", "base").exitCode).toBe(0);
		const app = buildInputs(repo);
		const broken = testedInputs(repo);
		write("e2e/a.test.ts", "2"); // a test's own edits are in its version
		expect(testedInputs(repo)).toBe(broken);
		write("e2e/driver/index.ts", "2");
		const fixed = testedInputs(repo);
		write("e2e/fixtures/new.json", "1"); // untracked
		expect(new Set([broken, fixed, testedInputs(repo)]).size).toBe(3);
		expect(buildInputs(repo)).toBe(app);
		// So a test that failed on the broken driver and passes on the fixed one isn't flaky.
		expect(after([fail(1), "v1", broken], [pass(20), "v1", fixed])).toMatchObject({ passes: 20, needed: 20, failed: false });
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

const FILE = "e2e/a.test.ts";
const CODE = `import { setupSol } from "./driver";
const sol = setupSol();
test("one", () => { sol(); });
test("two", () => {});
for (const n of [1, 2]) test(\`row \${n}\`, () => {});
`;
const PARSED = parseTests(CODE);
const [ONE, TWO, ROWS] = PARSED.tests;

const ran = (name: string, result: "pass" | "fail" | "skip" = "pass", file = FILE): JUnitTest => ({
	file,
	name,
	parts: [name],
	skipped: result === "skip",
	failed: result === "fail",
	time: 0,
});
const times = (count: number, testCase: JUnitTest) => Array.from({ length: count }, () => testCase);

describe("recording a run", () => {
	const recorded = (cases: JUnitTest[], quarantined: { file: string; test: string }[] = [], ledger: Ledger = {}) =>
		afterReport(ledger, { cases, sources: new Map([[FILE, CODE]]), quarantined, app: "A" });
	const entry = (ledger: Ledger, { pattern }: ParsedTest) => ledger[`${FILE}\t${pattern}`];

	test("one case per pass of --rerun-each; tests that -t left out aren't recorded", () => {
		const ledger = recorded([...times(20, ran("one")), ...times(20, ran("two", "skip"))]);
		expect(Object.keys(ledger)).toHaveLength(1);
		expect(entry(ledger, ONE)).toMatchObject({ version: versionOf(FILE, PARSED, ONE), passes: 20, failed: false, passedOn: "A" });
		expect(entry(recorded([ran("one")], [], ledger), ONE).passes).toBe(21);
	});

	test("a test made in a loop: the name that passed least counts, failures add up", () => {
		expect(entry(recorded([...times(3, ran("row 1")), ...times(2, ran("row 2"))]), ROWS).passes).toBe(2);
		expect(recorded([...times(20, ran("row 1")), ran("row 2", "skip")])).toEqual({}); // -t "row 1"
		expect(entry(recorded([ran("row 1"), ran("row 2", "fail")]), ROWS)).toMatchObject({ passes: 0, needed: 20, failed: true });
		expect(entry(recorded([ran("row 1"), ran("row 2"), ran("row 2", "fail")]), ROWS)).toMatchObject({ passes: 0, needed: 100 });
	});

	describe("many tests failing in one run", () => {
		const names = Array.from({ length: 12 }, (_, i) => `t${i}`);
		const sources = new Map([[FILE, names.map((name) => `test("${name}", () => {});`).join("\n")]]);
		const run = (ledger: Ledger, failing: number, cases = 1) =>
			afterReport(ledger, { cases: names.flatMap((name, i) => times(cases, ran(name, i < failing ? "fail" : "pass"))), sources, quarantined: [], app: "A" });
		const needed = (ledger: Ledger) => names.map((name) => ledger[`${FILE}\t^${name}$`].needed);

		test("10: each is flaky by itself, before or after a pass on the same build", () => {
			const flaky = names.map((_, i) => (i < 10 ? 100 : 20));
			expect(needed(run(run({}, 0), 10))).toEqual(flaky);
			expect(needed(run(run({}, 10), 0))).toEqual(flaky);
		});

		test("11: a shared cause; they start again, but need no 100 passes, not after a pass on that build either", () => {
			const failed = run(run({}, 0), 11);
			expect(needed(failed)).toEqual(names.map(() => 20));
			expect(failed[`${FILE}\t^t0$`]).toMatchObject({ passes: 0, failed: true });
			expect(failed[`${FILE}\t^t0$`].failedOn).toBeUndefined();
			const passed = run(failed, 0);
			expect(needed(passed)).toEqual(names.map(() => 20));
			expect(passed[`${FILE}\t^t0$`]).toMatchObject({ passes: 1, failed: true });
			expect(run(passed, 0, 19)[`${FILE}\t^t0$`]).toMatchObject({ passes: 20, failed: false });
		});

		test("a test that needed 100 already still does", () => {
			const flaky = run(run({}, 0), 1);
			expect(needed(run(run(flaky, 11), 0))).toEqual(names.map((_, i) => (i === 0 ? 100 : 20)));
		});

		test("tests are counted, not their passes: one that fails 11 times over is one", () => {
			expect(needed(run(run({}, 0), 1, 11))[0]).toBe(100);
		});
	});

	test("a name written out in full isn't also a loop's", () => {
		const code = `${CODE}test("row of its own", () => {});`;
		const cases = [ran("row 1"), ran("row 2"), ran("row of its own", "fail")];
		const ledger = afterReport({}, { cases, sources: new Map([[FILE, code]]), quarantined: [], app: "A" });
		expect(entry(ledger, ROWS)).toMatchObject({ passes: 1, failed: false });
	});

	test("a quarantined test, which the blocking run leaves out, doesn't count", () => {
		const quarantined = [{ file: FILE, test: "row 2" }];
		expect(entry(recorded([ran("row 1"), ran("row 2", "skip")], quarantined), ROWS).passes).toBe(1);
	});

	test("a run on an app from $SOL_E2E_APP (the proof, the sabotage set) has no app to record for", () => {
		const own = process.env.SOL_E2E_APP;
		process.env.SOL_E2E_APP = "/elsewhere/sol-e2e";
		try {
			expect(knownApp()).toBeNull();
		} finally {
			if (own === undefined) delete process.env.SOL_E2E_APP;
			else process.env.SOL_E2E_APP = own;
		}
	});

	test("the tooling's fixtures and files edited during the run aren't recorded", () => {
		const fixture = "e2e/tools/fixtures/split.fixture.ts";
		const run = { quarantined: [], app: "A" };
		expect(afterReport({}, { ...run, cases: [ran("one", "fail", fixture)], sources: new Map([[fixture, CODE]]) })).toEqual({});
		expect(afterReport({}, { ...run, cases: [ran("one")], sources: new Map() })).toEqual({});
	});
});

describe("what a check burns in", () => {
	const FLAKY = { version: versionOf(FILE, PARSED, TWO), passes: 0, needed: 100, failed: true };
	const stable = (code = CODE): Ledger => {
		const parsed = parseTests(code);
		return Object.fromEntries(
			parsed.tests.map((own) => [`${FILE}\t${own.pattern}`, { version: versionOf(FILE, parsed, own), passes: 20, needed: 20, failed: false }]),
		);
	};
	const pending = (ledger: Ledger, changed: ParsedTest[], code = CODE, quarantined: { file: string; test: string }[] = []) => {
		const found = unprovenTests({ parsed: new Map([[FILE, parseTests(code)]]), changed: new Map([[FILE, changed]]), ledger, quarantined });
		return { stable: found.stable, unproven: found.unproven.map((own) => `${own.test.name}: ${progress(own)}`) };
	};

	test("new or changed tests until they are stable, then not again; an unchanged one is presumed stable", () => {
		expect(pending({}, [ONE])).toEqual({ stable: 0, unproven: ["one: new or changed, 0 of 20 passes"] });
		const ledger = stable();
		expect(pending(ledger, [ONE, TWO])).toEqual({ stable: 2, unproven: [] });
		ledger[`${FILE}\t${ONE.pattern}`].passes = 12;
		expect(pending(ledger, [ONE, TWO])).toEqual({ stable: 1, unproven: ["one: new or changed, 12 of 20 passes"] });
	});

	test("an edit of the test or of its file's helpers makes it unproven, a comment doesn't", () => {
		const edited = CODE.replace("sol();", "sol(1);");
		expect(pending(stable(edited), [ONE, TWO])).toEqual({ stable: 1, unproven: ["one: new or changed, 0 of 20 passes"] });
		expect(pending(stable(CODE.replace("setupSol()", "setupSol({})")), [ONE, TWO]).unproven).toHaveLength(2);
		expect(pending(stable(`// Why.\n${CODE.replace("sol();", "sol(); /* here */")}`), [ONE, TWO])).toEqual({ stable: 2, unproven: [] });
	});

	test("a test that failed since, though the change doesn't touch it, edited or not", () => {
		const ledger = { [`${FILE}\t${TWO.pattern}`]: FLAKY };
		expect(pending(ledger, []).unproven).toEqual(["two: failed since, 0 of 100 passes"]);
		const edited = CODE.replace('test("two", () => {})', 'test("two", () => { sol(); })');
		expect(pending(ledger, [], edited).unproven).toEqual(["two: failed since, 0 of 100 passes"]);
		expect(pending(ledger, [TWO]).unproven).toEqual(["two: new or changed, failed since, 0 of 100 passes"]);
	});

	test("not a quarantined test: its passes would never be recorded", () => {
		const ledger = { [`${FILE}\t${TWO.pattern}`]: FLAKY };
		expect(pending(ledger, [TWO], CODE, [{ file: FILE, test: "two" }])).toEqual({ stable: 0, unproven: [] });
	});

	test("only the missing passes, together with the tests that miss as many; all of them when not recorded", () => {
		const unproven = [
			{ file: FILE, test: ONE, changed: true, failed: false, passes: 1, needed: 20 },
			{ file: "e2e/b.test.ts", test: TWO, changed: true, failed: false, passes: 1, needed: 20 },
			{ file: FILE, test: TWO, changed: false, failed: true, passes: 1, needed: 100 },
		];
		expect([...byPasses(unproven, true)]).toEqual([
			[19, new Map([[FILE, [ONE]], ["e2e/b.test.ts", [TWO]]])],
			[99, new Map([[FILE, [TWO]]])],
		]);
		expect([...byPasses(unproven, false).keys()]).toEqual([20, 100]);
	});
});

describe("the ledger file", () => {
	const dirs: string[] = [];
	afterEach(() => {
		for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	});

	test("reads back what was written; missing, unreadable or of another version: empty", () => {
		const dir = mkdtempSync(join(tmpdir(), "sol-stability-"));
		dirs.push(dir);
		const path = join(dir, "sub/stability.json");
		expect(readLedger(path)).toEqual({});
		const ledger = { "e2e/a.test.ts\t^one$": after([pass(3), "v1", "A"]) };
		writeLedger(ledger, path);
		expect(readLedger(path)).toEqual(ledger);
		expect(readdirSync(join(dir, "sub"))).toEqual(["stability.json"]); // no partial file left
		for (const text of ["{", "null", '{"version":1}', JSON.stringify({ version: 0, tests: ledger })]) {
			writeFileSync(path, text);
			expect(readLedger(path)).toEqual({});
		}
	});
});
