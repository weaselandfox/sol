// The red→green proof (scripts/e2e-prove.sh): its verdicts on two runs' reports, the exemption
// list, the swap of the tree to the base and back in a fixture repository, and its refusals.
// No app needed; the whole proof is demonstrated in docs/fork/e2e-step7.md, "Part 2".

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { JUnitTest } from "../affected/map";
import { dirt, Swap } from "../affected/swap";
import { parseTests } from "../affected/tests";
import { isProof, judge, readChanged, readProofExemptions, wrongReason } from "../affected/verdict";

const REPO = resolve(import.meta.dir, "../..");
const FILE = "e2e/new.test.ts";

/** A result of the test `name` ("group > name"): passed, or failed with this message. */
function result(name: string, failure?: string, type = "Error"): JUnitTest {
	const parts = name.split(" > ");
	return {
		file: FILE,
		name: parts.join(" "),
		parts,
		skipped: false,
		failed: failure !== undefined,
		time: 0.1,
		...(failure === undefined ? {} : { failure: { type, message: failure } }),
	};
}

const changed = (name: string, pattern = `^${name}$`) => ({ file: FILE, name, pattern });
const RED = "timed out after 2000 ms waiting for search-row-0 with text 4 (has undefined)";

/** The verdict words, by test name. */
function words(verdicts: ReturnType<typeof judge>) {
	return Object.fromEntries(verdicts.map((entry) => [entry.name, entry.verdict]));
}

describe("verdicts", () => {
	test("red on the base and green on the head is a proof, with the base's failure as the reason", () => {
		const verdicts = judge({ changed: [changed("g a")], base: [result("g > a", RED)], head: [result("g > a")] });
		expect(verdicts).toEqual([{ file: FILE, name: "g > a", verdict: "proved", why: RED }]);
		expect(isProof(verdicts)).toBe(true);
	});

	test("every changed test gets its own verdict, and one that isn't proved fails the proof", () => {
		const verdicts = judge({
			changed: [changed("a"), changed("b"), changed("c")],
			base: [result("a", RED), result("b"), result("c", RED), result("not changed")],
			head: [result("a"), result("b"), result("c", "expect(received).toBe(expected)\n\nmore"), result("not changed")],
		});
		expect(words(verdicts)).toEqual({ a: "proved", b: "green-on-base", c: "red-on-head" });
		expect(verdicts[2].why).toBe("expect(received).toBe(expected)");
		expect(isProof(verdicts)).toBe(false);
	});

	test("a name computed in a loop stands for several tests, each judged", () => {
		const verdicts = judge({
			changed: [changed("sum ${q}", "^sum .*$")],
			base: [result("sum 1", RED), result("sum 2")],
			head: [result("sum 1"), result("sum 2")],
		});
		expect(words(verdicts)).toEqual({ "sum 1": "proved", "sum 2": "green-on-base" });
	});

	test("a listed test may hold on both, but alone it proves nothing", () => {
		const exempt = new Map([[`${FILE} > keeps`, "held already"]]);
		const keeps = { base: result("keeps"), head: result("keeps") };
		const alone = judge({ changed: [changed("keeps")], base: [keeps.base], head: [keeps.head], exempt });
		expect(alone).toEqual([{ file: FILE, name: "keeps", verdict: "holds", why: "held already" }]);
		expect(isProof(alone)).toBe(false);
		const both = judge({
			changed: [changed("keeps"), changed("new")],
			base: [keeps.base, result("new", RED)],
			head: [keeps.head, result("new")],
			exempt,
		});
		expect(isProof(both)).toBe(true);
	});

	test("a failure for another reason than the behaviour is an error, not red", () => {
		const failures: [string, string?][] = [
			["test timed out", "TimeoutError"],
			["timed out after 20000 ms waiting for the bridge to listen\n(e2e artifacts: build/x/launch-failed)"],
			["protocol 7 not supported; this app speaks 6\n(e2e artifacts: build/x/launch-failed)"],
			["bridge speaks protocol 6, driver 7"],
			["unknown command click"],
			["reset failed while loading the fixture: timed out after 2 s"],
			["no reply to type within 5000 ms"],
			["type not delivered: the app did not catch up with what came before it: the main thread did not get to it within 4.0 s"],
			["JS did not answer settled within 5.0 s"],
			["the main run loop did not go idle to send JS settled within 5.0 s"],
			["JS was not ready for settled within 5.0 s"],
		];
		for (const [message, type] of failures) {
			const verdicts = judge({ changed: [changed("a")], base: [result("a", message, type)], head: [result("a")] });
			expect(words(verdicts)).toEqual({ a: "error" });
			expect(isProof(verdicts)).toBe(false);
		}
		expect(wrongReason({ type: "Error", message: RED })).toBeNull();
		expect(wrongReason({ type: "Error", message: "timed out after 2000 ms waiting for effects [toast] (has [])" })).toBeNull();
	});

	test("a test missing from a report has no verdict (a beforeAll that failed, a quarantined test)", () => {
		const unnamed = result("(unnamed)", "the app exited");
		expect(words(judge({ changed: [changed("a")], base: [unnamed], head: [result("a")] }))).toEqual({ a: "error" });
		expect(words(judge({ changed: [changed("a")], base: [result("a", RED)], head: [unnamed] }))).toEqual({ a: "error" });
		const skipped = { ...result("a"), skipped: true };
		expect(words(judge({ changed: [changed("a")], base: [skipped], head: [skipped] }))).toEqual({ a: "error" });
	});

	test("a test that only counts as changed because its file did says what to do about it", () => {
		const both = { changed: [changed("a")], base: [result("a")], head: [result("a")] };
		expect(judge({ ...both, touched: new Set([`${FILE}\t^a$`]) })[0].why).toContain("a file of their own");
		expect(judge(both)[0].why).not.toContain("a file of their own");
	});

	test("reads test-affected.sh's list", () => {
		expect(readChanged("e2e/a.test.ts\tg a\t^g a$\n")).toEqual([{ file: "e2e/a.test.ts", name: "g a", pattern: "^g a$" }]);
		expect(readChanged("")).toEqual([]);
	});
});

