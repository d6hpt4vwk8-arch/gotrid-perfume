/**
 * Fixed monthly costs the dashboard subtracts from profit. Kept in code (like the monthly goals): changing the rent is
 * a one-line edit asked of the assistant. Each entry applies from its month ("YYYY-MM") until the next one.
 */
export const MONTHLY_RENT: { from: string; amount: number }[] = [
  // Office 220, Na Jarově (contract 206-020154, addendum no. 1), incl. VAT: rent 5 950 + services 875 (21 %) +
  // 1 750 (12 %) + service fee 1 400 (21 %). Checked against invoice 2641042108 (11/2026). We are not a VAT payer,
  // so the full amount is a cost. Re-check when the 2027 contract for Gotrid s.r.o. is signed.
  { from: "2026-01", amount: 10662.75 },
  // From January 2027: amount given by the owner on 21.12.2026.
  { from: "2027-01", amount: 11300 },
];

export function monthlyRent(month: string): number {
  return MONTHLY_RENT.filter((r) => r.from <= month).at(-1)?.amount ?? 0;
}

/** Rent of one calendar day ("YYYY-MM-DD"): the month's rent spread evenly over its days. */
export function rentForDay(ymd: string): number {
  const [y, m] = ymd.split("-").map(Number);
  return monthlyRent(ymd.slice(0, 7)) / new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Czech corporate income tax rate for an s.r.o. (2026). Used only for the "profit after tax" estimate on the dashboard. */
export const CORPORATE_TAX_RATE = 0.19;

/** Estimated corporate income tax on a profit figure (no tax on a loss; ads and other overhead are not in that figure). */
export function estimatedCorporateTax(profit: number): number {
  return profit > 0 ? profit * CORPORATE_TAX_RATE : 0;
}

/**
 * Advertising spend per month (Heureka CZ/SK, Zboží/Seznam, Glami, Meta), entered by hand from the bank statements.
 * Each entry applies from its month until the next one. 2026-11: ≈ 3 000 Kč a week (Heureka ≈ 6 500, Seznam ≈ 5 200,
 * rest Heureka.sk/other); re-check against the statements and update when the budgets change.
 */
export const MONTHLY_ADS: { from: string; amount: number }[] = [{ from: "2026-11", amount: 12500 }];

/**
 * Other fixed monthly overhead (subscriptions and services), incl. VAT because we are not a VAT payer. Card-gateway
 * transaction fees are NOT here: they are already in the order profit (paymentFeeCard* settings).
 */
export const MONTHLY_OVERHEAD: { from: string; label: string; amount: number }[] = [
  // Vercel, Neon, Claude Pro, Resend, Comgate ≈ 2 400 Kč per 7 weeks of bank statements (Nov–18 Dec 2026).
  { from: "2026-11", label: "Služby a předplatné (Vercel, Neon, Claude, Resend, Comgate)", amount: 1500 },
  // TODO: accountant, bank fees, internet/phone — amounts not known yet; add as a new line from its month.
];

export function monthlyAds(month: string): number {
  return MONTHLY_ADS.filter((r) => r.from <= month).at(-1)?.amount ?? 0;
}

export function monthlyOverhead(month: string): number {
  const latest = new Map<string, number>();
  for (const r of MONTHLY_OVERHEAD.filter((x) => x.from <= month)) latest.set(r.label, r.amount);
  return [...latest.values()].reduce((a, b) => a + b, 0);
}

/** Rent + ads + other overhead for a month. */
export function monthlyFixedCosts(month: string): number {
  return monthlyRent(month) + monthlyAds(month) + monthlyOverhead(month);
}

/** All fixed costs of one calendar day: the month's total spread evenly over its days. */
export function fixedCostsForDay(ymd: string): number {
  const [y, m] = ymd.split("-").map(Number);
  return monthlyFixedCosts(ymd.slice(0, 7)) / new Date(Date.UTC(y, m, 0)).getUTCDate();
}
