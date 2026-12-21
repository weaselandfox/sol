// The red→green proof (spec 0 § F), run by scripts/e2e-prove.sh and `check.sh --prove`: the new
// or changed e2e tests must fail on an E2E build of the base commit and pass on the head's. The
// tests, the driver and the run wrapper are the head's in both runs; only the app differs. How
// and why: docs/fork/e2e-step7.md, "Part 2".

import { spawn } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { waitFor } from "../driver";
import { appFresh, BUILD_INPUTS, buildInputs, buildInputsAt, stampApp } from "./app";
import { junitTests, REPO } from "./map";
import { ensureApp, testArgs } from "./select";
import { dirt, Swap } from "./swap";
import { changedTests, type ParsedTest, parseTests } from "./tests";
import { type Changed, isProof, judge, readChanged, readProofExemptions } from "./verdict";

const USAGE = `Usage: scripts/e2e-prove.sh [--base <ref>] [--no-build]

Proves that the new or changed e2e tests (scripts/test-affected.sh --changed-tests) fail without
the change and pass with it: runs them against the E2E app of the base (default: the merge base
with origin/main) and of HEAD. Needs a clean working tree.

  --base <ref>  the commit without the change
  --no-build    use the apps already built (build/e2e-prove/apps, build/); fail if one is missing`;

const APP_NAME = "sol-e2e.app";
const BINARY = "Contents/MacOS/sol-e2e";
const BUILT = join(REPO, "build/Build/Products/E2E", APP_NAME);
const PROVE = join(REPO, "build/e2e-prove");
const APPS = join(PROVE, "apps");
/** Apps kept in build/e2e-prove/apps, one per build inputs (about 70 MB each, cloned on APFS). */
const KEEP_APPS = 4;
const EXEMPTIONS = join(REPO, "e2e/tools/proof-exemptions.txt");
/** node_modules and Pods are the head's: a base with other dependencies can't be built here. */
const DEPENDENCIES = ["bun.lock", "macos/Podfile", "macos/Podfile.lock", "patches"];

/** The proof can't be made, for a reason the user can act on. */
class Refusal extends Error {}

function git(...args: string[]): string {
	const run = Bun.spawnSync(["git", ...args], { cwd: REPO, stdout: "pipe", stderr: "pipe" });
	if (run.exitCode !== 0) throw new Refusal(`git ${args.join(" ")}: ${run.stderr.toString().trim()}`);
	return run.stdout.toString().trimEnd();
}

const short = (path: string) => relative(REPO, path);

// MARK: Stopping

const swap = new Swap(REPO);
/** The command in progress, in its own process group, so stopping it stops what it started. */
let child: ReturnType<typeof spawn> | undefined;
/** Set while build/ may hold the base's app: the head's app and its inputs, to put back. */
let displaced: { app: string; inputs: string } | undefined;
let stopping = false;

/** build/ holds the head's app again, and the stamp (select.ts) says so. */
function putAppBack() {
	if (!displaced) return;
	copyApp(displaced.app, BUILT);
	stampApp(displaced.inputs);
	displaced = undefined;
}

/** Undoes what is in progress, the tree first; returns false if the tree or the app couldn't be. */
async function putBack(): Promise<boolean> {
	const wrong = await swap.back();
	if (wrong) {
		console.error(`prove: the tree is not as it was; \`git restore .\` brings HEAD's files back:\n${wrong}`);
	}
	if (child?.pid) {
		const running = child;
		const group = -child.pid;
		const ended = () => (running.exitCode !== null || running.signalCode !== null ? true : undefined);
		try {
			process.kill(group, "SIGTERM");
			await waitFor(ended, "the command to stop", 10_000, 50).catch(() => {});
			process.kill(group, "SIGKILL"); // whatever is left of the group
		} catch {
			// the group is gone
		}
	}
	try {
		putAppBack();
	} catch (error) {
		// No app is better than the base's; the stamp is gone (baseApp dropped it), so the next run builds.
		rmSync(BUILT, { recursive: true, force: true });
		console.error(`prove: could not put the head's app back, so build/ has none now (scripts/e2e-build.sh): ${(error as Error).message}`);
		return false;
	}
	return wrong === null;
}