describe("exemptions", () => {
	test("each needs a reason", () => {
		const { reasons, problems } = readProofExemptions("# comment\n\na.test.ts > g > t # held\nb.test.ts > u\nc.test.ts > v #\n");
		expect([...reasons]).toEqual([["a.test.ts > g > t", "held"]]);
		expect(problems).toHaveLength(2);
	});

	test("this repository's name tests that exist", () => {
		const { reasons, problems } = readProofExemptions(readFileSync(join(REPO, "e2e/tools/proof-exemptions.txt"), "utf8"));
		expect(problems).toEqual([]);
		for (const entry of reasons.keys()) {
			const [file, ...parts] = entry.split(" > ");
			const { tests } = parseTests(readFileSync(join(REPO, file), "utf8"));
			expect([entry, tests.some((one) => new RegExp(one.pattern).test(parts.join(" ")))]).toEqual([entry, true]);
		}
	});
});

describe("the swap to the base and back", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
	});

	/** Two commits that change, add and delete files under src/, and one file elsewhere. */
	function repo() {
		const root = mkdtempSync(join(tmpdir(), "sol-e2e-swap-"));
		roots.push(root);
		const git = (...args: string[]) => {
			const run = spawnSync("git", args, { cwd: root, encoding: "utf8" });
			if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
			return run.stdout.trim();
		};
		const write = (files: Record<string, string>) => {
			for (const [path, content] of Object.entries(files)) {
				mkdirSync(dirname(join(root, path)), { recursive: true });
				writeFileSync(join(root, path), content);
			}
		};
		git("init", "-q");
		git("config", "user.email", "test@example.com");
		git("config", "user.name", "test");
		git("config", "commit.gpgsign", "false");
		git("config", "core.hooksPath", "/dev/null");
		write({ "src/both.ts": "base", "src/odd [name]*.ts": "base", "src/old/deep/gone.ts": "base", "e2e/a.ts": "base", ".gitignore": "ignored\n" });
		git("add", ".");
		git("commit", "-qm", "base");
		const base = git("rev-parse", "HEAD");
		git("rm", "-q", "src/old/deep/gone.ts");
		write({ "src/both.ts": "head", "src/odd [name]*.ts": "head", "src/new.ts": "head", "e2e/a.ts": "head" });
		git("add", ".");
		git("commit", "-qm", "head");
		write({ "src/ignored": "local" });
		return { root, base, write, read: (path: string) => readFileSync(join(root, path), "utf8") };
	}

	test("the named paths are the base's, everything else stays, and back is exact", async () => {
		const { root, base, read } = repo();
		const swap = new Swap(root);
		expect(swap.to(base, ["src", "missing.js"])).toBe(4);
		expect([read("src/both.ts"), read("src/odd [name]*.ts"), read("src/old/deep/gone.ts"), read("e2e/a.ts")]).toEqual(["base", "base", "base", "head"]);
		expect(existsSync(join(root, "src/new.ts"))).toBe(false);
		expect(await swap.back()).toBeNull();
		expect(dirt(root)).toBe("");
		expect([read("src/both.ts"), read("src/new.ts"), read("src/ignored")]).toEqual(["head", "head", "local"]);
		expect(existsSync(join(root, "src/old"))).toBe(false);
		expect(await swap.back()).toBeNull(); // once more is harmless: the exit paths may both call it
	});

	test("refuses a dirty tree, untracked files included, and touches nothing", async () => {
		const { root, base, write, read } = repo();
		write({ "src/untracked.ts": "mine" });
		const swap = new Swap(root);
		expect(() => swap.to(base, ["src"])).toThrow("not clean");
		expect(await swap.back()).toBeNull();
		expect([read("src/both.ts"), read("src/untracked.ts")]).toEqual(["head", "mine"]);
	});

	test("waits for another git process to let go of the index on the way back", async () => {
		const { root, base, read } = repo();
		const swap = new Swap(root);
		swap.to(base, ["src"]);
		const lock = join(root, ".git/index.lock");
		writeFileSync(lock, "");
		const back = swap.back();
		expect(read("src/both.ts")).toBe("base"); // the first try has failed
		rmSync(lock);
		expect(await back).toBeNull();
		expect(read("src/both.ts")).toBe("head");
	});

	test("says what is left when the tree doesn't come back clean", async () => {
		const { root, base, write } = repo();
		const swap = new Swap(root);
		swap.to(base, ["src"]);
		write({ "src/stray.ts": "made meanwhile" });
		expect(await swap.back()).toContain("src/stray.ts");
	});
});

describe("the script", () => {
	test("refuses an unknown option and an app from outside", () => {
		const prove = (args: string[], env: Record<string, string> = {}) => {
			const run = spawnSync("./scripts/e2e-prove.sh", args, { cwd: REPO, encoding: "utf8", env: { ...process.env, ...env } });
			return { status: run.status, output: run.stdout + run.stderr };
		};
		expect(prove(["--nope"])).toMatchObject({ status: 2, output: expect.stringContaining("Usage:") });
		expect(prove(["--base"])).toMatchObject({ status: 2, output: expect.stringContaining("Usage:") });
		expect(prove(["--base", "HEAD"], { SOL_E2E_APP: "/nowhere" })).toMatchObject({
			status: 2,
			output: expect.stringContaining("SOL_E2E_APP is set"),
		});
		expect(statSync(join(REPO, "scripts/e2e-prove.sh")).mode & 0o111).not.toBe(0);
	});
});
