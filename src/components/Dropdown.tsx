import { Assets } from "assets";
import clsx from "clsx";
import { useBoolean } from "hooks";
import { filterOptions } from "lib/filterOptions";
import { useIconColor, useTextSelectionColor } from "lib/glass";
import {
	Image,
	ScrollView,
	Text,
	TouchableOpacity,
	useColorScheme,
	View,
	type ViewStyle,
	TextInput,
} from "react-native";
import { SelectableButton } from "./SelectableButton";
import { useState } from "react";
import { useStore } from "store";

interface Props<T> {
	value: T;
	style?: ViewStyle;
	className?: string;
	onValueChange: (t: T) => void;
	options: Array<{
		label: string;
		value: T;
	}>;
	upward?: boolean;
}

export const Dropdown = ({
	value,
	style,
	options,
	onValueChange,
	upward = false,
}: Props<string | number>) => {
	const store = useStore();
	const [isOpen, open, close] = useBoolean();
	const [isHovered, hoverOn, hoverOff] = useBoolean();
	const colorScheme = useColorScheme();
	const iconColor = useIconColor();
	const textSelectionColor = useTextSelectionColor();
	const [x, setX] = useState(0);
	const [y, setY] = useState(0);
	const [width, setWidth] = useState(0);
	const [height, setHeight] = useState(0);
	const [searchQuery, setSearchQuery] = useState("");

	const filteredOptions = filterOptions(options, searchQuery);

	return (
		<View>
			<TouchableOpacity
				onLayout={(e) => {
					const {
						x: layoutX,
						y: layoutY,
						width: layoutWidth,
						height: layoutHeight,
					} = e.nativeEvent.layout;
					setX(layoutX);
					setY(layoutY);
					setHeight(layoutHeight);
					setWidth(layoutWidth);
				}}
				// @ts-expect-error
				onMouseEnter={hoverOn}
				onMouseLeave={hoverOff}
				enableFocusRing={false}
				onPress={() => {
					if (isOpen) {
						close();
						setSearchQuery("");
					} else {
						open();
					}
				}}
				className={clsx(
					"field w-48 h-8 justify-center items-center flex-row",
					{
						"border-[#00000038] dark:border-[#FFFFFF40]": isHovered || isOpen,
					},
				)}
				style={style}
			>
				<Text className="flex-1 text-sm ml-2.5 text">
					{options.find((o) => o.value === value)?.label ?? ""}
				</Text>
				<Image
					source={isOpen ? Assets.ChevronUp : Assets.ChevronDown}
					className="h-4 w-4 mr-2"
					tintColor={iconColor}
				/>
			</TouchableOpacity>
			{isOpen && (
				<View
					className="sheet w-48 mt-1 rounded-xl absolute"
					style={{
						top: y + height + 1,
						left: x,
						width: width,
					}}
				>
					<TextInput
						className="px-3.5 py-2 text-sm border-b border-color text"
						placeholder="Search..."
						selectionColor={textSelectionColor}
						placeholderTextColor={colorScheme === "dark" ? "#777" : "#999"}
						value={searchQuery}
						onChangeText={(text) => {
							// A question in view leaves what is behind it as it is
							if (!store.ui.confirmDialogShown) setSearchQuery(text);
						}}
						autoFocus
					/>
					<ScrollView
						className="max-h-40"
						contentContainerClassName="gap-0.5 py-1.5 px-1.5"
						showsVerticalScrollIndicator={false}
					>
						{filteredOptions.map((o, i) => (
							<SelectableButton
								title={o.label}
								key={o.label}
								selected={false}
								onPress={() => {
									onValueChange(o.value);
									setSearchQuery("");
									close();
								}}
							/>
						))}
					</ScrollView>
				</View>
			)}
		</View>
	);
};
