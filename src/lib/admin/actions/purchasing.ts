"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin/require-admin";
import { logAdminActivity } from "@/lib/admin/activity-log";
import { getTamdaOrders } from "@/lib/purchasing/tamda-list";

/** Marks the Tamda lines of the chosen orders as ordered (one batch), so they are not bought twice. */
export async function markTamdaOrdered(orderNumbers: string[]) {
  await requireAdmin();
  if (orderNumbers.length === 0) return;
  const orders = await getTamdaOrders(orderNumbers);
  const ids = orders.flatMap((o) => o.lines.map((l) => l.itemId));
  if (ids.length === 0) return;
  const batch = `tamda-${new Date().toISOString().slice(0, 16)}`;
  await prisma.orderItem.updateMany({ where: { id: { in: ids }, purchasedAt: null }, data: { purchasedAt: new Date(), purchaseBatch: batch } });
  await logAdminActivity({
    action: "purchase.tamda_ordered",
    entityType: "OrderItem",
    detail: `${batch}: ${orders.length} objednávek (${orders.map((o) => o.number).join(", ")}), ${ids.length} řádků`,
  });
  revalidatePath("/admin/nakup-tamda");
}

/** Undoes one batch (a mis-click, or the order was not placed after all). */
export async function undoTamdaBatch(batch: string) {
  await requireAdmin();
  const res = await prisma.orderItem.updateMany({ where: { purchaseBatch: batch }, data: { purchasedAt: null, purchaseBatch: null } });
  await logAdminActivity({ action: "purchase.tamda_undo", entityType: "OrderItem", detail: `${batch}: vráceno ${res.count} řádků` });
  revalidatePath("/admin/nakup-tamda");
}
