// Fork: the calculator's own reader of expressions, instead of expr-eval, which is no longer
// maintained. It knows numbers, the operators below and the names in the tables, nothing else: no
// variables, assignments, strings, lists or access to properties.
//
// From loose to tight: + -, then * / %, then a sign or a function without parentheses
// (`sqrt 16`), then ^ (from the right), then ! (factorial).

const CONSTANTS = new Map<string, number>([
	["E", Math.E],
	["PI", Math.PI],
]);

/** One argument, with or without parentheses. */
const UNARY_FUNCTIONS = new Map<string, (value: number) => number>([
	["sin", Math.sin],
	["cos", Math.cos],
	["tan", Math.tan],
	["asin", Math.asin],
	["acos", Math.acos],
	["atan", Math.atan],
	["sinh", Math.sinh],
	["cosh", Math.cosh],
	["tanh", Math.tanh],
	["asinh", Math.asinh],
	["acosh", Math.acosh],
	["atanh", Math.atanh],
	["sqrt", Math.sqrt],
	["cbrt", Math.cbrt],
	["log", Math.log],
	["ln", Math.log],
	["log2", Math.log2],
	["lg", Math.log10],
	["log10", Math.log10],
	["log1p", Math.log1p],
	["exp", Math.exp],
	["expm1", Math.expm1],
	["abs", Math.abs],
	["ceil", Math.ceil],
	["floor", Math.floor],
	["round", Math.round],
	["trunc", Math.trunc],
	["sign", Math.sign],
]);

/** Arguments always in parentheses. */
const FUNCTIONS = new Map<string, (...values: number[]) => number>([
	["min", Math.min],
	["max", Math.max],
	["pow", Math.pow],
	["atan2", Math.atan2],
	["hypot", Math.hypot],
	["pyt", Math.hypot],
	["fac", (value) => gamma(value + 1)],
	["gamma", (value) => gamma(value)],
	["roundTo", (value, decimals = 0) => roundTo(value, decimals)],
	["random", (limit = 1) => Math.random() * (limit || 1)],
]);

// A number, a name or a symbol, with the spaces before it.
const TOKEN =
	/\s*(?:(0x[\da-f]+|0b[01]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|([a-z_]\w*)|([-+*/%^!(),•∙]))/iy;

type Token = { kind: "number" | "name" | "symbol"; text: string };

function tokenize(expression: string): Token[] {
	const text = expression.trimEnd();
	const tokens: Token[] = [];
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < text.length) {
		const match = TOKEN.exec(text);
		if (match == null) {
			throw new SyntaxError("Not an expression");
		}
		const [, number, name, symbol] = match;
		if (number != null) {
			tokens.push({ kind: "number", text: number });
		} else if (name != null) {
			tokens.push({ kind: "name", text: name });
		} else {
			tokens.push({ kind: "symbol", text: /[•∙]/.test(symbol) ? "*" : symbol });
		}
	}
	return tokens;
}

