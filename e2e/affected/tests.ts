// The tests in an e2e test file, read from its source (TypeScript's parser), so the
// selection can tell new and changed tests apart and name them the way `bun test -t`
// matches them: the names of the enclosing `describe`s and the test's, joined by spaces.

import ts from "typescript";

export type ParsedTest = {
	/** The full name; a part built at run time keeps its source (`${query} shows ${value}`). */
	name: string;
	/** A regular expression source matching the full name, anchored (for `bun test -t`). */
	pattern: string;
	/** The test call's tokens, without comments and layout, to tell a changed test. */
	text: string;
	/** Skipped, itself or by a describe around it: it never runs. */
	neverRuns?: boolean;
};

/** Whether part of the name is computed at run time, so its pattern can match several tests (`row ${n}`). */
export const isComputed = (test: Pick<ParsedTest, "pattern">) => test.pattern.includes(".*");

export type ParsedFile = {
	tests: ParsedTest[];
	/** The tokens of the file outside its tests, without comments: a change here may touch every test. */
	outside: string;
	/** The full names of the describes. */
	describes: Set<string>;
	/** `outside` without the describes this test isn't in: what the test itself runs with. */
	around: (test: ParsedTest) => string;
};

const MODIFIERS = "(\\.(only|skip|todo|failing|serial|concurrent))*";
const TEST = new RegExp(`^(test|it)${MODIFIERS}$`);
const SKIP = /^(test|it|describe)(\.\w+)*\.skip\b/;
const DESCRIBE = new RegExp(`^describe${MODIFIERS}$`);
/** A test or describe made by a factory (`.each` with a table, `.if` with a condition): a call whose callee is a call. */
const TEST_FACTORY = new RegExp(`^(test|it)${MODIFIERS}\\.(each|if|skipIf|todoIf|failingIf)$`);
const DESCRIBE_FACTORY = new RegExp(`^describe${MODIFIERS}\\.(each|if|skipIf|todoIf)$`);

/** The callee as source, and whether it is a `.each` (whose names have placeholders). */
function calleeOf(node: ts.CallExpression, source: ts.SourceFile): { kind: "test" | "describe" | null; each: boolean } {
	const inner = node.expression;
	if (ts.isCallExpression(inner) || ts.isTaggedTemplateExpression(inner)) {
		const factory = (ts.isCallExpression(inner) ? inner.expression : inner.tag).getText(source);
		const each = factory.endsWith(".each");
		if (TEST_FACTORY.test(factory)) return { kind: "test", each };
		if (DESCRIBE_FACTORY.test(factory)) return { kind: "describe", each };
		return { kind: null, each: false };
	}
	const callee = inner.getText(source);
	if (TEST.test(callee)) return { kind: "test", each: false };
	if (DESCRIBE.test(callee)) return { kind: "describe", each: false };
	return { kind: null, each: false };
}

