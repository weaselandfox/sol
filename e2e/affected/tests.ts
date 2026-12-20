// The tests in an e2e test file, read from its source (TypeScript's parser), so the
// selection can tell new and changed tests apart and name them the way `bun test -t`
// matches them: the names of the enclosing `describe`s and the test's, joined by spaces.

import ts from "typescript";

export type ParsedTest = {
	/** The full name; a part built at run time keeps its source (`${query} shows ${value}`). */
	name: string;
	/** A regular expression source matching the full name, anchored (for `bun test -t`). */
	pattern: string;
	/** The test call's source, to tell a changed test. */
	text: string;
};

export type ParsedFile = {
	tests: ParsedTest[];
	/** The file without its tests, whitespace collapsed: a change here may touch every test. */
	outside: string;
};

const TEST = /^(test|it)(\.(only|skip|todo|failing|serial|concurrent))?$/;
const DESCRIBE = /^describe(\.(only|skip|todo|serial|concurrent))?$/;

export function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** The name and its pattern; parts computed at run time match anything. */
function nameOf(node: ts.Expression | undefined, source: ts.SourceFile): { name: string; pattern: string } {
	if (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
		return { name: node.text, pattern: escapeRegExp(node.text) };
	}
	if (node && ts.isTemplateExpression(node)) {
		let name = node.head.text;
		let pattern = escapeRegExp(node.head.text);
		for (const span of node.templateSpans) {
			name += `\${${span.expression.getText(source)}}${span.literal.text}`;
			pattern += `.*${escapeRegExp(span.literal.text)}`;
		}
		return { name, pattern };
	}
	return { name: `\${${node?.getText(source) ?? ""}}`, pattern: ".*" };
}

export function parseTests(code: string, fileName = "test.ts"): ParsedFile {
	const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const tests: ParsedTest[] = [];
	const ranges: [number, number][] = [];
	const scope: { name: string; pattern: string }[] = [];
	const visit = (node: ts.Node) => {
		if (ts.isCallExpression(node)) {
			const callee = node.expression.getText(source);
			if (TEST.test(callee)) {
				const own = nameOf(node.arguments[0], source);
				const parts = [...scope, own];
				tests.push({
					name: parts.map((part) => part.name).join(" "),
					pattern: `^${parts.map((part) => part.pattern).join(" ")}$`,
					text: node.getText(source),
				});
				const statement = ts.isExpressionStatement(node.parent) ? node.parent : node; // with its `;`
				ranges.push([statement.getStart(source), statement.getEnd()]);
				return;
			}
			if (DESCRIBE.test(callee)) {
				scope.push(nameOf(node.arguments[0], source));
				ts.forEachChild(node, visit);
				scope.pop();
				return;
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	let outside = "";
	let at = 0;
	for (const [start, end] of ranges) {
		outside += code.slice(at, start);
		at = end;
	}
	outside += code.slice(at);
	return { tests, outside: outside.replace(/\s+/g, " ").trim() };
}

/**
 * The tests of `head` that are new or changed since `base` (null: the file is new). A change
 * outside the tests (imports, helpers, the fixture) counts as a change of every test.
 */
export function changedTests(base: string | null, head: string): { tests: ParsedTest[]; whole: boolean } {
	const now = parseTests(head);
	if (base === null) return { tests: now.tests, whole: true };
	const before = parseTests(base);
	if (before.outside !== now.outside) return { tests: now.tests, whole: true };
	const old = new Map(before.tests.map((test) => [test.name, test.text]));
	return { tests: now.tests.filter((test) => old.get(test.name) !== test.text), whole: false };
}
