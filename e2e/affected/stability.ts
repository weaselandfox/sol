// The stability ledger (spec 0 § E): which e2e tests are proven stable, so a new or changed test
// is burned in once and again only when it changes or fails. tools/run.ts records every run in it,
// select.ts burns in what it doesn't call stable. build/e2e-coverage/stability.json (gitignored),
// one per worktree; CI keeps its own in a cache. The rules, and what they can't show:
// docs/fork/e2e-step5.md, "Proving a test stable".

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { COVERAGE } from "./app";
import type { JUnitTest } from "./map";
import { type ParsedFile, type ParsedTest, parseTests } from "./tests";

const LEDGER = join(COVERAGE, "stability.json");
const LEDGER_VERSION = 1;
/** Passes in a row that prove a test stable: all pass by luck 1 time in 20 if it fails 1 in 7. */
export const PASSES = 20;
/** The same for a test that passed and failed on one build: catches one that fails 1 time in 33. */
export const FLAKY_PASSES = 100;
/**
 * More tests than this failing in one run have a shared cause (a broken driver or app, a hung
 * machine, bun killing the app under a whole file), not a flake each. The run is red anyway, and
 * proving all of them again would take longer than a CI job may.
 */
export const MOST_OWN_FAILURES = 10;

export type Entry = {
	/** What was run (`versionOf`): results of another version don't count. */
	version: string;
	/** Passes in a row. */
	passes: number;
	/** Passes it takes to be stable. */
	needed: number;
	/** Failed since it was last stable. */
	failed: boolean;
	/**
	 * The build (app, driver and fixtures: `testedInputs`) this version last passed on, and the one it
	 * last failed on by itself while unproven.
	 */
	passedOn?: string;
	failedOn?: string;
};

/** By `keyOf`. */
export type Ledger = Record<string, Entry>;

export const keyOf = (file: string, test: Pick<ParsedTest, "pattern">) => `${file}\t${test.pattern}`;

/**
 * A hash of the test's source and of what is around it (imports, helpers, the fixture, its own
 * describes), comments left out. Other tests and describes of the file don't count.
 */
export function versionOf(file: string, parsed: ParsedFile, test: Pick<ParsedTest, "pattern">): string {
	const texts = parsed.tests.filter((other) => other.pattern === test.pattern).map((other) => [other.text, parsed.around(other)]);
	return createHash("sha256").update(JSON.stringify([file, texts])).digest("hex").slice(0, 16);
}

/** Empty when there is none, it can't be read or it is from another version: tests are then proven again. */
export function readLedger(path = LEDGER): Ledger {
	if (!existsSync(path)) return {};
	try {
		const { version, tests } = JSON.parse(readFileSync(path, "utf8"));
		return version === LEDGER_VERSION && tests && typeof tests === "object" ? tests : {};
	} catch {
		return {};
	}
}

export function writeLedger(ledger: Ledger, path = LEDGER) {
	mkdirSync(dirname(path), { recursive: true });
	const partial = `${path}.${process.pid}.partial`;
	writeFileSync(partial, `${JSON.stringify({ version: LEDGER_VERSION, tests: ledger }, null, 1)}\n`);
	renameSync(partial, path);
}

// MARK: Recording

type Count = { passes: number; failures: number };

const isProven = (entry: Entry) => !entry.failed && entry.passes >= entry.needed;

/** The entry after `passes` and `failures` more of this version of the test on `app`. */
export function afterRun(entry: Entry | undefined, version: string, { passes, failures }: Count, app: string): Entry {
	const same = entry?.version === version ? entry : undefined;
	// Both on one build: the test is flaky. Failures alone may be the code's fault.
	const flaky = failures > 0 ? passes > 0 || same?.passedOn === app : same?.failedOn === app;
	// Carried over from another version too: that edit is the supposed fix, and has to prove it.
	const needed = flaky ? FLAKY_PASSES : (entry?.needed ?? PASSES);
	const inARow = failures > 0 ? 0 : (same?.passes ?? 0) + passes;
	const stable = inARow >= needed;
	return {
		version,
		passes: inARow,
		needed: stable ? PASSES : needed,
		failed: !stable && (failures > 0 || (entry?.failed ?? false)),
		passedOn: passes > 0 ? app : same?.passedOn,
		// Proven stable closes the case: a later pass on that build says nothing new.
		failedOn: stable ? undefined : failures > 0 ? app : same?.failedOn,
	};
}

