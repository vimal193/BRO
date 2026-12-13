function comparisonWindow(from, to) {
  const start = new Date(`${from}T00:00:00Z`);
  const days = Math.round((new Date(`${to}T00:00:00Z`) - start) / 86400000) + 1;
  const end = new Date(start.getTime() - 86400000);
  return { from: new Date(end.getTime() - (days - 1) * 86400000).toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10), days };
}

function expenseChange(current, previous) {
  const difference = (Math.round(current * 100) - Math.round(previous * 100)) / 100;
  return { current, previous, difference, percentage: previous === 0 ? null : Math.round(difference / previous * 10000) / 100 };
}

module.exports = { comparisonWindow, expenseChange };
