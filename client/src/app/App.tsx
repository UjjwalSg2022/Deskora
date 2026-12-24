import { LazyMotion, MotionConfig } from 'motion/react';
import type { ComponentProps } from 'react';
import { Provider } from 'react-redux';
import { RouterProvider } from 'react-router/dom';
import type { AppStore } from './store';

interface AppProps {
  store: AppStore;
  router: ComponentProps<typeof RouterProvider>['router'];
}

/** Loaded after the first page is on the screen. */
const animations = () => import('./animations').then((module) => module.domAnimation);

/** Everything around the pages. Tests use it too, with a router in memory. */
export function App({ store, router }: AppProps) {
  return (
    <Provider store={store}>
      <LazyMotion features={animations} strict>
        <MotionConfig reducedMotion="user">
          <RouterProvider router={router} />
        </MotionConfig>
      </LazyMotion>
    </Provider>
  );
}
