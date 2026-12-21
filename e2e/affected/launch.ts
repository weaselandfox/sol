// Launches an E2E app and quits it: exit 0, or 1 with the reason (prove.ts, checkLaunch).
// Usage: bun e2e/affected/launch.ts <app binary>

import { Sol } from "../driver";

try {
	const sol = await Sol.launch({ app: process.argv[2] });
	await sol.quit();
} catch (error) {
	console.error((error as Error).message);
	process.exit(1);
}
