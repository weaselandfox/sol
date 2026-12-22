// Fork: everything Sol needs access to, what for, and how to give it.

import { solNative } from "lib/SolNative";
import { observer } from "mobx-react-lite";
import { type FC, useEffect } from "react";
import { Linking, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { useStore } from "store";

const PRIVACY_PANE =
	"x-apple.systempreferences:com.apple.preference.security?Privacy_";

/** Hides Sol, then runs `ask`: the panel would cover the macOS prompt or System Settings. */
function onceHidden(ask: () => void) {
	const hidden = solNative.addListener("onHide", () => {
		hidden.remove();
		ask();
	});
	solNative.hideWindow();
}

function openPrivacyPane(pane: string) {
	onceHidden(() => {
		Linking.openURL(`${PRIVACY_PANE}${pane}`).catch((e) => {
			solNative.showToast(`Could not open System Settings: ${e}`, "error");
		});
	});
}

const AccessRow: FC<{
	id: string;
	title: string;
	use: string;
	granted: boolean;
	optional?: boolean;
	action: string;
	onPress: () => void;
}> = ({ id, title, use, granted, optional, action, onPress }) => (
	<View
		className="flex-row items-center gap-3 p-3 subBg rounded-lg border border-lightBorder dark:border-darkBorder"
		testID={`access-${id}`}
	>
		<View className="flex-1">
			<View className="flex-row items-center gap-2">
				<Text className="text-sm text">{title}</Text>
				{optional && (
					<Text className="text-xxs text-neutral-500 dark:text-neutral-400">
						Optional
					</Text>
				)}
			</View>
			<Text className="text-xxs text-neutral-500 dark:text-neutral-400">
				{use}
			</Text>
		</View>
		<View className="items-end gap-1">
			<Text className="text-xs darker-text">
				{granted ? "Granted" : "Not granted"}
			</Text>
			{!granted && (
				<TouchableOpacity onPress={onPress}>
					<Text className="text-blue-500 text-xs">{action}</Text>
				</TouchableOpacity>
			)}
		</View>
	</View>
);

export const Access: FC = observer(() => {
	const store = useStore();
	const calendar = store.calendar.calendarAuthorizationStatus;
	const location = store.ui.locationAuthorizationStatus;

	// Hiding Sol closes Settings, so each show of this page mounts it anew.
	useEffect(() => store.ui.getLocationAccess(), [store]);

	return (
		<ScrollView
			showsVerticalScrollIndicator={false}
			automaticallyAdjustContentInsets
			className="flex-1"
			contentContainerClassName="p-5 gap-2"
		>
			<AccessRow
				id="accessibility"
				title="Accessibility"
				use="Moves windows and pastes into other apps."
				granted={store.ui.isAccessibilityTrusted}
				action="Grant accessibility access"
				onPress={() => {
					onceHidden(() => {
						void solNative
							.requestAccessibilityAccess()
							.finally(store.ui.readPermissions);
					});
				}}
			/>
			<AccessRow
				id="calendar"
				title="Calendar"
				use="Shows your upcoming events."
				granted={calendar === "authorized"}
				optional={!store.ui.calendarEnabled}
				action={
					calendar === "notDetermined"
						? "Grant calendar access"
						: "Open calendar settings"
				}
				onPress={() => {
					if (calendar !== "notDetermined") {
						openPrivacyPane("Calendars");
						return;
					}
					onceHidden(() => {
						void solNative
							.requestCalendarAccess()
							.finally(store.calendar.onShow);
					});
				}}
			/>
			<AccessRow
				id="full-disk-access"
				title="Full Disk Access"
				use="Finds your Safari bookmarks. Restart Sol after granting it."
				granted={store.ui.hasFullDiskAccess}
				optional
				action="Open disk access settings"
				onPress={() => openPrivacyPane("AllFiles")}
			/>
			<AccessRow
				id="location"
				title="Location"
				use="Reads the name and password of your Wi-Fi network."
				granted={location === "authorized"}
				optional
				action={
					location === "notDetermined"
						? "Grant location access"
						: "Open location settings"
				}
				onPress={() => {
					if (location !== "notDetermined") {
						openPrivacyPane("LocationServices");
						return;
					}
					onceHidden(() => {
						void solNative
							.requestLocationAccess()
							.finally(store.ui.getLocationAccess);
					});
				}}
			/>
			<View className="flex-row justify-end gap-2 mt-2">
				<TouchableOpacity
					className="bg-accent-strong p-2 rounded justify-center items-center w-32"
					onPress={() => solNative.relaunch()}
				>
					<Text className="text-white">Restart Sol</Text>
				</TouchableOpacity>
				<TouchableOpacity
					className="bg-accent-strong p-2 rounded justify-center items-center w-32"
					onPress={() => solNative.quit()}
				>
					<Text className="text-white">Quit Sol</Text>
				</TouchableOpacity>
			</View>
		</ScrollView>
	);
});
