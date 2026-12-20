// The burn-in script (scripts/e2e-burnin.sh) over a fixture test file that needs no app, with its
// own $TMPDIR so its lock never meets a real burn-in's: the lock, the per-run seeds and the summary.

import { afterEach, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dir, "../..");
const FIXTURE = "./e2e/tools/fixtures/split.fixture.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A private $TMPDIR (holding the lock) and the folders for logs and artifacts. */
function setup() {
	const dir = mkdtempSync(join(tmpdir(), "sol-e2e-burnin-test-"));
	dirs.push(dir);
	const quarantine = join(dir, "quarantine.json");
	writeFileSync(quarantine, "[]");
	return {
		lock: join(dir, "sol-e2e-burnin.lock"),
		logs: join(dir, "logs"),
		env: { ...process.env, TMPDIR: dir, SOL_E2E_BURNIN_LOGS: join(dir, "logs") },
		args: ["--quarantine", quarantine, "--artifacts", join(dir, "artifacts"), FIXTURE],
	};
}

function burnin(runs: string, filter: string, s: ReturnType<typeof setup>) {
	const run = spawnSync("./scripts/e2e-burnin.sh", [runs, ...s.args, "-t", filter], { cwd: REPO, encoding: "utf8", env: s.env });
	return { status: run.status, output: run.stdout + run.stderr };
}

describe("burn-in", () => {
	test("runs N times with a seed each, sums up, and releases the lock", () => {
		const s = setup();
		const { status, output } = burnin("3", "order", s);
		const seeds = [...output.matchAll(/^run (\d)\/3 seed (\d+): pass/gm)];
		expect(seeds.map((m) => m[1])).toEqual(["1", "2", "3"]);
		expect(output).toContain("burn-in: all 3 runs passed");
		expect(status).toBe(0);
		expect(existsSync(s.lock)).toBe(false);
		expect(readFileSync(join(s.logs, "summary.txt"), "utf8").trim().split("\n")).toHaveLength(3);
		expect(readFileSync(join(s.logs, "run-2.log"), "utf8")).toContain(`--seed=${seeds[1][2]}`);
	});

	test("goes on after a failing run and lists the failing seeds", () => {
		const s = setup();
		const { status, output } = burnin("2", "flaky", s);
		const seeds = [...output.matchAll(/^run \d\/2 seed (\d+): FAIL/gm)].map((m) => m[1]);
		expect(seeds).toHaveLength(2);
		expect(output).toContain(`burn-in: FAILED: 0 of 2 runs passed; failing seeds: ${seeds.join(" ")}`);
		expect(output).toContain("failed: e2e/tools/fixtures/split.fixture.ts > split > flaky (fails)");
		expect(status).toBe(1);
		expect(existsSync(s.lock)).toBe(false);
	});

	test("refuses to start while someone else holds the lock, and leaves it alone", () => {
		const s = setup();
		mkdirSync(s.lock); // another session's plain mkdir: no pid inside
		const { status, output } = burnin("1", "order", s);
		expect(status).toBe(2);
		expect(output).toContain("is taken");
		expect(output).not.toContain("run 1/1");
		expect(existsSync(s.lock)).toBe(true);
	});

	test("takes over the lock of a burn-in that was killed with -9", () => {
		const s = setup();
		mkdirSync(s.lock);
		const gone = spawnSync("/usr/bin/true").pid;
		writeFileSync(join(s.lock, "pid"), `${gone}\n`);
		const { status, output } = burnin("1", "order", s);
		expect(output).toContain(`removing the lock of a burn-in that is gone (pid ${gone})`);
		expect(output).toContain("burn-in: all 1 runs passed");
		expect(status).toBe(0);
		expect(existsSync(s.lock)).toBe(false);
		expect(existsSync(`${s.lock}.takeover`)).toBe(false);
	});

	test("leaves a stale lock alone while another burn-in is taking it over", () => {
		const s = setup();
		mkdirSync(s.lock);
		const gone = spawnSync("/usr/bin/true").pid;
		writeFileSync(join(s.lock, "pid"), `${gone}\n`);
		mkdirSync(`${s.lock}.takeover`); // the other burn-in, between its check and its mkdir
		const { status, output } = burnin("1", "order", s);
		expect(status).toBe(2);
		expect(output).toContain("is taken (another burn-in took it over just now");
		expect(output).not.toContain("run 1/1");
		expect(readFileSync(join(s.lock, "pid"), "utf8").trim()).toBe(String(gone));
		expect(existsSync(`${s.lock}.takeover`)).toBe(true);
	});

	test("releases the lock when it is stopped", async () => {
		const s = setup();
		const child = spawn("./scripts/e2e-burnin.sh", ["50", ...s.args, "-t", "order"], { cwd: REPO, env: s.env });
		// Once it has said it started, it holds the lock with its pid in it.
		await new Promise<void>((started) => {
			let seen = "";
			child.stdout.on("data", (chunk) => {
				seen += String(chunk);
				if (seen.includes("burn-in: 50 runs")) started();
			});
		});
		expect(readFileSync(join(s.lock, "pid"), "utf8").trim()).toBe(String(child.pid));
		const exited = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
		child.kill("SIGTERM");
		expect(await exited).toBe(143);
		expect(existsSync(s.lock)).toBe(false);
	});
});
