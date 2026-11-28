// Generic card wrapper — use it for sections, content tiles, or data panels.
export default function ContentCard({ title, action, children, className = '' }) {
  return (
    <section
      className={`rounded-lg ${className}`}
      style={{ background: 'var(--navy-light)', border: '1px solid var(--line)' }}
    >
      {(title || action) && (
        <header className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
          {title && (
            <h2 className="text-base font-semibold tracking-tight" style={{ color: 'var(--white)' }}>
              {title}
            </h2>
          )}
          {action}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}
