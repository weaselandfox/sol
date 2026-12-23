# Fork specs

One file per change wanted in the fork. Each spec is the to-do: it holds the decisions,
the wanted behaviour and the acceptance criteria. A session picks one spec, builds it on its own
branch, and sets the spec's **Status** to `done (PR #n)` in the same PR.

How to work on a spec in parallel with other sessions: [`CLAUDE.md`](../../../CLAUDE.md) →
*Parallel sessions*.

| # | Spec | Status | Main files | Overlaps with |
|---|------|--------|------------|---------------|
| 0 | [End-to-end test suite](00-e2e-test-suite.md) | done | new `e2e/`, `src/testing/`, `macos/sol-macOS/Testing/`, small hooks in many files | all |
| 1 | [Calculator separators](01-calculator-separators.md) | done (PR #6) | `ui.store.helpers.ts` (calculator functions) | 2 (same file, other functions) |
| 2 | [Copy only the result](02-copy-only-the-result.md) | done | `ui.store.helpers.ts` (clipboard formatting), `keystroke.store.ts` | 1, 3 |
| 3 | [No-results state](03-no-results-state.md) | done (2026-12-21) | `search.widget.tsx`, `ui.store.tsx` (items), `keystroke.store.ts` | 2, 4, 5 |
| 4 | [Frecency and fuzzy ranking](04-frecency-fuzzy-ranking.md) | done (2026-12-22) | new `lib/searchRanking.ts`, `ui.store.tsx` (items, usage) | 3, 5 |
| 5 | [Slack-style emoji in the search bar](05-emoji-shortcodes.md) | done (2026-12-22) | new `lib/emojiSearch.ts` and `lib/slackShortcodes.ts`, `emoji.store.tsx`, `ui.store.tsx` (setQuery, items), `search.widget.tsx`, `keystroke.store.ts` | 3, 4 |
| 6 | [A leaner Sol](06-lean.md) | done (2026-12-23) | `items.tsx`, `ui.store.tsx`, `keystroke.store.ts`, `SolNative` (`.ts`, `.swift`, `.mm`), `JSIBindings.mm`, `HotKeyManager.swift`, `AppDelegate.swift`, `ClipboardHelper.swift`, `ui.store.helpers.ts`, `settings/general.tsx`, new `lib/removedCommands.ts` | all (deletions) |

**Spec 0 is done** (2026-12-21), so specs 1–5 can start: each has failing acceptance tests
waiting in `e2e/acceptance/` to make green. Specs 1–5 can be
built at the same time; the overlaps are different functions in the same files,
so expect small merge conflicts. Merge in number order where you can, and rebase on `main`
before opening a PR.

Specs 1–5 are built in the current React Native app (2026-12-19); a native Swift rewrite
may come later, and spec 0's tests are designed to verify it unchanged.

Decisions were made on 2026-12-19 unless a spec says otherwise.

## Tests in a spec's PR

The rules for all tests are in [`CLAUDE.md`](../../../CLAUDE.md) → *Tests*. For a spec:

1. **Turn its acceptance tests on:** drop its line from `bunfig.toml`. They are red until the spec
   works. Run them alone with `bun test e2e/acceptance/spec-0N.test.ts --path-ignore-patterns=`.
   Changing one needs `[acceptance-change]` in the commit message and the reason in the PR.
2. **Update what the spec changes on purpose:** characterization tests named "Today: … (spec N)"
   pin the old behaviour ([`e2e-step3.md`](../e2e-step3.md)).
3. **Add a sabotage patch** for the new behaviour in `e2e/sabotage/`, and check that it turns the
   suite red: `./scripts/sabotage.sh --no-baseline <name>` ([`e2e-step6.md`](../e2e-step6.md)).
4. **Prove it:** commit, then `./scripts/check.sh --prove`. Every new or changed test must fail on
   the base and pass on the branch ([`e2e-step7.md`](../e2e-step7.md)).
