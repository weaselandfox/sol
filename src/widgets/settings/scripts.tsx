import { Icons } from "assets";
import { useIconColor } from "lib/glass";
import { solNative } from "lib/SolNative";
import { observer } from "mobx-react-lite";
import type { FC } from "react";
import { Image, ScrollView, Text, View } from "react-native";
import { useStore } from "store";

export const Scripts: FC = observer(() => {
	const store = useStore();
	const iconColor = useIconColor();

	return (
		<ScrollView
			showsVerticalScrollIndicator={false}
			automaticallyAdjustContentInsets
			className="flex-1"
			contentContainerClassName="p-5 gap-2"
		>
			<View className="flex-row items-center p-3 card mb-2">
				<Image
					source={Icons.Terminal}
					className="h-6 w-6 mx-3"
					tintColor={iconColor}
					resizeMode="contain"
				/>
				<View className="flex-1">
					<Text className="text-xxs darker-text">
						Scripts are located at{" "}
						<Text className="font-bold">
							{/* Fork: derived from the config root, not /Users/<name> */}
							{`${solNative.configRoot}/scripts`}
						</Text>
						.
					</Text>
					<Text className="text-xxs darker-text mt-2">
						Place your scripts in this folder to have them automatically picked
						up by Sol.
					</Text>
					<Text className="text-xxs darker-text mt-2">
						Each script must contain two comments:
					</Text>
					<Text className="text-xxs darker-text mt-2">
						# name: Script Name
					</Text>
					<Text className="text-xxs darker-text mt-2">
						# icon: Emoji Icon
					</Text>
				</View>
			</View>
			<View className="p-3 card gap-3">
				<Text className="text text-sm font-semibold mb-2">Detected Scripts:</Text>
				{store.scripts.scripts.length === 0 ? (
					<Text className="italic darker-text">No scripts found.</Text>
				) : (
					store.scripts.scripts.map((script) => (
						<View key={script.id} className="mb-2 flex-row items-center">
							<Text className="mr-2">{script.icon}</Text>
							<Text className="text text-xs mr-2">{script.name}</Text>
							<View className="flex-1" />
							<Text className="text-xs darker-text">
								{script.id.replace("script-", "")}
							</Text>
						</View>
					))
				)}
			</View>
		</ScrollView>
	);
});
