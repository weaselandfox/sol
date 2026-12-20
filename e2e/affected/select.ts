// Change-based test selection (spec 0 § D), run by scripts/test-affected.sh: picks the e2e
// tests a change can affect through the per-test coverage map (map.ts), runs them with the
// unit tests bun finds for the change, and burns in new or changed tests. How to use it and
// why it decides as it does: docs/fork/e2e-step4.md.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CoverageRecord } from "../driver/coverage";
import {
	buildMap,
	type CoverageMap,
	junitTests,
	MAP_VERSION,
	mappedFiles,
	REPO,
	readMap,
	writeMap,
} from "./map";
import { changedTests, type ParsedTest, parseTests } from "./tests";

const USAGE = `Usage: scripts/test-affected.sh [--base <ref>] [--plan] [--full] [--no-build]
       scripts/test-affected.sh --changed-tests [--base <ref>]

Runs the tests a change can affect: unit tests (bun test --changed), the e2e tests whose
recorded coverage meets the changed files, the @smoke set, and new or changed tests, which
then run 20 times more (burn-in). Changes are the diff against the merge base with
origin/main plus uncommitted and untracked files.

  --base <ref>     compare against <ref> instead of the merge base with origin/main
  --plan           print what would run and why, run nothing
  --full           run every e2e test (and rebuild the coverage map)
  --no-build       don't build the E2E app: test the one in build/ (e2e skipped if none;
                   no map is built from an app that may be older than the sources)
  --changed-tests  print the new or changed tests since the base, one per line:
                   <file> TAB <test name> TAB <bun test -t pattern>; nothing else
  --check          as called by scripts/check.sh: other arguments are check.sh's own and
                   ignored, and the unit tests are left to check.sh`;

const COVERAGE = join(REPO, "build/e2e-coverage");
const MAP = join(COVERAGE, "map.json");
const RUN = join(COVERAGE, "run");
const STAMP = join(COVERAGE, "build-stamp.json");
const APP = process.env.SOL_E2E_APP ?? join(REPO, "build/Build/Products/E2E/sol-e2e.app/Contents/MacOS/sol-e2e");
const BURN_IN = 20;

// MARK: git

