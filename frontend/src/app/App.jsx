import { Suspense, lazy } from 'react';
import { Route, Switch, useLocation } from 'wouter';
import { useAuth } from '../hooks/useAuth.js';
import { ToastContainer } from '../ui/Toast.jsx';
import { EmptyState, ButtonLink, Skeleton } from '../ui/kit.jsx';
import { AppShell } from './AppShell.jsx';
import { AuthDialog } from './AuthDialog.jsx';
import { useSystemStatus } from './useSystemStatus.js';
import { useQuery } from './useNav.js';
import { PAGE_LOADERS } from './nav.js';

// Every page is its own chunk, so the first load only ships the shell and the page you opened.
const page = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })));
const ArenaPage = page(PAGE_LOADERS['/'], 'ArenaPage');
const LeaderboardPage = page(PAGE_LOADERS['/leaderboard'], 'LeaderboardPage');
const BattlesPage = page(PAGE_LOADERS['/battles'], 'BattlesPage');
const FindingsPage = page(PAGE_LOADERS['/findings'], 'FindingsPage');
const PlaygroundPage = page(PAGE_LOADERS['/tools/playground'], 'PlaygroundPage');
const BenchmarksPage = page(PAGE_LOADERS['/tools/benchmarks'], 'BenchmarksPage');
const RecommenderPage = page(PAGE_LOADERS['/tools/recommender'], 'RecommenderPage');

/** Pages that take their starting state from the URL (?prompt=…&category=…&model=…). */
function ArenaRoute() {
  const q = useQuery();
  return <ArenaPage initialPrompt={q.get('prompt') ?? ''} initialCategory={q.get('category') ?? 'General'} />;
}
function PlaygroundRoute() {
  const q = useQuery();
  return <PlaygroundPage initialModelId={q.get('model') ?? ''} initialPrompt={q.get('prompt') ?? ''} />;
}

function PageFallback() {
  return <div style={{ paddingTop: 'var(--space-7)' }}><Skeleton lines={5} /></div>;
}

function NotFound() {
  const [path] = useLocation();
  return (
    <EmptyState title="This page doesn’t exist" action={<ButtonLink href="/" variant="primary">Go to the Arena</ButtonLink>}>
      Nothing lives at {path}.
    </EmptyState>
  );
}

export default function App() {
  const status = useSystemStatus();
  const { user, isGuest, isAuthModalOpen, authMode, openAuthModal, closeAuthModal, login, register, loginWithGoogle, logout } = useAuth();

  return (
    <>
      <AppShell
        status={status}
        auth={{ user, isGuest, onSignIn: () => openAuthModal('login'), onSignOut: logout }}
      >
        <Suspense fallback={<PageFallback />}>
          <Switch>
            <Route path="/"><ArenaRoute /></Route>
            <Route path="/leaderboard"><LeaderboardPage /></Route>
            <Route path="/battles"><BattlesPage user={user} /></Route>
            <Route path="/findings"><FindingsPage /></Route>
            <Route path="/tools/playground"><PlaygroundRoute /></Route>
            <Route path="/tools/benchmarks"><BenchmarksPage /></Route>
            <Route path="/tools/recommender"><RecommenderPage /></Route>
            <Route><NotFound /></Route>
          </Switch>
        </Suspense>
      </AppShell>
      <AuthDialog
        open={isAuthModalOpen}
        mode={authMode}
        onClose={closeAuthModal}
        onLogin={login}
        onRegister={register}
        onGoogle={loginWithGoogle}
      />
      <ToastContainer />
    </>
  );
}
