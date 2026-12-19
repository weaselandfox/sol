// Copy to src/env.ts (gitignored; scripts/setup.sh does this for you).
// Never commit src/env.ts: this repo must stay safe to make public.
// An empty DSN leaves Sentry off, so crash reports go nowhere.
export const SentryDSN = ''
