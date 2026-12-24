import {LogBox, NativeModules} from 'react-native'
import * as Sentry from '@sentry/react-native'
import {SentryDSN} from './env'

LogBox.ignoreLogs(['Clipboard ', 'Component', 'Require cycle:'])

// Fork: never in the E2E build (docs/fork/specs/00-e2e-test-suite.md).
if (!__DEV__ && !NativeModules.SolNative.getConstants().e2e) {
  Sentry.init({
    dsn: SentryDSN,
    enableAppHangTracking: false,
  })
} else {
  Sentry.setUser({email: 'ospfranco@gmail.com'})
}
