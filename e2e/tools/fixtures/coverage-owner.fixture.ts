// Run by e2e/tools/affected.test.ts with SOL_E2E_COVERAGE_DIR set: a test file that doesn't
// load the driver starts a bun test of its own before anything loads the driver (as
// e2e/artifacts.test.ts does when it runs first), then loads it. Writes who collects
// coverage to $COVERAGE_OWNER_OUT.parent and .child.
import { test } from "bun:test";
import { resolve } from "node:path";

const REPO = resolve(import.meta.dir, "../../..");
const OUT = process.env.COVERAGE_OWNER_OUT;
if (!OUT) throw new Error("COVERAGE_OWNER_OUT is unset: run this through e2e/tools/affected.test.ts");

test("who collects coverage", async () => {
	if (process.env.COVERAGE_OWNER_CHILD) {
		const { collecting } = await import("../../driver/coverage");
		await Bun.write(`${OUT}.child`, String(collecting()));
		return;
	}
	const child = Bun.spawnSync(["bun", "test", "./e2e/tools/fixtures/coverage-owner.fixture.ts"], {
		cwd: REPO,
		env: { ...process.env, COVERAGE_OWNER_CHILD: "1" },
		stdout: "pipe",
		stderr: "pipe",
	});
	if (child.exitCode !== 0) throw new Error(`the child run failed: ${child.stderr.toString()}`);
	const { collecting } = await import("../../driver/coverage");
	await Bun.write(`${OUT}.parent`, String(collecting()));
}, 20_000);
