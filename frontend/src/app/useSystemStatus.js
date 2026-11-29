import { useEffect, useState } from 'react';
import { getSystemStatus } from '../api.js';

/**
 * Polls /health while something is wrong (database waking up, API down) and stops once healthy.
 * Healthy apps make exactly one request on load.
 */
export function useSystemStatus() {
  const [status, setStatus] = useState({ api: true, database: 'connected', providers: [], aiMode: 'live', checked: false });

  useEffect(() => {
    let alive = true;
    let timer;
    const check = async () => {
      const next = await getSystemStatus();
      if (!alive) return;
      setStatus({ ...next, checked: true });
      if (!next.api || next.database !== 'connected') timer = setTimeout(check, 4000);
    };
    check();
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  return status;
}
