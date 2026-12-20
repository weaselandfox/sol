// Tests of the selection's own logic (no app): reading tests from source, what a changed file
// means, bunfig.toml's acceptance exception and bun's JUnit report.

import { describe, expect, test } from "bun:test";
import { junitTests } from "./map";
import { acceptanceTurnedOn, classify, ignoredPatterns } from "./select";
import { changedTests, parseTests } from "./tests";

const FILE = `import { describe, expect, test } from "bun:test";
const sol = setupSol();
test("top @smoke", async () => {
	expect(1).toBe(1);
});
describe("calc (x)", () => {
	describe("inner", () => {
		test("1 + 1", () => {});
	});
	for (const [q, v] of rows) {
		test(\`\${q} shows \${v}\`, () => {});
	}
});
`;

describe("parseTests", () => {
	test("names tests as bun -t sees them: describes and test joined by spaces", () => {
		const { tests } = parseTests(FILE);
		expect(tests.map((t) => t.name)).toEqual(["top @smoke", "calc (x) inner 1 + 1", "calc (x) ${q} shows ${v}"]);
		expect(new RegExp(tests[1].pattern).test("calc (x) inner 1 + 1")).toBe(true);
		expect(new RegExp(tests[1].pattern).test("calc (x) inner 1 1")).toBe(false);
	});

	test("a name built at run time matches what it can become", () => {
		const pattern = new RegExp(parseTests(FILE).tests[2].pattern);
		expect(pattern.test("calc (x) 1,5 + 1 shows 2,5")).toBe(true);
		expect(pattern.test("calc (x) inner 1 + 1")).toBe(false);
	});

	test("test.each, test.if and describe.each are tests too; .each placeholders match anything", () => {
		const { tests } = parseTests(`
describe.each([1, 2])("group %d", (n) => {
	test.each([[1, 2]])("adds %d + %d", (a, b) => {});
	test.if(mac)("on a Mac", () => {});
});
test.skipIf(ci)("costs $5", () => {});
test.only.each([{ a: 1 }])("row $a.b", () => {});
`);
		expect(tests.map((t) => t.pattern)).toEqual([
			"^group .* adds .* \\+ .*$",
			"^group .* on a Mac$",
			"^costs \\$5$",
			"^row .*$",
		]);
		expect(new RegExp(tests[0].pattern).test("group 2 adds 1 + 2")).toBe(true);
	});
});

describe("changedTests", () => {
	test("a new file: every test", () => {
		expect(changedTests(null, FILE)).toMatchObject({ whole: true, tests: { length: 3 } });
	});

	test("a changed body or a new test: only those", () => {
		const head = FILE.replace("toBe(1)", "toBe(2)").replace(
			'describe("calc (x)", () => {',
			'test("added", () => {});\ndescribe("calc (x)", () => {',
		);
		const { tests, whole } = changedTests(FILE, head);
		expect(whole).toBe(false);
		expect(tests.map((t) => t.name)).toEqual(["top @smoke", "added"]);
	});

	test("a change outside the tests: every test", () => {
		const { tests, whole } = changedTests(FILE, FILE.replace("setupSol()", 'setupSol({ base: "x" })'));
		expect(whole).toBe(true);
		expect(tests).toHaveLength(3);
	});

	test("an unchanged file: nothing", () => {
		expect(changedTests(FILE, FILE).tests).toEqual([]);
	});
});

describe("classify", () => {
	test.each([
		["src/lib/calculator.ts", "code"],
		["macos/sol-macOS/lib/SolNative.swift", "code"],
		["src/lib/clock.test.js", "unit"],
		["src/types.d.ts", "none"],
		["docs/fork/e2e-step4.md", "docs"],
		["e2e/PROTOCOL.md", "docs"],
		["e2e/characterization/calculator.test.ts", "test"],
		["e2e/driver/index.ts", "infra"],
		["e2e/fixtures/default/config.json", "infra"],
		["e2e/helpers.ts", "infra"],
		["src/testing/bridge.ts", "infra"],
		["macos/sol-macOS/Testing/E2EBridge.swift", "infra"],
		["macos/sol.xcodeproj/project.pbxproj", "infra"],
		["macos/Podfile.lock", "infra"],
		["e2e/tsconfig.json", "infra"],
		["bunfig.toml", "infra"],
		["scripts/test-affected.sh", "infra"],
		[".github/workflows/e2e.yml", "none"],
	])("%s is %s", (path, kind) => {
		expect(classify(path).kind as string).toBe(kind);
	});
});

describe("bunfig.toml", () => {
	const diff = (lines: string) => `diff --git a/bunfig.toml b/bunfig.toml
index 1..2 100644
--- a/bunfig.toml
+++ b/bunfig.toml
@@ -7,2 +7,0 @@ pathIgnorePatterns = [
${lines}`;

	test("removing acceptance lines turns those files on", () => {
		expect(acceptanceTurnedOn(diff('-\t"e2e/acceptance/spec-01.test.ts",\n-\t"e2e/acceptance/spec-02.test.ts",\n'))).toEqual([
			"e2e/acceptance/spec-01.test.ts",
			"e2e/acceptance/spec-02.test.ts",
		]);
	});

	test("any other change is not the exception", () => {
		expect(acceptanceTurnedOn(diff('+\t"e2e/acceptance/spec-06.test.ts",\n'))).toBeNull();
		expect(acceptanceTurnedOn(diff('-\t"e2e/characterization/search.test.ts",\n'))).toBeNull();
		expect(acceptanceTurnedOn(diff("-timeout = 5000\n"))).toBeNull();
	});

	test("reads the ignored paths", () => {
		expect(ignoredPatterns('[test]\npathIgnorePatterns = [\n\t"a.test.ts",\n\t"b.test.ts",\n]\n')).toEqual([
			"a.test.ts",
			"b.test.ts",
		]);
	});
});

test("junitTests reads full names in report order, skipped ones marked", () => {
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="3">
  <testsuite name="e2e/a.test.ts" file="e2e/a.test.ts" tests="3">
    <testcase name="t5" classname="" file="e2e/a.test.ts" line="6">
      <skipped />
    </testcase>
    <testsuite name="d &amp; e" file="e2e/a.test.ts" line="4">
      <testsuite name="f" file="e2e/a.test.ts" line="4">
        <testcase name="t &gt; 2" classname="f &gt; d" file="e2e/a.test.ts" line="4" />
      </testsuite>
    </testsuite>
    <testcase name="t1" classname="" file="e2e/a.test.ts" line="3">
      <failure message="x" />
    </testcase>
  </testsuite>
</testsuites>`;
	expect(junitTests(xml)).toEqual([
		{ file: "e2e/a.test.ts", name: "t5", skipped: true },
		{ file: "e2e/a.test.ts", name: "d & e f t > 2", skipped: false },
		{ file: "e2e/a.test.ts", name: "t1", skipped: false },
	]);
});
