// Fork: entry of the e2e test bridge (docs/fork/specs/00-e2e-test-suite.md, e2e/PROTOCOL.md).
// index.js imports this first, in every build. It does nothing unless the native side is the
// E2E build, so the bridge never runs in a shipped app. It runs before the app's modules so
// the pins in bridge.ts (OS version, clock) are in place when they read them.
import { NativeModules } from "react-native";

if (NativeModules.SolNative?.getConstants?.().e2e === true) {
	require("./bridge").install();
}
