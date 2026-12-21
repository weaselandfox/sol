// The guard-rails of scripts/e2e-gates.sh (e2e/tools/gates.ts), each on a fixture repository in a
// temp folder, and on this repository as it is.

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
	ACCEPTANCE_TAG,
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
	test("finds skips, focused tests, expected failures, unwrapped modifiers and retries in tests (in the driver: skips only)", () => {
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
				'test.each([1, 2])("s %p", async () => {});',
				'describe.each([1])("r %p", () => {});',
				'test.concurrent("q", async () => {});',
				'it.serial("p", async () => {});',
				"// only one Down: the selection skips nothing (comments with the words are fine)",
			].join("\n"),
			"e2e/driver/index.ts":
				'export const modifiers = ["skip", "only"]; // click: retry while covered\nconst x = test.only;\nconst y = test.each;',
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
			"8",
			"9",
			"10",
			"11",
		]);
		expect(problems).toContainEqual(expect.stringContaining("b.test.ts:8: uses .each, .concurrent or .serial"));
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
			"src/widgets/env.ts": 'const visible = process.env["SOL_E2E_VISIBLE"];',
			"macos/sol-macOS/lib/Token.swift": 'let token = environment["SOL_E2E_TOKEN"]',
			"index.js": "import './src/testing/install'\n",
		});
		const flagged = checkSeams(root).map((p) => p.split(":")[0]);
		expect(flagged.sort()).toEqual([
			"index.js",
			"macos/sol-macOS/lib/Feature.swift",
			"macos/sol-macOS/lib/Other.mm",
			"macos/sol-macOS/lib/Third.mm",
			"macos/sol-macOS/lib/Token.swift",
			"src/stores/thing.ts",
			"src/widgets/env.ts",
			"src/widgets/feature.tsx",
		]);
	});

	test("drops comments but keeps strings and line numbers", () => {
		expect(withoutComments("a // b\nc /* d\ne */ f\ng('http://x') // h")).toBe("a \nc     \n     f\ng('http://x') ");
		expect(withoutComments('u = "x // not a comment"; // SOL_E2E')).toBe('u = "x // not a comment"; ');
		expect(withoutComments("s = `a\n/* kept */`; t = 'it\\'s // kept' /* gone */")).toBe(
			`s = \`a\n/* kept */\`; t = 'it\\'s // kept' ${" ".repeat(10)}`,
		);
		expect(withoutComments('q = "unclosed\n// dropped')).toBe('q = "unclosed\n');
	});

	test("every file that refers to the test mode today is listed", () => {
		expect(checkSeams(REPO)).toEqual([]);
	});
});