function git(args: string[]): string {
	const result = Bun.spawnSync(["git", ...args], { cwd: REPO, stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString().trim()}`);
	return result.stdout.toString();
}

function lines(text: string): string[] {
	return text.split("\n").filter(Boolean);
}

/** Paths from a `git … -z` listing (unquoted, so non-ASCII names come through as they are). */
function paths(text: string): string[] {
	return text.split("\0").filter(Boolean);
}

/** Files at `ref`, or null if it has none at that path. */
function showAt(ref: string, path: string): string | null {
	const result = Bun.spawnSync(["git", "show", `${ref}:${path}`], { cwd: REPO, stdout: "pipe", stderr: "pipe" });
	return result.exitCode === 0 ? result.stdout.toString() : null;
}

export type Change = { path: string; deleted: boolean };

/** Committed since `base`, staged, unstaged and untracked; a rename is a delete and an add. */
function changes(base: string): Change[] {
	const found = new Map<string, Change>();
	const diff = paths(git(["diff", "--name-status", "-z", "--no-renames", base]));
	for (let i = 0; i + 1 < diff.length; i += 2) found.set(diff[i + 1], { path: diff[i + 1], deleted: diff[i] === "D" });
	for (const path of paths(git(["ls-files", "-z", "--others", "--exclude-standard"]))) {
		found.set(path, { path, deleted: false });
	}
	return [...found.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/** Whether `ref` names a commit in this repository. */
function isCommit(ref: string): boolean {
	return Bun.spawnSync(["git", "cat-file", "-e", `${ref}^{commit}`], { cwd: REPO, stderr: "pipe" }).exitCode === 0;
}

// MARK: What a changed file means

export type Kind = "docs" | "infra" | "test" | "unit" | "code" | "none";

const INFRA: [RegExp, string][] = [
	[/^(package\.json|bun\.lock|bunfig\.toml|mise\.toml|Gemfile(\.lock)?)$/, "toolchain or dependencies"],
	[/^(babel|metro|tailwind)\.config\.js$|^app\.json$|^index\.js$/, "JS build config"],
	[/(^|\/)tsconfig[^/]*\.json$/, "TypeScript config"],
	[/^patches\//, "patched dependency"],
	[/^macos\/(Podfile(\.lock)?|\.xcode\.env)$|\.(pbxproj|xcscheme|xcconfig)$|\.xcworkspace\//, "Xcode project or pods"],
	[/^macos\/sol-macOS\/Testing\/|^src\/testing\//, "test bridge"],
	[/^e2e\/(driver|fixtures|affected)\//, "e2e driver, fixtures or selection"],
	[/^scripts\/(test-affected|e2e-build)\.sh$/, "selection or E2E build script"],
];

/** What a change to `path` means for the tests, and why. */
export function classify(path: string): { kind: Kind; why: string } {
	for (const [pattern, why] of INFRA) if (pattern.test(path)) return { kind: "infra", why };
	if (/^e2e\/.*\.test\.ts$/.test(path)) return { kind: "test", why: "test file" };
	if (/^e2e\/.*\.ts$/.test(path)) return { kind: "infra", why: "e2e helper" };
	if (/\.md$|^docs\/|^LICENSE$|^Header\.jpg$/.test(path)) return { kind: "docs", why: "docs" };
	if (/^src\/.*\.test\.[jt]sx?$/.test(path)) return { kind: "unit", why: "unit test" };
	if (/^src\/.*\.d\.ts$/.test(path)) return { kind: "none", why: "type declarations" };
	if (/^(src|macos)\//.test(path)) return { kind: "code", why: "app code" };
	return { kind: "none", why: "not part of the app or its tests" };
}

const ACCEPTANCE_LINE = /^\s*"(e2e\/acceptance\/spec-\d\d\.test\.ts)",?\s*$/;

/**
 * A bunfig.toml change that only removes acceptance files from `pathIgnorePatterns` (a spec's
 * PR turning its tests on): the files it turns on. Null for any other change.
 */
export function acceptanceTurnedOn(diff: string): string[] | null {
	const turnedOn: string[] = [];
	for (const line of diff.split("\n")) {
		if (/^(\+\+\+|---|@@|diff |index |new file|deleted file)/.test(line) || line === "") continue;
		if (line[0] !== "-") return null;
		const file = line.slice(1).match(ACCEPTANCE_LINE)?.[1];
		if (!file) return null;
		turnedOn.push(file);
	}
	return turnedOn;
}

/** bunfig.toml's `pathIgnorePatterns` (the acceptance files of specs not built yet). */
export function ignoredPatterns(bunfig: string): string[] {
	const list = bunfig.match(/pathIgnorePatterns\s*=\s*\[([^\]]*)\]/)?.[1] ?? "";
	return [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

// MARK: The plan

type Picked = { test: ParsedTest; reasons: Set<string> };

type Plan = {
	base: string;
	map: CoverageMap | null;
	changes: { path: string; note: string }[];
	/** Code and infra files changed since the map was built that aren't in `changes`. */
	drift: { path: string; note: string }[];
	/** Why everything runs; empty when a selection runs. */
	full: string[];
	/** The selected tests by file, in head order. */
	tests: Map<string, Picked[]>;
	/** New or changed tests (and turned-on acceptance files), for the burn-in. */
	burnIn: Map<string, ParsedTest[]>;
	notes: string[];
	total: number;
};

function makePlan(base: string, forceFull: boolean): Plan {
	const map = readMap(MAP);
	const changed = changes(base);
	const full: string[] = [];
	if (forceFull) full.push("--full");
	if (!map) full.push(existsSync(MAP) ? `the map is from another version (want ${MAP_VERSION})` : "no coverage map yet");
	else if (!isCommit(map.commit)) full.push(`the map's commit ${map.commit.slice(0, 9)} is not in this repository`);
	const messages = lines(git(["log", "--format=%H %s%n%b", `${base}..HEAD`]));
	if (messages.some((line) => line.includes("[full-e2e]"))) full.push("a commit message says [full-e2e]");

	const bunfig = readFileSync(join(REPO, "bunfig.toml"), "utf8");
	const ignored = ignoredPatterns(bunfig).map((pattern) => new Bun.Glob(pattern));
	const isIgnored = (path: string) => ignored.some((glob) => glob.match(path));
	const testFiles = paths(git(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "e2e"]))
		.filter((path) => /\.test\.ts$/.test(path) && existsSync(join(REPO, path)) && !isIgnored(path))
		.filter((path) => !path.startsWith("e2e/affected/")) // the selection's own tests (no app)
		.sort();
	const parsed = new Map(testFiles.map((file) => [file, parseTests(readFileSync(join(REPO, file), "utf8"), file)]));
	const total = [...parsed.values()].reduce((sum, file) => sum + file.tests.length, 0);

	const tests = new Map<string, Picked[]>();
	const pick = (file: string, test: ParsedTest, reason: string) => {
		const picked = tests.get(file) ?? [];
		const found = picked.find((entry) => entry.test.pattern === test.pattern);
		if (found) found.reasons.add(reason);
		else picked.push({ test, reasons: new Set([reason]) });
		tests.set(file, picked);
	};
	const burnIn = new Map<string, ParsedTest[]>();
	const notes: string[] = [];
	const known = map ? mappedFiles(map) : new Set<string>();
	const changedCode: string[] = [];
	const changeNotes: { path: string; note: string }[] = [];

	for (const change of changed) {
		const { kind, why } = classify(change.path);
		let note = why;
		if (kind === "infra") {
			const turnedOn =
				change.path === "bunfig.toml" ? acceptanceTurnedOn(git(["diff", "-U0", base, "--", "bunfig.toml"])) : null;
			if (turnedOn && turnedOn.length > 0) {
				note = `turns on ${turnedOn.join(", ")}`;
				for (const file of turnedOn) {
					const head = parsed.get(file);
					if (head) burnIn.set(file, head.tests);
				}
			} else {
				full.push(`${change.path} changed (${why})`);
			}
		} else if (kind === "test") {
			if (change.deleted) note = "test file, deleted";
			else if (isIgnored(change.path)) note = "test file, ignored by bunfig.toml (not run)";
			else {
				const { tests: newOrChanged, whole } = changedTests(
					showAt(base, change.path),
					readFileSync(join(REPO, change.path), "utf8"),
				);
				note = whole
					? `test file: all ${newOrChanged.length} tests new or changed`
					: `test file: ${newOrChanged.length} new or changed`;
				if (newOrChanged.length > 0) burnIn.set(change.path, newOrChanged);
			}
		} else if (kind === "code") {
			changedCode.push(change.path);
			if (map && !known.has(change.path)) {
				full.push(`${change.path} is not in the map`);
				note = "app code, not in the map";
			}
		}
		changeNotes.push({ path: change.path, note });
	}

	// The map records the tree it was built from; code changed since then (a merge of main,
	// a commit made after the run) may have changed what the tests run, so it counts too.
	const drift: { path: string; note: string }[] = [];
	if (map && isCommit(map.commit)) {
		const since = new Set([...changes(map.commit).map((change) => change.path), ...map.uncommitted]);
		for (const path of [...since].sort()) {
			if (changed.some((change) => change.path === path)) continue;
			const { kind, why } = classify(path);
			if (kind === "infra") {
				full.push(`${path} changed since the map was built (${why})`);
				drift.push({ path, note: why });
			} else if (kind === "code") {
				changedCode.push(path);
				if (!known.has(path)) full.push(`${path} changed since the map was built and is not in the map`);
				drift.push({ path, note: known.has(path) ? "app code" : "app code, not in the map" });
			}
		}
	}

	// The tests: smoke always, new or changed ones, and what the map says the code reaches.
	for (const [file, head] of parsed) for (const test of head.tests) if (test.name.includes("@smoke")) pick(file, test, "smoke");
	for (const [file, list] of burnIn) for (const test of list) pick(file, test, "new or changed");
	if (map && changedCode.length > 0) {
		const changedSet = new Set(changedCode);
		// What the app ran while starting (module top levels, constructors, and a relaunch's
		// start) counts for every test in the file: each test runs on what it set up.
		const meets = (files: string[]) => files.filter((file) => changedSet.has(file));
		const short = (files: string[]) =>
			files.length <= 2 ? files.join(", ") : `${files.slice(0, 2).join(", ")} +${files.length - 2}`;
		for (const [file, head] of parsed) {
			const coverage = map.files[file];
			if (coverage === null) {
				for (const test of head.tests) pick(file, test, "collects no coverage (launches its own apps); code changed");
				continue;
			}
			if (coverage === undefined) {
				for (const test of head.tests) pick(file, test, "not in the map yet; code changed");
				continue;
			}
			const atLaunch = meets(coverage.launch);
			const names = Object.keys(coverage.tests);
			for (const test of head.tests) {
				if (atLaunch.length > 0) pick(file, test, `launch runs ${short(atLaunch)}`);
				const pattern = new RegExp(test.pattern);
				const mapped = names.filter((name) => pattern.test(name));
				if (mapped.length === 0) {
					pick(file, test, "not in the map yet; code changed");
					continue;
				}
				const ran = meets([...new Set(mapped.flatMap((name) => coverage.tests[name]))]);
				if (ran.length > 0) pick(file, test, `runs ${short(ran)}`);
			}
		}
	}
	// Head order within each file.
	for (const [file, picked] of tests) {
		const order = (parsed.get(file)?.tests ?? []).map((test) => test.pattern);
		picked.sort((a, b) => order.indexOf(a.test.pattern) - order.indexOf(b.test.pattern));
	}
	if (changed.length === 0) notes.push("no changes: smoke only");
	else if (drift.length === 0 && changeNotes.every((change) => classify(change.path).kind === "docs")) {
		notes.push("docs only: smoke only");
	}
	return { base, map, changes: changeNotes, drift, full, tests, burnIn, notes, total };
}

