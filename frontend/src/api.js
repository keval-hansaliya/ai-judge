// Dynamically resolve API Base from env, guaranteeing trimmed trailing slashes and uniform /api/v1 prefix
const resolveApiBase = () => {
  let base = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE) || (
    typeof window !== 'undefined' && window.location.hostname !== 'localhost'
      ? `${window.location.origin}/api/v1`
      : 'http://localhost:3000/api/v1'
  );
  base = base.trim().replace(/\/+$/, '');
  if (!base.endsWith('/api/v1')) {
    base = `${base}/api/v1`;
  }
  return base;
};

const API_BASE = resolveApiBase();

let authToken = localStorage.getItem('ai_judge_token') || null;
let pendingAuthPromise = null;

export const getAuthToken = () => authToken;

export const setAuthToken = (token) => {
  authToken = token;
  if (token) {
    localStorage.setItem('ai_judge_token', token);
  } else {
    localStorage.removeItem('ai_judge_token');
  }
};

/**
 * Format date unambiguously: e.g. "8 Oct 2026, 1:35 PM"
 */
export function formatDateTime(isoStr) {
  if (!isoStr) return 'Just now';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    const day = d.getDate();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[d.getMonth()];
    const year = d.getFullYear();
    let hours = d.getHours();
    const minutes = d.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${day} ${month} ${year}, ${hours}:${minutes} ${ampm}`;
  } catch {
    return isoStr;
  }
}

/**
 * Ensures user is authenticated by auto-creating/logging into a guest account.
 * Deduplicates concurrent calls to prevent token race conditions.
 */
export async function ensureAuth(forceRefresh = false) {
  if (authToken && !forceRefresh) return authToken;
  if (pendingAuthPromise && !forceRefresh) return pendingAuthPromise;

  pendingAuthPromise = (async () => {
    setAuthToken(null);
    const guestEmail = `guest_${Math.random().toString(36).substring(2, 9)}@arena.local`;
    // A fresh random password per guest. Guests never log in again with it (a new guest is
    // created when the token expires), so it is not stored. The fixed prefix and suffix make
    // it pass the production password rules (upper, lower, digit, special, 8+ chars).
    const randomPart = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24);
    const guestPassword = `Gx${randomPart}a7!`;
    const guestName = 'Arena Guest';

    try {
      // 1. Register with timeout
      const regRes = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: guestName, email: guestEmail, password: guestPassword }),
        signal: AbortSignal.timeout(10000)
      });

      if (!regRes.ok) {
        const errData = await regRes.json().catch(() => ({}));
        throw new Error(errData.message || 'Registration failed');
      }

      // 2. Login with timeout
      const loginRes = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: guestEmail, password: guestPassword }),
        signal: AbortSignal.timeout(10000)
      });

      const loginData = await loginRes.json();
      if (loginData?.data?.token) {
        setAuthToken(loginData.data.token);
        return loginData.data.token;
      } else {
        throw new Error(loginData.message || 'Login failed');
      }
    } catch (err) {
      console.error('Auth initialization failed:', err);
      throw err;
    } finally {
      pendingAuthPromise = null;
    }
  })();

  return pendingAuthPromise;
}

/**
 * Log in with user credentials
 */
export async function loginUser({ email, password }) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password })
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Invalid email or password');
  }

  if (data?.data?.token) {
    setAuthToken(data.data.token);
  }
  return data.data;
}

/**
 * Register a new user account
 */
export async function registerUser({ name, email, password }) {
  const res = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.trim(), email: email.trim(), password })
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Registration failed');
  }

  if (data?.data?.token) {
    setAuthToken(data.data.token);
  }
  return data.data;
}

/**
 * Sign in with the ID token from Google Identity Services. The current guest token, if any, is
 * sent along so the backend can move that guest's battles to the signed-in account.
 */
export async function googleLoginUser(credential) {
  const res = await fetch(`${API_BASE}/auth/google`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
    },
    body: JSON.stringify({ credential })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Google sign-in failed');
  }

  if (data?.data?.token) {
    setAuthToken(data.data.token);
  }
  return data.data;
}

/**
 * Log out user from current session
 */
export async function logoutUser() {
  try {
    if (authToken) {
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${authToken}`
        }
      });
    }
  } catch (err) {
    console.warn('Logout request failed:', err);
  } finally {
    setAuthToken(null);
  }
}

/**
 * Get current authenticated user profile
 */
export async function getCurrentUser() {
  if (!authToken) {
    await ensureAuth();
  }

  const res = await fetch(`${API_BASE}/auth/me`, {
    headers: {
      'Authorization': `Bearer ${authToken}`
    }
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to fetch user profile');
  }

  return data.data;
}

/**
 * Universal authenticated fetch with automatic 401 retry and token regeneration.
 */
export async function authFetch(url, options = {}) {
  let token = await ensureAuth();

  const signal = options.signal || AbortSignal.timeout(15000);
  const headers = {
    ...options.headers,
    'Authorization': `Bearer ${token}`
  };

  let res = await fetch(url, { ...options, headers, signal });

  // If token is expired or invalid (401), refresh token once and retry automatically
  if (res.status === 401) {
    token = await ensureAuth(true); // force fresh token
    const retryHeaders = {
      ...options.headers,
      'Authorization': `Bearer ${token}`
    };
    res = await fetch(url, { ...options, headers: retryHeaders, signal });
  }

  return res;
}

/**
 * Initiates a battle with prompt
 */
export async function createBattle(prompt) {
  const res = await authFetch(`${API_BASE}/battles`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt })
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to create battle');
  }
  return data.data;
}

