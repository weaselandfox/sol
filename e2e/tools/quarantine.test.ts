// The quarantine's rules, and the gate failing on them (scripts/e2e-gates.sh quarantine) with a
// fixture quarantine file instead of e2e/quarantine.json.

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkQuarantine, testNamePattern } from "./quarantine";

const REPO = resolve(import.meta.dir, "../..");
const ENTRY = {
	file: "e2e/characterization/search.test.ts",
	test: "keyboard navigation > Down moves the selection (x)",
	issue: "https://github.com/weaselandfox/sol/issues/12",
	since: "2026-12-20",
};
const check = (entries: unknown, today = "2026-12-20") => checkQuarantine(JSON.stringify(entries), today, REPO);

describe("quarantine file", () => {
	test("an empty list and a well-formed entry pass", () => {
		expect(check([])).toEqual({ entries: [], problems: [] });
		expect(check([ENTRY])).toEqual({ entries: [ENTRY], problems: [] });
		expect(checkQuarantine("[]\n").problems).toEqual([]);
	});

	test("an entry may stay 7 days and fails on the 8th", () => {
		expect(check([ENTRY], "2026-12-27").problems).toEqual([]);
		const [problem] = check([ENTRY], "2026-12-28").problems;
		expect(problem).toContain("quarantined 8 days ago (2026-12-20)");
		expect(check([{ ...ENTRY, since: "2026-11-30" }], "2026-12-01").problems).toEqual([]);
	});

	test("malformed entries fail", () => {
		const problems = (entry: unknown) => check([entry]).problems.join("\n");
		expect(problems({ ...ENTRY, issue: undefined })).toContain("no issue");
		expect(problems({ ...ENTRY, issue: "" })).toContain("no issue");
		expect(problems({ ...ENTRY, issue: "flaky, see Slack" })).toContain("issue must be an issue link");
		expect(problems({ ...ENTRY, since: "20-12-2026" })).toContain("since must be a day");
		expect(problems({ ...ENTRY, since: "2026-02-30" })).toContain("since must be a day");
		expect(problems({ ...ENTRY, since: "2026-12-21" })).toContain("in the future");
		expect(problems({ ...ENTRY, test: "" })).toContain("no test");
		expect(problems({ ...ENTRY, file: "e2e/characterization/nope.test.ts" })).toContain("no such file");
		expect(problems({ ...ENTRY, file: "src/lib/clock.test.js" })).toContain("must be a test file under e2e/");
		expect(problems({ ...ENTRY, note: "x" })).toContain("unknown field(s) note");
		expect(problems("a string")).toContain("must be an object");
		expect(check([ENTRY, ENTRY]).problems.join("\n")).toContain("listed twice");
		expect(checkQuarantine("{}").problems).toEqual(["must be a JSON array of entries ([] when empty)"]);
		expect(checkQuarantine("[").problems[0]).toContain("not valid JSON");
	});

	test("a Linear issue link counts as an issue link", () => {
		expect(check([{ ...ENTRY, issue: "https://linear.app/weaselandfox/issue/WF-12/flaky-down" }]).problems).toEqual([]);
	});

	test("the -t pattern matches exactly the full name as bun joins it", () => {
		const pattern = new RegExp(`^${testNamePattern(ENTRY.test)}$`);
		expect(pattern.test("keyboard navigation Down moves the selection (x)")).toBe(true);
		expect(pattern.test("keyboard navigation Down moves the selection x")).toBe(false);
		expect(pattern.test("keyboard navigation > Down moves the selection (x)")).toBe(false);
	});
});

describe("the gate on the quarantine", () => {
	const gate = (entries: unknown, today: string) => {
		const dir = mkdtempSync(join(tmpdir(), "sol-e2e-quarantine-"));
		try {
			const file = join(dir, "quarantine.json");
			writeFileSync(file, typeof entries === "string" ? entries : JSON.stringify(entries));
			const run = spawnSync("./scripts/e2e-gates.sh", ["quarantine"], {
				cwd: REPO,
				encoding: "utf8",
				env: { ...process.env, SOL_E2E_QUARANTINE: file, SOL_E2E_TODAY: today, SOL_E2E_GATES_NESTED: "1" },
			});
			return { status: run.status, output: run.stdout + run.stderr };
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	};

	test("passes on a fresh entry and on an empty file", () => {
		expect(gate([ENTRY], "2026-12-27")).toMatchObject({ status: 0, output: expect.stringContaining("ok (1 quarantined") });
		expect(gate([], "2026-12-27")).toMatchObject({ status: 0, output: expect.stringContaining("ok (0 quarantined") });
	});

	test("fails on an entry older than 7 days", () => {
		const { status, output } = gate([ENTRY], "2026-12-28");
		expect(status).toBe(1);
		expect(output).toContain("quarantined 8 days ago");
	});

	test("fails on a malformed entry", () => {
		expect(gate([{ ...ENTRY, issue: "" }], "2026-12-20")).toMatchObject({ status: 1, output: expect.stringContaining("no issue") });
		expect(gate("not json", "2026-12-20")).toMatchObject({ status: 1, output: expect.stringContaining("not valid JSON") });
	});

	test("the real quarantine file is valid today", () => {
		const run = spawnSync("bun", ["e2e/tools/quarantine.ts"], { cwd: REPO, encoding: "utf8" });
		expect(run.stdout).toContain("quarantine: ok");
		expect(run.status).toBe(0);
	});
});