for (const [signal, code] of [
	["SIGINT", 130],
	["SIGTERM", 143],
	["SIGHUP", 129],
] as const) {
	process.on(signal, async () => {
		if (stopping) return; // already putting things back
		stopping = true;
		console.error(`\nprove: interrupted (${signal}), putting the tree and the app back`);
		process.exit((await putBack()) ? code : 2);
	});
}

/** Runs a command with its output in `log`; a signal stops it with everything it started. */
async function run(cmd: string[], log: string, env: Record<string, string> = {}): Promise<number> {
	writeFileSync(log, ""); // the writer doesn't truncate: a shorter log would keep the last run's end
	const out = Bun.file(log).writer();
	const running = spawn(cmd[0], cmd.slice(1), {
		cwd: REPO,
		env: { ...process.env, ...env },
		stdio: ["ignore", "pipe", "pipe"],
		detached: true,
	});
	child = running;
	running.stdout?.on("data", (chunk) => out.write(chunk));
	running.stderr?.on("data", (chunk) => out.write(chunk));
	const status = await new Promise<number>((done, fail) => {
		running.once("error", fail);
		running.once("close", (code) => done(code ?? 1));
	});
	if (stopping) await new Promise(() => {}); // the signal handler takes it from here, and exits
	child = undefined;
	await out.end();
	return status;
}

// MARK: Apps

/** Clones an app bundle (APFS), times kept; whole or not at all. */
function copyApp(from: string, to: string) {
	const partial = `${to}.partial`;
	rmSync(partial, { recursive: true, force: true });
	const copy = Bun.spawnSync(["cp", "-cRp", from, partial], { stderr: "pipe" });
	if (copy.exitCode !== 0) throw new Error(`cp ${short(from)}: ${copy.stderr.toString().trim()}`);
	rmSync(to, { recursive: true, force: true });
	renameSync(partial, to);
}

const cachedApp = (inputs: string) => join(APPS, inputs.slice(0, 16), APP_NAME);

function keepApp(inputs: string): string {
	const app = cachedApp(inputs);
	mkdirSync(join(app, ".."), { recursive: true });
	copyApp(BUILT, app);
	return app;
}

/** Drops all but the last used apps. */
function pruneApps(inUse: string[]) {
	const now = new Date();
	for (const app of inUse) utimesSync(join(app, ".."), now, now);
	const all = readdirSync(APPS)
		.map((name) => ({ dir: join(APPS, name), used: statSync(join(APPS, name)).mtimeMs }))
		.sort((a, b) => b.used - a.used);
	for (const { dir } of all.slice(KEEP_APPS)) rmSync(dir, { recursive: true, force: true });
}

async function headApp(build: boolean): Promise<string> {
	const inputs = buildInputs();
	if (existsSync(cachedApp(inputs))) return cachedApp(inputs);
	if (!appFresh(inputs)) {
		if (!build) throw new Refusal("--no-build, and the E2E app in build/ is not HEAD's (scripts/test-affected.sh builds it)");
		console.log("building HEAD's app");
		const built = await ensureApp(true, (cmd) => run(cmd, join(PROVE, "head-build.log")));
		if (built !== "ok") throw new Refusal("the head's E2E build failed (build/e2e-build.log)");
	}
	return keepApp(inputs);
}

