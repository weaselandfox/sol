// Characterization: the files Sol saves under the config root (config.json, state.json).

import { describe, expect, test } from "bun:test";
import { statSync } from "node:fs";
import { join } from "node:path";
import { setupSol, waitFor } from "../driver";

const sol = setupSol();

/** Who may read and write a saved file, as `ls` and `chmod` count it: "600" is the user only. */
const mode = (name: string) => (statSync(join(sol().configRoot, name)).mode & 0o777).toString(8);

describe("saved files", () => {
	test("only the user can read them", async () => {
		// Copying a result remembers the query, and saves both files.
		await sol().type("2+2");
		await sol().expectElement("search-temporary-result", { text: "4" });
		await sol().press("enter");
		await sol().expectEffects([{ kind: "hide" }]);
		const modes = await waitFor(() => {
			const now = ["state.json", "config.json"].map(mode);
			return now.includes("644") ? undefined : now;
		}, "both files to be saved");
		expect(modes).toEqual(["600", "600"]);
	});
});
