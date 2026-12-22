# 5. Slack-style emoji in the search bar

**Status:** done (2026-12-22)

## Goal

Type `:thu` in Sol's search bar and get emoji suggestions the way Slack does (`👍 :thumbsup:`),
then press Enter to paste the emoji into the app the user was in. This is how it will mostly be used for
emoji. Search also finds emoji by keywords and synonyms, in this mode and in the emoji picker.

## Before this spec

- The emoji picker is its own screen (`src/widgets/emojis.widget.tsx`,
  `src/stores/emoji.store.tsx`): a 7-column grid, a frequently-used row, MiniSearch over
  description, category, aliases and tags (`emoji.store.tsx:40`). Enter calls
  `emoji.insert` (`emoji.store.tsx:164`), which pastes into the frontmost app and records use in
  `frequentlyUsedEmojis`.
- Emoji data `src/lib/emojis.ts` has GitHub/gemoji `aliases` (mostly the same names Slack uses,
  e.g. `thumbsup`, `+1`, `joy`) and `tags`.
- The main search bar has no emoji mode.

## Decisions

1. **Where:** in Sol's own search bar (not system-wide in other apps).
2. **Better search:** find emoji by shortcode, name, keywords and synonyms (`ok` → 👌 👍).
3. **Actions:** Enter pastes into the app you were in; ⌘Enter copies the emoji; ⌥Enter copies the
   shortcode (`:thumbsup:`).
4. The picker's grid layout stays as it is (bigger grid and sections weren't chosen).

## Wanted behaviour

- **Emoji mode** starts when the query is `:` followed by at least 2 characters from
  `[a-z0-9_+-]` (`:+1` counts), like Slack. While in emoji mode the main list shows only emoji
  suggestions (no apps or commands); deleting back below 2 characters leaves it.
- Each row: the emoji (large), its shortcode as `:name:`, and its description in lighter text.
- **Matching**, best first: shortcode exact (also when typed with a closing colon,
  `:thumbsup:`), shortcode prefix, start of a word in the shortcode (`:up` → `thumbsup`), then
  keywords/tags/description. **Order** within that: the user's most-used emoji first (reuse
  `frequentlyUsedEmojis`), then match quality.
- **Shortcodes are Slack's names.** Start from the existing `aliases`; add Slack names where
  they differ (Slack uses the iamcal `emoji-data` set, MIT: keep its licence notice with any data
  copied in). Show the Slack name as the row's main shortcode.
- Enter pastes the selected emoji into the frontmost app and hides Sol, exactly like the picker
  (reuse the same native insert path), and records the use. Skin tone follows the user's setting
  for emoji that support it.
- ⌘Enter copies the emoji to the clipboard (toast "Copied"), ⌥Enter copies `:shortcode:`.
  The footer shows these three hints in emoji mode.
- No match: a non-selectable row "No emoji for ':xyz'" (the web-search fallback from spec 3 does
  not appear in emoji mode).
- The emoji picker screen gets the same better search (keywords, synonyms, shortcodes) and the
  same ⌘Enter / ⌥Enter actions.

## Acceptance criteria

- `:thu` → 👍 first (or the user's more-used match), with `:thumbsup:`; Enter pastes 👍 into
  TextEdit.
- `:+1` → 👍. `:joy` → 😂. `:tada:` (closing colon) → 🎉 selected first.
- `:ok` lists 👌 and 👍 (synonym/keyword match).
- ⌘Enter on 🎉 puts `🎉` on the clipboard; ⌥Enter puts `:tada:`.
- Typing `:` or `:t` shows the normal list (not emoji mode).
- With skin tone set to medium, `:wave` pastes 👋🏽.
- Unit tests for the shortcode matcher and ordering, run with `bun test`.

## Settled while building (2026-12-22)

- **Data:** `src/lib/slackShortcodes.ts` holds only the emoji whose Slack names differ from our
  `aliases`; `scripts/slack-shortcodes.js` generates it. A row shows the Slack name that matched, or
  Slack's main one when something else did (`:hugs` → 🤗 `:hugging_face:`).
- **Symbols** (`lib/symbols.ts`, and ⌘ or ⎋ in `lib/emojis.ts`) have no Slack name: not in emoji
  mode, still in the picker. There ⌥Enter says so and keeps Sol open.
- **`:ok`** lists 🆗 first: `ok` is its exact shortcode. 👌 and 👍 follow.
- **A word in a shortcode** also starts inside a compound, when the rest is a word of the
  description: `:up` finds `thumbsup` ("thumbs up").
- ⇧Enter does what Enter does. Only pasting counts as a use, not copying.
- "Most used" knows the seven emoji the picker's frequently-used row keeps, not every emoji ever
  used.
- The picker lists these matches first, then what only its MiniSearch finds (categories, typos).

## Out of scope

System-wide `:shortcode:` autocomplete in other apps (offered, not chosen for now).
