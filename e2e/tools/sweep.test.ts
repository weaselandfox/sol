// The sweep of config roots left by killed runs (e2e/driver/sweep.ts), on fake roots in a temp
// folder: only roots whose owners are provably gone go; a live run's root never does.

import { afterEach, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { processTable, rootPrefix, sweepRoots } from "../driver/sweep";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
	const dir = mkdtempSync(join(tmpdir(), "sweep-test-"));
	dirs.push(dir);
	return dir;
}

/** A fake config root; `appPid` goes in its e2e-bridge.json; `ageMs` backdates it. */
function root(dir: string, name: string, options: { appPid?: number; ageMs?: number } = {}): string {
	const path = join(dir, name);
	mkdirSync(path);
	writeFileSync(join(path, "app.log"), "");
	if (options.appPid !== undefined) writeFileSync(join(path, "e2e-bridge.json"), JSON.stringify({ port: 1, pid: options.appPid }));
	if (options.ageMs) {
		const then = new Date(Date.now() - options.ageMs);
		for (const file of ["app.log", "e2e-bridge.json", ""]) {
			if (existsSync(join(path, file))) utimesSync(join(path, file), then, then);
		}
	}
	return path;
}

/** A pid no process has: a process that has exited. */
function deadPid(): number {
	const run = spawnSync("/usr/bin/true");
	return run.pid as number;
}

const HOUR = 60 * 60 * 1000;

describe("sweep", () => {
	test("new roots carry this process's pid", () => {
		expect(rootPrefix()).toBe(`sol-e2e-${process.pid}-`);
	});

	test("removes roots whose bun process and app are gone, keeps live ones", () => {
		const dir = folder();
		const dead = deadPid();
		const gone = root(dir, `sol-e2e-${dead}-AbC123`, { appPid: deadPid() });
		const ours = root(dir, `sol-e2e-${process.pid}-AbC123`);
		const appAlive = root(dir, `sol-e2e-${dead}-XyZ789`, { appPid: 4242 });
		const reused = root(dir, "sol-e2e-1-AbC123"); // pid 1 is launchd, not a bun process
		const notOurs = root(dir, "sol-e2e-burnin.lock");
		const processes = new Map([
			[process.pid, "bun test e2e/tools"],
			[4242, "/repo/build/Build/Products/E2E/sol-e2e.app/Contents/MacOS/sol-e2e -SolConfigRoot /elsewhere"],
			[1, "/sbin/launchd"],
		]);
		const { removed, kept } = sweepRoots(dir, processes);
		expect(removed.sort()).toEqual([gone, reused].sort());
		expect(kept.map((k) => k.root).sort()).toEqual([appAlive, ours].sort());
		expect(existsSync(notOurs) && existsSync(ours) && existsSync(appAlive)).toBe(true);
		expect(existsSync(gone)).toBe(false);
	});

	test("roots without an owner pid go only when over an hour old and not in use", () => {
		const dir = folder();
		const old = root(dir, "sol-e2e-Ayna7g", { ageMs: 2 * HOUR });
		const fresh = root(dir, "sol-e2e-DY4G4L", { ageMs: HOUR / 2 });
		const inUse = root(dir, "sol-e2e-Qq11Zz", { ageMs: 2 * HOUR });
		const oldApp = root(dir, "sol-e2e-Ww22Xx", { ageMs: 2 * HOUR, appPid: 777 });
		const processes = new Map([
			[555, `/x/sol-e2e -SolConfigRoot ${inUse} -SolBridgePort 0`],
			[777, "/x/sol-e2e.app/Contents/MacOS/sol-e2e"],
		]);
		const { removed, kept } = sweepRoots(dir, processes);
		expect(removed).toEqual([old]);
		expect(kept.map((k) => k.root).sort()).toEqual([fresh, inUse, oldApp].sort());
	});

	test("an owned root is kept while a process has it in its arguments, whatever the pids say", () => {
		const dir = folder();
		const path = root(dir, `sol-e2e-${deadPid()}-AbC123`);
		// A real process with the root in its arguments: a shell waiting on its input.
		const holder = spawn("/bin/sh", ["-c", "read line", path], { stdio: ["pipe", "ignore", "ignore"] });
		try {
			expect([...processTable().values()].some((line) => line.includes(path))).toBe(true);
			expect(sweepRoots(dir).removed).toEqual([]);
		} finally {
			holder.kill();
		}
		expect(existsSync(path)).toBe(true);
	});

	test("the CLI reports what it removed", () => {
		const run = spawnSync("bun", ["e2e/driver/sweep.ts"], { cwd: join(import.meta.dir, "../.."), encoding: "utf8" });
		expect(run.status).toBe(0);
		expect(run.stdout).toMatch(/^sweep: (nothing to remove|removed \d+)/);
	});
});