// MARK: Printing

function printPlan(plan: Plan) {
	const short = (sha: string) => sha.slice(0, 9);
	const map = plan.map
		? `map built at ${short(plan.map.commit)}${plan.map.uncommitted.length > 0 ? " (with uncommitted changes)" : ""} on ${plan.map.builtAt.slice(0, 16).replace("T", " ")} UTC`
		: "no map";
	console.log(`base ${short(plan.base)}; ${map}`);
	console.log(`changes (${plan.changes.length}):`);
	const width = Math.min(60, Math.max(0, ...plan.changes.map((change) => change.path.length)));
	for (const change of plan.changes) console.log(`  ${change.path.padEnd(width)}  ${change.note}`);
	if (plan.drift.length > 0) {
		console.log(`also changed since the map was built (${plan.drift.length}):`);
		for (const change of plan.drift) console.log(`  ${change.path.padEnd(width)}  ${change.note}`);
	}
	for (const note of plan.notes) console.log(note);
	if (plan.full.length > 0) {
		console.log(`run: all ${plan.total} e2e tests, and rebuild the map. Full run because:`);
		for (const why of plan.full) console.log(`  ${why}`);
	} else {
		const count = [...plan.tests.values()].reduce((sum, picked) => sum + picked.length, 0);
		console.log(`run: ${count} of ${plan.total} e2e tests in ${plan.tests.size} files`);
		for (const [file, picked] of plan.tests) {
			console.log(`  ${file}`);
			for (const { test, reasons } of picked) console.log(`    ${test.name}  ← ${[...reasons].join("; ")}`);
		}
	}
	const burnIn = [...plan.burnIn.values()].reduce((sum, list) => sum + list.length, 0);
	console.log(burnIn > 0 ? `burn-in (${BURN_IN}×): ${burnIn} new or changed tests` : "burn-in: no new or changed tests");
	for (const [file, list] of plan.burnIn) for (const test of list) console.log(`  ${file}  ${test.name}`);
}

