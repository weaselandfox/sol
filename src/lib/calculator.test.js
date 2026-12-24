import { describe, expect, test } from "bun:test";
import { evaluateExpression } from "./calculator";

describe("expressions", () => {
	for (const [expression, value] of [
		["2+2", 4],
		["1 - 2 - 3", -4],
		["2 + 3 * 4", 14],
		["(2 + 3) * 4", 20],
		["100 / 10 / 5", 2],
		["10 % 3", 1],
		["2 • 3", 6],
		["1/0", Number.POSITIVE_INFINITY],
		// Numbers
		["1e3", 1000],
		["1.5E-2", 0.015],
		[".5", 0.5],
		["5.", 5],
		["0x1F", 31],
		["0b101", 5],
		// Signs
		["-5", -5],
		["+5", 5],
		["--5", 5],
		["1 - - 1", 2],
		["2 * -3", -6],
		// Powers and factorials
		["2^10", 1024],
		["2^3^2", 512],
		["-2^2", -4],
		["2^-1", 0.5],
		["5!", 120],
		["3!!", 720],
		["-3!", -6],
		["2^3!", 64],
		["20!", 2432902008176640000],
		["171!", Number.POSITIVE_INFINITY],
		// Functions, with and without parentheses
		["sqrt(16)", 4],
		["sqrt 16", 4],
		["-sqrt 4", -2],
		["abs -4 + 2", 6],
		["sqrt 4 ^ 2", 4],
		["sqrt(4) ^ 2", 4],
		["sqrt(16)!", 24],
		["round 2.5", 3],
		["ln(E)", 1],
		["log10 1000", 3],
		["cos(PI)", -1],
		["max(1, 2, 3)", 3],
		["min(1 + 1, 2 * 3)", 2],
		["pow(2, 3)", 8],
		["hypot(3, 4)", 5],
		["fac(5)", 120],
		["gamma(5)", 24],
		["roundTo(2.345, 2)", 2.35],
		["roundTo(1.005, 2)", 1.01],
		["roundTo(1234, -2)", 1200],
		["roundTo(2.5)", 3],
	]) {
		test(`${expression} is ${value}`, () => {
			expect(evaluateExpression(expression)).toBeCloseTo(value, 12);
		});
	}

	test("the factorial of a number with decimals", () => {
		expect(evaluateExpression("0.5!")).toBeCloseTo(Math.sqrt(Math.PI) / 2, 12);
		expect(evaluateExpression("(-0.5)!")).toBeCloseTo(Math.sqrt(Math.PI), 12);
	});

	test("random stays below its limit", () => {
		expect(evaluateExpression("random()")).toBeLessThan(1);
		expect(evaluateExpression("random(10)")).toBeLessThan(10);
	});
});

describe("what is no expression", () => {
	for (const text of [
		"",
		" ",
		"()",
		"1password",
		"2 PI",
		"3 4",
		"2**3",
		"200 * 10%",
		"1.2.3",
		"(1",
		"1)",
		"sqrt",
		"sqrt()",
		"sqrt(1, 2)",
		"max",
		"max()",
		"max 1",
		"max(1,)",
		"PI(3)",
		"!5",
		"café",
		// Left out on purpose: what expr-eval could do beyond arithmetic.
		"x = 5",
		"f(x) = x",
		"1; 2",
		"'a'",
		"[1, 2]",
		"1 < 2",
		"1 ? 2 : 3",
	]) {
		test(JSON.stringify(text), () => {
			expect(() => evaluateExpression(text)).toThrow();
		});
	}

	test("names that every JavaScript object has are unknown", () => {
		for (const name of ["constructor", "toString", "__proto__"]) {
			expect(() => evaluateExpression(name)).toThrow();
			expect(() => evaluateExpression(`${name}(1)`)).toThrow();
			expect(() => evaluateExpression(`max.${name}`)).toThrow();
		}
	});
});
