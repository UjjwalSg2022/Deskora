import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { apiServer } from './api-server';
import { forgetSockets, openFakeSocket } from './fake-socket';

// Tests play the server of the live connection themselves.
vi.mock('socket.io-client', () => ({ io: openFakeSocket }));

// The first test of a file also loads the code of its page, which is slow on a busy machine.
configure({ asyncUtilTimeout: 5_000 });

// Dialogs open and close at once, so no test waits for an animation.
MotionGlobalConfig.skipAnimations = true;

// Radix menus use these. jsdom has no layout, so it does not have them.
Object.assign(Element.prototype, {
  hasPointerCapture: () => false,
  releasePointerCapture: () => undefined,
  scrollIntoView: () => undefined,
  scrollTo: () => undefined,
});
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// A request without a handler is a mistake in the test, so it fails loudly.
beforeAll(() => apiServer.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  cleanup();
  apiServer.resetHandlers();
  forgetSockets();
});
afterAll(() => apiServer.close());
