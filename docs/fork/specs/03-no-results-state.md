# 3. A useful no-results state

**Status:** done (2026-12-21)

## Goal

When a query matches nothing, Sol offers to search the web for it, as a normal row you can see
and press Enter on, instead of a big `[ ]`.

## Before this spec

- `EmptyComponent` in `src/widgets/search.widget.tsx:263-271` renders `[ ]`.
- With no results, Enter (and ⌘Enter) already runs a web search with the engine from settings
  (`keystroke.store.ts`, SEARCH branch; engines in `src/lib/searchEngines.ts`, setting in
  `widgets/settings/general.tsx`). The footer hints at it (`search.widget.tsx:331-362`), but
  nothing in the list says so.

## Decisions

1. Only one fallback action: **web search** (this one was picked; file search, translate and
   "create quick link" were offered and not chosen).
2. Shown **only when the query has no results**. With results, ⌘Enter keeps doing a web search
   as today.

## Wanted behaviour

- The list shows one selected row: **Search <engine name> for "<query>"**, with the engine's
  icon or a search icon, styled like a normal item row (`ItemRow`).
- Enter on it runs the same web search as today's no-results Enter (same engine, same URL
  building, custom `%s` URL included). ⌘Enter does the same.
- Long queries are truncated with an ellipsis in the row.
- The footer hints stay correct: "Search ⏎" for this row; no "Select" hint for a row that
  isn't there.
- Rows that appear for any query (the temporary calculator result, "Open URL") count as results:
  when they're there, this row isn't.

## Acceptance criteria

- Type `qwxzv` (no matches): one row "Search Google for "qwxzv"" (or the configured engine),
  selected; Enter opens the browser search and hides Sol.
- Change the engine in settings: the row's name and icon follow.
- Type something that matches: no fallback row; ⌘Enter still searches the web.
- No `[ ]` anywhere.

## Out of scope

Other fallback actions; an empty state for file search, clipboard, emoji or process lists.