/** The value of an expression such as `2 * (3 + 4)`. Throws when it isn't one. */
export function evaluateExpression(expression: string): number {
	const tokens = tokenize(expression);
	let position = 0;

	/** Takes the next token when it is one of these symbols. */
	function accept(...symbols: string[]): string | null {
		const token = tokens[position];
		if (token?.kind !== "symbol" || !symbols.includes(token.text)) {
			return null;
		}
		position++;
		return token.text;
	}

	function expect(symbol: string) {
		if (accept(symbol) == null) {
			throw new SyntaxError(`Expected ${symbol}`);
		}
	}

	function sum(): number {
		let value = term();
		for (let sign = accept("+", "-"); sign; sign = accept("+", "-")) {
			const right = term();
			value = sign === "+" ? value + right : value - right;
		}
		return value;
	}

	function term(): number {
		let value = factor();
		for (let sign = accept("*", "/", "%"); sign; sign = accept("*", "/", "%")) {
			const right = factor();
			if (sign === "*") {
				value *= right;
			} else {
				value = sign === "/" ? value / right : value % right;
			}
		}
		return value;
	}

	function factor(): number {
		const sign = accept("+", "-");
		if (sign != null) {
			const value = factor();
			return sign === "-" ? -value : value;
		}

		// `sqrt 16`. With parentheses it is a value: `sqrt(16)^2` squares the root.
		const token = tokens[position];
		const apply =
			token?.kind === "name" ? UNARY_FUNCTIONS.get(token.text) : undefined;
		if (apply != null && tokens[position + 1]?.text !== "(") {
			position++;
			return apply(factor());
		}
		return power();
	}

	function power(): number {
		let value = atom();
		while (accept("!")) {
			value = gamma(value + 1);
		}
		return accept("^") ? value ** factor() : value;
	}

	function atom(): number {
		if (accept("(")) {
			const value = sum();
			expect(")");
			return value;
		}

		const token = tokens[position++];
		if (token?.kind === "number") {
			return Number(token.text);
		}
		if (token?.kind === "name") {
			return named(token.text);
		}
		throw new SyntaxError("Expected a number");
	}

	function named(name: string): number {
		const constant = CONSTANTS.get(name);
		if (constant != null) {
			return constant;
		}

		const unary = UNARY_FUNCTIONS.get(name);
		if (unary != null) {
			expect("(");
			const value = sum();
			expect(")");
			return unary(value);
		}

		const apply = FUNCTIONS.get(name);
		if (apply == null) {
			throw new SyntaxError(`Unknown name ${name}`);
		}
		expect("(");
		if (name === "random" && accept(")")) {
			return apply();
		}
		const values = [sum()];
		while (accept(",")) {
			values.push(sum());
		}
		expect(")");
		return apply(...values);
	}

	const value = sum();
	if (position < tokens.length) {
		throw new SyntaxError("Expected the end");
	}
	return value;
}

/** Rounds to a number of decimals; below zero, to tens, hundreds and so on. */
function roundTo(value: number, decimals: number): number {
	if (decimals === 0) {
		return Math.round(value);
	}
	if (!Number.isInteger(decimals)) {
		return Number.NaN;
	}
	// By moving the decimal point in the text: 1.005 * 100 is 100.49999999999999.
	const shift = (number: number, places: number) => {
		const [digits, exponent = "0"] = number.toString().split("e");
		return Number(`${digits}e${Number(exponent) + places}`);
	};
	return shift(Math.round(shift(value, decimals)), -decimals);
}

// Lanczos approximation, g = 7, n = 9.
const LANCZOS = [
	0.99999999999980993, 676.5203681218851, -1259.1392167224028,
	771.32342877765313, -176.61502916214059, 12.507343278686905,
	-0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

/** The gamma function: `gamma(n + 1)` is `n!`, also for a number with decimals. */
function gamma(value: number): number {
	// Beyond 171.6 it is more than a number can hold.
	if (value > 171.62 || (Number.isInteger(value) && value <= 0)) {
		return Number.POSITIVE_INFINITY;
	}
	if (Number.isInteger(value)) {
		let product = 1;
		// From high to low, as before: above 22! the order changes the last digits.
		for (let factor = value - 1; factor > 1; factor--) {
			product *= factor;
		}
		return product;
	}
	if (value < 0.5) {
		return Math.PI / (Math.sin(Math.PI * value) * gamma(1 - value));
	}
	const x = value - 1;
	const base = x + 7.5;
	const series = LANCZOS.reduce(
		(total, coefficient, index) =>
			index === 0 ? coefficient : total + coefficient / (x + index),
		0,
	);
	// In two halves: the whole power overflows from about 143 on.
	const half = base ** ((x + 0.5) / 2);
	return Math.sqrt(2 * Math.PI) * half * Math.exp(-base) * half * series;
}
