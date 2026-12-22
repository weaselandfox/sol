// Fork: finds emoji by Slack-style shortcode and by keyword, for the search bar and the emoji
// picker (docs/fork/specs/05-emoji-shortcodes.md). Pure: the caller passes the emoji and their use.
//
// Matches come in tiers: the whole shortcode, its start, the start of a word in it, then keywords
// (other aliases, tags, description). Within a tier: most used first, then the closest match.

export interface SearchableEmoji {
	emoji: string;
	description: string;
	aliases: readonly string[];
	tags: readonly string[];
	/** Slack's names, the main one first; none for a symbol that Slack doesn't have. */
	shortcodes: readonly string[];
}

interface Name {
	/** As shown. */
	name: string;
	/** As compared: see `toName`. */
	text: string;
	/** The text from the start of each later word. */
	tails: string[];
}

/** An emoji with what the matching needs, prepared once instead of per keystroke. */
export interface EmojiEntry {
	emoji: string;
	names: Name[];
	hasShortcode: boolean;
	keywords: string[];
	words: string[];
	/** All names and keywords, to skip an emoji fast. */
	text: string;
}

export interface EmojiMatch {
	/** Index in the prepared list. */
	index: number;
	/** The shortcode that matches best, else the main one; null for a symbol without any. */
	shortcode: string | null;
}

// Lower is better.
const EXACT = 0;
const PREFIX = 1;
const WORD_START = 2;
const KEYWORD = 3;

const EMOJI_QUERY = /^:([a-z0-9_+-]{2,}):?$/;
// Not at the start: `-1` is a name
const SEPARATORS = /(?<=.)[\s_-]+/g;

/** The shortcode being typed when the whole query is one (`:thu`, `:tada:`), else null. */
export function getShortcodeQuery(query: string) {
	return EMOJI_QUERY.exec(query)?.[1] ?? null;
}

/** Shortcodes are compared with `_` for every separator: `star-struck`, `star_struck`. */
const toName = (value: string) => value.toLowerCase().replace(SEPARATORS, "_");

/** Lower-case words with one space in between, without accents and punctuation. */
const toKeyword = (value: string) =>
	value
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f'’]/g, "")
		.replace(/[^\p{L}\p{N}+]+/gu, " ")
		.trim();

/** Where words start in a name, also in a compound: `thumbsup` is "thumbs up". */
function getTails(text: string, descriptionWords: string[]) {
	const tails: string[] = [];
	let start = 0;
	for (const part of text.split("_")) {
		if (start > 0) tails.push(text.slice(start));
		for (const word of descriptionWords) {
			if (word.length > 1 && word.length < part.length && part.endsWith(word)) {
				tails.push(text.slice(start + part.length - word.length));
			}
		}
		start += part.length + 1;
	}
	return tails;
}

export function prepareEmojis(emojis: readonly SearchableEmoji[]): EmojiEntry[] {
	return emojis.map(({ emoji, description, aliases, tags, shortcodes }) => {
		const hasShortcode = shortcodes.length > 0;
		const descriptionWords = toKeyword(description).split(" ");
		const names = (hasShortcode ? shortcodes : aliases).map((name) => {
			const text = toName(name);
			return { name, text, tails: getTails(text, descriptionWords) };
		});
		const keywords = [description, ...aliases, ...tags].map(toKeyword);
		const words = [...names.map(({ name }) => toKeyword(name)), ...keywords]
			.join(" ")
			.split(" ");
		return {
			emoji,
			names,
			hasShortcode,
			keywords: [...new Set(keywords)],
			words: [...new Set(words)],
			text: [...names.map(({ text }) => text), ...keywords].join("\n"),
		};
	});
}

function matchName({ text, tails }: Name, query: string) {
	if (text === query) return EXACT;
	if (text.startsWith(query)) return PREFIX;
	return tails.some((tail) => tail.startsWith(query)) ? WORD_START : KEYWORD;
}

/** How well the keywords match, lower is better; null when they don't. */
function matchKeywords({ keywords, words }: EmojiEntry, starts: string[]) {
	const query = starts.join(" ");
	if (keywords.includes(query)) return 0;
	if (keywords.some((keyword) => keyword.startsWith(query))) return 1;
	if (keywords.some((keyword) => keyword.includes(` ${query}`))) return 2;
	return starts.length > 1 &&
		starts.every((start) => words.some((word) => word.startsWith(start)))
		? 3
		: null;
}

/**
 * The emoji the query finds, best first. A colon before or after it is ignored.
 * `uses`: how often each emoji was used.
 */
export function searchEmojis(
	entries: readonly EmojiEntry[],
	rawQuery: string,
	uses: Readonly<Record<string, number>>,
): EmojiMatch[] {
	const typed = rawQuery.trim().replace(/^:|:$/g, "").trim();
	const query = toName(typed);
	if (!query) return [];
	// Not for `-1`, which isn't the keyword "1", nor without a letter or digit
	const isKeyword = /^[^_-]/.test(query) && /[\p{L}\p{N}]/u.test(query);
	const words = isKeyword ? toKeyword(typed).split(" ") : [];

	const found: (EmojiMatch & { tier: number; used: number; distance: number })[] = [];
	entries.forEach((entry, index) => {
		if (!words.every((word) => entry.text.includes(word))) return;

		let tier = KEYWORD;
		let distance = Number.POSITIVE_INFINITY;
		let best = entry.names[0];
		for (const name of entry.names) {
			const match = matchName(name, query);
			// The less is left to type, the closer
			if (match < tier || (match === tier && match < KEYWORD && name.text.length < distance)) {
				tier = match;
				distance = name.text.length;
				best = name;
			}
		}
		if (tier === KEYWORD) {
			const match = isKeyword ? matchKeywords(entry, words) : null;
			if (match === null) return;
			distance = match;
		}
		found.push({
			index,
			shortcode: entry.hasShortcode ? best.name : null,
			tier,
			used: uses[entry.emoji] ?? 0,
			distance,
		});
	});

	return found
		.sort(
			(left, right) =>
				left.tier - right.tier ||
				right.used - left.used ||
				left.distance - right.distance ||
				left.index - right.index,
		)
		.map(({ index, shortcode }) => ({ index, shortcode }));
}
