import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { Icons } from "assets";
import clsx from "clsx";
import Favicon from "components/Favicon";
import { FileIcon } from "components/FileIcon";
import { Key } from "components/Key";
import { LoadingBar } from "components/LoadingBar";
import { MainInput } from "components/MainInput";
import { useSelection } from "lib/glass";
import { itemKind } from "lib/itemKind";
import { renderToKeys } from "lib/shortcuts";
import { observer } from "mobx-react-lite";
import { type FC, useEffect, useRef } from "react";
import {
	Image,
	Platform,
	StyleSheet,
	Text,
	TouchableOpacity,
	View,
} from "react-native";
import { useStore } from "store";
import { type Item, ItemType, Widget } from "lib/item";
import type { TemporaryResult } from "stores/ui.store.helpers";

// The classes have to be written out: h-[48px], and h-[96px] for an answer.
const ROW_HEIGHT = 48;

function TemporaryResultView({ result }: { result: TemporaryResult }) {
	// Fork: testIDs are the e2e element identifiers (e2e/PROTOCOL.md).
	if (result.kind === "comparison") {
		return (
			<View className="flex-1 px-4" testID="search-temporary-result">
				<View className="flex-row items-center justify-between gap-4">
					<View className="flex-1">
						<Text className="text-xs uppercase darker-text">
							{result.left.label}
						</Text>
						<Text className="text text-2xl font-semibold">{result.left.value}</Text>
					</View>
					<Text className="text-lg darker-text">→</Text>
					<View className="flex-1 items-end">
						<Text className="text-xs uppercase darker-text">
							{result.right.label}
						</Text>
						<Text className="text text-2xl font-semibold">{result.right.value}</Text>
					</View>
				</View>
				{!!result.footer && (
					<Text className="mt-2 text-xs darker-text">{result.footer}</Text>
				)}
			</View>
		);
	}

	return (
		<View
			className="flex-1 px-4 flex-row items-center"
			testID="search-temporary-result"
		>
			<Text className="text text-[32px] font-medium flex-1">{result.value}</Text>
			{!!result.secondary && (
				<Text className="darker-text text-xs">
					{result.secondary}
				</Text>
			)}
		</View>
	);
}

const ItemRow = observer(({ item, index }: { item: Item; index: number }) => {
	const store = useStore();
	const isActive = index === store.ui.selectedIndex;
	const selection = useSelection();
	const kind = itemKind(item);
	const displayName =
		item.type === ItemType.APPLICATION && item.localizedName?.trim()
			? item.localizedName
			: item.name;

	// this is used for things like calculator results
	if (item.type === ItemType.TEMPORARY_RESULT) {
		if (store.ui.temporaryResult == null) {
			return null;
		}

		return (
			<View
				className="flex-row items-center h-[96px]"
				style={selection(isActive)}
				testID={`search-row-${index}`}
			>
				<TemporaryResultView result={store.ui.temporaryResult} />
			</View>
		);
	}

	// Fork: a suggestion in emoji mode
	if (item.type === ItemType.EMOJI) {
		return (
			<TouchableOpacity
				testID={`search-row-${index}`}
				onPress={() => {
					store.ui.setSelectedIndex(index);
					store.keystroke.simulateEnter();
				}}
			>
				<View
					className="flex-1 flex-row items-center px-4 h-[48px]"
					style={selection(isActive)}
				>
					<Text className="text-2xl">{item.icon}</Text>
					<Text className="ml-3 text">
						{item.name}
					</Text>
					<Text
						numberOfLines={1}
						className="ml-3 flex-1 darker-text text-sm"
					>
						{item.subName}
					</Text>
				</View>
			</TouchableOpacity>
		);
	}

	return (
		<TouchableOpacity
			testID={`search-row-${index}`}
			onPress={() => {
				store.ui.setSelectedIndex(index);
				store.keystroke.simulateEnter();
			}}
		>
			<View
				className="flex-1 flex-row items-center px-4 h-[48px]"
				style={selection(isActive)}
			>
				<View className="w-[28px] h-[28px] items-center justify-center">
					{!!item.url && item.type !== ItemType.BOOKMARK && (
						<FileIcon url={item.url} className="w-[28px] h-[28px]" />
					)}
					{item.type !== ItemType.CUSTOM && !!item.icon && (
						<Text className="text-xl">{item.icon}</Text>
					)}
					{item.type === ItemType.CUSTOM && !!item.icon && (
						<View className="chip w-[28px] h-[28px] rounded-lg items-center justify-center">
							<Image
								// @ts-expect-error
								source={Icons[item.icon]}
								style={{
									tintColor: item.color,
									height: 16,
									width: 16,
								}}
							/>
						</View>
					)}
					{!!item.iconImage && (
						<Image
							source={item.iconImage}
							className="w-6 h-6"
							resizeMode="contain"
						/>
					)}
					{item.type === ItemType.BOOKMARK && !!item.url && (
						<Favicon icon={item.favicon} fallback={item.faviconFallback} />
					)}
					{(Platform.OS === "macos" || Platform.OS === "ios") &&
						!!item.IconComponent && <item.IconComponent />}
				</View>
				<Text numberOfLines={1} className="ml-3 text max-w-sm">
					{displayName}
				</Text>
				{item.isRunning && (
					<View className="ml-2 h-1 w-1 rounded-full bg-[#0F101380] dark:bg-[#F8F8FA80]" />
				)}

				<View className="flex-1" />

				{!!store.ui.shortcuts[item.id] && (
					<View className="flex-row gap-1 items-center">
						{renderToKeys(store.ui.shortcuts[item.id])}
					</View>
				)}
				{item.type === ItemType.BOOKMARK && !!item.bookmarkFolder && (
					<Text className="ml-3 darker-text text-xs">{`${item.bookmarkFolder.substring(
						0,
						16,
					)}${item.bookmarkFolder.length > 16 ? "..." : ""}`}</Text>
				)}
				{!!item.subName && (
					<Text className="ml-3 darker-text text-xs">{item.subName}</Text>
				)}
				{!!kind && <Text className="ml-3 darker-text text-xs">{kind}</Text>}
			</View>
		</TouchableOpacity>
	);
});

