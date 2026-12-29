import { type Item, ItemType } from "./item";

const KINDS: Partial<Record<ItemType, string>> = {
	[ItemType.APPLICATION]: "Application",
	[ItemType.CONFIGURATION]: "Command",
	[ItemType.PREFERENCE_PANE]: "System Settings",
	[ItemType.CUSTOM]: "Quick Link",
	[ItemType.USER_SCRIPT]: "Script",
	[ItemType.BOOKMARK]: "Browser Bookmark",
};

/** What a row of the search calls the kind of its item. */
export const itemKind = (item: Item) => KINDS[item.type];