// MARK: Running

async function run(cmd: string[], env: Record<string, string> = {}): Promise<number> {
	console.log(`$ ${cmd.map((arg) => (/^[\w./=@:-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, "'\\''")}'`)).join(" ")}`);
	const child = Bun.spawn(cmd, { cwd: REPO, env: { ...process.env, ...env }, stdio: ["inherit", "inherit", "inherit"] });
	return await child.exited;
}

/**
 * `bun test` arguments for these tests: the files and, unless every test in them runs, one
 * name filter (`-t` applies to all the files, so a name another file shares runs there too).
 */
function testArgs(tests: Map<string, ParsedTest[]>): string[] {
	const files = [...tests.keys()];
	const all = files.every(
		(file) => (tests.get(file)?.length ?? 0) >= parseTests(readFileSync(join(REPO, file), "utf8")).tests.length,
	);
	if (all) return files;
	const names = [...new Set([...tests.values()].flat().map((test) => test.pattern.slice(1, -1)))];
	return [...files, "-t", `^(?:${names.join("|")})$`];
}

/** A hash of what goes into the E2E app, so an unchanged tree isn't built twice. */
function buildInputs(): string {
	const inputs = ["src", "macos", "index.js", "app.json", "package.json", "bun.lock", "babel.config.js", "metro.config.js", "tailwind.config.js", "patches", "scripts/e2e-build.sh"];
	const untracked = paths(git(["ls-files", "-z", "--others", "--exclude-standard", "--", ...inputs]));
	return createHash("sha256")
		.update(git(["ls-tree", "-r", "HEAD", "--", ...inputs]))
		.update(git(["diff", "HEAD", "--binary", "--", ...inputs]))
		.update(untracked.length > 0 ? git(["hash-object", "--", ...untracked]) + untracked.join("\n") : "")
		.digest("hex");
}

function appTime(): number {
	return existsSync(APP) ? statSync(APP).mtimeMs : 0;
}

/**
 * Builds the E2E app unless the last build here had the same inputs. With --no-build, or an
 * app from $SOL_E2E_APP, tests what is there: "stale" when it may be older than the sources
 * (it is tested, but no map is built from it).
 */
async function ensureApp(build: boolean): Promise<"ok" | "stale" | "failed" | "missing"> {
	if (process.env.SOL_E2E_APP) {
		if (appTime() > 0) return "stale"; // built elsewhere: its sources are unknown
		console.log(`SOL_E2E_APP is set, but there is no app at ${APP}`);
		return "failed";
	}
	if (appTime() === 0 && !build) return "missing";
	const inputs = buildInputs();
	const stamp = existsSync(STAMP) ? JSON.parse(readFileSync(STAMP, "utf8")) : {};
	const fresh = stamp.inputs === inputs && stamp.app === appTime();
	if (!build) {
		if (fresh) return "ok";
		console.log("warning: --no-build, and the E2E app may be older than these changes");
		return "stale";
	}
	if (fresh) {
		console.log("E2E app up to date (same inputs as its last build)");
		return "ok";
	}
	if ((await run(["./scripts/e2e-build.sh"])) !== 0) return "failed";
	mkdirSync(COVERAGE, { recursive: true });
	writeFileSync(STAMP, `${JSON.stringify({ inputs, app: appTime() })}\n`);
	return "ok";
}

/** Every e2e test, collecting coverage; a passing run rebuilds the map unless the app may be stale. */
async function fullRun(writesMap: boolean): Promise<number> {
	rmSync(RUN, { recursive: true, force: true });
	mkdirSync(RUN, { recursive: true });
	const junit = join(RUN, "junit.xml");
	const status = await run(["bun", "test", "e2e", "--reporter=junit", `--reporter-outfile=${junit}`], {
		SOL_E2E_COVERAGE_DIR: RUN,
	});
	if (status !== 0) {
		console.log("map not rebuilt: the full run failed");
		return status;
	}
	if (!writesMap) {
		console.log("map not rebuilt: the app may be older than the sources (--no-build or SOL_E2E_APP)");
		return 0;
	}
	const records = lines(readFileSync(join(RUN, "records.jsonl"), "utf8")).map((line) => JSON.parse(line) as CoverageRecord);
	const commit = git(["rev-parse", "HEAD"]).trim();
	const uncommitted = [
		...paths(git(["diff", "--name-only", "-z", "HEAD"])),
		...paths(git(["ls-files", "-z", "--others", "--exclude-standard"])),
	].sort();
	const started = performance.now();
	const map = await buildMap({ records, junit: junitTests(readFileSync(junit, "utf8")), app: APP, commit, uncommitted });
	writeMap(MAP, map);
	const tests = Object.values(map.files).reduce((sum, file) => sum + Object.keys(file?.tests ?? {}).length, 0);
	console.log(
		`map rebuilt: ${tests} tests, ${mappedFiles(map).size} source files, at ${commit.slice(0, 9)}${uncommitted.length > 0 ? " plus uncommitted changes" : ""} (${((performance.now() - started) / 1000).toFixed(1)} s): ${MAP.slice(REPO.length + 1)}`,
	);
	return 0;
}

async function main() {
	const args = process.argv.slice(2);
	const check = args.includes("--check");
	const option = (name: string) => args.includes(name);
	const baseIndex = args.indexOf("--base");
	if (baseIndex >= 0 && !args[baseIndex + 1]) throw new Error("--base needs a ref");
	const known = ["--base", "--plan", "--full", "--no-build", "--changed-tests", "--check", "--help", "-h"];
	const unknown = args.filter((arg, i) => !known.includes(arg) && i !== baseIndex + 1);
	if (option("--help") || option("-h") || (!check && unknown.length > 0)) {
		console.log(USAGE);
		process.exit(unknown.length > 0 && !check ? 2 : 0);
	}
	const base = baseIndex >= 0 ? git(["rev-parse", args[baseIndex + 1]]).trim() : git(["merge-base", "HEAD", "origin/main"]).trim();

	if (option("--changed-tests")) {
		const plan = makePlan(base, false);
		for (const [file, list] of plan.burnIn) for (const test of list) console.log(`${file}\t${test.name}\t${test.pattern}`);
		return 0;
	}

	console.log("== affected tests (scripts/test-affected.sh; docs/fork/e2e-step4.md)");
	const plan = makePlan(base, option("--full"));
	printPlan(plan);
	if (option("--plan")) return 0;

	let status = 0;
	if (check) console.log("unit tests: run in full by check.sh above");
	else {
		const unit = plan.full.length > 0 ? ["bun", "test", "src"] : ["bun", "test", `--changed=${base}`, "src"];
		if ((await run(unit)) !== 0) status = 1;
	}

	const app = await ensureApp(!option("--no-build"));
	if (app === "missing") {
		console.log("e2e skipped: no E2E app to test, and --no-build (scripts/e2e-build.sh builds one)");
		return status;
	}
	if (app === "failed") return 1;

	if (plan.full.length > 0) {
		if ((await fullRun(app === "ok")) !== 0) status = 1;
	} else if (plan.tests.size > 0) {
		const selected = new Map([...plan.tests].map(([file, picked]) => [file, picked.map((entry) => entry.test)]));
		if ((await run(["bun", "test", ...testArgs(selected)])) !== 0) status = 1;
	}
	if (plan.burnIn.size > 0) {
		console.log(`== burn-in: new or changed tests, ${BURN_IN} times`);
		if ((await run(["bun", "test", ...testArgs(plan.burnIn), `--rerun-each=${BURN_IN}`])) !== 0) status = 1;
	}
	return status;
}

if (import.meta.main) {
	try {
		process.exit(await main());
	} catch (error) {
		console.error(`test-affected: ${(error as Error).message}`);
		process.exit(2);
	}
}
