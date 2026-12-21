// The e2e guard-rails (spec 0 § E, § F), run by scripts/e2e-gates.sh from scripts/check.sh. Static:
// none of them needs the app. Each check takes the repository root, so the tests in this folder
// can run it on a fixture repository.
//
//   patterns    no .skip / .only / .todo / .failing / conditional skips / retries in e2e tests
//               (the driver: no skips), no .each / .concurrent / .serial in e2e tests (not
//               wrapped for the failure artifacts), no retry in bunfig.toml or the scripts
//   seams       only the files in e2e/tools/test-mode-seams.txt refer to the E2E test mode
//   asserts     every e2e test asserts something user-visible (a driver expectation, or expect /
//               waitFor on what the driver reads); exemptions in e2e/tools/assertion-exemptions.txt
//   acceptance  e2e/acceptance/, e2e/affected/, e2e/driver/, e2e/sabotage/, e2e/tools/ (these
//               guard-rails), scripts/e2e-*.sh, scripts/{sabotage,mutation,test-affected}.sh,
//               scripts/stryker.config.json, .github/workflows/e2e*.yml, .github/actions/setup-sol/
//               and bunfig.toml change only with [acceptance-change] in a commit message (a
//               spec's own bunfig line may go without; e2e/quarantine.json stays open:
//               quarantining is a normal PR)
//               scripts/check.sh must still call scripts/e2e-gates.sh; without a merge base with
//               origin/main it is skipped locally and fails on CI (CI set)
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
	// e2e/driver/preload.ts wraps plain test/it/describe only: tests made by these would leave no
	// failure artifacts, and describe.each would drop its name from theirs. Wrap them there first.
	[
		/\b(?:test|it|describe)\s*\.\s*(?:each|concurrent|serial)\b/,
		"uses .each, .concurrent or .serial, which the failure artifacts don't cover yet (e2e/driver/preload.ts wraps plain test/it/describe only)",
		false,
	],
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
	/\bSOL_E2E\w*/, // the Swift / ObjC compile condition, the env variables (SOL_E2E_TOKEN, …)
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

/**
 * Drops // and /* *\/ comments, keeping line numbers. A small scanner: comment markers inside
 * '…', "…" and `…` strings are left alone (a string ends at its line's end, except `…`).
 */
