// The e2e guard-rails (spec 0 § E, § F), run by scripts/e2e-gates.sh from scripts/check.sh. Static:
// none of them needs the app. Each check takes the repository root, so the tests in this folder
// can run it on a fixture repository.
//
//   patterns    no .skip / .only / .todo / .failing / conditional skips / retries in e2e tests
//               (the driver: no skips), no retry in bunfig.toml or the scripts
//   seams       only the files in e2e/tools/test-mode-seams.txt refer to the E2E test mode
//   asserts     every e2e test asserts something (expect, or a driver expectation or wait)
//   acceptance  e2e/acceptance/, e2e/driver/, e2e/sabotage/ and bunfig.toml change only with
//               [acceptance-change] in a commit message (a spec's own bunfig line may go without)
//   quarantine  e2e/quarantine.json is well formed and no entry is older than 7 days
//
// Usage: bun e2e/tools/gates.ts [check ...]   (all checks by default)

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";
import { localToday, readQuarantine } from "./quarantine";

const REPO = resolve(import.meta.dir, "../..");

/** e2e files the checks of tests skip: the driver (it wraps bun's test API) and this tooling. */
const NOT_TESTS = [/^e2e\/driver\//, /^e2e\/tools\//, /\/node_modules\//];

function walk(root: string, dir: string, keep: (path: string) => boolean): string[] {
	const full = join(root, dir);
	if (!existsSync(full)) return [];
	const found: string[] = [];
	for (const name of readdirSync(full)) {
		if (name === "node_modules" || name.startsWith(".")) continue;
		const path = join(dir, name);
		if (statSync(join(root, path)).isDirectory()) found.push(...walk(root, path, keep));
		else if (keep(path)) found.push(path);
	}
	return found.sort();
}

/** The e2e test sources the checks of tests look at (`e2e/**\/*.ts` but the driver and tools). */
export function e2eTestSources(root: string): string[] {
	return walk(root, "e2e", (path) => path.endsWith(".ts") && !NOT_TESTS.some((re) => re.test(path)));
}

function lines(root: string, file: string): string[] {
	return readFileSync(join(root, file), "utf8").split("\n");
}

// MARK: patterns

/** Pattern, what it does, and whether the driver is checked for it too. */
const FORBIDDEN_IN_TESTS: [RegExp, string, boolean][] = [
	[/\b(?:test|it|describe)\s*\.\s*(?:skip|only|todo|failing|skipIf|todoIf|if)\b/, "skips, focuses or expects a failure", true],
	[/\b(?:xit|xtest|xdescribe)\s*\(/, "skips (x-prefixed)", true],
	// The driver may say "retry" (click retries while its element is covered: a wait, not a rerun).
	[/\bretry\b/, "retries", false],
];

export function checkPatterns(root = REPO): string[] {
	const problems: string[] = [];
	const driver = walk(root, "e2e/driver", (path) => path.endsWith(".ts"));
	for (const file of [...e2eTestSources(root), ...driver]) {
		const inDriver = file.startsWith("e2e/driver/");
		lines(root, file).forEach((line, i) => {
			for (const [pattern, what, alsoDriver] of FORBIDDEN_IN_TESTS) {
				if ((alsoDriver || !inDriver) && pattern.test(line)) problems.push(`${file}:${i + 1}: ${what}: ${line.trim()}`);
			}
		});
	}
	// No retries in the runner's settings or in the scripts that run the suite.
	const settings = ["bunfig.toml", ...walk(root, "scripts", (path) => path.endsWith(".sh"))];
	for (const file of settings) {
		if (!existsSync(join(root, file))) continue;
		lines(root, file).forEach((line, i) => {
			const code = line.replace(/#.*$/, "");
			if (/--retry\b|\bretry\s*=/.test(code)) problems.push(`${file}:${i + 1}: retries: ${line.trim()}`);
		});
	}
	return problems;
}

// MARK: seams

/** Code (comments are dropped first) that refers to the E2E test mode. */
const TEST_MODE = [
	/\bSOL_E2E\b/, // the Swift / ObjC compile condition, the env variables
	/\bE2E\.[a-z]/, // the Swift E2E namespace (Testing/E2E.swift): E2E.isOn, E2E.intercept(…)
	/\bSolE2E\b/, // the same from ObjC
	/\bE2E(?:Bridge|Seams|Process)\b/, // the bridge's types
	/\be2e[A-Z]\w*/, // the bridge's JS ⇄ native methods and constants: e2eRespond, e2eClock, …
	/\.e2e\b/, // getConstants().e2e: "is this the E2E build"
	/["'](?:\.\.?\/)*(?:src\/)?testing\//, // imports of src/testing/
];

export const SEAMS_FILE = "e2e/tools/test-mode-seams.txt";

/** The allowed files and folders (ending in /) from the seams list. */
export function readSeams(root = REPO): string[] {
	return lines(root, SEAMS_FILE)
		.map((line) => line.replace(/#.*$/, "").trim())
		.filter(Boolean);
}

/** Drops // and /* *\/ comments (not inside a URL's "://"), keeping line numbers. */
export function withoutComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
		.replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Files under src/, macos/sol-macOS/ and index.js that refer to the test mode, with the first line. */
export function testModeFiles(root = REPO): Map<string, string> {
	const found = new Map<string, string>();
	const sources = [
		...walk(root, "src", (path) => /\.(?:[cm]?[jt]sx?)$/.test(path)),
		...walk(root, "macos/sol-macOS", (path) => /\.(?:swift|mm?|h|hpp|cpp)$/.test(path)),
		...(existsSync(join(root, "index.js")) ? ["index.js"] : []),
	];
	for (const file of sources) {
		const code = withoutComments(readFileSync(join(root, file), "utf8")).split("\n");
		const index = code.findIndex((line) => TEST_MODE.some((re) => re.test(line)));
		if (index >= 0) found.set(file, `${index + 1}: ${code[index].trim()}`);
	}
	return found;
}

export function checkSeams(root = REPO): string[] {
	const allowed = readSeams(root);
	const isAllowed = (file: string) => allowed.some((seam) => (seam.endsWith("/") ? file.startsWith(seam) : file === seam));
	const problems: string[] = [];
	for (const [file, where] of testModeFiles(root)) {
		if (!isAllowed(file)) {
			problems.push(`${file}:${where}\n    refers to the E2E test mode outside the listed seams (${SEAMS_FILE})`);
		}
	}
	return problems;
}

// MARK: asserts

/** Calls that assert: bun's expect, and the driver's expect… and waitFor… (they fail on timeout). */
const ASSERTING = /^(?:expect\w*|waitFor\w*)$/;

function calleeName(call: ts.CallExpression): string | undefined {
	const callee = call.expression;
	if (ts.isIdentifier(callee)) return callee.text;
	if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
	return undefined;
}

/**
 * Tests (by full name) whose body neither asserts nor calls a function of the same file that does.
 * It can't see assertions in other modules (tests import only the driver), whether a branch with
 * the assertion runs, or whether what is asserted is user-visible.
 */
export function testsWithoutAssertions(source: string, fileName = "test.ts"): string[] {
	const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	// Local helpers: name → body.
	const helpers = new Map<string, ts.Node>();
	const visitHelpers = (node: ts.Node) => {
		if (ts.isFunctionDeclaration(node) && node.name && node.body) helpers.set(node.name.text, node.body);
		if (
			ts.isVariableDeclaration(node) &&
			ts.isIdentifier(node.name) &&
			node.initializer &&
			(ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
		) {
			helpers.set(node.name.text, node.initializer.body);
		}
		ts.forEachChild(node, visitHelpers);
	};
	visitHelpers(file);

	const memo = new Map<ts.Node, boolean>();
	const asserts = (node: ts.Node, seen: Set<string>): boolean => {
		const known = memo.get(node);
		if (known !== undefined) return known;
		let found = false;
		const visit = (child: ts.Node) => {
			if (found) return;
			if (ts.isCallExpression(child)) {
				const name = calleeName(child);
				if (name && ASSERTING.test(name)) found = true;
				else if (name && ts.isIdentifier(child.expression) && helpers.has(name) && !seen.has(name)) {
					found = asserts(helpers.get(name) as ts.Node, new Set([...seen, name]));
				}
			}
			if (!found) ts.forEachChild(child, visit);
		};
		visit(node);
		memo.set(node, found);
		return found;
	};

	const missing: string[] = [];
	const names: string[] = [];
	const visitTests = (node: ts.Node) => {
		if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
			const kind = node.expression.text;
			const [title, body] = node.arguments;
			const name = title && ts.isStringLiteralLike(title) ? title.text : "(unnamed)";
			if ((kind === "test" || kind === "it") && body && (ts.isArrowFunction(body) || ts.isFunctionExpression(body))) {
				if (!asserts(body.body, new Set())) missing.push([...names, name].join(" > "));
				return;
			}
			if (kind === "describe" && body && (ts.isArrowFunction(body) || ts.isFunctionExpression(body))) {
				names.push(name);
				ts.forEachChild(body.body, visitTests);
				names.pop();
				return;
			}
		}
		ts.forEachChild(node, visitTests);
	};
	visitTests(file);
	return missing;
}

export function checkAsserts(root = REPO): string[] {
	const problems: string[] = [];
	for (const file of e2eTestSources(root).filter((path) => path.endsWith(".test.ts"))) {
		for (const name of testsWithoutAssertions(readFileSync(join(root, file), "utf8"), file)) {
			problems.push(`${file}: "${name}" asserts nothing: use expect(…) or a driver expectation (expectRow, expectEffects, waitForText, …)`);
		}
	}
	return problems;
}

// MARK: acceptance

export const ACCEPTANCE_TAG = "[acceptance-change]";
const LOCKED = /^e2e\/(?:acceptance|driver|sabotage)\//;
/** The one bunfig.toml change a spec's PR may make without the tag: dropping its acceptance file. */
const SPEC_LINE_REMOVED = /^-\s*"e2e\/acceptance\/spec-\d+\.test\.ts",?\s*$/;

function git(root: string, args: string[]): { ok: boolean; out: string } {
	const run = spawnSync("git", args, { cwd: root, encoding: "utf8" });
	return { ok: run.status === 0, out: run.stdout ?? "" };
}

/**
 * The acceptance lock: changes since the merge base with `base` (committed or not) to the locked
 * folders or bunfig.toml need a commit in base..HEAD whose message has [acceptance-change].
 */
export function checkAcceptance(root = REPO, base = "origin/main"): { problems: string[]; note?: string } {
	const mergeBase = git(root, ["merge-base", base, "HEAD"]);
	if (!mergeBase.ok) return { problems: [], note: `skipped: no merge base with ${base} (fetch it to run this check)` };
	const from = mergeBase.out.trim();
	const changed = new Set(
		[
			...git(root, ["diff", "--name-only", from]).out.split("\n"),
			...git(root, ["ls-files", "--others", "--exclude-standard"]).out.split("\n"),
		].filter(Boolean),
	);
	const tagged = git(root, ["log", "--format=%B", `${from}..HEAD`]).out.includes(ACCEPTANCE_TAG);
	if (tagged) return { problems: [], note: `${ACCEPTANCE_TAG} in a commit since ${base}: changes allowed` };
	const problems = [...changed]
		.filter((file) => LOCKED.test(file))
		.sort()
		.map((file) => `${file}: locked (e2e/acceptance/, e2e/driver/, e2e/sabotage/)`);
	if (changed.has("bunfig.toml")) {
		const diff = git(root, ["diff", "--unified=0", from, "--", "bunfig.toml"]).out.split("\n");
		const edits = diff.filter((line) => /^[+-]/.test(line) && !/^(?:\+\+\+|---) /.test(line));
		const other = edits.filter((line) => !SPEC_LINE_REMOVED.test(line));
		if (other.length > 0) {
			problems.push(
				`bunfig.toml: only removing a spec's own e2e/acceptance line is allowed without the tag; also changed:\n${other.map((line) => `    ${line}`).join("\n")}`,
			);
		}
	}
	if (problems.length > 0) {
		problems.push(
			`these need "${ACCEPTANCE_TAG}" in a commit message (and the maintainer's OK): feature work doesn't change the acceptance tests, the driver or the sabotage set`,
		);
	}
	return { problems };
}

// MARK: CLI

const CHECKS = ["patterns", "seams", "asserts", "acceptance", "quarantine"] as const;

if (import.meta.main) {
	const asked = process.argv.slice(2);
	const unknown = asked.filter((name) => !(CHECKS as readonly string[]).includes(name));
	if (unknown.length > 0) {
		console.error(`unknown check(s): ${unknown.join(", ")}; checks: ${CHECKS.join(", ")}`);
		process.exit(2);
	}
	let failed = false;
	const report = (name: string, problems: string[], ok: string) => {
		console.log(`-- ${name}: ${problems.length === 0 ? ok : `${problems.length} problem(s)`}`);
		for (const problem of problems) console.log(`  ${problem}`);
		if (problems.length > 0) failed = true;
	};
	for (const check of asked.length > 0 ? asked : CHECKS) {
		if (check === "patterns") report(check, checkPatterns(), "ok");
		if (check === "seams") report(check, checkSeams(), `ok (${readSeams().length} seams listed)`);
		if (check === "asserts") report(check, checkAsserts(), "ok");
		if (check === "acceptance") {
			const { problems, note } = checkAcceptance();
			report(check, problems, note ?? "ok");
		}
		if (check === "quarantine") {
			const path = process.env.SOL_E2E_QUARANTINE ? resolve(process.env.SOL_E2E_QUARANTINE) : undefined;
			const { entries, problems } = readQuarantine(path, process.env.SOL_E2E_TODAY || localToday(), REPO);
			report(check, problems, `ok (${entries.length} quarantined${path ? `, ${relative(REPO, path) || path}` : ""})`);
		}
	}
	process.exit(failed ? 1 : 0);
}
