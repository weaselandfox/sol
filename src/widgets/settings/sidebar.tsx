import { Icons } from "assets";
import { BackButton } from "components/BackButton";
import { SelectableButton } from "components/SelectableButton";
import { View } from "react-native";
import { useStore } from "store";
import { Widget } from "lib/item";

export const Sidebar = ({
	selected,
	setSelected,
}: {
	selected: string;
	setSelected: (selected: string) => unknown;
}) => {
	const store = useStore();

	return (
		<View className="p-3 w-48 gap-0.5">
			<BackButton
				onPress={() => store.ui.focusWidget(Widget.SEARCH)}
				className="mb-2"
			/>
			<SelectableButton
				icon={Icons.Gears}
				selected={selected === "GENERAL"}
				onPress={() => setSelected("GENERAL")}
				title="General"
			/>
			<SelectableButton
				icon={Icons.World}
				selected={selected === "TRANSLATE"}
				onPress={() => setSelected("TRANSLATE")}
				title="Translation"
			/>
			<SelectableButton
				icon={Icons.Label}
				selected={selected === "ITEMS"}
				onPress={() => setSelected("ITEMS")}
				title="Items"
			/>
			<SelectableButton
				icon={Icons.Sun}
				selected={selected === "ABOUT"}
				onPress={() => setSelected("ABOUT")}
				title="About"
			/>
			<SelectableButton
				icon={Icons.Terminal}
				selected={selected === "SCRIPTS"}
				onPress={() => setSelected("SCRIPTS")}
				title="Scripts"
			/>
			{/* Fork */}
			<SelectableButton
				icon={Icons.Lock}
				selected={selected === "ACCESS"}
				onPress={() => setSelected("ACCESS")}
				title="Access"
			/>
		</View>
	);
};
