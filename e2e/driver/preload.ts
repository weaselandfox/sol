// Loaded before every test file (bunfig.toml → [test] preload). bun's hooks can't tell whether a
// test failed or what it is called, so this wraps `test`/`it` and `describe` from "bun:test": a test
// whose body throws gets its failure artifacts gathered (artifacts.ts) before bun reports the
// error, which is passed on unchanged. A test bun stops at its time limit is caught by the global
// `afterEach` below. Tests that don't drive an app (bun test src) are unaffected.

import * as bunTest from "bun:test";
import { callerTestFile, collectFailure, type TestInfo, testFileLoaded, testStarted } from "./artifacts";

type Fn = (...args: unknown[]) => unknown;
type Registrar = Fn & Record<string, unknown>;

/** bun's default time limit per test (a `--timeout` flag or `setDefaultTimeout` isn't seen here). */
const DEFAULT_TIMEOUT_MS = 5000;
const names: string[] = [];
let running: TestInfo | undefined;

/** bun's modifiers (lazy properties, not own ones); the wrapper hands them on, unwrapped. */
const MODIFIERS = ["skip", "only", "todo", "each", "if", "skipIf", "todoIf", "failing", "concurrent", "serial"];

function withProperties(wrapper: Fn, original: Registrar): Registrar {
	for (const key of MODIFIERS) Object.defineProperty(wrapper, key, { get: () => original[key] });
	return wrapper as Registrar;
}

function wrapTest(original: Registrar): Registrar {
	return withProperties((name: unknown, fn: unknown, ...rest: unknown[]) => {
		// A `done` callback (fn.length > 0) is bun's to handle: such a test is passed on as it is.
		if (typeof name !== "string" || typeof fn !== "function" || fn.length > 0) return original(name, fn, ...rest);
		const file = callerTestFile();
		testFileLoaded(file);
		const fullName = [...names, name].join(" > ");
		const option = rest[0] as number | { timeout?: number } | undefined;
		const limit = typeof option === "number" ? option : (option?.timeout ?? DEFAULT_TIMEOUT_MS);
		return original(
			name,
			async () => {
				const test = { file, name: fullName, finished: false };
				const started = performance.now();
				running = test;
				testStarted(test);
				try {
					return await (fn as Fn)();
				} catch (error) {
					if (!test.finished) {
						test.finished = true;
						// Past bun's limit, bun has already failed the test (and killed the app it started).
						const late = performance.now() - started >= limit;
						await collectFailure(test, error, late ? `timed out (bun's limit, ${limit} ms)` : "failed");
					}
					throw error;
				} finally {
					test.finished = true;
				}
			},
			...rest,
		);
	}, original);
}

function wrapDescribe(original: Registrar): Registrar {
	return withProperties((name: unknown, fn: unknown, ...rest: unknown[]) => {
		if (typeof fn !== "function") return original(name, fn, ...rest);
		return original(
			name,
			(...args: unknown[]) => {
				names.push(String(name));
				try {
					return (fn as Fn)(...args);
				} finally {
					names.pop();
				}
			},
			...rest,
		);
	}, original);
}

// A test bun stopped at its time limit never returns: gather its artifacts here, while its last
// command may still be pending.
bunTest.afterEach(async () => {
	const test = running;
	running = undefined;
	if (test && !test.finished) {
		test.finished = true;
		await collectFailure(test, new Error("the test did not finish in time (bun's time limit)"), "timed out");
	}
});

const test = wrapTest(bunTest.test as unknown as Registrar);
const describe = wrapDescribe(bunTest.describe as unknown as Registrar);
bunTest.mock.module("bun:test", () => ({ ...bunTest, test, it: test, describe }));
