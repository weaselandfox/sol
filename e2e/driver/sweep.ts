// Config roots left behind by killed runs (spec 0 § E). The driver makes each app's config root
// with mkdtemp as $TMPDIR/sol-e2e-<pid of the bun process>-XXXXXX; the app writes its own pid to
// e2e-bridge.json in it. Several sessions run e2e suites on one Mac at once, so a root is removed
// only when it is provably abandoned:
//   - named with an owner pid: neither that bun process nor the app is alive (a pid now used by
//     another program doesn't count), and no running process has the root in its arguments;
//   - older roots without an owner pid: last touched over an hour ago, its app isn't alive, and no
//     running process has the root in its arguments (the app is launched with -SolConfigRoot <root>).
// Run as a script (`bun e2e/driver/sweep.ts`) it sweeps $TMPDIR and prints what it removed.

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PREFIX = "sol-e2e-";
const OWNED = /^sol-e2e-(\d+)-[A-Za-z0-9]{6}$/;
/** Roots without an owner pid are left alone until untouched for this long. */
export const UNOWNED_MAX_AGE_MS = 60 * 60 * 1000;

/** The mkdtemp prefix for a new config root owned by this process. */
export function rootPrefix(): string {
	return `${PREFIX}${process.pid}-`;
}

/** pid → command line of every running process. */
export function processTable(): Map<number, string> {
	const out = spawnSync("ps", ["-axww", "-o", "pid=,args="], { encoding: "utf8" });
	if (out.status !== 0) throw new Error(`ps failed: ${out.stderr}`);
	const table = new Map<number, string>();
	for (const line of out.stdout.split("\n")) {
		const match = line.match(/^\s*(\d+)\s+(.*)$/);
		if (match) table.set(Number(match[1]), match[2]);
	}
	return table;
}

export type SweepResult = { removed: string[]; kept: { root: string; why: string }[] };

/**
 * Removes the abandoned roots under `dir`. `processes` and `now` are for tests; by default the
 * live process table and the clock.
 */
export function sweepRoots(
	dir = tmpdir(),
	processes: Map<number, string> = processTable(),
	now = Date.now(),
): SweepResult {
	const result: SweepResult = { removed: [], kept: [] };
	const alive = (pid: number | undefined, program: RegExp) =>
		pid !== undefined && program.test(processes.get(pid) ?? "");
	const commandLines = [...processes.values()];
	let entries: string[];
	try {
		entries = readdirSync(dir);
	} catch {
		return result;
	}
	for (const name of entries) {
		if (!name.startsWith(PREFIX)) continue;
		const root = join(dir, name);
		let stat: ReturnType<typeof statSync>;
		try {
			stat = statSync(root);
		} catch {
			continue;
		}
		if (!stat.isDirectory()) continue; // the burn-in lock is a directory without this shape, below
		const keep = (why: string) => result.kept.push({ root, why });
		const owner = name.match(OWNED)?.[1];
		if (!owner && !/^sol-e2e-[A-Za-z0-9]{6}$/.test(name)) continue; // not a driver root
		if (commandLines.some((line) => line.includes(root))) {
			keep("a running process has it in its arguments");
			continue;
		}
		const app = appPid(root);
		if (alive(app, /sol-e2e/)) {
			keep(`its app (pid ${app}) is running`);
			continue;
		}
		if (owner) {
			if (alive(Number(owner), /\bbun\b/)) {
				keep(`its bun process (pid ${owner}) is running`);
				continue;
			}
		} else if (now - lastTouched(root, stat.mtimeMs) < UNOWNED_MAX_AGE_MS) {
			keep("no owner pid, and touched within the last hour");
			continue;
		}
		try {
			rmSync(root, { recursive: true, force: true });
			result.removed.push(root);
		} catch (error) {
			keep(`could not remove: ${error}`);
		}
	}
	return result;
}

function appPid(root: string): number | undefined {
	try {
		const pid = JSON.parse(readFileSync(join(root, "e2e-bridge.json"), "utf8")).pid;
		return typeof pid === "number" ? pid : undefined;
	} catch {
		return undefined;
	}
}

/** The newest change to the root or its logs (the app writes them while it runs). */
function lastTouched(root: string, rootMtime: number): number {
	let newest = rootMtime;
	for (const file of ["app.log", "app.err.log", "e2e-bridge.json"]) {
		try {
			newest = Math.max(newest, statSync(join(root, file)).mtimeMs);
		} catch {
			// not there (or another sweep just removed it)
		}
	}
	return newest;
}

if (import.meta.main) {
	const { removed, kept } = sweepRoots();
	if (removed.length === 0) console.log(`sweep: nothing to remove (${kept.length} config roots in use or too recent)`);
	else console.log(`sweep: removed ${removed.length} abandoned config root(s):\n${removed.map((r) => `  ${r}`).join("\n")}`);
}
