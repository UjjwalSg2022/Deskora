import type { RouteObject } from 'react-router';
import { ErrorPage } from '../components/shared/ErrorPage';
import { NotFoundPage } from '../components/shared/NotFoundPage';
import { HomePage } from '../features/system/HomePage';

export const routes: RouteObject[] = [
  {
    ErrorBoundary: ErrorPage,
    children: [
      { path: '/', Component: HomePage },
      { path: '*', Component: NotFoundPage },
    ],
  },
];