// Fork: without results, a row offers the web search that Enter runs.
const EmptyComponent = observer(() => {
	const store = useStore();
	if (store.ui.isEmojiMode) {
		return (
			<View className="px-4 h-[48px] justify-center" testID="search-row-0">
				<Text className="darker-text">{`No emoji for '${store.ui.query}'`}</Text>
			</View>
		);
	}
	return <ItemRow item={store.ui.webSearchItem} index={0} />;
});

// Fork: what Enter does in emoji mode. Margins, not empty spacers: see the footer.
const EmojiHints = () => (
	<>
		<Text className="text-xs darker-text mr-1">Copy Shortcode</Text>
		<Key symbol={"⌥"} />
		<Key symbol={"⏎"} />
		<Text className="text-xs darker-text ml-5 mr-1">Copy</Text>
		<Key symbol={"⌘"} />
		<Key symbol={"⏎"} />
		<Text className="text text-xs ml-5 mr-1 font-semibold">Paste</Text>
		<Key symbol={"⏎"} primary />
	</>
);

export const SearchWidget: FC = observer(() => {
	const store = useStore();
	const focused = store.ui.focusedWidget === Widget.SEARCH;
	const selectedIndex = store.ui.selectedIndex;
	const listRef = useRef<LegendListRef | null>(null);
	const items = store.ui.searchItems;
	const isEmojiMode = store.ui.isEmojiMode; // Fork

	useEffect(() => {
		if (focused && items.length && selectedIndex < items.length) {
			listRef.current?.scrollToIndex({
				index: selectedIndex,
				viewOffset: 2 * ROW_HEIGHT,
			});
		}
	}, [focused, selectedIndex, items]);

	return (
		<View
			className={clsx({
				"flex-1": !!store.ui.query,
			})}
		>
			<View className="flex-row items-center gap-2 px-3">
				<MainInput className="flex-1" hideIcon testID="search-input" />
			</View>

			{!!store.ui.query && (
				<>
					<LoadingBar />
					<LegendList
						style={STYLES.list}
						contentContainerStyle={STYLES.contentContainer}
						ref={listRef}
						data={items}
						// Fork: an item keeps its identity between searches, and the list only draws a
						// row again for a new item or new extraData: without this a moved row keeps
						// its old index (two rows selected, a click runs another item).
						extraData={items}
						keyExtractor={(item) => item.id}
						renderItem={ItemRow}
						showsVerticalScrollIndicator={false}
						ListEmptyComponent={EmptyComponent}
						recycleItems
						maintainVisibleContentPosition={false}
					/>

					<View
						className="h-[50px] px-6 flex-row items-center justify-end gap-1"
						testID="search-footer"
					>
						{store.ui.currentItem?.type === ItemType.CUSTOM && (
							<>
								<Text className="text-xs darker-text mr-1">Edit</Text>
								<Key symbol={"⌘"} />
								<Key symbol={"E"} />
								<View className="mx-2" />
								<Text className="text-xs darker-text mr-1">Delete</Text>
								<Key symbol={"⇧"} />
								<Key symbol={"⌫"} />
								<View className="mx-2" />
							</>
						)}
						{isEmojiMode && <EmojiHints />}
						{!isEmojiMode && (
							<>
								<Text className="text-xs darker-text mr-1">Translate</Text>
								<Key symbol={"⇧"} />
								<Key symbol={"⏎"} />
							</>
						)}
						{/* Fork: without results Enter runs the web-search row. (Margins from here on, not
						    empty spacers: a recycled one can show a speck of its old background.) */}
						{!items.length && !isEmojiMode && (
							<>
								<Text className="text text-xs ml-5 mr-1 font-semibold">Search</Text>
								<Key symbol={"⏎"} primary />
							</>
						)}
						{!!items.length && !isEmojiMode && (
							<>
								<Text className="text-xs darker-text ml-5 mr-1">
									Search the web
								</Text>
								<Key symbol={"⌘"} />
								<Key symbol={"⏎"} />
								<Text className="text text-xs ml-5 mr-1 font-semibold">
									{store.ui.temporaryResult != null &&
									store.ui.currentItem?.type === ItemType.TEMPORARY_RESULT
										? "Copy"
										: "Open"}
								</Text>
								<Key symbol={"⏎"} primary />
							</>
						)}
					</View>
				</>
			)}
		</View>
	);
});

const STYLES = StyleSheet.create({
	list: {
		flex: 1,
	},
	contentContainer: {
		flexGrow: 1,
		paddingHorizontal: 8,
		// The list is 2 px higher than 7 rows: at its end too, only whole rows show.
		paddingBottom: 2,
	},
});
