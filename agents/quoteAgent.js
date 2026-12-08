// Quote Agent: compares the repair quotations. This is plain code on purpose:
// money decisions should be exact and repeatable, not guessed by an AI.

export function parseAmount(text) {
  const match = String(text || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : NaN;
}

function currencyOf(text) {
  const t = String(text || '').toUpperCase();
  if (/ZIG|ZWG/.test(t)) return 'ZiG';
  if (/ZAR|\bR\s?\d/.test(t)) return 'ZAR';
  return 'US$';
}

export function quoteAgent(quotations) {
  const priced = quotations
    .map((q) => ({ ...q, value: parseAmount(q.amount), currency: currencyOf(q.amount) }))
    .filter((q) => Number.isFinite(q.value) && q.value > 0);

  if (!priced.length) return { chosen: null, summary: '', warnings: [] };

  const currencies = new Set(priced.map((q) => q.currency));
  const warnings = [];
  if (currencies.size > 1) {
    warnings.push('The quotations use different currencies, so they cannot be compared fairly. Ask for all of them in the same currency.');
  }

  const sorted = [...priced].sort((a, b) => a.value - b.value);
  const cheapest = sorted[0];
  const highest = sorted[sorted.length - 1];
  const average = priced.reduce((s, q) => s + q.value, 0) / priced.length;

  if (priced.length >= 2 && highest.value > cheapest.value * 1.5) {
    warnings.push(`${highest.panelBeater || 'One quotation'} is much higher than the others (${highest.amount}). The insurer may question it.`);
  }

  const fmt = (n) => `${cheapest.currency}${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const summary = priced.length >= 2
    ? `Compared ${priced.length} quotations. Lowest: ${cheapest.panelBeater || 'panel beater'} at ${cheapest.amount}. Average: ${fmt(average)}. Insurers usually pay the lowest fair quote, so this one is recommended.`
    : `Only one quotation so far (${cheapest.panelBeater || 'panel beater'}, ${cheapest.amount}). Most insurers want three.`;

  return {
    chosen: { panelBeater: cheapest.panelBeater || '', amount: cheapest.amount || '' },
    summary,
    warnings,
  };
}
