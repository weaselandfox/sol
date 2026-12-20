// The e2e driver: launches the E2E build of Sol and talks to its test bridge over the
// protocol in e2e/PROTOCOL.md. Tests import only this module, never src/, so the same
// tests can verify any implementation of the protocol (a native rewrite included).

import { type Subprocess, spawn } from "bun";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dir, "../..");
const DEFAULT_APP = join(REPO, "build/Build/Products/E2E/sol-e2e.app/Contents/MacOS/sol-e2e");
const PROTOCOL = 1;

export type TreeNode = { id?: string; text?: string; class: string; hidden: boolean };
export type Effect = { kind: string; seq: number; [key: string]: unknown };
export type WindowState = {
	visible: boolean;
	key: boolean;
	alpha: number;
	appActive: boolean;
	inputFocused: boolean;
	firstResponder: string | null;
};

export type LaunchOptions = {
	/** config.json written into the fresh config root before launch. */
	config?: Record<string, unknown>;
	/** Path to the sol-e2e binary; defaults to the E2E build in build/, or $SOL_E2E_APP. */
	app?: string;
	/** Milliseconds to wait for the bridge to come up. */
	startTimeout?: number;
};

/** A config that skips onboarding and turns off everything that reaches outside the app. */
export const QUIET_CONFIG = {
	globalShortcut: "option",
	launchAtLogin: false,
	calendarEnabled: false,
	showUpcomingEvent: false,
	mediaKeyForwardingEnabled: false,
	hyperKeyEnabled: false,
	searchFolders: [],
};

class BridgeError extends Error {}

/**
 * Samples the frontmost app's process id until `stop()`, which returns every pid seen. Lets a
 * test prove no instance ever took the user's focus, whatever the user does meanwhile.
 */
export function watchFrontmost(interval = 50) {
	const seen = new Set<number>();
	let running = true;
	const sample = async () => {
		const asn = (await new Response(Bun.spawn(["lsappinfo", "front"]).stdout).text()).trim();
		const info = await new Response(Bun.spawn(["lsappinfo", "info", "-only", "pid", asn]).stdout).text();
		const pid = Number(info.match(/\bpid\s*=\s*(\d+)/)?.[1]);
		if (pid) seen.add(pid);
	};
	const loop = (async () => {
		while (running) {
			await sample();
			await Bun.sleep(interval);
		}
	})();
	return {
		async stop(): Promise<Set<number>> {
			running = false;
			await loop;
			if (seen.size === 0) throw new Error("could not read the frontmost app");
			return seen;
		},
	};
}

/** Polls `probe` until it returns a value that isn't undefined, or throws after `timeout` ms. */
export async function waitFor<T>(
	probe: () => Promise<T | undefined> | T | undefined,
	what: string,
	timeout = 2000,
	interval = 10,
): Promise<T> {
	const deadline = Date.now() + timeout;
	for (;;) {
		const value = await probe();
		if (value !== undefined) return value;
		if (Date.now() > deadline) throw new Error(`timed out after ${timeout} ms waiting for ${what}`);
		await Bun.sleep(interval);
	}
}

function guardConfigRoot(root: string) {
	const real = join(homedir(), ".config", "sol");
	const resolved = realpathSync(root);
	const realResolved = existsSync(real) ? realpathSync(real) : real;
	if (resolved === realResolved || resolved.startsWith(`${realResolved}/`)) {
		throw new Error(`refusing to run against the real config root ${realResolved}`);
	}
}

export class Sol {
	private nextId = 1;
	private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

	/** Process id of the app, from `hello`. */
	pid = 0;

	private constructor(
		readonly configRoot: string,
		private readonly process: Subprocess,
		private readonly socket: WebSocket,
	) {
		socket.addEventListener("message", (event) => {
			const reply = JSON.parse(String(event.data));
			const waiter = this.pending.get(reply.id);
			if (!waiter) return;
			this.pending.delete(reply.id);
			if (reply.ok) waiter.resolve(reply.result);
			else waiter.reject(new BridgeError(`${reply.error}`));
		});
		socket.addEventListener("close", () => {
			for (const waiter of this.pending.values()) waiter.reject(new BridgeError("bridge closed"));
			this.pending.clear();
		});
	}

