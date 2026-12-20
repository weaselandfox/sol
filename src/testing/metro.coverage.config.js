// Fork: the Metro config of the E2E build (e2e/PROTOCOL.md → Coverage): the app's own
// metro.config.js, with istanbul counters added to the modules under src/
// (coverage-transformer.js), so the test bridge can tell which files a test ran. The E2E
// configuration points the bundle phase at this file (BUNDLE_CONFIG in project.pbxproj);
// every other build bundles with metro.config.js alone.
const config = require('../../metro.config.js')

module.exports = {
  ...config,
  transformer: {
    ...config.transformer,
    babelTransformerPath: require.resolve('./coverage-transformer.js'),
  },
  // No shared transform cache: Metro's cache key ignores babelTransformerPath (NativeWind's
  // transformer has no getCacheKey), so instrumented modules would land in, and be read
  // from, the cache in $TMPDIR that every other Sol build on this Mac uses. The bundle
  // phase resets that cache on every build anyway.
  cacheStores: [],
}
