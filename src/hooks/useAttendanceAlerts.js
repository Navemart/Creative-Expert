import { useState, useCallback } from 'react';
import { useAuth } from '@clerk/clerk-react';

const ADMIN_ID = import.meta.env.VITE_ADMIN_USER_ID;

export function useAttendanceAlerts() {
  const { getToken } = useAuth();
  const [alerts, setAlerts]   = useState([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!ADMIN_ID) return;
    setLoading(true);
    try {
      const token = await getToken().catch(() => null);
      if (!token) return;
      const res = await fetch('/api/zoom/attendance-alerts', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const d = await res.json();
        setAlerts(d.alerts || []);
      }
    } catch {}
    setLoading(false);
  }, [getToken]);

  return { alerts, loading, reload, total: alerts.length };
}