/**
 * The entry of a test that failed together with more than MOST_OWN_FAILURES: a proof in progress
 * starts again, anything else stays as it was. So a test that is stable, or presumed so, isn't burned in for it.
 */
export function afterSharedFailure(entry: Entry | undefined): Entry | undefined {
	return entry && !isProven(entry) ? { ...entry, passes: 0 } : entry;
}

/** The patterns of the tests a run-time name can be of. */
function owners(tests: ParsedTest[], name: string): Set<string> {
	// A name written out in full is that test's, also when a loop's pattern matches it. "(unnamed)" is
	// how bun reports a hook that fails.
	const own = tests.filter((test) => test.name === name);
	const matching = own.length > 0 || /(^| )\(unnamed\)$/.test(name) ? own : tests.filter((test) => new RegExp(test.pattern).test(name));
	return new Set(matching.map((test) => test.pattern));
}

/** The patterns of the tests that are quarantined, also those of which only one name is. */
function quarantinedPatterns(tests: ParsedTest[], quarantined: Set<string>): Set<string> {
	return new Set([...quarantined].flatMap((name) => [...owners(tests, name)]));
}

/** How bun ran the tests, beyond what its report says. */
type How = {
	/** How often each test ran (--rerun-each). */
	passes: number;
	/** Whether -t lets this test run. */
	selected: (test: ParsedTest) => boolean;
	/** bun failed for a reason its report doesn't have. */
	unexplained: boolean;
};

/**
 * What the report's cases of one file say per test pattern. A test made in a loop has several names:
 * it passed as often as the name that passed least (a name `-t` left out: 0), and failed as often as
 * all together. A quarantined name doesn't count: it runs apart and never gates; while a loop has
 * one, its other names can fail the test but not prove it. A failure that is
 * no test's own (a hook: setupSol launches the app in one; or `unexplained`, here: by this file) is
 * one of every selected test in the file.
 */
export function countRuns(tests: ParsedTest[], cases: JUnitTest[], quarantined: Set<string>, how: How): Map<string, Count> {
	const names = new Map<string, Count>();
	let fileFailures = 0;
	for (const { name, skipped, failed } of cases) {
		if (quarantined.has(name)) continue;
		if (failed && owners(tests, name).size === 0) {
			fileFailures++;
			continue;
		}
		const count = names.get(name) ?? { passes: 0, failures: 0 };
		if (!skipped) count[failed ? "failures" : "passes"]++;
		names.set(name, count);
	}
	const apart = quarantinedPatterns(tests, quarantined);
	const counts = new Map<string, Count>();
	for (const [name, own] of names) {
		// At most one pass per time the file ran and nothing failed: two tests with the same name don't
		// count double, and a pass before a failing afterAll isn't one.
		const passes = Math.max(0, Math.min(own.passes, how.passes - own.failures - fileFailures));
		for (const pattern of owners(tests, name)) {
			const so = counts.get(pattern);
			counts.set(pattern, { passes: apart.has(pattern) ? 0 : Math.min(so?.passes ?? passes, passes), failures: (so?.failures ?? 0) + own.failures });
		}
	}
	if (fileFailures === 0 && !how.unexplained) return counts;
	const concerned = tests.filter((test) => !test.neverRuns && !apart.has(test.pattern) && how.selected(test));
	for (const pattern of new Set(concerned.map((test) => test.pattern))) {
		const { passes, failures } = counts.get(pattern) ?? { passes: 0, failures: 0 };
		if (failures + fileFailures > 0) counts.set(pattern, { passes, failures: failures + fileFailures });
		else counts.set(pattern, { passes: 0, failures: 1 });
	}
	return counts;
}

/** Whether a test has fewer cases than the file was to run: some of its passes never got to the tests. */
function isShort(cases: JUnitTest[], passes: number): boolean {
	const ran = new Map<string, number>();
	for (const { name } of cases) ran.set(name, (ran.get(name) ?? 0) + 1);
	return [...ran.values()].some((count) => count < passes);
}

/** Only the suite's own files: the tooling's fixtures fail on purpose. */
export const isTestFile = (file: string) => /^e2e\/.*\.test\.ts$/.test(file);

/** The names of the quarantined tests per file, as `bun test -t` sees them. */
export function quarantinedNames(entries: { file: string; test: string }[], file: string): Set<string> {
	return new Set(entries.filter((entry) => entry.file === file).map((entry) => entry.test.split(" > ").join(" ")));
}

