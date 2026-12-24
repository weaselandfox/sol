// Spec 6 (docs/fork/specs/06-lean.md): the features this fork removed are gone, and what an older
// Sol saved for them neither breaks loading nor keeps their global hotkeys registered.

import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setupSol, waitFor } from "../driver";

const sol = setupSol();

const REMOVED = {
	resize_fullscreen: "Resize window to full-screen",
	resize_right_half: "Resize window to right-half",
	resize_left_half: "Resize window to left-half",
	resize_top_half: "Resize window to top-half",
	resize_bottom_half: "Resize window to bottom-half",
	resize_top_left: "Resize window to top-left",
	resize_top_right: "Resize window to top-right",
	resize_bottom_left: "Resize window to bottom-left",
	resize_bottom_right: "Resize window to bottom-right",
	resize_left_third: "Resize window to left third",
	resize_center_third: "Resize window to center third",
	resize_right_third: "Resize window to right third",
	resize_left_two_thirds: "Resize window to left two-thirds",
	resize_right_two_thirds: "Resize window to right two-thirds",
	move_next_screen: "Move window to next screen",
	move_previous_screen: "Move window to previous screen",
	move_to_previous_space: "Move window to previous space",
	move_to_next_space: "Move window to next space",
	move_center: "Move window to center",
	agenda: "Agenda",
	scratchpad: "Scratchpad",
	process_manager: "Kill process",
	hide_notch: "Hide/Restore Notch",
	file_search: "File Search",
	clipboard_manager: "Clipboard Manager",
	kill_all_apps: "Kill all apps",
	generate_nano_id: "Generate Nano ID",
	generate_uuid: "Generate UUID",
	generate_lorem_ipsum: "Generate Lorem Ipsum",
	start_google_meet: "Start Google Meet",
	check_for_updates: "Check for Sol updates",
	developer_folder: "Developer",
};

/** A different combination for each removed command, as Sol saves them. */
const removedShortcuts = Object.fromEntries(
	Object.keys(REMOVED).map((id, index) => [
		id,
		`control+${index < 26 ? "option" : "shift"}+${String.fromCharCode(97 + (index % 26))}`,
	]),
);

/** Commands that stay, and what Sol may not know (yet): an app, a script and a bookmark. */
const keptShortcuts = {
	downloads_folder: "command+option+l",
	lock: "command+option+q",
	"file:///Applications/Not%20Installed.app/": "command+option+1",
	"script-not-there.sh": "command+option+2",
	"https://example.com/not-imported": "command+option+3",
};

const defaultShortcuts = { lock: "command+option+q", emoji_picker: "command+control+space" };

/** Rewrites the config file, as an older Sol or an editor would. */
function writeShortcuts(shortcuts: Record<string, string>) {
	const file = join(sol().configRoot, "config.json");
	writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), shortcuts }));
}

/** The hotkeys of every registration since `mark`; at least one. */
async function registered(mark = 0) {
	await sol().expectEffects([{ kind: "updateHotkeys" }], { since: mark });
	await sol().settled();
	return (await sol().effects(mark)).filter((effect) => effect.kind === "updateHotkeys").map((effect) => effect.hotkeys);
}

async function texts() {
	return (await sol().tree()).filter((node) => !node.hidden).map((node) => node.text ?? "");
}

/** Searches for `name`: the texts in the rows that are exactly that. */
async function rowsNamed(name: string) {
	await sol().press("cmd+a");
	await sol().type(name, "insert");
	await sol().settled();
	const shown: string[] = [];
	for (let index = 0; ; index++) {
		const row = await sol().textsOf(`search-row-${index}`);
		if (!row) return shown.filter((text) => text === name);
		shown.push(...row);
	}
}

async function openSettings() {
	await sol().type("sol settings");
	await sol().expectRow(0, { text: "Sol Settings" });
	await sol().press("enter");
	await sol().waitForText("Search Engine");
	await sol().settled();
}

async function openDownloads() {
	await sol().type("downloads");
	await sol().expectRow(0, { text: "Downloads" });
	const mark = await sol().effectsMark();
	await sol().press("enter");
	await sol().expectEffects([{ kind: "openURL", url: /Downloads/ }], { since: mark });
}

describe("removed commands", () => {
	test("their saved shortcuts are dropped when Sol starts, all others stay @relaunch", async () => {
		writeShortcuts({ ...removedShortcuts, ...keptShortcuts });
		await sol().relaunch();
		for (const hotkeys of await registered()) expect(hotkeys).toEqual(keptShortcuts);
		await sol().show();
		await openDownloads();
	}, 30_000);

	test("the same when the config is reloaded", async () => {
		await openSettings();
		writeShortcuts({ ...removedShortcuts, ...keptShortcuts });
		const mark = await sol().effectsMark();
		await sol().click({ text: "Reload" });
		for (const hotkeys of await registered(mark)) expect(hotkeys).toEqual(keptShortcuts);
		await sol().press("escape");
		await sol().settled();
		await openDownloads();
	});

	test("without saved shortcuts, the default ones hold none of them @relaunch", async () => {
		await sol().relaunch();
		for (const hotkeys of await registered()) {
			expect(hotkeys).toEqual(defaultShortcuts);
		}
	}, 30_000);

	test("Restore Defaults brings none of them back", async () => {
		await openSettings();
		await sol().click({ text: "Items" });
		await sol().waitForText("Restore Defaults");
		const mark = await sol().effectsMark();
		await sol().click({ text: "Restore Defaults" });
		for (const hotkeys of await registered(mark)) expect(hotkeys).toEqual(defaultShortcuts);
	});

	test("none is found by its name", async () => {
		for (const name of Object.values(REMOVED)) expect(await rowsNamed(name)).toEqual([]);
	}, 30_000);

	test("Settings has no page or switch for the removed features", async () => {
		await openSettings();
		for (const [page, shows] of [
			["General", "Search Engine"],
			["Items", "Global Shortcuts"],
			["Access", "Accessibility"],
		]) {
			await sol().click({ text: page });
			await sol().waitForText(shows);
			await sol().settled();
			expect((await texts()).filter((text) => /calendar|upcoming|hyper key|file search|clipboard history|media keys/i.test(text))).toEqual([]);
		}
	});

	test("their old settings don't get in the way and stay in the files, the scratchpad's note too", async () => {
		const config = {
			calendarEnabled: true,
			showUpcomingEvent: true,
			scratchPadColor: "BLUE",
			hyperKeyEnabled: true,
			searchFolders: ["/not/there"],
			mediaKeyForwardingEnabled: false,
		};
		const state = { note: "remember the milk", calendar: { id: "x" }, clipboard: { saveHistory: true } };
		await sol().reset({ config, state });
		// Opening something saves both files again: state.json, then config.json with every setting.
		await openDownloads();
		const saved = await waitFor(async () => {
			const [inState, inConfig] = ["state.json", "config.json"].map((name) =>
				JSON.parse(readFileSync(join(sol().configRoot, name), "utf8")),
			);
			return inState.frequencies?.downloads_folder && inConfig.shortcuts ? { inState, inConfig } : undefined;
		}, "the opening to be saved");
		expect(saved).toMatchObject({ inState: state, inConfig: config });
	});
});
