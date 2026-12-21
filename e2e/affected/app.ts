// The E2E app in build/ and whether it is built from these sources: select.ts builds and stamps it,
// tools/run.ts records test results only for an app it can name this way (stability.ts).

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { REPO } from "./map";

/** The selection's own files: the coverage map, the build stamp and the stability ledger. */
export const COVERAGE = join(REPO, "build/e2e-coverage");
const STAMP = join(COVERAGE, "build-stamp.json");
export const APP = process.env.SOL_E2E_APP ?? join(REPO, "build/Build/Products/E2E/sol-e2e.app/Contents/MacOS/sol-e2e");

export function git(args: string[], repo = REPO): string {
	const result = Bun.spawnSync(["git", ...args], { cwd: repo, stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString().trim()}`);
	return result.stdout.toString();
}

/** Paths from a `git … -z` listing (unquoted, so non-ASCII names come through as they are). */
export function paths(text: string): string[] {
	return text.split("\0").filter(Boolean);
}

/** What goes into the E2E app. */
export const BUILD_INPUTS = ["src", "macos", "index.js", "app.json", "package.json", "bun.lock", "babel.config.js", "metro.config.js", "tailwind.config.js", "patches", "scripts/e2e-build.sh"];

/** A hash of what goes into the app at `commit`: `buildInputs()` of a clean checkout of it. */
export function buildInputsAt(commit: string): string {
	return createHash("sha256").update(git(["ls-tree", "-r", commit, "--", ...BUILD_INPUTS])).digest("hex");
}

/** A hash of these paths as they are now: committed, uncommitted and untracked. */
function hashOf(inputs: string[], repo: string): string {
	const untracked = paths(git(["ls-files", "-z", "--others", "--exclude-standard", "--", ...inputs], repo));
	return createHash("sha256")
		.update(git(["ls-tree", "-r", "HEAD", "--", ...inputs], repo))
		.update(git(["diff", "HEAD", "--binary", "--", ...inputs], repo))
		.update(untracked.length > 0 ? git(["hash-object", "--", ...untracked], repo) + untracked.join("\n") : "")
		.digest("hex");
}

/** A hash of what goes into the E2E app, so an unchanged tree isn't built twice. */
export function buildInputs(repo = REPO): string {
	return hashOf(BUILD_INPUTS, repo);
}

/**
 * What a test result is recorded against (stability.ts): the app's inputs with the driver and the
 * fixtures, which every test runs on too. A fix there isn't the same build passing after all.
 */
export function testedInputs(repo = REPO): string {
	return hashOf([...BUILD_INPUTS, "e2e/driver", "e2e/fixtures"], repo);
}

/**
 * When the app was last built (0: there is none). Every build writes a new JS bundle, but one
 * that changes only JS doesn't link the binary again, so the binary's time alone would let an app
 * with other JS (a build outside this script, a sabotaged one) pass for the one the stamp names.
 */
export function appTime(app = APP): number {
	const bundle = join(dirname(app), "../Resources/main.jsbundle");
	const time = (path: string) => (existsSync(path) ? statSync(path).mtimeMs : 0);
	return time(app) === 0 ? 0 : Math.max(time(app), time(bundle));
}

/** What `stampApp` noted; nothing if there is no stamp or it can't be read, so the app counts as stale. */
export function readStamp(path = STAMP): { inputs?: string; app?: number } {
	try {
		return JSON.parse(readFileSync(path, "utf8")) ?? {};
	} catch {
		return {};
	}
}

/** Whether the app in build/ is the one select.ts last built from `inputs`. */
export function appFresh(inputs = buildInputs()): boolean {
	const stamp = readStamp();
	return appTime() > 0 && stamp.inputs === inputs && stamp.app === appTime();
}

/**
 * What the tests run on (`testedInputs`), if select.ts built the app they use from the sources as
 * they are; null for any other app: one from $SOL_E2E_APP (the proof's, the sabotage set's) or a
 * stale one.
 */
export function knownApp(): string | null {
	if (process.env.SOL_E2E_APP) return null;
	return appFresh() ? testedInputs() : null;
}

/** Notes that the app in build/ is built from `inputs`; `null`: from nothing known (rebuild it). */
export function stampApp(inputs: string | null) {
	mkdirSync(COVERAGE, { recursive: true });
	if (inputs === null) rmSync(STAMP, { force: true });
	else writeFileSync(STAMP, `${JSON.stringify({ inputs, app: appTime() })}\n`);
}
