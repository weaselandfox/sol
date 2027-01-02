// The plain rules (scripts/e2e-rules.sh), on a small tree that keeps them all, with one bad line at a time.

import { afterAll, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const SCRIPT = resolve(import.meta.dir, "../../scripts/e2e-rules.sh");
const dir = mkdtempSync(join(tmpdir(), "e2e-rules-test-"));

function write(path: string, content: string) {
	mkdirSync(dirname(join(dir, path)), { recursive: true });
	writeFileSync(join(dir, path), `${content}\n`);
}

function rules() {
	const { status, stdout } = spawnSync(SCRIPT, [dir], { encoding: "utf8" });
	return { status, stdout };
}

const TEST = "e2e/characterization/search.test.ts";

beforeEach(() => {
	for (const path of ["app", "e2e"]) rmSync(join(dir, path), { recursive: true, force: true });
	write("app/Package.swift", 'let isE2E = ProcessInfo.processInfo.environment["SOL_E2E"] == "1"');
	write("app/Sources/Sol/Testing/Bridge.swift", "#if SOL_E2E");
	write("app/Sources/Sol/System/System.swift", 'if E2E.intercept("quit") { return }');
	write("app/Sources/Sol/Views/RootView.swift", "struct RootView: View {}");
	write("app/Sources/SolCore/JSON.swift", "public enum JSON {}");
	write("e2e/driver/index.ts", "await Bun.sleep(5); // test.only in a comment of the driver");
	write(TEST, '// see calculator.test.ts\nimport { test } from "bun:test";\ntest("sleeps on it", () => {});');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("a tree that keeps the rules passes", () => {
	expect(rules()).toEqual({ status: 0, stdout: "ok\n" });
});

test("`it` as a parameter passes", () => {
	write(TEST, 'rows.find((it) => it.text === "x" || it["name"] || it.iffy || it.skipped);');
	expect(rules()).toEqual({ status: 0, stdout: "ok\n" });
});

const BAD: [rule: string, path: string, line: string][] = [
	["SOL_E2E outside", "app/Sources/Sol/System/System.swift", "#if SOL_E2E"],
	["what Sol shows or knows", "app/Sources/Sol/Views/RootView.swift", "if E2E.isOn { Text(\"test\") }"],
	["what Sol shows or knows", "app/Sources/SolCore/Clock.swift", "E2E.now"],
	["sleeps", TEST, "await Bun.sleep(100);"],
	["sleeps", TEST, "await sleep(100);"],
	["sleeps", TEST, "sleepSync(100);"],
	["sleeps", TEST, "setTimeout(done, 100);"],
	["debug state", TEST, "await sol().debugState();"],
	["debug state", TEST, "await sol().send(`state`);"],
	["only plain test", TEST, 'test.only("x", () => {});'],
	["only plain test", TEST, '\tit.skip("x", () => {});'],
	["only plain test", TEST, 'it.skipIf(true)("x", () => {});'],
	["only plain test", TEST, 'it["only"]("x", () => {});'],
	["only plain test", TEST, 'test.concurrent.skip("x", () => {});'],
	["only plain test", TEST, 'test.serial.only("x", () => {});'],
	["only plain test", TEST, 'describe.each([1])("x", () => {});'],
	["only plain test", TEST, 'test["skip"]("x", () => {});'],
	["only plain test", TEST, 'xit("x", () => {});'],
	["only plain test", TEST, 'xtest("x", () => {});'],
	["only plain test", TEST, 'xdescribe("x", () => {});'],
	["only plain test", TEST, 'test("x", () => {}, { retry: 2 });'],
];
for (const [rule, path, line] of BAD) {
	test(`refused: ${line.split("\n").at(-1)} (${path})`, () => {
		write(path, line);
		const { status, stdout } = rules();
		expect(stdout.match(/^NOT ALLOWED: .*/gm)).toEqual([expect.stringContaining(rule)]);
		expect(status).toBe(1);
	});
}

test("a folder that isn't there is an error, not a pass", () => {
	rmSync(join(dir, "app"), { recursive: true });
	expect(rules().status).toBe(1);
	rmSync(join(dir, "e2e"), { recursive: true });
	expect(rules().stdout).toContain("no e2e tests found");
});
