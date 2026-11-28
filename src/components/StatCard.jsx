export default function StatCard({
  label = '[Your metric label]',
  value = '[Your metric here]',
  delta = '[+0%]',
  deltaTone = 'neutral',
}) {
  const toneColor = {
    positive: 'var(--st-good)',
    negative: 'var(--st-bad)',
    neutral:  'var(--gray)',
  }[deltaTone] ?? 'var(--gray)';

  return (
    <div style={{ background: 'var(--navy-light)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', padding: '20px' }}>
      <div style={{ fontSize: 13, color: 'var(--gray)', fontWeight: 600, marginBottom: 8 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontSize: 24, fontWeight: 900, color: 'var(--white)' }}>{value}</div>
        {delta && (
          <div style={{ fontSize: 12, fontWeight: 700, color: toneColor }}>{delta}</div>
        )}
      </div>
    </div>
  );
}