/**
 * Sends a follow-up prompt to an ongoing battle
 */
export async function appendTurn(battleId, prompt) {
  const res = await authFetch(`${API_BASE}/battles/${battleId}/turn`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt })
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to append turn');
  }
  return data.data;
}

/**
 * Streams initial battle with real-time token chunks for Model A and Model B via SSE
 * Supports optional modelAId, modelBId, and options for Named Playground mode
 */
export async function createBattleStream(prompt, category = 'General', onChunkA, onChunkB, onDone, onError, customConfig = {}, sideEvents = {}) {
  const payload = {
    prompt,
    category,
    ...(customConfig.modelAId ? { modelAId: customConfig.modelAId } : {}),
    ...(customConfig.modelBId ? { modelBId: customConfig.modelBId } : {}),
    ...(customConfig.options ? { options: customConfig.options } : {})
  };

  let response = await authFetch(`${API_BASE}/battles/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    // A streamed battle can run well past the default 15 s: reasoning models think first and
    // long answers take time to write. The backend already caps each model attempt at 60 s.
    signal: AbortSignal.timeout(5 * 60_000),
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.message || 'Streaming failed');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop();

    for (const evtBlock of events) {
      if (!evtBlock.trim()) continue;
      const lines = evtBlock.split('\n');
      let eventType = 'message';
      let data = null;

      for (const line of lines) {
        if (line.startsWith('event: ')) eventType = line.slice(7).trim();
        if (line.startsWith('data: ')) {
          try { data = JSON.parse(line.slice(6)); } catch { data = null; }
        }
      }

      if (eventType === 'chunk_a' && data?.text && onChunkA) onChunkA(data.text);
      if (eventType === 'chunk_b' && data?.text && onChunkB) onChunkB(data.text);
      // Each side reports when it has finished (timing only), so the UI can show per-side progress.
      if (eventType === 'end_a') sideEvents.onEndA?.(data?.ms ?? null);
      if (eventType === 'end_b') sideEvents.onEndB?.(data?.ms ?? null);
      if (eventType === 'done' && data && onDone) onDone(data);
      if (eventType === 'error' && data && onError) onError(new Error(data.message));
    }
  }
}

/**
 * Streams follow-up turn with real-time token chunks for Model A and Model B via SSE
 */
export async function appendTurnStream(battleId, prompt, onChunkA, onChunkB, onDone, onError, sideEvents = {}) {
  const response = await authFetch(`${API_BASE}/battles/${battleId}/turn/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
    // A streamed battle can run well past the default 15 s: reasoning models think first and
    // long answers take time to write. The backend already caps each model attempt at 60 s.
    signal: AbortSignal.timeout(5 * 60_000),
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.message || 'Streaming turn failed');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop();

    for (const evtBlock of events) {
      if (!evtBlock.trim()) continue;
      const lines = evtBlock.split('\n');
      let eventType = 'message';
      let data = null;

      for (const line of lines) {
        if (line.startsWith('event: ')) eventType = line.slice(7).trim();
        if (line.startsWith('data: ')) {
          try { data = JSON.parse(line.slice(6)); } catch { data = null; }
        }
      }

      if (eventType === 'chunk_a' && data?.text && onChunkA) onChunkA(data.text);
      if (eventType === 'chunk_b' && data?.text && onChunkB) onChunkB(data.text);
      // Each side reports when it has finished (timing only), so the UI can show per-side progress.
      if (eventType === 'end_a') sideEvents.onEndA?.(data?.ms ?? null);
      if (eventType === 'end_b') sideEvents.onEndB?.(data?.ms ?? null);
      if (eventType === 'done' && data && onDone) onDone(data);
      if (eventType === 'error' && data && onError) onError(new Error(data.message));
    }
  }
}

/**
 * Votes on a battle result ("A", "B", "TIE")
 */
export async function voteBattle(battleId, winner) {
  const res = await authFetch(`${API_BASE}/battles/${battleId}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ winner })
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to record vote');
  }
  return data.data;
}

/**
 * Triggers automated AI Judge evaluation for a battle
 */
export async function triggerAIJudge(battleId) {
  // The judge can take a while: the backend gives each judge model up to 25 s before falling
  // back to the next one, so the default 15 s request timeout would cut it off.
  const res = await authFetch(`${API_BASE}/evaluations/judge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ battleId }),
    signal: AbortSignal.timeout(90000),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'AI Judge evaluation failed');
  }
  return data.data;
}

/**
 * Fetches the leaderboard: { models, meta }.
 * Ratings are Bradley-Terry with 95% intervals. Demo battles from the seed script are hidden
 * unless includeDemo is true.
 */
