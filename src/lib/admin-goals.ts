/**
 * Owner's monthly targets for the dashboard progress bars, keyed "YYYY-MM". Kept in code (not the database) on purpose:
 * changing a target is a one-line edit asked of the assistant, and it needs no schema change. A month without an entry
 * falls back to DEFAULT_GOAL; `null` fields hide that bar.
 */
export interface MonthlyGoal {
  /** Profit target in Kč, same figure as the dashboard: after goods, shipping, card fees and office rent. */
  profit: number | null;
  orders: number | null;
}

const GOALS: Record<string, MonthlyGoal> = {
  // Owner's target for November 2026: 30 000 Kč net profit (no order-count target set).
  "2026-11": { profit: 30000, orders: null },
  // Owner's target for December 2026: 30 000 Kč profit AFTER office rent (set 2026-11-30, lowered from 40 000 the
  // same day; November was about 23 800 Kč after rent once products without a purchase price are corrected for).
  "2026-12": { profit: 30000, orders: null },
};

const DEFAULT_GOAL: MonthlyGoal = { profit: null, orders: null };

export function getMonthlyGoal(month: string): MonthlyGoal {
  return GOALS[month] ?? DEFAULT_GOAL;
}