	static async launch(options: LaunchOptions = {}): Promise<Sol> {
		const app = options.app ?? process.env.SOL_E2E_APP ?? DEFAULT_APP;
		if (!existsSync(app)) throw new Error(`no E2E build at ${app}: run scripts/e2e-build.sh`);
		const root = mkdtempSync(join(tmpdir(), "sol-e2e-"));
		guardConfigRoot(root);
		writeFileSync(join(root, "config.json"), JSON.stringify(options.config ?? QUIET_CONFIG, null, 2));
		const token = crypto.randomUUID();
		const child = spawn({
			cmd: [
				app,
				"-SolConfigRoot", root,
				"-SolBridgePort", "0",
				"-AppleLanguages", "(en)",
				"-AppleLocale", "en_US",
			],
			// The token goes in the environment: other users can read argv, not the environment.
			env: { ...process.env, TZ: "Europe/Amsterdam", SOL_E2E_TOKEN: token },
			stdout: Bun.file(join(root, "app.log")),
			stderr: Bun.file(join(root, "app.err.log")),
		});
		try {
			const info = await waitFor(
				() => {
					if (child.exitCode !== null) throw new Error(`sol-e2e exited with ${child.exitCode}; see ${root}`);
					const file = join(root, "e2e-bridge.json");
					return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
				},
				"the bridge to listen",
				options.startTimeout ?? 20_000,
				20,
			);
			const socket = new WebSocket(`ws://127.0.0.1:${info.port}`);
			await new Promise<void>((ok, fail) => {
				socket.addEventListener("open", () => ok(), { once: true });
				socket.addEventListener("error", () => fail(new Error("could not connect to the bridge")), { once: true });
			});
			const sol = new Sol(root, child, socket);
			const hello = (await sol.send("hello", { token, protocol: PROTOCOL })) as { protocol: number; pid: number };
			if (hello.protocol !== PROTOCOL) throw new Error(`bridge speaks protocol ${hello.protocol}, driver ${PROTOCOL}`);
			sol.pid = hello.pid;
			// Ready once the UI has rendered and focused its search field.
			await waitFor(async () => ((await sol.window()).inputFocused ? true : undefined), "the search field to focus", 10_000);
			return sol;
		} catch (error) {
			child.kill();
			throw error;
		}
	}

	/** Sends one protocol command; rejects at once if the app is gone, or after `timeout` ms. */
	send(cmd: string, args: Record<string, unknown> = {}, timeout = 5000): Promise<unknown> {
		if (this.socket.readyState !== WebSocket.OPEN) {
			return Promise.reject(
				new BridgeError(`bridge not open for ${cmd} (app exit code ${this.process.exitCode}; logs in ${this.configRoot})`),
			);
		}
		const id = this.nextId++;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new BridgeError(`no reply to ${cmd} within ${timeout} ms`));
			}, timeout);
			this.pending.set(id, {
				resolve: (value) => {
					clearTimeout(timer);
					resolve(value);
				},
				reject: (error) => {
					clearTimeout(timer);
					reject(error);
				},
			});
			this.socket.send(JSON.stringify({ id, cmd, ...args }));
		});
	}

	show() {
		return this.send("show");
	}

	hide() {
		return this.send("hide");
	}

	/** Types text key by key through the app's key handling; `via: "insert"` uses insertText. */
	type(text: string, via: "keys" | "insert" = "keys") {
		return this.send("type", { text, via });
	}

	press(code: number, mods: string[] = []) {
		return this.send("key", { code, mods });
	}

	async tree(): Promise<TreeNode[]> {
		return (await this.send("tree")) as TreeNode[];
	}

	/** The string on the app's clipboard (its own pasteboard, never the user's). */
	async clipboard(): Promise<string | null> {
		return ((await this.send("clipboard")) as { string: string | null }).string;
	}

	async effects(since = 0): Promise<Effect[]> {
		return (await this.send("effects", { since })) as Effect[];
	}

	async window(): Promise<WindowState> {
		return (await this.send("window")) as WindowState;
	}

	/** Waits until some visible node's text satisfies `match`, and returns that node. */
	waitForText(match: string | RegExp | ((text: string) => boolean), timeout = 2000): Promise<TreeNode> {
		const test =
			typeof match === "function"
				? match
				: typeof match === "string"
					? (t: string) => t === match
					: (t: string) => match.test(t);
		return waitFor(
			async () => (await this.tree()).find((n) => !n.hidden && n.text !== undefined && test(n.text)),
			`text ${String(match)}`,
			timeout,
		);
	}

	/** Quits the app and removes its config root. */
	async quit() {
		try {
			await this.send("quit");
		} catch {
			// the bridge closes as the app exits
		}
		const exited = await Promise.race([this.process.exited, Bun.sleep(3000).then(() => null)]);
		if (exited === null) this.process.kill();
		rmSync(this.configRoot, { recursive: true, force: true });
	}
}
