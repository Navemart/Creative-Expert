import { useMemo, useState, useEffect } from 'react';
import { useTrackPage } from '../hooks/useTrack.js';
import { Link } from 'react-router-dom';
import { Search, LayoutGrid, List, ChevronDown } from 'lucide-react';
import { supabase } from '../lib/supabase.js';

const STATUS_META = {
  active:   { label: 'Active',   dot: 'bg-emerald-400' },
  inactive: { label: 'Inactive', dot: 'bg-gray-500'    },
  trial:    { label: 'Trial',    dot: 'bg-amber-400'   },
  archived: { label: 'Archived', dot: 'bg-gray-500'    },
};

const COLORS = [
  'bg-violet-800 text-violet-200',
  'bg-sky-800 text-sky-200',
  'bg-emerald-800 text-emerald-200',
  'bg-amber-800 text-amber-200',
  'bg-rose-800 text-rose-200',
  'bg-indigo-800 text-indigo-200',
];

function avatarColor(i) { return COLORS[i % COLORS.length]; }
function initials(name) { return name?.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase(); }

const FILTERS = [
  { key: 'active', label: 'פעיל', statuses: ['active'] },
  { key: 'all', label: 'הכל', statuses: null },
  { key: 'trial', label: 'ניסיון', statuses: ['trial'] },
  { key: 'archived', label: 'ארכיון', statuses: ['archived', 'inactive'] },
];

function Avatar({ name, index, size = 'md' }) {
  useTrackPage('חברים');
  const sizes = {
    md: 'h-16 w-16 text-base',
    sm: 'h-10 w-10 text-base',
  };
  return (
    <div
      className={`flex ${sizes[size]} items-center justify-center rounded-full font-semibold ${avatarColor(index)}`}
    >
      {initials(name)}
    </div>
  );
}

function MemberCard({ member, index }) {
  const status = STATUS_META[member.status];
  return (
    <Link
      to={`/members/${member.id}`}
      className="group flex flex-col items-center p-5 text-center transition-colors"
      style={{ background: 'var(--navy-light)', border: '1px solid var(--line)', borderRadius: 'var(--radius)' }}
    >
      <Avatar name={member.name} index={index} />
      <div className="mt-3 flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
        <h3 className="text-base font-medium tracking-tight" style={{ color: 'var(--white)' }}>
          {member.name}
        </h3>
      </div>
      <div className="mt-1 text-base ">{member.role}</div>
    </Link>
  );
}

export default function Members() {
  const [filter, setFilter] = useState('active');
  const [query, setQuery] = useState('');
  const [view, setView] = useState('grid');
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchMembers() {
      const { data, error } = await supabase.from('members').select('*');
      if (!error) setMembers(data);
      setLoading(false);
    }
    fetchMembers();
  }, []);

  const activeFilter = FILTERS.find((f) => f.key === filter);

  const filtered = useMemo(() => {
    let list = activeFilter.statuses
      ? members.filter((m) => activeFilter.statuses.includes(m.status))
      : members;
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((m) => m.name.toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [activeFilter, query, members]);

  const activeCount = members.filter((m) => m.status === 'active').length;

  if (loading) return <div className="p-8 text-base ">טוען חברים…</div>;

  return (
    <div className="w-full space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight" style={{ color: 'var(--white)' }}>
          חברים
        </h1>
        <p className="mt-1 text-base ">
          עיין ונהל את החברים שלך.
        </p>
      </div>

      {/* Filter tabs + count */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => {
            const selected = f.key === filter;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={selected ? 'btn-yellow' : 'btn-secondary'}
                style={{ padding: '6px 12px', fontSize: 14 }}
              >
                {f.label}
              </button>
            );
          })}
        </div>
        <span className="text-base" style={{ color: 'var(--gray)' }}>
          <span className="font-medium" style={{ color: 'var(--white)' }}>{activeCount}</span> חברים פעילים
        </span>
      </div>

      {/* Search + view toggle + sort */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 "
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="חיפוש חברים..."
            className="input-ds"
            style={{ paddingLeft: 36, paddingRight: 12, paddingTop: 8, paddingBottom: 8 }}
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setView('grid')}
            aria-label="Grid view"
            aria-pressed={view === 'grid'}
            className="ibtn ibtn-sm"
            style={view === 'grid' ? { background: 'var(--yellow)', color: 'var(--navy)', borderColor: 'var(--yellow)' } : {}}
          >
            <LayoutGrid size={16} />
          </button>
          <button
            type="button"
            onClick={() => setView('list')}
            aria-label="List view"
            aria-pressed={view === 'list'}
            className="ibtn ibtn-sm"
            style={view === 'list' ? { background: 'var(--yellow)', color: 'var(--navy)', borderColor: 'var(--yellow)' } : {}}
          >
            <List size={16} />
          </button>
          <button
            type="button"
            className="btn-secondary inline-flex items-center gap-1.5"
            style={{ padding: '8px 12px', fontSize: 14 }}
          >
            שם א–ת
            <ChevronDown size={14} className="" />
          </button>
        </div>
      </div>

      {/* Grid */}
      {view === 'grid' ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {filtered.map((member, i) => (
            <MemberCard key={member.id} member={member} index={i} />
          ))}
        </div>
      ) : (
        <div style={{ background: 'var(--navy-light)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {filtered.map((member, i) => {
              const status = STATUS_META[member.status];
              return (
                <li key={member.id} style={{ borderBottom: '1px solid var(--line)' }}>
                  <Link
                    to={`/members/${member.id}`}
                    className="flex items-center gap-3 px-4 py-3"
                    style={{ textDecoration: 'none' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.03)'}
                    onMouseLeave={e => e.currentTarget.style.background = ''}
                  >
                    <Avatar name={member.name} index={i} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                        <span className="truncate text-base font-medium" style={{ color: 'var(--white)' }}>
                          {member.name}
                        </span>
                      </div>
                      <div className="text-base" style={{ color: 'var(--gray)' }}>{status.label}</div>
                    </div>
                    <div className="text-base" style={{ color: 'var(--gray)' }}>{member.role}</div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {filtered.length === 0 && (
        <div className="p-12 text-center" style={{ border: '1px dashed rgba(255,255,255,0.15)', background: 'rgb(var(--bg-surface))', borderRadius: 'var(--radius)' }}>
          <p className="text-base ">אין חברים התואמים לפילטרים אלה.</p>
        </div>
      )}
    </div>
  );
}
