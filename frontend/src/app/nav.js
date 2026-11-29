/** Page code, loaded on demand. Calling a loader early (hover/focus) makes the click feel instant. */
export const PAGE_LOADERS = {
  '/': () => import('../features/arena/ArenaPage.jsx'),
  '/leaderboard': () => import('../features/leaderboard/LeaderboardPage.jsx'),
  '/battles': () => import('../features/battles/BattlesPage.jsx'),
  '/findings': () => import('../features/findings/FindingsPage.jsx'),
  '/tools/playground': () => import('../features/tools/PlaygroundPage.jsx'),
  '/tools/benchmarks': () => import('../features/tools/BenchmarksPage.jsx'),
  '/tools/recommender': () => import('../features/tools/RecommenderPage.jsx'),
};

export const preloadPage = (href) => { PAGE_LOADERS[href]?.(); };

export const PRIMARY_NAV = [
  { href: '/', label: 'Arena', match: (p) => p === '/' },
  { href: '/leaderboard', label: 'Leaderboard' },
  { href: '/battles', label: 'Your battles' },
  { href: '/findings', label: 'Findings' },
];
export const TOOLS_NAV = [
  { href: '/tools/playground', label: 'Playground', note: 'Pick two models yourself' },
  { href: '/tools/benchmarks', label: 'Benchmarks', note: 'Fixed prompts, AI-scored' },
  { href: '/tools/recommender', label: 'Model recommender', note: 'Describe a task, get a model' },
];