async function baseApp(base: string, build: boolean, head: string): Promise<string> {
	const inputs = buildInputsAt(base);
	if (existsSync(cachedApp(inputs))) return cachedApp(inputs);
	const changed = git("diff", "--name-only", base, "HEAD", "--", ...DEPENDENCIES);
	if (changed) {
		throw new Refusal(
			`the base has other dependencies than HEAD, so its app can't be built with this checkout's node_modules and Pods:\n${changed.replace(/^/gm, "  ")}\nland the dependency change on its own first, or pass a --base after it`,
		);
	}
	const script = Bun.spawnSync(["git", "cat-file", "-e", `${base}:scripts/e2e-build.sh`], { cwd: REPO, stderr: "ignore" });
	if (script.exitCode !== 0) throw new Refusal("the base has no E2E build (scripts/e2e-build.sh)");
	if (!build) throw new Refusal("--no-build, and the base's E2E app is not in build/e2e-prove/apps");

	// In build/, so only what the change touches compiles; the head's app comes back after it.
	displaced = { app: head, inputs: buildInputs() };
	stampApp(null);
	try {
		const files = swap.to(base, BUILD_INPUTS);
		console.log(`building the base's app (${files} files swapped to ${base.slice(0, 9)})`);
		const started = Date.now();
		const log = join(PROVE, "base-build.log");
		const status = await run(["./scripts/e2e-build.sh"], log);
		if (status !== 0) throw new Refusal(`the base's E2E build failed (${short(log)}, build/e2e-build.log)`);
		// Every build makes a new JS bundle: an older one would be the head's app, not the base's.
		const bundle = statSync(join(BUILT, "Contents/Resources/main.jsbundle"), { throwIfNoEntry: false });
		if (!bundle || bundle.mtimeMs < started) {
			throw new Refusal("the base's build left no new JS bundle, so its app may be stale");
		}
		console.log(`built in ${Math.round((Date.now() - started) / 1000)} s`);
		return keepApp(inputs);
	} finally {
		if (!stopping && !(await putBack())) process.exit(2);
	}
}

/** Launches the app once: one that doesn't start, or speaks another protocol, can't prove anything. */
async function checkLaunch(side: string, app: string) {
	const log = join(PROVE, `${side}-launch.log`);
	// In a process of its own, so a signal stops the app with it (`run`).
	if ((await run([process.execPath, "e2e/affected/launch.ts", join(app, BINARY)], log)) !== 0) {
		const message = readFileSync(log, "utf8").trim();
		const protocol = /protocol/.test(message)
			? "\nThe change raises the test protocol, so the head's driver can't talk to the base's app: land the protocol change on its own first."
			: "";
		throw new Refusal(`the ${side}'s app does not start under the head's driver, which is no red test: ${message}${protocol}`);
	}
}

// MARK: The tests

async function runTests(side: string, app: string, seed: number, args: string[]) {
	const dir = join(PROVE, side);
	const log = join(PROVE, `${side}.log`);
	rmSync(dir, { recursive: true, force: true });
	const started = Date.now();
	await run(["./scripts/e2e-run.sh", "--seed", String(seed), "--artifacts", dir, ...args], log, {
		SOL_E2E_APP: join(app, BINARY),
	});
	const report = join(dir, "junit.xml");
	const tests = existsSync(report) ? junitTests(readFileSync(report, "utf8")) : [];
	const ran = tests.filter((test) => !test.skipped);
	const seconds = ((Date.now() - started) / 1000).toFixed(1);
	console.log(`${side}: ${ran.length} ran, ${ran.filter((test) => test.failed).length} failed (${seconds} s; ${short(log)})`);
	return tests;
}

/** The changed tests whose own source is the base's: their file changed around them. */
function touchedOnly(changed: Changed[], base: string): Set<string> {
	const touched = new Set<string>();
	for (const file of new Set(changed.map((test) => test.file))) {
		const show = Bun.spawnSync(["git", "show", `${base}:${file}`], { cwd: REPO, stdout: "pipe", stderr: "ignore" });
		if (show.exitCode !== 0) continue; // a new file
		const before = show.stdout.toString();
		const now = readFileSync(join(REPO, file), "utf8");
		if (!changedTests(before, now).whole) continue;
		const old = new Map(parseTests(before).tests.map((test) => [test.name, test.text]));
		for (const test of parseTests(now).tests) {
			if (old.get(test.name) === test.text) touched.add(`${file}\t${test.pattern}`);
		}
	}
	return touched;
}

const LABELS = {
	proved: "red → green",
	holds: "holds on both (listed)",
	"green-on-base": "NOT PROVED, green on the base",
	"red-on-head": "NOT PROVED, red on the head",
	error: "ERROR, no verdict",
};

