// Fork: the commands this fork removed (docs/fork/specs/06-lean.md). A shortcut saved for one would
// stay registered as a global hotkey that does nothing, and couldn't be given to another command.
// A fixed list, not "whatever has no item": apps, scripts and bookmarks can be missing for a moment
// and must keep their shortcut.
const REMOVED_COMMANDS = new Set([
	// Window management
	"resize_fullscreen",
	"resize_right_half",
	"resize_left_half",
	"resize_top_half",
	"resize_bottom_half",
	"resize_top_left",
	"resize_top_right",
	"resize_bottom_left",
	"resize_bottom_right",
	"resize_left_third",
	"resize_center_third",
	"resize_right_third",
	"resize_left_two_thirds",
	"resize_right_two_thirds",
	"move_next_screen",
	"move_previous_screen",
	"move_to_previous_space",
	"move_to_next_space",
	"move_center",
	// Calendar
	"agenda",
	// Scratchpad
	"scratchpad",
	// Kill process
	"process_manager",
	// Hide/Restore Notch
	"hide_notch",
	// File search
	"file_search",
	// Clipboard manager
	"clipboard_manager",
	// Commands
	"kill_all_apps",
	"generate_nano_id",
	"generate_uuid",
	"generate_lorem_ipsum",
	"start_google_meet",
	"check_for_updates",
	"developer_folder",
]);

/** The shortcuts without those of removed commands. */
export function withoutRemovedCommands(
	shortcuts: Record<string, string>,
): Record<string, string> {
	return Object.fromEntries(
		Object.entries(shortcuts).filter(([id]) => !REMOVED_COMMANDS.has(id)),
	);
}
