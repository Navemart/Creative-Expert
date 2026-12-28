// "שנה אחרונה" = 12 חודשים קלנדריים שמסתיימים בחודש הדיווח האחרון (כולל).
// מקבל ומחזיר מפתח חודש "YYYY-MM".
export function lastYearStart(latestKey) {
  const [y, m] = latestKey.split('-').map(Number);
  return m === 12 ? `${y}-01` : `${y - 1}-${String(m + 1).padStart(2, '0')}`;
}