/** A `.each` name's placeholders (`%s`, `%d`, `$name`) match anything, as computed parts do. */
function withPlaceholders(part: { name: string; pattern: string }): { name: string; pattern: string } {
	const pattern = part.pattern.replace(/%[sdifjoOp#]|\\\$\w+(?:\\\.\w+)*/g, ".*");
	return { name: part.name, pattern };
}

export function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** Line breaks and tabs in a name or in the source of a computed part, as one space: names are listed one a line. */
const oneLine = (text: string) => text.replace(/\s*[\n\r\t]\s*/g, " ");
/** A literal part's pattern: that space matches whatever white space the name really has there. */
const literal = (text: string) => escapeRegExp(text).replace(/\s*[\n\r\t]\s*/g, "\\s+");

/** The name and its pattern; parts computed at run time match anything. */
function nameOf(node: ts.Expression | undefined, source: ts.SourceFile): { name: string; pattern: string } {
	if (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
		return { name: oneLine(node.text), pattern: literal(node.text) };
	}
	if (node && ts.isTemplateExpression(node)) {
		let name = oneLine(node.head.text);
		let pattern = literal(node.head.text);
		for (const span of node.templateSpans) {
			name += `\${${oneLine(span.expression.getText(source))}}${oneLine(span.literal.text)}`;
			pattern += `.*${literal(span.literal.text)}`;
		}
		return { name, pattern };
	}
	return { name: `\${${oneLine(node?.getText(source) ?? "")}}`, pattern: ".*" };
}

type Token = { start: number; end: number; text: string };

/**
 * The file's tokens, so neither comments nor layout count as a change. They are the parser's: a
 * `//` or `/*` in a string, a template or a regular expression is part of its token and stays.
 */
function tokensOf(source: ts.SourceFile): Token[] {
	const tokens: Token[] = [];
	const visit = (node: ts.Node) => {
		if (ts.isJSDoc(node)) return; // a comment, but the parser makes it a node
		const children = node.getChildren(source);
		if (children.length > 0) return children.forEach(visit);
		const text = node.getText(source);
		if (text !== "") tokens.push({ start: node.getStart(source), end: node.getEnd(), text });
	};
	visit(source);
	return tokens;
}

const joined = (tokens: Token[]) => tokens.map((token) => token.text).join(" ");

/** Where a call's statement starts and ends, with its `;`. */
function statementRange(node: ts.Node, source: ts.SourceFile): [number, number] {
	const statement = ts.isExpressionStatement(node.parent) ? node.parent : node;
	return [statement.getStart(source), statement.getEnd()];
}

/** `known`: the describes of the file it is compared with; one that isn't among them is left out of `outside` whole. */
export function parseTests(code: string, fileName = "test.ts", known?: Set<string>): ParsedFile {
	const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const tokens = tokensOf(source);
	const within = (start: number, end: number) => (token: Token) => token.start >= start && token.end <= end;
	const tests: ParsedTest[] = [];
	const describes = new Set<string>();
	const ranges: [number, number][] = [];
	const testRanges = new Map<ParsedTest, [number, number]>();
	const describeRanges: [number, number][] = [];
	let skipped = 0; // inside a describe that is a range already
	let skipping = 0; // inside a skipped describe
	const scope: { name: string; pattern: string }[] = [];
	const visit = (node: ts.Node) => {
		if (ts.isCallExpression(node)) {
			const { kind, each } = calleeOf(node, source);
			const skips = SKIP.test(node.expression.getText(source));
			const named = () => (each ? withPlaceholders : (part: { name: string; pattern: string }) => part)(nameOf(node.arguments[0], source));
			if (kind === "test") {
				const own = named();
				const parts = [...scope, own];
				const test = {
					name: parts.map((part) => part.name).join(" "),
					pattern: `^${parts.map((part) => part.pattern).join(" ")}$`,
					text: joined(tokens.filter(within(node.getStart(source), node.getEnd()))),
					...(skips || skipping > 0 ? { neverRuns: true } : {}),
				};
				tests.push(test);
				testRanges.set(test, statementRange(node, source));
				if (skipped === 0) ranges.push(statementRange(node, source));
				return;
			}
			if (kind === "describe") {
				scope.push(named());
				const name = scope.map((part) => part.name).join(" ");
				describes.add(name);
				describeRanges.push(statementRange(node, source));
				const isNew = known !== undefined && !known.has(name);
				if (isNew && skipped === 0) ranges.push(statementRange(node, source));
				if (isNew) skipped++;
				if (skips) skipping++;
				ts.forEachChild(node, visit);
				if (isNew) skipped--;
				if (skips) skipping--;
				scope.pop();
				return;
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	const without = (left: [number, number][]) => joined(tokens.filter((token) => !left.some(([start, end]) => within(start, end)(token))));
	const around = (test: ParsedTest) => {
		const [at] = testRanges.get(test) ?? [0];
		return without([...testRanges.values(), ...describeRanges.filter(([start, end]) => at < start || at >= end)]);
	};
	return { tests, describes, outside: without(ranges), around };
}

/**
 * The tests of `head` that are new or changed since `base` (null: the file is new). A change
 * outside the tests (imports, helpers, the fixture) counts as a change of every test. A describe
 * only one side has is no such change: what it holds concerns its own tests alone. Nor is an
 * edit of comments or layout only.
 */
export function changedTests(base: string | null, head: string): { tests: ParsedTest[]; whole: boolean } {
	const now = parseTests(head);
	if (base === null) return { tests: now.tests, whole: true };
	const before = parseTests(base, undefined, now.describes);
	if (before.outside !== parseTests(head, undefined, before.describes).outside) return { tests: now.tests, whole: true };
	const old = new Map(before.tests.map((test) => [test.name, test.text]));
	return { tests: now.tests.filter((test) => old.get(test.name) !== test.text), whole: false };
}

/** bunfig.toml's `pathIgnorePatterns` (the acceptance files of specs not built yet). */
export function ignoredPatterns(bunfig: string): string[] {
	const list = bunfig.match(/pathIgnorePatterns\s*=\s*\[([^\]]*)\]/)?.[1] ?? "";
	return [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}
