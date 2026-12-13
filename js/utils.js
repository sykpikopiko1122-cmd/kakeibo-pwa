export function today() {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

export function currentMonth(date = today()) {
  return date.slice(0, 7);
}

export function shiftMonth(month, offset) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 1 + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function previousMonth(month) {
  return shiftMonth(month, -1);
}

export function formatNumber(value) {
  return Number(value || 0).toLocaleString("ja-JP");
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);
}

export function renderMonthComparison(current, previous) {
  const difference = current - previous;
  const marker = difference > 0 ? "↑" : difference < 0 ? "↓" : "—";
  const direction = difference > 0 ? "増加" : difference < 0 ? "減少" : "変化なし";
  const amount = difference > 0
    ? `+${formatNumber(difference)}`
    : difference < 0
      ? `-${formatNumber(Math.abs(difference))}`
      : "0";
  return `<span class="metric-comparison" aria-label="前月比 ${direction} ${amount}円">前月比 ${marker} ${amount}円</span>`;
}