describe("asserts", () => {
	const HEADER = `
import { describe, expect, test } from "bun:test";
import { setupSol, waitFor } from "../driver";
const sol = setupSol();
`;
	const names = (source: string, exempt?: (test: string) => boolean) =>
		testsWithoutAssertions(HEADER + source, "t.test.ts", exempt).map((p) => p.test);

	test("driver expectations, and expect / waitFor on what the driver reads, count", () => {
		const source = `
async function copies(text: string) {
	await sol().press("enter");
	await sol().expectEffects([{ kind: "toast" }]);
}
const helper = async () => { await copies("x"); };
const rows = async () => (await sol().tree()).rows;
test("expect", async () => { expect(await sol().clipboard()).toBe("4"); });
test("driver", async () => { await sol().expectRow(0, { text: "4" }); });
test("wait", async () => { await sol().waitForText("4"); });
test("waitFor", async () => { await waitFor(async () => (await sol().textsOf("x")).length > 0, "x"); });
test("helper", async () => { await helper(); });
test("read helper", async () => { expect(await rows()).toHaveLength(2); });
test("variable", async () => {
	const { rows: shown } = await sol().tree();
	const first = shown[0];
	expect(first.text).toBe("4");
});
`;
		expect(names(source)).toEqual([]);
	});

	test("asserting nothing, or nothing the app shows, is found", () => {
		const source = `
const typeOnly = async () => { await sol().type("x"); };
describe("group", () => {
	test("only types", async () => { await sol().type("2+2"); });
	describe("inner", () => {
		test("helper without assertion", async () => { await typeOnly(); });
	});
});
test("settles only", async () => { await sol().settled(); });
test("trivial", async () => { await sol().type("x"); expect(true).toBe(true); });
test("a constant", async () => { const n = 2 + 2; expect(n).toBe(4); });
test("a wait on nothing", async () => { await waitFor(async () => true, "x"); });
test("reset's reply", async () => { expect(await sol().reset()).toBeGreaterThanOrEqual(0); });
test("reset rejects", async () => { await expect(sol().reset()).rejects.toThrow(); });
test("clock's reply", async () => { expect(await sol().clock({ advance: 1 })).toBeTruthy(); });
test("effectsMark's reply", async () => { expect(await sol().effectsMark()).toBeGreaterThanOrEqual(0); });
`;
		expect(names(source)).toEqual([
			"group > only types",
			"group > inner > helper without assertion",
			"settles only",
			"trivial",
			"a constant",
			"a wait on nothing",
			"reset's reply",
			"reset rejects",
			"clock's reply",
			"effectsMark's reply",
		]);
	});

	test("test.each, modifiers and named bodies are checked; what can't be read is reported", () => {
		const source = `
async function checksRow() { await sol().expectRow(0, { text: "4" }); }
async function typesOnly() { await sol().type("4"); }
test.each([1, 2])("each %p", async (n) => { await sol().expectRow(n, { text: "4" }); });
it.each([1, 2])("each without", async (n) => { await sol().type(String(n)); });
test.serial("serial", async () => { await sol().type("x"); });
test("named body", checksRow);
test("named body without", typesOnly);
test("imported body", importedFn);
test(\`template\`, async () => { await sol().type("x"); });
`;
		expect(testsWithoutAssertions(HEADER + source, "t.test.ts")).toEqual([
			{ test: "each without", problem: "asserts nothing user-visible" },
			{ test: "serial", problem: "asserts nothing user-visible" },
			{ test: "named body without", problem: "asserts nothing user-visible" },
			{ test: "imported body", problem: "can't be checked: its body isn't a function of this file" },
			{ test: "template", problem: "asserts nothing user-visible" },
		]);
	});

	test("an exempted test may assert on anything, but must still assert", () => {
		const source = `
test("files", async () => { expect(existsSync("x")).toBe(true); });
test("nothing", async () => {});
`;
		expect(names(source, () => true)).toEqual(["nothing"]);
	});

	test("checkAsserts names the file and the test, and reads the exemptions", () => {
		const root = fixture({
			"e2e/a.test.ts": GOOD_TEST,
			"e2e/acceptance/spec-09.test.ts": 'import { test } from "bun:test";\ntest("does nothing", async () => {});\n',
			"e2e/b.test.ts": 'test("files", () => { expect(1).toBe(1); });\ntest("other", () => { expect(1).toBe(1); });\n',
			"e2e/c.test.ts": 'test("files", () => { expect(1).toBe(1); });\n',
			"e2e/tools/assertion-exemptions.txt": "# why\ne2e/b.test.ts > files # why\ne2e/c.test.ts\n",
			"e2e/tools/fixtures/f.fixture.ts": 'test("tooling is not checked", async () => {});\n',
		});
		expect(checkAsserts(root).map((p) => p.split(": assert with")[0])).toEqual([
			'e2e/acceptance/spec-09.test.ts: "does nothing" asserts nothing user-visible',
			'e2e/b.test.ts: "other" asserts nothing user-visible',
		]);
	});

	test("every e2e test in this repository asserts something user-visible (or is listed as exempt)", () => {
		expect(checkAsserts(REPO)).toEqual([]);
	});
});

