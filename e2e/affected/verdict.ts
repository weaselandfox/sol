// The red→green proof's verdicts (prove.ts): what a changed test's results on the base's and the
// head's app say. No app and no git here, so e2e/tools/prove.test.ts covers the rules.

import type { JUnitTest } from "./map";

/** A line of `scripts/test-affected.sh --changed-tests`. */
export type Changed = { file: string; name: string; pattern: string };

export function readChanged(output: string): Changed[] {
	return output
		.split("\n")
		.filter(Boolean)
		.map((line) => {
			const [file, name, pattern] = line.split("\t");
			return { file, name, pattern };
		});
}

/** Tests that may pass on the base, by `file > describe > test`, with the reason. */
export type Exemptions = { reasons: Map<string, string>; problems: string[] };

/** e2e/tools/proof-exemptions.txt: `file > full test name # reason`; whole-line # comments. */
export function readProofExemptions(text: string): Exemptions {
	const reasons = new Map<string, string>();
	const problems: string[] = [];
	for (const line of text.split("\n").map((line) => line.trim())) {
		if (!line || line.startsWith("#")) continue;
		const [, name, reason] = line.match(/^(.*?)\s+#\s*(.*)$/) ?? [];
		if (!name || !reason) problems.push(`no reason (\`file > test name # reason\`): ${line}`);
		else reasons.set(name, reason);
	}
	return { reasons, problems };
}

export type Verdict = {
	file: string;
	/** The full name, parts joined by " > ". */
	name: string;
	/**
	 * proved: red on the base, green on the head. holds: passes on both, and may (an exemption).
	 * green-on-base and red-on-head: no proof. error: the runs don't say (see `why`).
	 */
	verdict: "proved" | "holds" | "green-on-base" | "red-on-head" | "error";
	why: string;
};

/**
 * Why a failure on the base says nothing about the behaviour under test, or null: the test's body
 * never got to run against a working app, or something was too slow: bun stopped the test (the
 * driver's waits give up well before its limit), or the app didn't answer or take a command in
 * time. A driver expectation that timed out is a real red: the app answered all along, and never
 * showed what the test expects.
 */
export function wrongReason(failure: JUnitTest["failure"]): string | null {
	if (!failure) return null;
	if (failure.type === "TimeoutError") return "bun stopped it at its time limit, which a slow machine can cause too";
	const message = failure.message.split("\n")[0];
	if (/launch-failed|waiting for the bridge to listen|sol-e2e exited with|could not connect to the bridge/.test(failure.message)) {
		return `the app did not launch: ${message}`;
	}
	if (/^reset failed while|^test errors arrived after the previous test/.test(message)) {
		return `the app did not get ready for the test: ${message}`;
	}
	if (/^no reply to \S+ within |^\w+ not delivered: |^(?:JS did not answer|JS was not ready for|the main run loop did not go idle to send JS) /.test(message)) {
		return `the app was too slow for a command, which says nothing about the behaviour: ${message}`;
	}
	if (/bridge speaks protocol|^protocol .* not supported|^unknown command /.test(message)) {
		return `the app doesn't speak the driver's protocol: ${message}`;
	}
	return null;
}

const keyOf = (test: JUnitTest) => `${test.file} > ${test.parts.join(" > ")}`;

/**
 * One verdict per test that ran for each changed test (a name computed in a loop stands for
 * several), from the two runs' reports. `touched`: patterns (`file TAB pattern`) of tests that
 * only count as changed because their file changed outside them.
 */
export function judge(options: {
	changed: Changed[];
	base: JUnitTest[];
	head: JUnitTest[];
	exempt?: Map<string, string>;
	touched?: Set<string>;
}): Verdict[] {
	const { changed, exempt = new Map<string, string>(), touched = new Set<string>() } = options;
	const verdicts = new Map<string, Verdict>();
	for (const { file, name, pattern } of changed) {
		const matches = (tests: JUnitTest[]) =>
			tests.filter((test) => test.file === file && !test.skipped && new RegExp(pattern).test(test.name));
		const [base, head] = [matches(options.base), matches(options.head)];
		const keys = new Set([...head, ...base].map(keyOf));
		if (keys.size === 0) {
			verdicts.set(`${file} > ${name}`, {
				file,
				name,
				verdict: "error",
				why: "it ran on neither app (its launch failed, or it is quarantined): see the logs",
			});
		}
		for (const key of keys) {
			const onBase = base.filter((test) => keyOf(test) === key);
			const onHead = head.filter((test) => keyOf(test) === key);
			const give = (verdict: Verdict["verdict"], why: string) =>
				verdicts.set(key, { file, name: key.slice(file.length + 3), verdict, why });
			const red = onHead.find((test) => test.failed);
			const wrong = onBase.map((test) => wrongReason(test.failure)).find(Boolean);
			const reason = exempt.get(key);
			if (onHead.length === 0) give("error", "it ran on the base's app but not on the head's");
			else if (red) give("red-on-head", red.failure?.message.split("\n")[0] || "failed");
			else if (onBase.length === 0) give("error", "it did not run on the base's app (its launch failed?): see the log");
			else if (wrong) give("error", wrong);
			else if (onBase.every((test) => test.failed)) give("proved", onBase[0].failure?.message.split("\n")[0] || "failed");
			else if (reason) give("holds", reason);
			else if (touched.has(`${file}\t${pattern}`)) {
				give(
					"green-on-base",
					"passes without the change; it counts as changed because its file changed outside the tests (imports, helpers, the fixture): put new tests in a new describe or a file of their own, or leave the shared part as it was",
				);
			} else give("green-on-base", "passes without the change, so it proves nothing about it");
		}
	}
	return [...verdicts.values()];
}

/** Whether the verdicts are a proof: at least one test went red→green, and none says otherwise. */
export function isProof(verdicts: Verdict[]): boolean {
	return (
		verdicts.some((entry) => entry.verdict === "proved") &&
		verdicts.every((entry) => entry.verdict === "proved" || entry.verdict === "holds")
	);
}
