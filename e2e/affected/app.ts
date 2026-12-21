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

export function git(args: string[]): string {
	const result = Bun.spawnSync(["git", ...args], { cwd: REPO, stdout: "pipe", stderr: "pipe" });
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

/** A hash of what goes into the E2E app, so an unchanged tree isn't built twice. */
export function buildInputs(): string {
	const inputs = BUILD_INPUTS;
	const untracked = paths(git(["ls-files", "-z", "--others", "--exclude-standard", "--", ...inputs]));
	return createHash("sha256")
		.update(git(["ls-tree", "-r", "HEAD", "--", ...inputs]))
		.update(git(["diff", "HEAD", "--binary", "--", ...inputs]))
		.update(untracked.length > 0 ? git(["hash-object", "--", ...untracked]) + untracked.join("\n") : "")
		.digest("hex");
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

/** Whether the app in build/ is the one select.ts last built from `inputs`. */
export function appFresh(inputs = buildInputs()): boolean {
	const stamp = existsSync(STAMP) ? JSON.parse(readFileSync(STAMP, "utf8")) : {};
	return appTime() > 0 && stamp.inputs === inputs && stamp.app === appTime();
}

/**
 * The inputs of the app the tests use, if select.ts built it from the sources as they are; null for
 * any other: one from $SOL_E2E_APP (the proof's, the sabotage set's) or a stale one.
 */
export function knownApp(): string | null {
	if (process.env.SOL_E2E_APP) return null;
	const inputs = buildInputs();
	return appFresh(inputs) ? inputs : null;
}

/** Notes that the app in build/ is built from `inputs`; `null`: from nothing known (rebuild it). */
export function stampApp(inputs: string | null) {
	mkdirSync(COVERAGE, { recursive: true });
	if (inputs === null) rmSync(STAMP, { force: true });
	else writeFileSync(STAMP, `${JSON.stringify({ inputs, app: appTime() })}\n`);
}
