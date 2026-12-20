// The guard-rails of scripts/e2e-gates.sh (e2e/tools/gates.ts), each on a fixture repository in a
// temp folder, and on this repository as it is.

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
	checkAcceptance,
	checkAsserts,
	checkPatterns,
	checkSeams,
	testsWithoutAssertions,
	withoutComments,
} from "./gates";

const REPO = resolve(import.meta.dir, "../..");
const roots: string[] = [];

/** A fixture repository with these files. */
function fixture(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "sol-e2e-gates-"));
	roots.push(root);
	write(root, files);
	return root;
}

function write(root: string, files: Record<string, string>) {
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), content);
	}
}

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const GOOD_TEST = `import { expect, test } from "bun:test";
import { setupSol } from "../driver";
const sol = setupSol();
test("2+2 shows 4 @smoke", async () => {
	await sol().type("2+2");
	await sol().expectRow(0, { text: "4" });
});
`;

describe("patterns", () => {
	test("finds skips, focused tests, expected failures and retries in tests (in the driver: skips only)", () => {
		const root = fixture({
			"e2e/a.test.ts": GOOD_TEST,
			"e2e/characterization/b.test.ts": [
				'test.skip("x", async () => {});',
				'describe.only("y", () => {});',
				'test.todo("z");',
				'test.failing("w", async () => {});',
				'test.if(false)("v", async () => {});',
				'xit("u", async () => {});',
				'test("t", async () => {}, { retry: 3 });',
				"// only one Down: the selection skips nothing (comments with the words are fine)",
			].join("\n"),
			"e2e/driver/index.ts": 'export const modifiers = ["skip", "only"]; // click: retry while covered\nconst x = test.only;',
			"bunfig.toml": "[test]\nretry = 2\n",
			"scripts/e2e-run.sh": "bun test --retry=3 e2e\n# --retry in a comment is fine\n",
		});
		const problems = checkPatterns(root);
		expect(problems.filter((p) => p.startsWith("e2e/characterization/b.test.ts")).map((p) => p.split(":")[1])).toEqual([
			"1",
			"2",
			"3",
			"4",
			"5",
			"6",
			"7",
		]);
		expect(problems.filter((p) => p.startsWith("e2e/driver/"))).toEqual([
			"e2e/driver/index.ts:2: skips, focuses or expects a failure: const x = test.only;",
		]);
		expect(problems.some((p) => p.startsWith("e2e/a.test.ts"))).toBe(false);
		expect(problems.filter((p) => p.startsWith("bunfig.toml:2"))).toHaveLength(1);
		expect(problems.filter((p) => p.startsWith("scripts/e2e-run.sh"))).toEqual([
			"scripts/e2e-run.sh:1: retries: bun test --retry=3 e2e",
		]);
	});

	test("finds nothing in this repository", () => {
		expect(checkPatterns(REPO)).toEqual([]);
	});
});

describe("seams", () => {
	const SEAMS = "# comment\nsrc/testing/\nsrc/config.ts\nmacos/sol-macOS/Testing/\n";

	test("allows the listed files and folders; flags test-mode code elsewhere, not comments", () => {
		const root = fixture({
			"e2e/tools/test-mode-seams.txt": SEAMS,
			"src/testing/bridge.ts": "native.e2eRecord(json);",
			"src/config.ts": "if (!NativeModules.SolNative.getConstants().e2e) init();",
			"macos/sol-macOS/Testing/E2E.swift": "#if SOL_E2E\nenum E2E {}\n#endif",
			"src/widgets/calc.tsx": "// Fork: the E2E build (Testing/E2E.swift) reads e2eClock\nconst url = 'https://example.com/e2e';\n",
			"src/widgets/feature.tsx": "const fast = SolNative.getConstants().e2e ? 0 : 300;",
			"src/stores/thing.ts": "import { record } from '../testing/bridge';",
			"macos/sol-macOS/lib/Feature.swift": "if E2E.isOn { return }",
			"macos/sol-macOS/lib/Other.mm": "#ifdef SOL_E2E\n#endif",
			"macos/sol-macOS/lib/Third.mm": "if ([SolE2E isOn]) {}",
			"index.js": "import './src/testing/install'\n",
		});
		const flagged = checkSeams(root).map((p) => p.split(":")[0]);
		expect(flagged.sort()).toEqual([
			"index.js",
			"macos/sol-macOS/lib/Feature.swift",
			"macos/sol-macOS/lib/Other.mm",
			"macos/sol-macOS/lib/Third.mm",
			"src/stores/thing.ts",
			"src/widgets/feature.tsx",
		]);
	});

	test("drops comments but keeps URLs and line numbers", () => {
		expect(withoutComments("a // b\nc /* d\ne */ f\ng('http://x') // h")).toBe("a \nc     \n     f\ng('http://x') ");
	});

	test("every file that refers to the test mode today is listed", () => {
		expect(checkSeams(REPO)).toEqual([]);
	});
});

