import { prisma } from "@/lib/prisma";
import { addDays, pragueDay, startOfPragueDayYmd } from "@/lib/admin-stats.server";

// Parcel counter for carrier volume tiers (Zásilkovna says "100 parcels in 30 days"; GLS and Zásilkovna both have a
// 300-parcels-in-30-days goal). The window is the last 30 Prague calendar days including today, rolling — each day the
// oldest day drops out, like the carriers' own counters.
//
// A parcel = a non-cancelled order shipped with that carrier. Unpaid card orders are left out (they are not shipped),
// personal pickup is not a parcel. Counted by order date, so a parcel still waiting to be handed over is included; the
// difference to the carrier's own count is a day or two at most. Checked 2026-12-03: 98 Zásilkovna orders vs the
// carrier's "100 parcels".
export const CARRIER_GOAL = 300;
export const VOLUME_WINDOW_DAYS = 30;

export const VOLUME_CARRIERS = [
  { key: "zasilkovna", label: "Zásilkovna", methods: ["ZASILKOVNA", "ZASILKOVNA_HD"] },
  { key: "gls", label: "GLS", methods: ["GLS", "GLS_MISTO"] },
] as const;

export interface CarrierVolume {
  key: string;
  label: string;
  goal: number;
  /** Parcels in the rolling window. */
  count: number;
  windowFrom: string;
  windowTo: string;
  avgPerDay: number;
  last7PerDay: number;
  /** Per-day needed over the whole window to reach the goal. */
  neededPerDay: number;
  /** Window total in 30 days if the last 7 days' pace continues. */
  projected: number;
  /** Days from today until the rolling count reaches the goal at the last-7-days pace; null = not within 60 days; 0 = reached. */
  daysToGoal: number | null;
  /** Day-by-day counts, oldest first (length = window). */
  daily: number[];
}

export async function getCarrierVolumes(): Promise<CarrierVolume[]> {
  const today = pragueDay(new Date());
  const from = addDays(today, -(VOLUME_WINDOW_DAYS - 1));
  const orders = await prisma.order.findMany({
    where: {
      createdAt: { gte: startOfPragueDayYmd(from) },
      status: { not: "CANCELLED" },
      shippingMethod: { in: VOLUME_CARRIERS.flatMap((c) => [...c.methods]) },
      NOT: { status: "NEW", paymentMethod: "CARD" },
    },
    select: { createdAt: true, shippingMethod: true },
  });

  return VOLUME_CARRIERS.map((c) => {
    const daily = Array<number>(VOLUME_WINDOW_DAYS).fill(0);
    for (const o of orders) {
      if (!(c.methods as readonly string[]).includes(o.shippingMethod)) continue;
      const day = pragueDay(o.createdAt);
      const idx = Math.round((Date.parse(day) - Date.parse(from)) / 86_400_000);
      if (idx >= 0 && idx < VOLUME_WINDOW_DAYS) daily[idx]++;
    }
    const count = daily.reduce((a, b) => a + b, 0);
    const last7 = daily.slice(-7).reduce((a, b) => a + b, 0) / 7;

    // Rolling forecast: every future day adds last7 parcels and drops the oldest day of the window.
    let daysToGoal: number | null = null;
    if (count >= CARRIER_GOAL) daysToGoal = 0;
    else {
      let running = count;
      for (let d = 1; d <= 60; d++) {
        const dropped = d <= VOLUME_WINDOW_DAYS ? daily[d - 1] : last7;
        running += last7 - dropped;
        if (running >= CARRIER_GOAL) {
          daysToGoal = d;
          break;
        }
      }
    }

    return {
      key: c.key,
      label: c.label,
      goal: CARRIER_GOAL,
      count,
      windowFrom: from,
      windowTo: today,
      avgPerDay: count / VOLUME_WINDOW_DAYS,
      last7PerDay: last7,
      neededPerDay: CARRIER_GOAL / VOLUME_WINDOW_DAYS,
      projected: Math.round(last7 * VOLUME_WINDOW_DAYS),
      daysToGoal,
      daily,
    };
  });
}
