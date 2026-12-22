import { describe, expect, test } from "bun:test";
import { getShortcodeQuery, prepareEmojis, searchEmojis } from "./emojiSearch";
import { emojis } from "./emojis";
import { slackShortcodes } from "./slackShortcodes";
import { extraSymbols } from "./symbols";

// As in emoji.store
const catalog = [
	...emojis.map((entry) => ({
		...entry,
		shortcodes: slackShortcodes[entry.emoji] ?? entry.aliases,
	})),
	...extraSymbols.map((entry) => ({ ...entry, shortcodes: [] })),
];
const entries = prepareEmojis(catalog);

/** What `query` finds, best first, as "👍 thumbsup" (only the emoji for a symbol). */
function find(query, uses = {}) {
	return searchEmojis(entries, query, uses).map(({ index, shortcode }) =>
		[catalog[index].emoji, shortcode].filter(Boolean).join(" "),
	);
}

describe("emoji mode", () => {
	for (const [query, shortcode] of [
		[":th", "th"],
		[":thu", "thu"],
		[":tada:", "tada"],
		[":+1", "+1"],
		[":-1", "-1"],
		[":8ball", "8ball"],
		[":e-mail", "e-mail"],
		[":ok_hand", "ok_hand"],
		["", null],
		[":", null],
		["::", null],
		[":t", null],
		[":t:", null],
		["tada", null],
		["tada:", null],
		[" :tada", null],
		[":tada ", null],
		[":thumbs up", null],
		[":tada::", null],
		["a :tada", null],
		[":Tada", null],
		[":)", null],
		["12:30", null],
	]) {
		test(`"${query}" ${shortcode ? "starts" : "doesn't start"} it`, () => {
			expect(getShortcodeQuery(query)).toBe(shortcode);
		});
	}
});

describe("matching", () => {
	for (const [query, first] of [
		[":thu", "👍 thumbsup"],
		[":+1", "👍 +1"],
		[":-1", "👎 -1"],
		[":joy", "😂 joy"],
		[":tada:", "🎉 tada"],
		[":ok", "🆗 ok"],
		[":8b", "🎱 8ball"],
		[":e-m", "📧 e-mail"],
		[":flag-nl", "🇳🇱 flag-nl"],
		// Slack's name in the row, whichever name was typed
		[":hugs", "🤗 hugging_face"],
		[":star_struck", "🤩 star-struck"],
		// The name is Slack's for another emoji than in our aliases
		[":umbrella", "☂️ umbrella"],
		// As in the picker, without a colon and with spaces
		["tada", "🎉 tada"],
		["Thumbs Up", "👍 +1"],
		["ok hand", "👌 ok_hand"],
		["star struck", "🤩 star-struck"],
		["cote d'ivoire", "🇨🇮 flag-ci"],
		["bullet", "•"],
		["left arrow", "⬅️ arrow_left"],
	]) {
		test(`"${query}" puts ${first} first`, () => {
			expect(find(query)[0]).toBe(first);
		});
	}

	for (const [query, found, by] of [
		[":ok", "👌 ok_hand", "the start of its shortcode"],
		[":ok", "👍 +1", "a tag"],
		[":up", "👍 thumbsup", "a word in a compound"],
		[":up", "☝️ point_up", "a word"],
		[":neth", "🇳🇱 flag-nl", "its description"],
		[":eyes_big", "😃 smiley", "words in any order"],
	]) {
		test(`"${query}" finds ${found} by ${by}`, () => {
			expect(find(query)).toContain(found);
		});
	}

	for (const query of ["", ":", ":xyz", ":humb", ":--", ":__", ":+-"]) {
		test(`"${query}" finds nothing`, () => {
			expect(find(query)).toEqual([]);
		});
	}

	test("a symbol has no shortcode", () => {
		expect(searchEmojis(entries, "interpunct", {})[0].shortcode).toBeNull();
	});
});

describe("order", () => {
	const list = [
		{ emoji: "tag", shortcodes: ["a"], tags: ["fox"] },
		{ emoji: "word", shortcodes: ["red_fox"] },
		{ emoji: "longer", shortcodes: ["fox_running"] },
		{ emoji: "prefix", shortcodes: ["fox_run"] },
		{ emoji: "exact", shortcodes: ["other", "fox"] },
		{ emoji: "tag prefix", shortcodes: ["b"], tags: ["foxes"] },
		{ emoji: "none", shortcodes: ["c"] },
	].map((entry) => ({ description: "", aliases: [], tags: [], ...entry }));
	const order = (query, uses = {}) =>
		searchEmojis(prepareEmojis(list), query, uses).map(({ index }) => list[index].emoji);

	test("the shortcode, its start, a word in it, then keywords; the closest first", () => {
		const expected = ["exact", "prefix", "longer", "word", "tag", "tag prefix"];
		expect(order(":fox")).toEqual(expected);
		expect(order(":fox:")).toEqual(expected);
	});

	test("the most used first, but only among equal kinds of match", () => {
		expect(order(":fox", { prefix: 1, longer: 2, "tag prefix": 9, word: 3 })).toEqual([
			"exact", "longer", "prefix", "word", "tag prefix", "tag",
		]);
	});

	test(":thu follows use", () => {
		expect(find(":thu", { "👎": 1 }).slice(0, 2)).toEqual(["👎 thumbsdown", "👍 thumbsup"]);
	});
});

// Every shortcode, typed letter by letter: `+1`, `8ball`, `man-woman-girl-boy`, `flag-nl`…
describe("every shortcode", () => {
	test("is listed from its second character on", () => {
		const missed = [];
		catalog.forEach(({ shortcodes }, index) => {
			for (const shortcode of shortcodes) {
				for (let end = 2; end <= shortcode.length; end++) {
					const query = `:${shortcode.slice(0, end)}`;
					// Whether one is found doesn't depend on the others
					const found = searchEmojis([entries[index]], query, {});
					if (getShortcodeQuery(query) === null || found.length === 0) missed.push(query);
				}
			}
		});
		expect(missed).toEqual([]);
	});

	test("puts its own emoji first when complete, with that shortcode", () => {
		const wrong = [];
		for (const { emoji, shortcodes } of catalog) {
			for (const shortcode of shortcodes) {
				const [first] = find(`:${shortcode}:`);
				if (first !== `${emoji} ${shortcode}`) wrong.push(`${shortcode}: ${first}`);
			}
		}
		expect(wrong).toEqual([]);
	});
});
