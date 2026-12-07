import { StrictMode, Suspense, lazy, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './styles/base.css';
import './styles/shell.css';
import App from './App';
import { AppStateProvider } from './hooks/useAppState';
import { ErrorBoundary } from './components/ErrorBoundary';
import Home from './pages/Home';

const FundDetail = lazy(() => import('./pages/FundDetail'));
const NotFound = lazy(() => import('./pages/NotFound'));
const Compare = lazy(() => import('./pages/Compare'));
const Leaders = lazy(() => import('./pages/Leaders'));
const Calculators = lazy(() => import('./pages/Calculators'));
const Overlap = lazy(() => import('./pages/Overlap'));
const Tax = lazy(() => import('./pages/Tax'));
const Guide = lazy(() => import('./pages/Guide'));
const MyPortfolio = lazy(() => import('./pages/MyPortfolio'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // NAVs update once a day; half an hour keeps a long-open tab honest
      // without hammering the APIs, and returning to the tab re-checks.
      staleTime: 30 * 60 * 1000,
      refetchOnWindowFocus: true,
      retry: 2,
    },
  },
});

function page(el: ReactNode) {
  return (
    <Suspense
      fallback={
        <div className="page">
          <div className="skeleton" style={{ height: 34, width: 380, marginBottom: 14 }} />
          <div className="skeleton" style={{ height: 320 }} />
        </div>
      }
    >
      {el}
    </Suspense>
  );
}

const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <Home /> },
      { path: 'fund/:schemeCode', element: page(<FundDetail />) },
      { path: 'compare', element: page(<Compare />) },
      { path: 'leaders', element: page(<Leaders />) },
      { path: 'calculators', element: page(<Calculators />) },
      { path: 'overlap', element: page(<Overlap />) },
      { path: 'tax', element: page(<Tax />) },
      { path: 'guide', element: page(<Guide />) },
      { path: 'portfolio', element: page(<MyPortfolio />) },
      { path: '*', element: page(<NotFound />) },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AppStateProvider>
          <RouterProvider router={router} />
        </AppStateProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
