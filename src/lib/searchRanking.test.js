import { describe, expect, test } from "bun:test";
import {
	addOpening,
	getFrecency,
	getUsage,
	prepareItems,
	rankItems,
	readOpeningTimestamps,
	rescaleCounts,
} from "./searchRanking";

const NOW = Date.UTC(2026, 11, 19, 10);
const DAY = 24 * 60 * 60 * 1000;
const NEVER = {
	frequencies: {},
	selectionTimestamps: {},
	openingTimestamps: {},
};

/** An item whose id is its name, or with other fields too. */
const toItem = (item) =>
	typeof item === "string" ? { id: item, name: item } : { id: item.name, ...item };

/** The names of what `query` finds among `items`, best first. */
function find(query, items, usage = {}) {
	const entries = prepareItems(items.map(toItem));
	return rankItems(entries, query, { ...NEVER, ...usage }, NOW).map(
		(item) => item.name,
	);
}

/** Usage data for items opened at the given ages in days, oldest first. */
function openedDaysAgo(ages) {
	const usage = structuredClone(NEVER);
	for (const [id, days] of Object.entries(ages)) {
		usage.frequencies[id] = days.length;
		usage.selectionTimestamps[id] = NOW - days.at(-1) * DAY;
		usage.openingTimestamps[id] = days.slice(-10).map((d) => NOW - d * DAY);
	}
	return usage;
}

describe("matching", () => {
	for (const [query, item] of [
		["notion calendar", "Notion Calendar"],
		["NOT", "Notion Calendar"],
		["cal", "Notion Calendar"],
		["nc", "Notion Calendar"],
		["ncal", "Notion Calendar"],
		["tion", "Notion Calendar"],
		[" cal ", "Notion Calendar"],
		["notioncal", "Notion Calendar"],
		["window left", "Resize window to left-half"],
		["cafe", "Café Racer"],
		["CAFÉ", "Cafe Racer"],
		["restore", "Hide/Restore Notch"],
		["wi-fi", "Wi-Fi"],
		["wi fi", "Wi-Fi"],
		["wifi", "Wi-Fi"],
		["agenda", { name: "Calendar", localizedName: "Agenda" }],
		["exit", { name: "Quit Sol", alias: "exit" }],
	]) {
		test(`"${query}" finds ${JSON.stringify(item)}`, () => {
			expect(find(query, [item])).toEqual([toItem(item).name]);
		});
	}

	for (const [query, item] of [
		["calnedar", "Calendar"], // a typo
		["lac", "Calendar"], // the wrong order
		["calendars", "Calendar"],
		["application", { name: "Safari", type: "APPLICATION" }],
		["-", "Wi-Fi"],
		[" ", "Wi-Fi"],
	]) {
		test(`"${query}" doesn't find ${JSON.stringify(item)}`, () => {
			expect(find(query, [item])).toEqual([]);
		});
	}

	test("an item without a name doesn't break the search", () => {
		expect(find("a", [{ id: "1", name: undefined }, "a"])).toEqual(["a"]);
	});
});

describe("order of items never opened", () => {
	test("exact, prefix, word start, initials, then loose", () => {
		const items = [
			"Tropical", // letters in order, together
			"Cool Apps Live",
			"Notion Calendar",
			"Calendar",
			"Cal",
			"Cereal", // letters in order, apart
		];
		expect(find("cal", items)).toEqual([
			"Cal",
			"Calendar",
			"Notion Calendar",
			"Cool Apps Live",
			"Tropical",
			"Cereal",
		]);
	});

	test("the most compact loose match comes first, wherever it starts", () => {
		// "axxb" is the shortest part of the second name that has both letters.
		expect(find("ab", ["Zaxxxb", "Zaxxxxaxxb", "Zab"])).toEqual([
			"Zab",
			"Zaxxxxaxxb",
			"Zaxxxb",
		]);
	});

	test("equal matches are alphabetical, whatever their case", () => {
		expect(find("cal", ["calm", "Calendar", "Calculator"])).toEqual([
			"Calculator",
			"Calendar",
			"calm",
		]);
	});

	test("an alias counts like the name", () => {
		const items = ["Wifi Explorer", { name: "Reveal Password", alias: "wifi" }];
		expect(find("wifi", items)).toEqual(["Reveal Password", "Wifi Explorer"]);
	});

	test("an app's own initials as alias don't make it an exact match", () => {
		const items = [
			{ name: "Visual Studio Code", alias: "vsc" },
			{ name: "Safari", alias: "s" },
			"VSC Helper",
			"S",
		];
		expect(find("vsc", items)).toEqual(["VSC Helper", "Visual Studio Code"]);
		expect(find("s", items).slice(0, 2)).toEqual(["S", "Safari"]);
	});
});

