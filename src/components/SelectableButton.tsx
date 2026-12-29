import clsx from "clsx";
import { useBoolean } from "hooks";
import { useIconColor, useSelection } from "lib/glass";
import type React from "react";
import type { FC } from "react";
import {
	type ImageSourcePropType,
	Text,
	type TouchableOpacityProps,
	View,
	type ViewStyle,
	Image,
	TouchableWithoutFeedback,
} from "react-native";

interface SelectableButtonProps extends TouchableOpacityProps {
	selected: boolean;
	title?: string;
	style?: ViewStyle;
	className?: string;
	leftItem?: React.ReactNode;
	rounded?: boolean;
	icon?: ImageSourcePropType;
}

export const SelectableButton: FC<SelectableButtonProps> = ({
	selected,
	title,
	style,
	leftItem,
	rounded,
	className,
	icon,
	...props
}) => {
	const [hovered, hoverOn, hoverOff] = useBoolean();
	const selection = useSelection();
	const iconColor = useIconColor();
	return (
		<TouchableWithoutFeedback
			onMouseEnter={hoverOn}
			onMouseLeave={hoverOff}
			{...props}
			// @ts-expect-error
			enableFocusRing={false}
		>
			<View
				className={clsx(
					"px-2.5 h-8 flex-row items-center gap-2.5",
					{ chip: hovered && !selected },
					className,
				)}
				style={[selection(selected), { borderRadius: rounded ? 999 : 10 }, style]}
			>
				{!!icon && (
					<Image
						source={icon}
						className="w-4 h-4"
						tintColor={iconColor}
						resizeMode="contain"
					/>
				)}
				{leftItem}
				{!!title && (
					<Text
						className={clsx("text-sm", {
							text: selected || hovered,
							"darker-text": !selected && !hovered,
						})}
					>
						{title}
					</Text>
				)}
			</View>
		</TouchableWithoutFeedback>
	);
};
