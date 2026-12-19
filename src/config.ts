import {LogBox, NativeModules} from 'react-native'
import Fuse, {IFuseOptions} from 'fuse.js'
import * as Sentry from '@sentry/react-native'
import {SentryDSN} from './env'

LogBox.ignoreLogs(['Clipboard ', 'Component', 'Require cycle:'])

export const FUSE_OPTIONS: IFuseOptions<any> = {
  threshold: 0.15,
  ignoreLocation: true,
  findAllMatches: true,
  keys: [
    {name: 'name', weight: 0.9},
    {name: 'alias', weight: 0.1},
  ],
}

// Fork: never in the E2E build (docs/fork/specs/00-e2e-test-suite.md).
if (!__DEV__ && !NativeModules.SolNative.getConstants().e2e) {
  Sentry.init({
    dsn: SentryDSN,
    enableAppHangTracking: false,
  })
} else {
  Sentry.setUser({email: 'ospfranco@gmail.com'})
}
