import { useState, useEffect, useCallback } from 'react';
import { useUser, useAuth } from '@clerk/clerk-react';

const ADMIN_ID = import.meta.env.VITE_ADMIN_USER_ID;

export function useCheckinAlerts() {
  const { user } = useUser();
  const { getToken } = useAuth();
  const [overdue,  setOverdue]  = useState([]);
  const [upcoming, setUpcoming] = useState([]);

  const load = useCallback(async () => {
    if (!user || user.id !== ADMIN_ID) return;
    const token = await getToken().catch(() => null);
    if (!token) return;
    fetch('/api/admin/checkins', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : { students: [] })
      .then(({ students = [] }) => {
        const now = Date.now();
        const od = [];
        const up = [];
        for (const s of students) {
          if (s.column === 'overdue') {
            od.push(s);
          } else if (s.column === 'upcoming' && s.next_due) {
            const hoursUntil = (new Date(s.next_due).getTime() - now) / 3600000;
            if (hoursUntil <= 48) up.push(s);
          }
        }
        setOverdue(od);
        setUpcoming(up);
      })
      .catch(() => {});
  }, [user?.id, getToken]);

  useEffect(() => { load(); }, [load]);

  return {
    checkinOverdue:  overdue,
    checkinUpcoming: upcoming,
    checkinTotal:    overdue.length + upcoming.length,
    reloadCheckins:  load,
  };
}
