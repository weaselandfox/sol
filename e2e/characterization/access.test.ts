// The bar on the empty search when Sol lacks access it needs, and Settings → Access, which lists
// that access and asks for it. The answers come from the fixture (e2e/permissions.json); prompts,
// System Settings and tccutil are recorded, never run.

import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setupSol } from "../driver";

const sol = setupSol();

const BAR = "Sol needs access to work fully";
const PRIVACY = "x-apple.systempreferences:com.apple.preference.security?Privacy_";
const FILE = "e2e/permissions.json";
const SAFARI_BOOKMARKS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Children</key><array/></dict></plist>`;

type Status = "authorized" | "denied" | "restricted" | "notDetermined";
type Permissions = { accessibility?: Status; calendar?: Status; location?: Status };

const files = (permissions: Permissions) => ({ [FILE]: JSON.stringify(permissions) });

/** What macOS answers from now on, as when the user changes it in System Settings. */
function setPermissions(permissions: Permissions) {
	writeFileSync(join(sol().configRoot, FILE), JSON.stringify(permissions));
}

async function texts() {
	return (await sol().tree()).filter((node) => !node.hidden).map((node) => node.text ?? "");
}

async function openAccess() {
	await sol().type("sol settings");
	await sol().expectRow(0, { text: "Sol Settings" });
	await sol().press("enter");
	await sol().click({ text: "Access" });
	await sol().expectElement("access-accessibility");
}

describe("access bar", () => {
	test("shows only when access is missing that something switched on needs", async () => {
		const cases: { permissions: Permissions; config?: Record<string, boolean>; bar: boolean }[] = [
			{ permissions: { accessibility: "denied" }, bar: true },
			{ permissions: { accessibility: "denied", calendar: "authorized" }, config: { calendarEnabled: true }, bar: true },
			{ permissions: { calendar: "notDetermined" }, config: { calendarEnabled: true }, bar: true },
			{ permissions: { calendar: "denied" }, config: { calendarEnabled: true, showUpcomingEvent: true }, bar: true },
			// The menu bar's upcoming event doesn't run while the in-app calendar is off.
			{ permissions: { calendar: "denied" }, config: { showUpcomingEvent: true }, bar: false },
			{ permissions: { calendar: "authorized" }, config: { calendarEnabled: true, showUpcomingEvent: true }, bar: false },
			// The calendar off; Location and Full Disk Access are always optional.
			{ permissions: { calendar: "denied", location: "denied" }, bar: false },
		];
		for (const { permissions, config, bar } of cases) {
			await sol().reset({ config, files: files(permissions) });
			await sol().settled();
			const shown = (await texts()).filter((text) => text === BAR).length;
			expect({ permissions, config, shown }).toEqual({ permissions, config, shown: bar ? 1 : 0 });
		}
	});

	test("goes while text is typed, and Enter then acts on the text", async () => {
		await sol().reset({ files: files({ accessibility: "denied" }) });
		await sol().waitForText(BAR);
		await sol().type("safari");
		await sol().expectRow(0, { text: "Safari" });
		expect(await texts()).not.toContain(BAR);
		await sol().press("enter");
		await sol().expectEffects([{ kind: "openFile", path: /Safari\.app/ }, { kind: "hide" }]);
	});

	test("is gone the next time Sol shows after access is given, and back after it is taken away", async () => {
		await sol().reset({ config: { calendarEnabled: true }, files: files({ accessibility: "denied", calendar: "denied" }) });
		await sol().waitForText(BAR);
		await sol().hide();
		setPermissions({ accessibility: "authorized", calendar: "denied" });
		await sol().show();
		await sol().waitForText(BAR); // the calendar is still missing
		await sol().hide();
		setPermissions({ accessibility: "authorized", calendar: "authorized" });
		await sol().show();
		await sol().expectGone("access-bar");
		await sol().hide();
		setPermissions({ accessibility: "denied", calendar: "authorized" });
		await sol().show();
		await sol().waitForText(BAR);
	});

	test("comes before the getting-started bar, which shows once access is given", async () => {
		await sol().reset({ config: { hasDismissedGettingStarted: false }, files: files({ accessibility: "denied" }) });
		await sol().waitForText(BAR);
		expect((await texts()).filter((text) => /getting started/.test(text))).toEqual([]);
		await sol().hide();
		setPermissions({});
		await sol().show();
		await sol().waitForText(/getting started/);
		expect(await texts()).not.toContain(BAR);
		await sol().press("enter");
		await sol().expectEffects([{ kind: "openURL", url: /getting_started/ }]);
	});

	test("Enter opens the Access page and asks for nothing yet", async () => {
		await sol().reset({ files: files({ accessibility: "denied" }) });
		await sol().waitForText(BAR);
		await sol().press("enter");
		await sol().expectElement("access-accessibility", { text: "Not granted" });
		await sol().settled();
		expect(await sol().effects()).toEqual([]);
	});

	test("a click opens the Access page too; Settings opens on General again after that", async () => {
		await sol().reset({ files: files({ accessibility: "denied" }) });
		await sol().click({ text: BAR });
		await sol().expectElement("access-accessibility", { text: "Not granted" });
		await sol().press("escape");
		await sol().waitForText(BAR);
		await sol().type("sol settings");
		await sol().expectRow(0, { text: "Sol Settings" });
		await sol().press("enter");
		await sol().waitForText("Search Engine");
		await sol().expectGone("access-accessibility");
	});
});

describe("Access page", () => {
	/** Clicks a button that hides Sol and then does `effect`, in that order. */
	async function clickThenHidden(text: string, effect: { kind: string; [key: string]: unknown }) {
		const mark = await sol().effectsMark();
		await sol().click({ text });
		const [hide, done] = await sol().expectEffects([{ kind: "hide" }, effect], { since: mark });
		expect(hide.seq).toBeLessThan(done.seq);
		return sol().effects(mark);
	}

	test("lists what is granted, what isn't and what is optional", async () => {
		await sol().reset({
			config: { calendarEnabled: false, showUpcomingEvent: true },
			files: files({ accessibility: "denied", calendar: "denied" }),
		});
		await openAccess();
		await sol().expectElement("access-accessibility", { text: "Not granted" });
		await sol().expectElement("access-calendar", { text: "Not granted" });
		await sol().expectElement("access-full-disk-access", { text: "Not granted" });
		await sol().expectElement("access-location", { text: "Not granted" });
		expect(await sol().textsOf("access-accessibility")).not.toContain("Optional");
		for (const id of ["access-calendar", "access-full-disk-access", "access-location"]) {
			await sol().expectElement(id, { text: "Optional" }); // the calendar: it is off
		}

		await sol().reset({
			config: { calendarEnabled: true },
			files: {
				...files({ accessibility: "authorized", calendar: "authorized", location: "authorized" }),
				"e2e/home/Library/Safari/Bookmarks.plist": SAFARI_BOOKMARKS,
			},
		});
		await openAccess();
		for (const id of ["access-accessibility", "access-calendar", "access-full-disk-access", "access-location"]) {
			await sol().expectElement(id, { text: "Granted" });
		}
		expect(await sol().textsOf("access-calendar")).not.toContain("Optional");
		expect((await texts()).filter((text) => /^(Grant |Open )/.test(text) && text !== "Granted")).toEqual([]);
	});

	test("Accessibility: clears Sol's own stale entry, then asks", async () => {
		await sol().reset({ files: files({ accessibility: "denied" }) });
		await openAccess();
		const effects = await clickThenHidden("Grant accessibility access", { kind: "requestAccessibilityAccess" });
		const cleared = effects.findIndex((e) => e.kind === "clearAccessibilityEntry");
		expect(effects[cleared]?.bundleId).toBe("com.weaselandfox.sol.e2e");
		expect(cleared).toBeLessThan(effects.findIndex((e) => e.kind === "requestAccessibilityAccess"));
	});

	test("Accessibility: an entry that works by now is never cleared", async () => {
		await sol().reset({ files: files({ accessibility: "denied" }) });
		await openAccess();
		setPermissions({ accessibility: "authorized" });
		const effects = await clickThenHidden("Grant accessibility access", { kind: "requestAccessibilityAccess" });
		expect(effects.map((e) => e.kind)).not.toContain("clearAccessibilityEntry");
	});

	test("Calendar: asks the first time, opens System Settings once refused", async () => {
		await openAccess();
		await clickThenHidden("Grant calendar access", { kind: "requestCalendarAccess" });
		for (const calendar of ["denied", "restricted"] as const) {
			await sol().reset({ files: files({ calendar }) });
			await openAccess();
			await clickThenHidden("Open calendar settings", { kind: "openURL", url: `${PRIVACY}Calendars` });
		}
	});

	test("Location: asks the first time, opens System Settings once refused", async () => {
		await openAccess();
		await clickThenHidden("Grant location access", { kind: "requestLocationAccess" });
		await sol().reset({ files: files({ location: "denied" }) });
		await openAccess();
		await clickThenHidden("Open location settings", { kind: "openURL", url: `${PRIVACY}LocationServices` });
	});

	test("Full Disk Access: opens System Settings", async () => {
		await openAccess();
		await clickThenHidden("Open disk access settings", { kind: "openURL", url: `${PRIVACY}AllFiles` });
	});

	test("shows access given in the meantime when Sol opens on it again", async () => {
		await sol().reset({ files: files({ accessibility: "denied" }) });
		await openAccess();
		await sol().hide();
		setPermissions({ accessibility: "authorized", location: "authorized" });
		await sol().show();
		await openAccess();
		await sol().expectElement("access-accessibility", { text: "Granted" });
		await sol().expectElement("access-location", { text: "Granted" });
	});
});
