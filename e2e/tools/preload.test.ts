// The names preload.ts gives tests (failure artifacts and coverage records use them) are bun's.

import { afterAll, describe, expect, test } from "bun:test";
import { lastTestParts } from "../driver/artifacts";

const seen: Record<string, string[] | undefined> = {};
const see = (key: string) => {
	seen[key] = lastTestParts();
	expect(seen[key]?.at(-1)).toBe(key);
};

describe("outer", () => {
	describe("inner", () => {
		test("nested", () => see("nested"));
		describe("innermost", () => {
			test("nested twice", () => see("nested twice"));
		});
	});
	test("beside it", () => see("beside it"));
});
test("on its own", () => see("on its own"));

// Bun runs a nested describe's callback after the outer one's has returned.
afterAll(() => {
	const all: Record<string, string[]> = {
		nested: ["outer", "inner", "nested"],
		"nested twice": ["outer", "inner", "innermost", "nested twice"],
		"beside it": ["outer", "beside it"],
		"on its own": ["on its own"],
	};
	for (const [key, parts] of Object.entries(seen)) expect(parts).toEqual(all[key]);
});
