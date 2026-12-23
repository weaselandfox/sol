/// <reference types="nativewind/types" />

declare module "*.png" {
	const value: import("react-native").ImageSourcePropType;
	export default value;
}

declare module "*.jpeg" {
	const value: import("react-native").ImageSourcePropType;
	export default value;
}

declare module "*.css" {
	const value: Record<string, string>;
	export default value;
}

type LocationAuthorizationStatus =
	| "notDetermined"
	| "restricted"
	| "denied"
	| "authorized";

declare const global: {
	__SolProxy: {
		setHeight: (height: number) => void;
		resetWindowSize: () => void;
		hideWindow: (emptyField: boolean, keepTyped: boolean) => void;
		typedSinceHide: () => boolean; // Fork
		searchFilesIndexed: (
			query: string,
		) => Promise<{ name: string; path: string; isFolder: boolean }[]>;
		hasIndexedContent: () => boolean;
		indexPaths: (paths: string[]) => Promise<void>;
		startWatchingPaths: (paths: string[]) => void;
		removeIndexedPath: (path: string) => Promise<void>;
		clearIndex: () => void;
		getLocationAuthorizationStatus: () => LocationAuthorizationStatus;
		requestLocationAccess: () => Promise<void>;
		ls: (path: string) => string[];
		exists: (path: string) => boolean;
		readFile: (path: string) => string | null;
		writeFile: (path: string, contents: string) => boolean;
		userName: () => string;
		ps: () => string;
		killProcess: (pid: string) => void;
		getWifiPassword: () => { password: string; ssid: string } | null;
		getWifiInfo: () => { ip: string | undefined };
		showWindow: () => void;
		log: (message: string) => void;
		getApplications: () => Promise<
			Array<{
				name: string;
				localizedName: string;
				url: string;
				isRunning: boolean;
			}>
		>;
		mkdir: (path: string) => boolean;
		cp: (sourcePath: string, destPath: string) => boolean;
		del: (path: string) => boolean;
		createFolderWatcher: (
			path: string,
			callback: (
				path: string,
				changeType: "modified" | "created" | "deleted",
			) => void,
			// biome-ignore lint/complexity/noBannedTypes: reason
		) => Object;
	};
};

interface Notification {
	title: string | undefined;
	text: string | undefined;
	app: string | undefined;
	url: string | undefined;
	date: number;
	iden: string | undefined;
	subt: string | undefined;
}

interface IPeriod {
	id: number;
	start: number;
	end?: number;
}

interface FileDescription {
	id: string;
	filename: string;
	path: string;
	kind: string;
	location: string;
}

interface ITrackingProject {
	id: string;
	name: string;
	periods: IPeriod[];
}

type Item = {
	id: string;
	icon?: string;
	iconImage?: any;
	faviconFallback?: any;
	IconComponent?: FC<any>;
	color?: string;
	url?: string;
	preventClose?: boolean;
	type: ItemType;
	name: string;
	localizedName?: string;
	alias?: string;
	subName?: string;
	callback?: () => void;
	metaCallback?: () => void;
	isApplescript?: boolean;
	text?: string;
	isFavorite?: boolean; // injected in UI array
	isRunning?: boolean; // only apps have this
	bookmarkFolder?: null | string; // only bookmarks have this
};

type OnboardingStep =
	| "v1_start"
	| "v1_shortcut"
	| "v1_quick_actions"
	| "v1_skipped"
	| "v1_completed";
