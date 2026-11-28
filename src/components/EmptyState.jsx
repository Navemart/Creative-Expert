import { Inbox } from 'lucide-react';

export default function EmptyState({
  title = 'אין נתונים עדיין',
  description = 'עדיין אין כאן מידע להצגה.',
  icon: Icon = Inbox,
  action,
}) {
  return (
    <div className="empty-state">
      <div className="empty-state-icon">
        <Icon size={22} />
      </div>
      <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--white)', margin: '0 0 8px' }}>{title}</div>
      <p style={{ fontSize: 14, color: 'var(--gray)', margin: '0 auto 20px', lineHeight: 1.6, maxWidth: 280 }}>{description}</p>
      {action}
    </div>
  );
}