export function withoutComments(source: string): string {
	let out = "";
	let quote = "";
	for (let i = 0; i < source.length; i++) {
		const c = source[i];
		if (quote) {
			out += c;
			if (c === "\\") out += source[++i] ?? "";
			else if (c === quote || (c === "\n" && quote !== "`")) quote = "";
		} else if (c === "/" && source[i + 1] === "/") {
			while (i < source.length && source[i] !== "\n") i++;
			if (i < source.length) out += "\n";
		} else if (c === "/" && source[i + 1] === "*") {
			const end = source.indexOf("*/", i + 2);
			const comment = source.slice(i, end < 0 ? source.length : end + 2);
			out += comment.replace(/[^\n]/g, " ");
			i += comment.length - 1;
		} else {
			if (c === '"' || c === "'" || c === "`") quote = c;
			out += c;
		}
	}
	return out;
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

/** Driver expectations, as methods: sol().expectRow(…), a.waitForText(…). They fail on timeout. */
const DRIVER_EXPECTATION = /^(?:expect[A-Z]\w*|waitFor\w*)$/;
/** Driver calls whose result is something a user could observe (or the app's own report of it). */
const APP_READS = new Set([
	"tree",
	"textsOf",
	"byId",
	"clipboard",
	"effects",
	"errors",
	"window",
	"screenshot",
	"watchFrontmost",
]);
export const EXEMPTIONS_FILE = "e2e/tools/assertion-exemptions.txt";

function calleeName(call: ts.CallExpression): string | undefined {
	const callee = call.expression;
	if (ts.isIdentifier(callee)) return callee.text;
	if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
	return undefined;
}

function isFunction(node: ts.Node | undefined): node is ts.ArrowFunction | ts.FunctionExpression {
	return node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
}

export type AssertProblem = { test: string; problem: string };

/**
 * Tests (by full name) that assert nothing a user could see, or that the check can't analyse.
 * A test asserts when its body (or a function of the same file it calls) calls a driver
 * expectation (`sol().expectRow`, `a.waitForText`, …), or `expect(x)` / `waitFor(probe)` where x or
 * the probe reads the app through the driver (`tree`, `textsOf`, `byId`, `clipboard`, `effects`,
 * `errors`, `window`, `screenshot`, `watchFrontmost`; not the replies of `reset`, `clock` or
 * `effectsMark`, which are setup and bookkeeping), directly or through a variable of the
 * file. With `anyAssertion` (exempted files), any expect or waitFor counts. It can't see which
 * branch runs, or an expect whose promise isn't awaited.
 */
export function testsWithoutAssertions(
	source: string,
	fileName = "test.ts",
	exempt: (test: string) => boolean = () => false,
): AssertProblem[] {
	const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	// Local functions (name → body) and variables (name → initializers, destructuring included).
	const helpers = new Map<string, ts.Node>();
	const variables = new Map<string, ts.Node[]>();
	const bind = (name: ts.BindingName, initializer: ts.Node) => {
		if (ts.isIdentifier(name)) variables.set(name.text, [...(variables.get(name.text) ?? []), initializer]);
		else for (const element of name.elements) if (ts.isBindingElement(element)) bind(element.name, initializer);
	};
	const collect = (node: ts.Node) => {
		if (ts.isFunctionDeclaration(node) && node.name && node.body) helpers.set(node.name.text, node.body);
		if (ts.isVariableDeclaration(node) && node.initializer) {
			if (ts.isIdentifier(node.name) && isFunction(node.initializer)) helpers.set(node.name.text, node.initializer.body);
			else bind(node.name, node.initializer);
		}
		ts.forEachChild(node, collect);
	};
	collect(file);

	/** Whether evaluating `node` reads the app through the driver. */
	const readsApp = (node: ts.Node, seen: Set<string>): boolean => {
		let found = false;
		const visit = (child: ts.Node) => {
			if (found) return;
			if (ts.isCallExpression(child)) {
				const name = calleeName(child);
				const method = ts.isPropertyAccessExpression(child.expression);
				if (name && (APP_READS.has(name) || (method && DRIVER_EXPECTATION.test(name)))) found = true;
				else if (name && !method && helpers.has(name) && !seen.has(name)) {
					found = readsApp(helpers.get(name) as ts.Node, new Set([...seen, name]));
				}
			} else if (ts.isIdentifier(child) && variables.has(child.text) && !seen.has(child.text)) {
				const next = new Set([...seen, child.text]);
				found = (variables.get(child.text) ?? []).some((initializer) => readsApp(initializer, next));
			}
			if (!found) ts.forEachChild(child, visit);
		};
		visit(node);
		return found;
	};

	const asserts = (node: ts.Node, seen: Set<string>, anyAssertion: boolean): boolean => {
		let found = false;
		const visit = (child: ts.Node) => {
			if (found) return;
			if (ts.isCallExpression(child)) {
				const name = calleeName(child);
				const method = ts.isPropertyAccessExpression(child.expression);
				const [subject] = child.arguments;
				if (method && name && DRIVER_EXPECTATION.test(name)) found = true;
				else if (!method && (name === "expect" || name === "waitFor")) {
					found = anyAssertion || (subject !== undefined && readsApp(subject, new Set()));
				} else if (!method && name && helpers.has(name) && !seen.has(name)) {
					found = asserts(helpers.get(name) as ts.Node, new Set([...seen, name]), anyAssertion);
				}
			}
			if (!found) ts.forEachChild(child, visit);
		};
		visit(node);
		return found;
	};

	const problems: AssertProblem[] = [];
	const names: string[] = [];
	const title = (node: ts.Node | undefined) =>
		node === undefined ? "(unnamed)" : ts.isStringLiteralLike(node) ? node.text : node.getText(file);
	/** `test`, `it`, `describe`, their modifiers (`test.concurrent`), and `test.each(table)`. */
	const registrar = (callee: ts.Expression): string | undefined => {
		if (ts.isCallExpression(callee)) callee = callee.expression; // test.each(table)(…)
		if (ts.isPropertyAccessExpression(callee)) callee = callee.expression;
		return ts.isIdentifier(callee) && ["test", "it", "describe"].includes(callee.text) ? callee.text : undefined;
	};
	const visitTests = (node: ts.Node) => {
		const kind = ts.isCallExpression(node) ? registrar(node.expression) : undefined;
		if (kind && ts.isCallExpression(node) && !(ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "each")) {
			const [label, body] = node.arguments;
			const name = [...names, title(label)].join(" > ");
			const fn = isFunction(body) ? body.body : body && ts.isIdentifier(body) ? helpers.get(body.text) : undefined;
			if (kind === "describe") {
				if (!fn) problems.push({ test: name, problem: "a describe whose body the check can't read" });
				else {
					names.push(title(label));
					ts.forEachChild(fn, visitTests);
					names.pop();
				}
			} else if (!fn) {
				problems.push({ test: name, problem: "can't be checked: its body isn't a function of this file" });
			} else if (!asserts(fn, new Set(), exempt(name))) {
				problems.push({ test: name, problem: exempt(name) ? "asserts nothing" : "asserts nothing user-visible" });
			}
			return;
		}
		ts.forEachChild(node, visitTests);
	};
	visitTests(file);
	return problems;
}

/**
 * Tests that may assert on something other than what the driver reads (any expect or waitFor
 * counts for them): `file` for a whole file, or `file > full test name`; # starts a comment.
 */
export function readExemptions(root = REPO): string[] {
	if (!existsSync(join(root, EXEMPTIONS_FILE))) return [];
	return lines(root, EXEMPTIONS_FILE)
		.map((line) => line.replace(/#.*$/, "").trim())
		.filter(Boolean);
}

export function checkAsserts(root = REPO): string[] {
	const exempt = readExemptions(root);
	const problems: string[] = [];
	for (const file of e2eTestSources(root).filter((path) => path.endsWith(".test.ts"))) {
		const exempted = (test: string) => exempt.includes(file) || exempt.includes(`${file} > ${test}`);
		for (const { test, problem } of testsWithoutAssertions(readFileSync(join(root, file), "utf8"), file, exempted)) {
			problems.push(
				`${file}: "${test}" ${problem}: assert with a driver expectation (expectRow, expectEffects, waitForText, …) or expect(…) on what the driver reads (tree, textsOf, clipboard, effects, …)`,
			);
		}
	}
	return problems;
}

// MARK: acceptance

export const ACCEPTANCE_TAG = "[acceptance-change]";
/** The acceptance tests, the driver, the sabotage set, the selection, and every script of the suite's tooling. */
const LOCKED =
	/^(?:e2e\/(?:acceptance|affected|driver|sabotage|tools)\/|scripts\/(?:e2e-[\w-]+|sabotage|mutation|test-affected)\.sh$|scripts\/stryker\.config\.json$|\.github\/workflows\/e2e[\w-]*\.yml$|\.github\/actions\/setup-sol\/)/;
const LOCKED_TEXT =
	"e2e/{acceptance,affected,driver,sabotage,tools}/, scripts/e2e-*.sh, scripts/{sabotage,mutation,test-affected}.sh, scripts/stryker.config.json, .github/workflows/e2e*.yml, .github/actions/setup-sol/";
/** The one bunfig.toml change a spec's PR may make without the tag: dropping its acceptance file. */
const SPEC_LINE_REMOVED = /^-\s*"e2e\/acceptance\/spec-\d+\.test\.ts",?\s*$/;

function git(root: string, args: string[]): { ok: boolean; out: string } {
	const run = spawnSync("git", args, { cwd: root, encoding: "utf8" });
	return { ok: run.status === 0, out: run.stdout ?? "" };
}

export const CHECK_SCRIPT = "scripts/check.sh";

/**
 * scripts/check.sh still runs the gates: a line that calls scripts/e2e-gates.sh, not commented
 * out and not made to pass with `|| true` / `|| :`. check.sh isn't locked (other work adds its
 * own checks there), so this looks for the call, wherever it is.
 */
export function checkGatesWired(root = REPO): string[] {
	const path = join(root, CHECK_SCRIPT);
	const calls = existsSync(path)
		? readFileSync(path, "utf8")
				.split("\n")
				.map((line) => line.replace(/(?:^|\s)#.*$/, ""))
				.filter((code) => /(?:^|[\s;&|(])(?:\.\/)?scripts\/e2e-gates\.sh\b/.test(code))
				.filter((code) => !/\|\|\s*(?:true|:)\s*(?:;|$)/.test(code))
		: [];
	return calls.length > 0 ? [] : [`${CHECK_SCRIPT} no longer runs ./scripts/e2e-gates.sh: the e2e guard-rails would be off`];
}

/**
 * The acceptance lock: changes since the merge base with `base` (committed or not) to the locked
 * folders or bunfig.toml need a commit in base..HEAD whose message has [acceptance-change].
 */
export function checkAcceptance(
	root = REPO,
	base = "origin/main",
	env: Record<string, string | undefined> = process.env,
): { problems: string[]; note?: string } {
	const wiring = checkGatesWired(root);
	const mergeBase = git(root, ["merge-base", base, "HEAD"]);
	if (!mergeBase.ok) {
		// Locally that is a clone without origin/main; on CI a shallow checkout would pass every PR.
		if (env.CI && env.CI !== "false" && env.CI !== "0") {
			return {
				problems: [
					...wiring,
					`no merge base with ${base}: on CI this check needs the history (fetch-depth: 0, or fetch ${base} and the merge base)`,
				],
			};
		}
		return { problems: wiring, note: `skipped: no merge base with ${base} (fetch it to run this check)` };
	}
	const from = mergeBase.out.trim();
	const changed = new Set(
		[
			...git(root, ["diff", "--name-only", from]).out.split("\n"),
			...git(root, ["ls-files", "--others", "--exclude-standard"]).out.split("\n"),
		].filter(Boolean),
	);
	const tagged = git(root, ["log", "--format=%B", `${from}..HEAD`]).out.includes(ACCEPTANCE_TAG);
	if (tagged) return { problems: wiring, note: `${ACCEPTANCE_TAG} in a commit since ${base}: changes allowed` };
	const problems = [...wiring, ...[...changed]
		.filter((file) => LOCKED.test(file))
		.sort()
		.map((file) => `${file}: locked (${LOCKED_TEXT})`)];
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
	if (problems.length > wiring.length) {
		problems.push(
			`these need "${ACCEPTANCE_TAG}" in a commit message (and the maintainer's OK): feature work doesn't change the acceptance tests, the driver, the sabotage set or the e2e guard-rails`,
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
