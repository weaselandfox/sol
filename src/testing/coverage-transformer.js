// Fork: React Native's Babel transformer plus istanbul for the app's own modules (src/,
// except the test bridge in src/testing/), for the E2E build's per-test coverage
// (metro.coverage.config.js). babel-plugin-istanbul comes with babel-jest, not declared in
// package.json (docs/fork/e2e-step4.md → Still open).
const path = require('path')
const upstream = require('@react-native/metro-babel-transformer')

let istanbul
try {
  istanbul = require('babel-plugin-istanbul').default
} catch (error) {
  throw new Error(
    'E2E coverage: babel-plugin-istanbul not found. The E2E build uses it as a dependency of ' +
      'babel-jest, which no longer brings it; add it to devDependencies (bun add -d ' +
      `babel-plugin-istanbul). ${error.message}`,
  )
}

const SRC = path.resolve(__dirname, '..') + path.sep
const TESTING = __dirname + path.sep

function instrumented(file) {
  return file.startsWith(SRC) && !file.startsWith(TESTING) && !/\.test\.[jt]sx?$/.test(file)
}

module.exports = {
  ...upstream,
  transform(args) {
    const file = path.resolve(args.options.projectRoot, args.filename)
    if (!instrumented(file)) return upstream.transform(args)
    const plugin = [istanbul, {cwd: args.options.projectRoot, include: ['src/**'], exclude: ['src/testing/**']}]
    return upstream.transform({...args, plugins: [...(args.plugins ?? []), plugin]})
  },
  getCacheKey() {
    return `${upstream.getCacheKey()}:istanbul`
  },
}
