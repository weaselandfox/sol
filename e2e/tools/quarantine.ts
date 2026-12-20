// The quarantine (spec 0 § E): a flaky e2e test listed in e2e/quarantine.json still runs, but its
// failures are reported, not gating (scripts/e2e-run.sh runs it separately). Each entry names the
// test, an issue and the day it was quarantined; it must be fixed or removed within 7 days, after
// which the gate fails (scripts/e2e-gates.sh). Format, a JSON array (empty when nothing is
// quarantined):
//
//   [{ "file": "e2e/characterization/search.test.ts",
//      "test": "keyboard navigation > Down moves the selection",
//      "issue": "https://github.com/weaselandfox/sol/issues/12",
//      "since": "2026-12-20" }]
//
// `test` is the full name as bun prints it after "(fail)": describe names and the test's own,
// joined by " > ".

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const QUARANTINE_FILE = resolve(import.meta.dir, "../quarantine.json");
/** Days an entry may stay; on the next day the gate fails. */
export const MAX_DAYS = 7;

export type Entry = { file: string; test: string; issue: string; since: string };

const KEYS = ["file", "test", "issue", "since"];
const ISSUE = /^https:\/\/\S+\/issues?\/[^\s/]+(?:\/\S*)?$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A calendar day (YYYY-MM-DD) as days since 1970, or undefined if it isn't one. */
function dayNumber(text: string): number | undefined {
	const match = text.match(DAY);
	if (!match) return undefined;
	const [year, month, day] = match.slice(1).map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));
	if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
	return date.getTime() / 86_400_000;
}

/** Today in the local time zone, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Parses and checks a quarantine file's text. `repo` is where `file` paths are looked up (none:
 * not checked). Problems are malformed entries, missing files, duplicates and expired entries.
 */
export function checkQuarantine(
	text: string,
	today = localToday(),
	repo?: string,
): { entries: Entry[]; problems: string[] } {
	const problems: string[] = [];
	const entries: Entry[] = [];
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch (error) {
		return { entries, problems: [`not valid JSON: ${(error as Error).message}`] };
	}
	if (!Array.isArray(data)) return { entries, problems: ["must be a JSON array of entries ([] when empty)"] };
	const todayNumber = dayNumber(today);
	if (todayNumber === undefined) throw new Error(`today is not a YYYY-MM-DD day: ${today}`);
	const seen = new Set<string>();
	data.forEach((item, index) => {
		const where = `entry ${index + 1}`;
		if (item === null || typeof item !== "object" || Array.isArray(item)) {
			problems.push(`${where}: must be an object with ${KEYS.join(", ")}`);
			return;
		}
		const entry = item as Record<string, unknown>;
		const bad: string[] = [];
		for (const key of KEYS) {
			if (typeof entry[key] !== "string" || (entry[key] as string).trim() === "") bad.push(`no ${key}`);
		}
		const extra = Object.keys(entry).filter((key) => !KEYS.includes(key));
		if (extra.length > 0) bad.push(`unknown field(s) ${extra.join(", ")}`);
		const { file, test, issue, since } = entry as Entry;
		const label = typeof test === "string" ? `${where} ("${test}")` : where;
		if (typeof file === "string" && file) {
			if (!/^e2e\/.+\.ts$/.test(file)) bad.push(`file must be a test file under e2e/: ${file}`);
			else if (repo && !existsSync(join(repo, file))) bad.push(`no such file: ${file}`);
		}
		if (typeof issue === "string" && issue && !ISSUE.test(issue)) bad.push(`issue must be an issue link (https://…/issues/…): ${issue}`);
		if (typeof since === "string" && since) {
			const sinceNumber = dayNumber(since);
			if (sinceNumber === undefined) bad.push(`since must be a day (YYYY-MM-DD): ${since}`);
			else if (sinceNumber > todayNumber) bad.push(`since is in the future: ${since}`);
			else if (todayNumber - sinceNumber > MAX_DAYS) {
				bad.push(`quarantined ${todayNumber - sinceNumber} days ago (${since}): fix or remove the test (${MAX_DAYS} days at most)`);
			}
		}
		const key = `${file}\n${test}`;
		if (seen.has(key)) bad.push("listed twice");
		seen.add(key);
		if (bad.length > 0) problems.push(`${label}: ${bad.join("; ")}`);
		else entries.push({ file, test, issue, since });
	});
	return { entries, problems };
}

export function readQuarantine(path = QUARANTINE_FILE, today = localToday(), repo?: string) {
	if (!existsSync(path)) return { entries: [] as Entry[], problems: [`no quarantine file at ${path}`] };
	return checkQuarantine(readFileSync(path, "utf8"), today, repo);
}

/** A regex source matching exactly this full test name in bun's -t (bun joins the names with spaces). */
export function testNamePattern(fullName: string): string {
	return fullName
		.split(" > ")
		.map((part) => part.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))
		.join(" ");
}

if (import.meta.main) {
	const path = process.argv[2] ? resolve(process.argv[2]) : QUARANTINE_FILE;
	const { entries, problems } = readQuarantine(path, process.env.SOL_E2E_TODAY || localToday(), resolve(import.meta.dir, "../.."));
	for (const problem of problems) console.log(`quarantine: ${problem}`);
	if (problems.length === 0) console.log(`quarantine: ok (${entries.length} quarantined)`);
	process.exit(problems.length > 0 ? 1 : 0);
}
