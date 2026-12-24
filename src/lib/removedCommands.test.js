import { expect, test } from "bun:test";
import { withoutRemovedCommands } from "./removedCommands";

test("shortcuts of removed commands are dropped", () => {
	expect(
		withoutRemovedCommands({
			resize_left_half: "control+option+left",
			agenda: "command+option+a",
			scratchpad: "command+shift+space",
			process_manager: "command+option+k",
			hide_notch: "command+option+n",
			file_search: "command+option+f",
			clipboard_manager: "command+option+v",
			generate_uuid: "command+option+u",
			check_for_updates: "command+option+c",
		}),
	).toEqual({});
});

test("every other shortcut stays, also of what Sol doesn't know at the moment", () => {
	const shortcuts = {
		downloads_folder: "command+option+l",
		emoji_picker: "command+control+space",
		"file:///Applications/Not%20Installed.app/": "command+option+1",
		"script-deploy.sh": "command+option+2",
		no_such_item: "command+option+3",
	};
	expect(
		withoutRemovedCommands({ ...shortcuts, move_center: "command+option+c" }),
	).toEqual(shortcuts);
});
