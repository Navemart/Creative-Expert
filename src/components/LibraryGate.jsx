// Content library switch, UI side (the database and the server enforce the same rule — see
// server/lib/contentLibrary.js). The admin always passes. A student passes only when the library is open
// and, on a module's pages, only into a module their own access allows.
import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { supabase } from '../lib/supabase.js';
import { useIsAdmin } from '../hooks/useIsAdmin.js';
import EmptyState from './EmptyState.jsx';

// null = still checking, true/false = the answer. Errors fail closed.
export function useLibraryAccess(moduleKey) {
  const isAdmin = useIsAdmin();
  const [ok, setOk] = useState(isAdmin ? true : null);
  useEffect(() => {
    if (isAdmin) { setOk(true); return; }
    let live = true;
    const call = moduleKey
      ? supabase.rpc('can_open_module', { p_module: moduleKey })
      : supabase.rpc('content_library_open');
    call.then(({ data, error }) => { if (live) setOk(!error && data === true); });
    return () => { live = false; };
  }, [isAdmin, moduleKey]);
  return ok;
}

export default function LibraryGate({ children }) {
  const { moduleKey } = useParams();
  const ok = useLibraryAccess(moduleKey);
  if (ok === null) return null;
  if (ok) return children;
  return (
    <div style={{ paddingTop: 80 }} dir="rtl">
      <EmptyState
        icon={Lock}
        title={moduleKey ? 'השלב הזה עדיין לא פתוח עבורך' : 'ספריית התכנים תיפתח בקרוב'}
        description={moduleKey ? 'השלב ייפתח כשתגיעו אליו בתוכנית.' : 'אנחנו מסיימים להכין את הספרייה. נעדכן כשהיא תיפתח.'}
      />
      {moduleKey && <div style={{ textAlign: 'center' }}><Link to="/content-library" style={{ color: 'var(--yellow)', fontSize: 14 }}>חזרה לספריית התכנים</Link></div>}
    </div>
  );
}