describe("order by use", () => {
	const items = ["Calendar", "Calculator", "Notion Calendar", "Tropical"];

	test("the most used strong match comes first, whatever kind it is", () => {
		const usage = openedDaysAgo({
			"Notion Calendar": [3, 2, 1],
			Calendar: [60],
		});
		expect(find("cal", items, usage)).toEqual([
			"Notion Calendar",
			"Calendar",
			"Calculator",
			"Tropical",
		]);
	});

	test("a much used loose match stays below a strong one never opened", () => {
		const usage = openedDaysAgo({ Tropical: [3, 2, 1, 0] });
		expect(find("cal", items, usage).at(-1)).toBe("Tropical");
	});

	test("opened once long ago comes before never opened", () => {
		const usage = openedDaysAgo({ "Notion Calendar": [900] });
		expect(find("cal", items, usage)[0]).toBe("Notion Calendar");
	});

	test("opened every day this month beats opened once yesterday", () => {
		const daily = Array.from({ length: 17 }, (_, i) => 18 - i);
		const usage = openedDaysAgo({ Calendar: [1], Calculator: daily });
		expect(find("cal", items, usage).slice(0, 2)).toEqual([
			"Calculator",
			"Calendar",
		]);
	});

	test("without a query everything is listed, most used first, then alphabetically", () => {
		const usage = openedDaysAgo({ Tropical: [1], Calendar: [2, 1] });
		expect(find("", items, usage)).toEqual([
			"Calendar",
			"Tropical",
			"Calculator",
			"Notion Calendar",
		]);
	});
});

describe("frecency", () => {
	for (const [days, score] of [
		[0, 100],
		[4, 100],
		[4.01, 70],
		[14, 70],
		[14.01, 50],
		[31, 50],
		[31.01, 30],
		[90, 30],
		[90.01, 10],
		[-1, 100], // the clock was set back
	]) {
		test(`an opening ${days} days ago scores ${score}`, () => {
			const usage = { count: 1, openings: [NOW - days * DAY] };
			expect(getFrecency(usage, NOW)).toBe(score);
		});
	}

	test("it is the count times the mean score of the kept openings", () => {
		const openings = [NOW - 100 * DAY, NOW - DAY];
		expect(getFrecency({ count: 20, openings }, NOW)).toBe(20 * 55);
	});

	test("never opened is 0", () => {
		expect(getFrecency({ count: 0, openings: [] }, NOW)).toBe(0);
	});
});

describe("usage from before the last openings were kept", () => {
	const item = { id: "id", name: "Name" };
	const usageOf = (usage) => getUsage(item, { ...NEVER, ...usage });
	const last = NOW - DAY;

	test("the count becomes openings at the last one, at most 10", () => {
		const selectionTimestamps = { id: last };
		expect(usageOf({ frequencies: { id: 3 }, selectionTimestamps })).toEqual({
			count: 3,
			openings: [last, last, last],
		});
		expect(usageOf({ frequencies: { id: 20 }, selectionTimestamps })).toEqual({
			count: 20,
			openings: Array(10).fill(last),
		});
	});

	test("a count without a time, also by name, is from long ago", () => {
		for (const frequencies of [{ id: 2 }, { Name: 2 }]) {
			expect(getFrecency(usageOf({ frequencies }), NOW)).toBe(2 * 10);
		}
	});

	test("a count once rounded down to 0 is one opening", () => {
		expect(
			usageOf({ frequencies: { id: 0 }, selectionTimestamps: { id: last } }),
		).toEqual({ count: 1, openings: [last] });
	});

	test("the next opening is added to them, and only the last 10 are kept", () => {
		const usage = usageOf({
			frequencies: { id: 20 },
			selectionTimestamps: { id: last },
		});
		expect(addOpening(usage, NOW)).toEqual({
			count: 21,
			openings: [...Array(9).fill(last), NOW],
		});
	});

	test("kept openings win over the last one", () => {
		expect(
			usageOf({
				frequencies: { id: 2 },
				selectionTimestamps: { id: last },
				openingTimestamps: { id: [1, 2] },
			}),
		).toEqual({ count: 2, openings: [1, 2] });
	});

	test("malformed values count as never opened", () => {
		expect(
			usageOf({
				frequencies: { id: "many" },
				selectionTimestamps: { id: null },
				openingTimestamps: { id: "x" },
			}),
		).toEqual({ count: 0, openings: [] });
	});
});

describe("reading the persisted usage", () => {
	test("counts above 100 are scaled down; an opened item keeps at least 1", () => {
		expect(rescaleCounts({ a: 400, b: 200, c: 1, d: 0 })).toEqual({
			a: 100,
			b: 50,
			c: 1,
			d: 0,
		});
	});

	test("counts up to 100 stay as they are, malformed ones too", () => {
		for (const counts of [{}, { a: 100, b: 1 }, { a: 5, b: "x" }]) {
			expect(rescaleCounts(counts)).toEqual(counts);
		}
	});

	test("opening times: only lists of times, the last 10 of each", () => {
		const eleven = Array.from({ length: 11 }, (_, i) => i);
		expect(
			readOpeningTimestamps({ a: eleven, b: [1, "x", null], c: "x", d: [] }),
		).toEqual({ a: eleven.slice(1), b: [1] });
		for (const value of [undefined, null, "x", 3]) {
			expect(readOpeningTimestamps(value)).toEqual({});
		}
	});
});