async function main(args: string[]): Promise<number> {
	if (args.includes("--help") || args.includes("-h")) {
		console.log(USAGE);
		return 0;
	}
	const at = args.indexOf("--base");
	const unknown = args.filter((arg, i) => !["--base", "--no-build"].includes(arg) && (at < 0 || i !== at + 1));
	if (unknown.length > 0 || (at >= 0 && !args[at + 1])) {
		console.error(USAGE);
		return 2;
	}
	const build = !args.includes("--no-build");
	const base = at >= 0 ? git("rev-parse", "--verify", `${args[at + 1]}^{commit}`) : git("merge-base", "HEAD", "origin/main");
	const head = git("rev-parse", "HEAD");
	console.log(`== red→green proof: ${base.slice(0, 9)} (base) → ${head.slice(0, 9)} (head); docs/fork/e2e-step7.md`);

	if (process.env.SOL_E2E_APP) throw new Refusal("SOL_E2E_APP is set; the proof picks its own two apps");
	const dirty = dirt(REPO);
	if (dirty) throw new Refusal(`the working tree is not clean (commit first: the proof is about commits):\n${dirty}`);
	const exemptions = readProofExemptions(readFileSync(EXEMPTIONS, "utf8"));
	if (exemptions.problems.length > 0) throw new Refusal(`${short(EXEMPTIONS)}:\n${exemptions.problems.join("\n")}`);

	const listed = Bun.spawnSync(["./scripts/test-affected.sh", "--changed-tests", "--base", base], {
		cwd: REPO,
		stdout: "pipe",
		stderr: "pipe",
	});
	if (listed.exitCode !== 0) throw new Refusal(`test-affected.sh --changed-tests: ${listed.stderr.toString().trim()}`);
	const changed = readChanged(listed.stdout.toString());
	if (changed.length === 0) {
		console.log(
			"no new or changed e2e tests since the base, so nothing proves the change. Add a test that fails without it or, for a spec with acceptance tests, drop its line from bunfig.toml.",
		);
		return 1;
	}

	mkdirSync(APPS, { recursive: true });
	const headsApp = await headApp(build);
	const basesApp = await baseApp(base, build, headsApp);
	pruneApps([headsApp, basesApp]);
	if (basesApp === headsApp) console.log("note: no build input changed, so the base's app is the head's");
	await checkLaunch("head", headsApp);
	await checkLaunch("base", basesApp);

	const tests = new Map<string, ParsedTest[]>();
	for (const { file, name, pattern } of changed) tests.set(file, [...(tests.get(file) ?? []), { name, pattern, text: "" }]);
	const picked = testArgs(tests);
	const seed = Math.floor(Math.random() * 2 ** 32); // the same order on both sides
	const onBase = await runTests("base", basesApp, seed, picked);
	const onHead = await runTests("head", headsApp, seed, picked);

	const touched = touchedOnly(changed, base);
	const verdicts = judge({ changed, base: onBase, head: onHead, exempt: exemptions.reasons, touched });
	for (const { file, name, verdict, why } of verdicts) {
		console.log(`  ${LABELS[verdict]}: ${file} > ${name}`);
		console.log(`      ${verdict === "proved" ? "on the base: " : ""}${why}`);
	}
	writeFileSync(join(PROVE, "verdicts.json"), `${JSON.stringify({ base, head, seed, verdicts }, null, 2)}\n`);
	const count = (verdict: string) => verdicts.filter((entry) => entry.verdict === verdict).length;
	const proof = isProof(verdicts);
	const holding = count("holds") > 0 ? `, ${count("holds")} listed as holding already` : "";
	console.log(`== red→green proof ${proof ? "made" : "FAILED"}: ${count("proved")} of ${verdicts.length} tests went red → green${holding}`);
	return proof ? 0 : 1;
}

if (import.meta.main) {
	let status: number;
	try {
		status = await main(process.argv.slice(2));
	} catch (error) {
		console.error(`prove: ${error instanceof Refusal ? error.message : (error as Error).stack}`);
		status = 2;
	}
	process.exit(status);
}