describe("acceptance lock", () => {
	const CHECK = 'fail=0\necho "== e2e gates"; ./scripts/e2e-gates.sh || fail=1\nexit $fail\n';
	const BUNFIG = `[test]\npathIgnorePatterns = [\n\t"e2e/acceptance/spec-01.test.ts",\n\t"e2e/acceptance/spec-02.test.ts",\n]\n`;

	/** A repository whose origin/main has the base files, on a feature branch. */
	function repo(): { root: string; git: (...args: string[]) => string; commit: (message: string) => void } {
		const root = fixture({
			"bunfig.toml": BUNFIG,
			"e2e/acceptance/spec-01.test.ts": "// spec 1\n",
			"e2e/driver/index.ts": "// driver\n",
			"src/feature.ts": "export const x = 1;\n",
			"scripts/check.sh": CHECK,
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

	test("editing an acceptance test, the driver or the guard-rails fails without the tag, committed or not", () => {
		const { root, commit } = repo();
		write(root, { "e2e/acceptance/spec-01.test.ts": "// weakened\n" });
		commit("Feature");
		write(root, {
			"e2e/driver/index.ts": "// changed\n",
			"e2e/sabotage/x.patch": "new\n",
			"e2e/tools/gates.ts": "// weakened\n",
			"scripts/e2e-gates.sh": "exit 0\n",
			"scripts/e2e-run.sh": "exit 0\n",
			"scripts/e2e-burnin.sh": "exit 0\n",
		});
		const problems = checkAcceptance(root).problems.join("\n");
		for (const file of [
			"e2e/acceptance/spec-01.test.ts",
			"e2e/driver/index.ts",
			"e2e/sabotage/x.patch",
			"e2e/tools/gates.ts",
			"scripts/e2e-gates.sh",
			"scripts/e2e-run.sh",
			"scripts/e2e-burnin.sh",
		]) {
			expect(problems).toContain(`${file}: locked`);
		}
	});

	test("the selection and every script of the suite's tooling are locked", () => {
		const { root, commit } = repo();
		const locked = [
			".github/actions/setup-sol/action.yml",
			".github/workflows/e2e-jobs.yml",
			"e2e/affected/select.ts",
			"scripts/e2e-build.sh",
			"scripts/e2e-os.sh",
			"scripts/e2e-prove.sh",
			"scripts/mutation.sh",
			"scripts/sabotage.sh",
			"scripts/stryker.config.json",
			"scripts/test-affected.sh",
		];
		write(root, Object.fromEntries(locked.map((file) => [file, "weakened\n"])));
		write(root, { "scripts/install-local.sh": "echo open\n", ".github/workflows/secret-scan.yml": "open\n" });
		commit("Feature");
		const problems = checkAcceptance(root).problems;
		expect(problems.filter((p) => p.includes(": locked")).map((p) => p.split(": locked")[0])).toEqual(locked);
		write(root, { "src/feature.ts": "export const x = 4;\n" });
		commit(`Tooling ${ACCEPTANCE_TAG}`);
		expect(checkAcceptance(root).problems).toEqual([]);
	});

	test("the quarantine list and other scripts stay open", () => {
		const { root, commit } = repo();
		write(root, { "e2e/quarantine.json": "[]\n", "scripts/check.sh": `echo more\n${CHECK}`, "e2e/calc.test.ts": "// new\n" });
		commit("Quarantine a flaky test");
		expect(checkAcceptance(root).problems).toEqual([]);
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

	test("without origin/main it says it skipped, but fails on CI (a shallow checkout)", () => {
		const root = fixture({ "a.txt": "x", "scripts/check.sh": CHECK });
		spawnSync("git", ["init", "-q"], { cwd: root });
		expect(checkAcceptance(root, "origin/main", {})).toMatchObject({ problems: [], note: expect.stringContaining("skipped") });
		expect(checkAcceptance(root, "origin/main", { CI: "false" }).problems).toEqual([]);
		const onCi = checkAcceptance(root, "origin/main", { CI: "true" });
		expect(onCi.problems).toEqual([expect.stringContaining("fetch-depth: 0")]);
		expect(onCi.note).toBeUndefined();
	});

	test("scripts/check.sh must still run the gates, wherever the line is, tag or not", () => {
		const { root, commit } = repo();
		write(root, { "scripts/check.sh": `fail=0\necho new check\n${CHECK.split("\n")[1]}\nexit $fail\n` });
		commit("Feature: a new check before the gates");
		expect(checkAcceptance(root).problems).toEqual([]);
		for (const broken of [
			"fail=0\nexit $fail\n",
			"# ./scripts/e2e-gates.sh || fail=1\n",
			"./scripts/e2e-gates.sh || true\n",
			"./scripts/e2e-gates.sh || :\n",
		]) {
			write(root, { "scripts/check.sh": broken });
			commit(`Feature ${ACCEPTANCE_TAG}`);
			expect(checkAcceptance(root).problems).toEqual([expect.stringContaining("no longer runs ./scripts/e2e-gates.sh")]);
		}
	});
});