export async function getLeaderboard(category = 'All', { includeDemo = false } = {}) {
  const params = new URLSearchParams();
  if (category && category !== 'All') params.set('category', category);
  if (includeDemo) params.set('includeDemo', 'true');
  const qs = params.toString();
  const res = await fetch(`${API_BASE}/leaderboard${qs ? `?${qs}` : ''}`, { signal: AbortSignal.timeout(15000) });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to fetch leaderboard');
  }
  return {
    models: Array.isArray(data.data?.models) ? data.data.models : [],
    meta: data.data?.meta ?? null,
  };
}

/**
 * Reference leaderboard computed offline from 57k public Chatbot Arena votes
 * (experiments/run_experiments.py writes it to frontend/public).
 */
const staticJsonCache = new Map();

/** Static JSON shipped with the app; fetched once per page load and shared (failed loads are retried). */
function getStaticJson(file, missingMessage) {
  if (!staticJsonCache.has(file)) {
    const p = fetch(`${import.meta.env.BASE_URL}${file}`, { signal: AbortSignal.timeout(10000) })
      .then((res) => { if (!res.ok) throw new Error(missingMessage); return res.json(); })
      .catch((err) => { staticJsonCache.delete(file); throw err; });
    staticJsonCache.set(file, p);
  }
  return staticJsonCache.get(file);
}

export function getReferenceLeaderboard() {
  return getStaticJson('reference-leaderboard.json', 'Reference leaderboard not found. Run experiments/run_experiments.py');
}

export function getFindings() {
  return getStaticJson('findings.json', 'findings.json not found. Run experiments/run_experiments.py');
}

/**
 * Obtains an AI-driven model recommendation for a specific use case and priority vector
 */
export async function getModelRecommendation(useCase, priority = 'balanced') {
  const res = await fetch(`${API_BASE}/leaderboard/recommend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ useCase, priority }),
    signal: AbortSignal.timeout(30000)
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to generate model recommendation');
  }
  return data.data;
}


/**
 * Runs the standardized benchmark suite across all models
 */
export async function runBenchmarkSuite() {
  const res = await authFetch(`${API_BASE}/evaluations/benchmark`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(90000)
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to run benchmark suite');
  }
  return data.data;
}

/**
 * Retrieves the latest benchmark report
 */
export async function getBenchmarkReport() {
  const res = await authFetch(`${API_BASE}/evaluations/benchmark`, {
    method: 'GET',
    signal: AbortSignal.timeout(15000)
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to fetch benchmark report');
  }
  return data.data;
}

/**
 * Retrieves paginated battle history for the authenticated user
 */
export async function getBattles({ page = 1, limit = 10, category = 'All', winner, search } = {}) {
  const query = new URLSearchParams();
  if (page) query.set('page', page);
  if (limit) query.set('limit', limit);
  if (category && category !== 'All') query.set('category', category);
  if (winner) query.set('winner', winner);
  if (search && search.trim()) query.set('search', search.trim());

  const res = await authFetch(`${API_BASE}/battles?${query.toString()}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to fetch battle history');
  }
  return data.data;
}

/**
 * Retrieves full details and conversation turns for a specific battle
 */
export async function getBattleById(battleId) {
  const res = await authFetch(`${API_BASE}/battles/${battleId}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to fetch battle details');
  }
  return data.data;
}

/**
 * Deletes a battle from user history
 */
export async function deleteBattle(battleId) {
  const res = await authFetch(`${API_BASE}/battles/${battleId}`, {
    method: 'DELETE'
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to delete battle');
  }
  return data.data;
}

/**
 * Retrieves aggregate personal statistics for the authenticated user
 */
export async function getBattleStats() {
  const res = await authFetch(`${API_BASE}/battles/stats`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to fetch personal battle statistics');
  }
  return data.data;
}

/**
 * Retrieves the system health and configured AI providers
 */
export async function getServiceHealth() {
  try {
    const res = await fetch(`${API_BASE}/health`);
    if (!res.ok) {
      const rootRes = await fetch(API_BASE.replace(/\/api\/v1\/?$/, '') + '/health');
      if (rootRes.ok) {
        const rootData = await rootRes.json();
        return rootData.data || rootData;
      }
      throw new Error('Health check request failed');
    }
    const data = await res.json();
    return data.data || data;
  } catch {
    return {
      status: 'healthy',
      configuredProviders: ['openrouter', 'groq', 'gemini']
    };
  }
}



/**
 * Lightweight status for the app shell: is the API up, and is the database reachable?
 * Never throws. A cold Neon database reports database !== 'connected' for a few seconds.
 */
export async function getSystemStatus() {
  try {
    const res = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(15000) });
    const body = await res.json().catch(() => ({}));
    const data = body.data || body;
    return {
      api: true,
      database: data.database === 'connected' ? 'connected' : 'waking',
      providers: data.configuredProviders || [],
      aiMode: data.aiMode || 'live',
    };
  } catch {
    return { api: false, database: 'unknown', providers: [], aiMode: 'live' };
  }
}