describe("asserts", () => {
	test("a test that asserts nothing is found; expect, driver expectations, waits and local helpers count", () => {
		const source = `
import { describe, expect, test } from "bun:test";
import { setupSol, waitFor } from "../driver";
const sol = setupSol();
async function copies(text: string) {
	await sol().press("enter");
	await sol().expectEffects([{ kind: "toast" }]);
}
const helper = async () => { await copies("x"); };
const typeOnly = async () => { await sol().type("x"); };
test("expect", async () => { expect(await sol().clipboard()).toBe("4"); });
test("rejects", async () => { await expect(sol().reset()).rejects.toThrow(); });
test("driver", async () => { await sol().expectRow(0, { text: "4" }); });
test("wait", async () => { await sol().waitForText("4"); });
test("waitFor", async () => { await waitFor(async () => true, "x"); });
test("helper", async () => { await helper(); });
describe("group", () => {
	test("only types", async () => { await sol().type("2+2"); });
	describe("inner", () => {
		test("helper without assertion", async () => { await typeOnly(); });
	});
});
test("settles only", async () => { await sol().settled(); });
`;
		expect(testsWithoutAssertions(source)).toEqual([
			"group > only types",
			"group > inner > helper without assertion",
			"settles only",
		]);
	});

	test("checkAsserts names the file and the test", () => {
		const root = fixture({
			"e2e/a.test.ts": GOOD_TEST,
			"e2e/acceptance/spec-09.test.ts": 'import { test } from "bun:test";\ntest("does nothing", async () => {});\n',
			"e2e/tools/fixtures/f.fixture.ts": 'test("tooling is not checked", async () => {});\n',
		});
		expect(checkAsserts(root)).toEqual([
			'e2e/acceptance/spec-09.test.ts: "does nothing" asserts nothing: use expect(…) or a driver expectation (expectRow, expectEffects, waitForText, …)',
		]);
	});

	test("every e2e test in this repository asserts something", () => {
		expect(checkAsserts(REPO)).toEqual([]);
	});
});

describe("acceptance lock", () => {
	const BUNFIG = `[test]\npathIgnorePatterns = [\n\t"e2e/acceptance/spec-01.test.ts",\n\t"e2e/acceptance/spec-02.test.ts",\n]\n`;

	/** A repository whose origin/main has the base files, on a feature branch. */
	function repo(): { root: string; git: (...args: string[]) => string; commit: (message: string) => void } {
		const root = fixture({
			"bunfig.toml": BUNFIG,
			"e2e/acceptance/spec-01.test.ts": "// spec 1\n",
			"e2e/driver/index.ts": "// driver\n",
			"src/feature.ts": "export const x = 1;\n",
		});
		const git = (...args: string[]) => {
			const run = spawnSync("git", args, { cwd: root, encoding: "utf8" });
			if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
			return run.stdout;
		};
		git("init", "-q", "-b", "main");
		git("config", "user.email", "test@example.com");
		git("config", "user.name", "test");
		git("config", "commit.gpgsign", "false");
		git("config", "core.hooksPath", "/dev/null");
		git("add", ".");
		git("commit", "-q", "-m", "base");
		git("update-ref", "refs/remotes/origin/main", "HEAD");
		git("checkout", "-q", "-b", "fork/feature");
		return {
			root,
			git,
			commit: (message: string) => {
				git("add", "-A");
				git("commit", "-q", "-m", message);
			},
		};
	}

	test("feature changes elsewhere pass", () => {
		const { root, commit } = repo();
		write(root, { "src/feature.ts": "export const x = 2;\n" });
		commit("Feature");
		expect(checkAcceptance(root).problems).toEqual([]);
	});

	test("editing an acceptance test or the driver fails without the tag, committed or not", () => {
		const { root, commit } = repo();
		write(root, { "e2e/acceptance/spec-01.test.ts": "// weakened\n" });
		commit("Feature");
		write(root, { "e2e/driver/index.ts": "// changed\n", "e2e/sabotage/x.patch": "new\n" });
		const problems = checkAcceptance(root).problems.join("\n");
		expect(problems).toContain("e2e/acceptance/spec-01.test.ts: locked");
		expect(problems).toContain("e2e/driver/index.ts: locked");
		expect(problems).toContain("e2e/sabotage/x.patch: locked");
	});

	test("passes with [acceptance-change] in a commit message", () => {
		const { root, commit } = repo();
		write(root, { "e2e/driver/index.ts": "// changed\n" });
		commit("Driver: a new wait [acceptance-change]");
		write(root, { "src/feature.ts": "export const x = 3;\n" });
		commit("Feature");
		expect(checkAcceptance(root)).toMatchObject({ problems: [] });
	});

	test("a spec's PR may drop its own bunfig.toml line, nothing else", () => {
		const { root, commit } = repo();
		write(root, { "bunfig.toml": BUNFIG.replace('\t"e2e/acceptance/spec-01.test.ts",\n', "") });
		commit("Spec 1");
		expect(checkAcceptance(root).problems).toEqual([]);
		write(root, { "bunfig.toml": BUNFIG.replace('",\n]\n', '",\n\t"e2e/characterization/flaky.test.ts",\n]\nretry = 3\n') });
		const problems = checkAcceptance(root).problems.join("\n");
		expect(problems).toContain('+\t"e2e/characterization/flaky.test.ts",');
		expect(problems).toContain("+retry = 3");
	});

	test("says so when there is no origin/main to compare with", () => {
		const root = fixture({ "a.txt": "x" });
		spawnSync("git", ["init", "-q"], { cwd: root });
		expect(checkAcceptance(root)).toMatchObject({ problems: [], note: expect.stringContaining("skipped") });
	});
});
