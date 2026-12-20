import { solNative } from "lib/SolNative";
import { observer } from "mobx-react-lite";
import { useEffect, useRef } from "react";
import { Animated } from "react-native";
import { useStore } from "store";

export const LoadingBar = observer(() => {
	const store = useStore();
	const isDarkMode = store.ui.isDarkMode;
	const animatedBorderRef = useRef(new Animated.Value(0));
	const accentColor = solNative.accentColor;

	const isActive = store.ui.isLoading || store.ui.isIndexing;

	useEffect(() => {
		Animated.timing(animatedBorderRef.current, {
			toValue: isActive ? 1 : 0,
			duration: 500,
			// Fork: native driver. On the JS driver every frame went through setNativeProps, whose
			// write races the main thread's layout in React Native 0.81 and crashed the app.
			useNativeDriver: true,
		}).start();
	}, [isActive]);

	return (
		<Animated.View
			className="border-b"
			style={{
				borderColor: animatedBorderRef.current.interpolate({
					inputRange: [0, 1],
					outputRange: [
						isDarkMode ? "rgba(255, 255, 255, .1)" : "rgba(0, 0, 0, .1)",
						accentColor,
					],
				}),
			}}
		/>
	);
});