/**
 * The ledger after a run: `cases` from its JUnit report (one per pass with --rerun-each),
 * `sources` the test files as they ran, `missing` the files the report should have but hasn't.
 */
export function afterReport(
	ledger: Ledger,
	run: { cases: JUnitTest[]; sources: Map<string, string>; quarantined: { file: string; test: string }[]; app: string; missing: string[] } & How,
): Ledger {
	const results: { key: string; version: string; count: Count }[] = [];
	const files = new Map<string, JUnitTest[]>(run.missing.map((file) => [file, []]));
	for (const testCase of run.cases) files.set(testCase.file, [...(files.get(testCase.file) ?? []), testCase]);
	// A failure the report doesn't have is of the files that didn't load: they are missing or short.
	const short = [...files].filter(([file, cases]) => run.missing.includes(file) || isShort(cases, run.passes)).map(([file]) => file);
	const blamed = new Set(run.unexplained ? (short.length > 0 ? short : files.keys()) : []);
	for (const [file, cases] of files) {
		const source = run.sources.get(file);
		if (source === undefined || !isTestFile(file)) continue;
		const parsed = parseTests(source, file);
		const how = { ...run, unexplained: blamed.has(file) };
		for (const [pattern, count] of countRuns(parsed.tests, cases, quarantinedNames(run.quarantined, file), how)) {
			if (count.passes === 0 && count.failures === 0) continue;
			results.push({ key: keyOf(file, { pattern }), version: versionOf(file, parsed, { pattern }), count });
		}
	}
	const shared = results.filter(({ count }) => count.failures > 0).length > MOST_OWN_FAILURES;
	const next = { ...ledger };
	for (const { key, version, count } of results) {
		const entry = shared && count.failures > 0 ? afterSharedFailure(ledger[key]) : afterRun(ledger[key], version, count, run.app);
		if (entry) next[key] = entry;
	}
	return next;
}

// MARK: What to burn in

export type Unproven = { file: string; test: ParsedTest; changed: boolean; failed: boolean; passes: number; needed: number };

/**
 * The tests to burn in: new or changed ones that aren't stable yet, and any that failed since it
 * was last stable. Others are presumed stable. A test that is quarantined isn't burned in: it can't
 * gate, and its passes aren't recorded. Nor is one made in a loop with only some names quarantined:
 * the source doesn't say whether that leaves it any. `stable`: how many new or changed tests are proven.
 */
export function unprovenTests(options: {
	parsed: Map<string, ParsedFile>;
	changed: Map<string, ParsedTest[]>;
	ledger: Ledger;
	quarantined: { file: string; test: string }[];
}): { unproven: Unproven[]; stable: number } {
	const unproven: Unproven[] = [];
	let stable = 0;
	for (const [file, head] of options.parsed) {
		const changed = new Set((options.changed.get(file) ?? []).map((test) => test.pattern));
		const apart = quarantinedPatterns(head.tests, quarantinedNames(options.quarantined, file));
		for (const test of head.tests) {
			const entry = options.ledger[keyOf(file, test)];
			const failed = entry?.failed ?? false;
			if ((!changed.has(test.pattern) && !failed) || apart.has(test.pattern) || test.neverRuns) continue;
			const passes = entry?.version === versionOf(file, head, test) ? entry.passes : 0;
			const needed = entry?.needed ?? PASSES;
			if (!failed && passes >= needed) stable++;
			else unproven.push({ file, test, changed: changed.has(test.pattern), failed, passes, needed });
		}
	}
	return { unproven, stable };
}

/** Why a test is burned in and how far it is. */
export function progress({ changed, failed, passes, needed }: Unproven): string {
	const why = [...(changed ? ["new or changed"] : []), ...(failed ? ["failed since"] : [])];
	return `${why.join(", ")}, ${passes} of ${needed} passes`;
}

/** The tests by how many passes they still need; all of them when the runs aren't `recorded`. */
export function byPasses(unproven: Unproven[], recorded: boolean): Map<number, Map<string, ParsedTest[]>> {
	const groups = new Map<number, Map<string, ParsedTest[]>>();
	for (const { file, test, passes, needed } of unproven) {
		const count = recorded ? needed - passes : needed;
		const group = groups.get(count) ?? new Map<string, ParsedTest[]>();
		group.set(file, [...(group.get(file) ?? []), test]);
		groups.set(count, group);
	}
	return groups;
}
