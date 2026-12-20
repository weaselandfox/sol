// Fork: React Native's Babel transformer plus istanbul for the app's own modules (src/,
// except the test bridge in src/testing/), for the E2E build's per-test coverage
// (metro.coverage.config.js). babel-plugin-istanbul comes with babel-jest.
const path = require('path')
const upstream = require('@react-native/metro-babel-transformer')
const istanbul = require('babel-plugin-istanbul').default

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
