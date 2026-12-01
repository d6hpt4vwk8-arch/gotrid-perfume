/**
 * Fixed monthly costs the dashboard subtracts from profit. Kept in code (like the monthly goals): changing the rent is
 * a one-line edit asked of the assistant. Each entry applies from its month ("YYYY-MM") until the next one.
 */
export const MONTHLY_RENT: { from: string; amount: number }[] = [
  // Office 220, Na Jarově (contract 206-020154, addendum no. 1), incl. VAT: rent 5 950 + services 875 (21 %) +
  // 1 750 (12 %) + service fee 1 400 (21 %). Checked against invoice 2641042108 (11/2026). We are not a VAT payer,
  // so the full amount is a cost. Re-check when the 2027 contract for Gotrid s.r.o. is signed.
  { from: "2026-01", amount: 10662.75 },
];

export function monthlyRent(month: string): number {
  return MONTHLY_RENT.filter((r) => r.from <= month).at(-1)?.amount ?? 0;
}

/** Rent of one calendar day ("YYYY-MM-DD"): the month's rent spread evenly over its days. */
export function rentForDay(ymd: string): number {
  const [y, m] = ymd.split("-").map(Number);
  return monthlyRent(ymd.slice(0, 7)) / new Date(Date.UTC(y, m, 0)).getUTCDate();
}
