/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BaseplateViewport } from './components/BaseplateViewport';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPresenceProvider } from './context/AuthPresenceProvider';

export default function App() {
  return (
    <ErrorBoundary>
      <AuthPresenceProvider>
        <BaseplateViewport />
      </AuthPresenceProvider>
    </ErrorBoundary>
  );
}
