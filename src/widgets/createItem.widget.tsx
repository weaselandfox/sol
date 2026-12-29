import { Icons } from "assets";
import clsx from "clsx";
import { BackButton } from "components/BackButton";
import { Input } from "components/Input";
import { MySwitch } from "components/MySwitch";
import { SolButton } from "components/SolButton";
import { QUICK_LINK_COLORS } from "lib/quickLink";
import { solNative } from "lib/SolNative";
import { observer } from "mobx-react-lite";
import React, { type FC, useEffect, useRef, useState } from "react";
import {
	Image,
	Text,
	type TextInput,
	TouchableOpacity,
	View,
	type ViewStyle,
} from "react-native";
import { useStore } from "store";

interface Props {
	style?: ViewStyle;
	className?: string;
}

export const CreateItemWidget: FC<Props> = observer(({ style }) => {
	const store = useStore();
	const { icon, color, name, text } = store.ui.quickLinkForm ?? {};
	const isEditing = store.ui.quickLinkForm?.original != null;

	const [iconSelectorOpen, setIconSelectorOpen] = useState(false);
	const [focusedField, setFocusedField] = useState(0);

	const nameInputRef = useRef<TextInput>(null);
	const textInputRef = useRef<TextInput>(null);

	useEffect(() => {
		const subscription = solNative.addListener("keyDown", (e) => {
			// Tab key
			if (
				e.keyCode === 48 &&
				!iconSelectorOpen &&
				!store.ui.confirmDialogShown
			) {
				e.preventDefault?.();
				if (focusedField === 0) {
					// Move from name to text field
					setFocusedField(1);
					textInputRef.current?.focus();
				} else {
					// Move from text back to name field
					setFocusedField(0);
					nameInputRef.current?.focus();
				}
				return;
			}
		});
		return () => {
			subscription.remove();
		};
	}, [store, iconSelectorOpen, focusedField]);

	return (
		<View className="flex-1" style={style}>
			<BackButton onPress={store.ui.closeQuickLinkForm} className="p-4" />
			{!iconSelectorOpen && (
				<View className={clsx(`flex-1 p-12`)}>
					<View className="flex-row items-center py-2">
						<Text className="w-24 darker-text text-sm text-right mr-3">Icon</Text>
						<View className="flex-[1.5]">
							<TouchableOpacity
								onPress={() => setIconSelectorOpen(!iconSelectorOpen)}
								className="field h-8 w-8 justify-center items-center"
							>
								{icon ? (
									<Image
										// @ts-expect-error
										source={Icons[icon]}
										className={clsx(`h-4 w-4`)}
										style={{
											tintColor: color,
										}}
									/>
								) : (
									<View className="h-2 w-2 rounded-sm bg-[#00000040] dark:bg-[#FFFFFF80]" />
								)}
							</TouchableOpacity>
						</View>
					</View>
					<View className="flex-row items-center py-2">
						<Text className="w-24 darker-text text-sm text-right mr-3">Name</Text>
						<View className="flex-1">
							<Input
								inputRef={nameInputRef}
								placeholder="My Quick Link"
								bordered
								value={name}
								onChangeText={(name) => store.ui.fillQuickLinkForm({ name })}
								onFocus={() => setFocusedField(0)}
								autoFocus
								testID="quick-link-name" // Fork: e2e element identifier
							/>
						</View>
					</View>
					<View className="flex-row py-2 items-center">
						<Text className="mr-3 w-24 text-right darker-text text-sm">Link</Text>

						<Input
							inputRef={textInputRef}
							placeholder="https://google.com"
							bordered
							className={"flex-1"}
							value={text}
							onChangeText={(text) => store.ui.fillQuickLinkForm({ text })}
							onFocus={() => setFocusedField(1)}
							testID="quick-link-link" // Fork: e2e element identifier
						/>
					</View>
				</View>
			)}
			{iconSelectorOpen && (
				<View className="flex-1 px-10 items-center justify-center">
					<View className="w-full flex-row px-2">
						{QUICK_LINK_COLORS.map((c) => (
							<TouchableOpacity
								onPress={() => {
									store.ui.fillQuickLinkForm({ color: c });
								}}
								className={clsx(
									"p-2 rounded-lg",
									{ chip: c === color },
								)}
								key={c}
							>
								<View
									className={clsx(`w-4 h-4 rounded-full`)}
									style={{
										backgroundColor: c,
									}}
								/>
							</TouchableOpacity>
						))}
					</View>
					<View className="flex-wrap flex-row p-2">
						{Object.entries(Icons).map(([key, icon], idx) => {
							return (
								<TouchableOpacity
									key={key}
									onPress={() => {
										setIconSelectorOpen(false);
										store.ui.fillQuickLinkForm({ icon: key });
									}}
									className="p-2"
								>
									<Image
										source={icon}
										className={clsx(`h-6 w-6`)}
										style={{
											tintColor: color,
										}}
										resizeMode="contain"
									/>
								</TouchableOpacity>
							);
						})}
					</View>
				</View>
			)}
			<View className="items-end px-6 pb-5 pt-2">
				<SolButton
					title={isEditing ? "Update" : "Create"}
					onPress={store.ui.saveQuickLink}
				/>
			</View>
		</View>
	);
});
