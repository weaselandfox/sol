// Characterization (spec 0, step 3): file search over a fixture folder, as Sol behaves
// today. Without `searchFolders` the app indexes its default folders, which the E2E build
// puts under the fixture's home (<configRoot>/e2e/home).

import { describe, expect, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol({
	config: { searchFolders: undefined },
	files: {
		"e2e/home/Documents/report-2026.txt": "",
		"e2e/home/Documents/Reports/q4.txt": "",
		"e2e/home/Documents/.hidden-report.txt": "",
		"e2e/home/Downloads/invoice.pdf": "",
	},
});

async function openFileSearch() {
	await sol().type("file search");
	await sol().expectRow(0, { text: "File Search" });
	await sol().press("enter");
	await sol().waitForText("No items");
}

describe("file search", () => {
	test("finds files and folders by name, sorted by name; Enter opens the first @smoke", async () => {
		await openFileSearch();
		await sol().type("report");
		await sol().waitForText("report-2026.txt");
		await sol().waitForText("Reports");
		const texts = (await sol().tree()).filter((n) => !n.hidden && n.text).map((n) => n.text);
		// Byte order: the capitalised folder first. Hidden files are not indexed.
		expect(texts.indexOf("Reports")).toBeLessThan(texts.indexOf("report-2026.txt"));
		expect(texts).not.toContain(".hidden-report.txt");
		await sol().press("enter");
		await sol().expectEffects([
			{ kind: "openFile", path: /\/e2e\/home\/Documents\/Reports$/ },
			{ kind: "hide" },
		]);
	});

	test("⇧Enter reveals the file's folder in Finder and keeps Sol open", async () => {
		await openFileSearch();
		await sol().type("invoice");
		await sol().waitForText("invoice.pdf");
		await sol().press("shift+enter");
		await sol().expectEffects([{ kind: "revealInFinder", path: /\/e2e\/home\/Downloads$/ }]);
		expect((await sol().effects()).map((e) => e.kind)).not.toContain("hide");
	});

	test("a name that matches nothing empties the list again", async () => {
		await openFileSearch();
		await sol().type("report");
		await sol().waitForText("report-2026.txt");
		await sol().press("cmd+a");
		await sol().type("zzzz");
		await sol().waitForText("No items");
		await sol().settled();
		const texts = (await sol().tree()).filter((n) => !n.hidden && n.text).map((n) => n.text);
		expect(texts).not.toContain("report-2026.txt");
		expect(texts).not.toContain("Reports");
	});
});
