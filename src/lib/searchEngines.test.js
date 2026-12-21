import { test } from "bun:test";
import assert from "node:assert/strict";
import {
	getSearchEngineName,
	getSearchUrl,
	getWebSearchLabel,
} from "./searchEngines";

const custom = "https://example.com/find?lang=en&q=%s";

for (const [engine, prefix] of [
	["google", "https://google.com/search?q="],
	["bing", "https://bing.com/search?q="],
	["duckduckgo", "https://duckduckgo.com/?q="],
	["perplexity", "https://perplexity.ai/search/new?q="],
	["custom", "https://example.com/find?lang=en&q="],
]) {
	for (const query of [
		"sol launcher",
		"AT&T stock",
		"C# vs F#",
		"c++ tutorial",
		"what is 100%?",
		"a=b;c/d",
		"$& $1",
		"größe 你好",
	]) {
		test(`${engine} searches for ${query}`, () => {
			const url = getSearchUrl(engine, query, custom);
			assert.ok(url.startsWith(prefix));
			assert.equal(new URL(url).searchParams.get("q"), query);
		});
	}
}

for (const [engine, url, name] of [
	["google", custom, "Google"],
	["bing", custom, "Bing"],
	["duckduckgo", custom, "DuckDuckGo"],
	["perplexity", custom, "Perplexity"],
	["custom", "https://search.example.com/?q=%s", "search.example.com"],
	["custom", "https://www.example.com/find?q=%s", "example.com"],
	["custom", "http://localhost:8080/?q=%s", "localhost"],
	["custom", "https://example.com?q=%s", "example.com"],
	["custom", "https://example.com", "example.com"],
	["custom", "not a url", "the web"],
	["custom", "https://", "the web"],
	["custom", "ftp://example.com/?q=%s", "the web"],
	["custom", "", "the web"],
]) {
	test(`${engine} with ${url || "no URL"} is named ${name}`, () => {
		assert.equal(getSearchEngineName(engine, url), name);
	});
}

test("the web-search label names the engine and quotes the query", () => {
	assert.equal(
		getWebSearchLabel("google", "qwxzv", custom),
		'Search Google for "qwxzv"',
	);
	assert.equal(
		getWebSearchLabel("custom", 'a "b" $&', custom),
		'Search example.com for "a "b" $&"',
	);
});

test("the web-search label cuts a query over 40 characters", () => {
	const fits = "a".repeat(40);
	assert.equal(
		getWebSearchLabel("google", fits, custom),
		`Search Google for "${fits}"`,
	);
	assert.equal(
		getWebSearchLabel("google", `${fits}a`, custom),
		`Search Google for "${"a".repeat(39)}…"`,
	);
	assert.equal(
		getWebSearchLabel("google", `${"a".repeat(38)} bcd`, custom),
		`Search Google for "${"a".repeat(38)}…"`,
	);
});

test("the web-search label never cuts an emoji in half", () => {
	assert.equal(
		getWebSearchLabel("google", "😀".repeat(40), custom),
		`Search Google for "${"😀".repeat(40)}"`,
	);
	assert.equal(
		getWebSearchLabel("google", "😀".repeat(41), custom),
		`Search Google for "${"😀".repeat(39)}…"`,
	);
});
