// Fork: the JS half of the e2e bridge's `coverage` command (e2e/PROTOCOL.md → Coverage).
// The E2E bundle is instrumented with istanbul (metro.coverage.config.js): every module
// under src/ (src/testing/ excepted) counts its statements, functions and branches in
// `global.__coverage__`. This lists the files whose counters moved since the last reset,
// for the e2e suite's per-test coverage map, and zeroes them on request.

type FileCoverage = {
	s: Record<string, number>;
	f: Record<string, number>;
	b: Record<string, number[]>;
};

function ran(file: FileCoverage): boolean {
	for (const key in file.s) if (file.s[key] > 0) return true;
	for (const key in file.f) if (file.f[key] > 0) return true;
	for (const key in file.b) if (file.b[key].some((n) => n > 0)) return true;
	return false;
}

/** Zeroes in place: the instrumented code holds on to these objects. */
function zero(file: FileCoverage) {
	for (const key in file.s) file.s[key] = 0;
	for (const key in file.f) file.f[key] = 0;
	for (const key in file.b) file.b[key].fill(0);
}

/** The source files (absolute paths at bundle time) that ran since the last reset. */
export async function coverage({ reset }: Record<string, unknown>) {
	const all = (globalThis as { __coverage__?: Record<string, FileCoverage> })
		.__coverage__;
	if (!all) return { instrumented: false, files: [] };
	const files: string[] = [];
	for (const [path, file] of Object.entries(all)) {
		if (ran(file)) files.push(path);
		if (reset === true) zero(file);
	}
	return { instrumented: true, files };
}
