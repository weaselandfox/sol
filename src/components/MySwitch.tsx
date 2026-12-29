import clsx from "clsx";
import React, { type FC } from "react";
import { TouchableOpacity, View } from "react-native";

interface Props {
	value: boolean;
	onValueChange: (v: boolean) => void;
	disabled?: boolean;
	testID?: string;
}

export const MySwitch: FC<Props> = ({
	value,
	onValueChange,
	disabled,
	testID,
}) => {
	return (
		<TouchableOpacity
			disabled={disabled}
			testID={testID}
			// @ts-expect-error
			enableFocusRing={false}
			onPress={() => {
				onValueChange(!value);
			}}
			className={clsx("w-[34px] h-5 rounded-full", {
				primary: !!value,
				"bg-[#00000029] dark:bg-[#FFFFFF30]": !value,
			})}
		>
			<View
				className={clsx(
					"w-4 h-4 top-0.5 rounded-full bg-white absolute",
					{
						"right-0.5 dark:bg-[#141519]": !!value,
						"left-0.5": !value,
					},
				)}
			/>
		</TouchableOpacity>
	);
};
