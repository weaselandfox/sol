// The stability ledger (e2e/affected/stability.ts): when a test counts as proven, what a run's
// report adds to it, and which tests a check burns in. No app, no e2e run.

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildInputs, knownApp, readStamp, testedInputs } from "../affected/app";
import type { JUnitTest } from "../affected/map";
import {
	afterReport,
	afterRun,
	afterSharedFailure,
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
import { record } from "./run";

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

	test("a shared failure doesn't erase one the test had by itself on that build", () => {
		const alone = after([fail(1), "v1", "A"]);
		const shared = afterSharedFailure(alone) as Entry;
		expect(shared).toMatchObject({ passes: 0, needed: 20, failed: true });
		expect(afterRun(shared, "v1", pass(20), "A")).toMatchObject({ passes: 20, needed: 100, failed: true });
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
/** A run without anything special: every test selected, bun's result in its report. */
const PLAIN = { missing: [], passes: 100, selected: () => true, unexplained: false };
const times = (count: number, testCase: JUnitTest) => Array.from({ length: count }, () => testCase);

describe("recording a run", () => {
	const recorded = (cases: JUnitTest[], quarantined: { file: string; test: string }[] = [], ledger: Ledger = {}, passes = 100) =>
		afterReport(ledger, { ...PLAIN, cases, sources: new Map([[FILE, CODE]]), quarantined, app: "A", passes });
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
			afterReport(ledger, { ...PLAIN, cases: names.flatMap((name, i) => times(cases, ran(name, i < failing ? "fail" : "pass"))), sources, quarantined: [], app: "A" });
		const needed = (ledger: Ledger) => names.map((name) => ledger[`${FILE}\t^${name}$`].needed);

		test("10: each is flaky by itself, before or after a pass on the same build", () => {
			const flaky = names.map((_, i) => (i < 10 ? 100 : 20));
			expect(needed(run(run({}, 0), 10))).toEqual(flaky);
			expect(needed(run(run({}, 10), 0))).toEqual(flaky);
		});

		test("11: a shared cause; a proof in progress starts again, not at 100, not after a pass on that build either", () => {
			const failed = run(run({}, 0), 11);
			expect(failed[`${FILE}\t^t0$`]).toMatchObject({ passes: 0, needed: 20, failed: false });
			const passed = run(failed, 0);
			expect(needed(passed)).toEqual(names.map(() => 20));
			expect(passed[`${FILE}\t^t0$`]).toMatchObject({ passes: 1, failed: false });
		});

		test("11: what was proven stays proven, what had no entry gets none; nothing is burned in but new or changed tests", () => {
			const proven = run({}, 0, 20);
			const parsed = new Map([[FILE, parseTests(sources.get(FILE) as string)]]);
			const [t0] = parsed.get(FILE)?.tests ?? [];
			const pending = (ledger: Ledger, changed: ParsedTest[]) =>
				unprovenTests({ parsed, changed: new Map([[FILE, changed]]), ledger, quarantined: [] }).unproven.map((own) => own.test.name);
			const stays = run(proven, 11);
			expect(stays[`${FILE}\t^t0$`]).toEqual(proven[`${FILE}\t^t0$`]);
			expect(pending(stays, [t0])).toEqual([]);
			expect(Object.keys(run({}, 11))).toEqual([`${FILE}\t^t11$`]);
			expect(pending(run({}, 11), [t0])).toEqual(["t0"]);
			expect(pending(run(run({}, 0), 11), [])).toEqual([]); // one pass on record: presumed stable
		});

		test("a test that needed 100 already still does", () => {
			const flaky = run(run({}, 0), 1);
			expect(needed(run(run(flaky, 11), 0))).toEqual(names.map((_, i) => (i === 0 ? 100 : 20)));
		});

		test("tests are counted, not their passes: one that fails 11 times over is one", () => {
			expect(needed(run(run({}, 0), 1, 11))[0]).toBe(100);
		});
	});

	test("two tests with one name don't count double", () => {
		expect(entry(recorded(times(20, ran("one")), [], {}, 10), ONE).passes).toBe(10);
		// One of the two always fails: that is no pass and failure of one test.
		expect(entry(recorded([ran("one"), ran("one", "fail")], [], {}, 1), ONE)).toMatchObject({ passes: 0, needed: 20, failed: true });
	});

	test("a name written out in full isn't also a loop's", () => {
		const code = `${CODE}test("row of its own", () => {});`;
		const cases = [ran("row 1"), ran("row 2"), ran("row of its own", "fail")];
		const ledger = afterReport({}, { ...PLAIN, cases, sources: new Map([[FILE, code]]), quarantined: [], app: "A" });
		expect(entry(ledger, ROWS)).toMatchObject({ passes: 1, failed: false });
	});

	test("a quarantined test, which the blocking run leaves out, doesn't count", () => {
		const quarantined = [{ file: FILE, test: "row 2" }];
		expect(recorded([ran("row 1"), ran("row 2", "skip")], quarantined)).toEqual({});
	});

	test("a loop's test with a quarantined name isn't proven by its other names, but they can fail it", () => {
		const quarantined = [{ file: FILE, test: "row 2" }];
		const flaky = recorded([ran("row 1"), ran("row 1"), ran("row 2"), ran("row 2", "fail")]);
		expect(entry(flaky, ROWS)).toMatchObject({ passes: 0, needed: 100, failed: true });
		expect(recorded([...times(100, ran("row 1")), ran("row 2", "skip")], quarantined, flaky)).toEqual(flaky);
		expect(entry(recorded([ran("row 1", "fail"), ran("row 2", "skip")], quarantined), ROWS)).toMatchObject({ passes: 0, failed: true });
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
		expect(afterReport({}, { ...run, ...PLAIN, cases: [ran("one", "fail", fixture)], sources: new Map([[fixture, CODE]]) })).toEqual({});
		expect(afterReport({}, { ...run, ...PLAIN, cases: [ran("one")], sources: new Map() })).toEqual({});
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

	test("a new describe leaves the file's other tests proven; what is in a test's own describe counts", () => {
		const inner = 'describe("d", () => {\n\tbeforeEach(prepare);\n\ttest("in", () => {});\n});\n';
		const version = (code: string, name: string) => {
			const parsed = parseTests(code);
			return versionOf(FILE, parsed, parsed.tests.find((own) => own.name === name) as ParsedTest);
		};
		const added = `${CODE}${inner}`;
		expect(version(added, "one")).toBe(version(CODE, "one"));
		expect(version(`${added}describe("e", () => { const x = 1; test("other", () => {}); });`, "d in")).toBe(version(added, "d in"));
		expect(version(added.replace('test("in"', 'test("more", () => {}); test("in"'), "d in")).toBe(version(added, "d in"));
		expect(version(added.replace("prepare", "prepareAll"), "d in")).not.toBe(version(added, "d in"));
		expect(version(added.replace("setupSol()", "setupSol({})"), "d in")).not.toBe(version(added, "d in"));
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

	test("not a loop's test with a quarantined name either: maybe nothing of it is left to run", () => {
		expect(pending({}, [ONE, ROWS], CODE, [{ file: FILE, test: "row 1" }]).unproven).toEqual(["one: new or changed, 0 of 20 passes"]);
	});

	test("not a skipped test", () => {
		const code = 'test.skip("one", () => {});\ndescribe.skip("d", () => { test("in", () => {}); });\ntest("two", () => {});\n';
		expect(pending({}, parseTests(code).tests, code).unproven).toEqual(["two: new or changed, 0 of 20 passes"]);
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

// Real reports of bun: what it leaves out of them is the point.
describe("runs that fail outside a test", () => {
	const dirs: string[] = [];
	afterEach(() => {
		for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	});

	/** Counts in a file how often the test file was loaded: `n` is 1 in the first pass. */
	const COUNTER = `import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, test } from "bun:test";
const n = existsSync("n") ? Number(readFileSync("n", "utf8")) + 1 : 1;
writeFileSync("n", String(n));
const failIn = (pass: number) => { if (n === pass) throw new Error("on purpose"); };
`;
	const TESTS = 'test("one", () => {});\ntest("two", () => {});\n';

	/** Runs these test files with bun in a folder of their own, records it, and returns the ledger. */
	async function recorded(files: Record<string, string>, { passes = 1, pattern = undefined as string | undefined, runs = 1, ledger = "" } = {}) {
		const dir = mkdtempSync(join(tmpdir(), "sol-stability-run-"));
		dirs.push(dir);
		mkdirSync(join(dir, "e2e"));
		for (const [file, code] of Object.entries(files)) writeFileSync(join(dir, file), code);
		const path = ledger || join(dir, "stability.json");
		const before = new Map(Object.entries(files));
		let status = 0;
		let why: string | null = null;
		for (let run = 0; run < runs; run++) {
			const junit = join(dir, `junit-${run}.xml`);
			const bunArgs = ["--rerun-each", String(passes), ...Object.keys(files)];
			const bun = Bun.spawnSync(["bun", "test", "--reporter=junit", `--reporter-outfile=${junit}`, ...(pattern ? ["-t", pattern] : []), ...bunArgs], {
				cwd: dir,
				stdout: "pipe",
				stderr: "pipe",
			});
			status = bun.exitCode;
			why = await record(
				{ status, output: `${bun.stdout}${bun.stderr}`, junit, app: "A", before, quarantined: [], options: { bunArgs, paths: Object.keys(files) }, pattern },
				{ appNow: () => "A", sourcesNow: () => before, ledger: path },
			);
		}
		const entries = readLedger(path);
		return { status, why, ledger: Object.fromEntries(Object.entries(entries).map(([key, entry]) => [key.replace(/^e2e\/(.*)\.test\.ts\t\^(.*)\$$/, "$1 $2"), entry])) };
	}

	const FLAKY = { passes: 0, needed: 100, failed: true };
	const BROKEN = { passes: 0, needed: 20, failed: true };

	test("a beforeAll or afterAll that fails in one pass of 21: every test of the file is flaky, the other file's isn't", async () => {
		for (const hook of ["beforeAll", "afterAll"]) {
			const files = { "e2e/a.test.ts": `${COUNTER}${hook}(() => failIn(3));\n${TESTS}`, "e2e/b.test.ts": 'import { test } from "bun:test";\ntest("b", () => {});\n' };
			const { status, ledger } = await recorded(files, { passes: 21 });
			expect(status).toBe(1);
			expect(ledger).toMatchObject({ "a one": FLAKY, "a two": FLAKY, "b b": { passes: 21, failed: false } });
		}
	});

	test("a beforeAll that fails in a single run, when the report has no test of the file: flaky once it passes", async () => {
		const files = { "e2e/a.test.ts": `${COUNTER}beforeAll(() => failIn(1));\n${TESTS}` };
		expect((await recorded(files)).ledger).toMatchObject({ "a one": BROKEN, "a two": BROKEN });
		expect((await recorded(files, { runs: 2 })).ledger).toMatchObject({ "a one": { ...FLAKY, passes: 1 }, "a two": { ...FLAKY, passes: 1 } });
		// Only what -t selected.
		expect(Object.keys((await recorded(files, { pattern: "^(?:one)$" })).ledger)).toEqual(["a one"]);
	});

	test("a hook's failure counts for a loop's test, whose names -t can't be matched with, not for a skipped one", async () => {
		const more = 'for (const n of [1, 2]) test(`row ${n}`, () => {});\ntest.skip("later", () => {});\n';
		const files = { "e2e/a.test.ts": `${COUNTER}beforeAll(() => failIn(1));\n${TESTS}${more}` };
		expect(Object.keys((await recorded(files, { pattern: "row 1" })).ledger)).toEqual(["a row .*"]);
		expect(Object.keys((await recorded(files)).ledger)).toEqual(["a one", "a two", "a row .*"]);
	});

	test("an afterAll that always fails is no pass and failure on one build", async () => {
		expect((await recorded({ "e2e/a.test.ts": `${COUNTER}afterAll(() => { throw new Error("always"); });\n${TESTS}` }, { passes: 3 })).ledger).toMatchObject({ "a one": BROKEN });
	});

	test("a file that throws while loading in one pass: the report has only passes, of too few of its tests; the other file's count", async () => {
		const files = { "e2e/a.test.ts": `${COUNTER}failIn(3);\n${TESTS}`, "e2e/b.test.ts": 'import { test } from "bun:test";\ntest("b", () => {});\n' };
		const { status, ledger } = await recorded(files, { passes: 21 });
		expect(status).toBe(1);
		expect(ledger).toMatchObject({ "a one": BROKEN, "a two": BROKEN, "b b": { passes: 21, failed: false } });
		expect((await recorded(files, { passes: 21, pattern: "^(?:one|b)$" })).ledger).toMatchObject({ "a one": BROKEN, "b b": { passes: 21, failed: false } });
	});

	test("the same next to a test that fails, which would explain bun's exit code", async () => {
		const files = { "e2e/a.test.ts": `${COUNTER}failIn(3);\n${TESTS}`, "e2e/b.test.ts": 'import { test } from "bun:test";\ntest("b", () => { throw new Error("b"); });\n' };
		expect((await recorded(files, { passes: 21 })).ledger).toMatchObject({ "a one": BROKEN, "a two": BROKEN, "b b": BROKEN });
	});

	test("a file that throws while loading in a single run isn't in the report: its tests failed too", async () => {
		const broken = { "e2e/a.test.ts": `${COUNTER}failIn(1);\n${TESTS}` };
		expect((await recorded(broken)).ledger).toMatchObject({ "a one": BROKEN, "a two": BROKEN });
		const files = { ...broken, "e2e/b.test.ts": 'import { test } from "bun:test";\ntest("b", () => {});\n' };
		expect((await recorded(files)).ledger).toMatchObject({ "a one": BROKEN, "a two": BROKEN, "b b": { passes: 1, failed: false } });
	});

	test("a red run that says nothing about why, with every file complete: all its tests failed", () => {
		const other = "e2e/b.test.ts";
		const sources = new Map([[FILE, CODE], [other, 'test("b", () => {});']]);
		const ledger = afterReport({}, { ...PLAIN, passes: 1, unexplained: true, cases: [ran("one"), ran("b", "pass", other)], sources, quarantined: [], app: "A" });
		expect(ledger[`${FILE}\t^one$`]).toMatchObject(BROKEN);
		expect(ledger[`${other}\t^b$`]).toMatchObject(BROKEN);
	});

	test("results that can't be saved: says why instead of failing the run", async () => {
		const file = join(tmpdir(), `sol-stability-file-${process.pid}`);
		writeFileSync(file, "");
		try {
			const { why } = await recorded({ "e2e/a.test.ts": `${COUNTER}${TESTS}` }, { ledger: join(file, "stability.json") });
			expect(why).toMatch(/ENOTDIR|EEXIST/);
		} finally {
			rmSync(file, { force: true });
		}
	});

	test("a red run that can't be recorded says why; a green one on an unknown app needn't", async () => {
		const junit = join(tmpdir(), "sol-no-such-junit.xml");
		expect(existsSync(junit)).toBe(false);
		const run = { status: 1, output: "", junit, app: "A" as string | null, before: new Map([[FILE, CODE]]), quarantined: [], options: { bunArgs: [FILE], paths: [FILE] } };
		expect(await record(run)).toContain("no JUnit report");
		expect(await record({ ...run, app: null })).toContain("isn't known to be built");
		expect(await record({ ...run, app: null, status: 0 })).toBeNull();
	});
});

test("a build stamp that can't be read counts as none", () => {
	const dir = mkdtempSync(join(tmpdir(), "sol-stamp-"));
	try {
		const path = join(dir, "build-stamp.json");
		expect(readStamp(path)).toEqual({});
		for (const text of ["", "{", "null"]) {
			writeFileSync(path, text);
			expect(readStamp(path)).toEqual({});
		}
		writeFileSync(path, '{"inputs":"x","app":1}');
		expect(readStamp(path)).toEqual({ inputs: "x", app: 1 });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
