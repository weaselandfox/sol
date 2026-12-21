// Puts another commit's version of some paths in the working tree and takes it back exactly, for
// the red→green proof's base build (prove.ts). `to` is synchronous, so a signal handler that
// calls `back` never runs halfway through it. The tree must be clean before: what comes back is
// HEAD's. As scripts/sabotage.sh does, only the files that differ are touched, a checkout on the
// way back that fails (another git process holding index.lock) is tried again, and a clean tree
// afterwards has the final word.

import { rmdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { waitFor } from "../driver";

function git(root: string, args: string[], stdin?: string): { ok: boolean; out: string; error: string } {
	const run = Bun.spawnSync(["git", ...args], {
		cwd: root,
		stdin: stdin === undefined ? "ignore" : Buffer.from(stdin),
		stdout: "pipe",
		stderr: "pipe",
	});
	return { ok: run.exitCode === 0, out: run.stdout.toString(), error: run.stderr.toString().trim() };
}

/** What `git status` lists, untracked files included; empty for a clean tree. */
export function dirt(root: string): string {
	const status = git(root, ["status", "--porcelain", "--untracked-files=all"]);
	if (!status.ok) throw new Error(`git status: ${status.error}`);
	return status.out.trimEnd();
}

/** How long `back` keeps trying. */
const RESTORE_MS = 3000;

export class Swap {
	/** Files the other commit has and HEAD doesn't: they go again, the rest comes from HEAD. */
	private added: string[] = [];
	private replaced: string[] = [];
	private active = false;

	constructor(private readonly root: string) {}

	/** Checks out `source`'s version of the paths; returns git's error, or null. */
	private checkout(source: string, paths: string[]): string | null {
		if (paths.length === 0) return null;
		const args = ["restore", `--source=${source}`, "--worktree", "--pathspec-from-file=-", "--pathspec-file-nul"];
		// `:(literal)`: a path with a * or [ in it names that file, not a pattern.
		const run = git(this.root, args, paths.map((path) => `:(literal)${path}`).join("\0"));
		return run.ok ? null : run.error || "git restore failed";
	}

	/** The tree now holds `commit`'s version of `paths`; returns how many files that changed. */
	to(commit: string, paths: string[]): number {
		const before = dirt(this.root);
		if (this.active || before) throw new Error(`the working tree is not clean:\n${before}`);
		const diff = git(this.root, ["diff", "--name-status", "-z", "--no-renames", "HEAD", commit, "--", ...paths]);
		if (!diff.ok) throw new Error(`git diff: ${diff.error}`);
		const fields = diff.out.split("\0").filter(Boolean);
		this.added = [];
		this.replaced = [];
		for (let i = 0; i + 1 < fields.length; i += 2) {
			(fields[i] === "A" ? this.added : this.replaced).push(fields[i + 1]);
		}
		this.active = true;
		const error = this.checkout(commit, [...this.replaced, ...this.added]);
		if (error) throw new Error(`could not check out ${commit}'s files: ${error}`);
		return fields.length / 2;
	}

	/** HEAD's files again, however far `to` got. Returns what is still wrong, or null. */
	async back(): Promise<string | null> {
		if (!this.active) return null;
		for (const path of this.added) {
			try {
				unlinkSync(join(this.root, path));
				// The folders only that commit has, while they are empty.
				for (let dir = dirname(path); dir !== "."; dir = dirname(dir)) rmdirSync(join(this.root, dir));
			} catch {
				// not checked out yet, or a folder that holds more: the check below tells
			}
		}
		let error: string | null = null;
		const checkedOut = () => {
			error = this.checkout("HEAD", this.replaced);
			return error === null ? true : undefined;
		};
		await waitFor(checkedOut, "git to restore HEAD's files", RESTORE_MS, 250).catch(() => {});
		const left = dirt(this.root);
		if (error || left) return [error, left].filter(Boolean).join("\n");
		this.active = false;
		return null;
	}
}
