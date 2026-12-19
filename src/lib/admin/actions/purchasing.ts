"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin/require-admin";
import { logAdminActivity } from "@/lib/admin/activity-log";
import { getSupplierOrders } from "@/lib/purchasing/tamda-list";
import { isSupplierKey, type SupplierKey } from "@/lib/purchasing/suppliers";

/** Marks one supplier's lines of the chosen orders as ordered (one batch), so they are not bought twice. */
export async function markSupplierOrdered(supplier: SupplierKey, orderNumbers: string[]) {
  await requireAdmin();
  if (!isSupplierKey(supplier) || orderNumbers.length === 0) return;
  const orders = await getSupplierOrders(supplier, orderNumbers);
  const ids = orders.flatMap((o) => o.lines.map((l) => l.itemId));
  if (ids.length === 0) return;
  const batch = `${supplier}-${new Date().toISOString().slice(0, 16)}`;
  await prisma.orderItem.updateMany({ where: { id: { in: ids }, purchasedAt: null }, data: { purchasedAt: new Date(), purchaseBatch: batch } });
  await logAdminActivity({
    action: `purchase.${supplier}_ordered`,
    entityType: "OrderItem",
    detail: `${batch}: ${orders.length} objednávek (${orders.map((o) => o.number).join(", ")}), ${ids.length} řádků`,
  });
  revalidatePath("/admin/nakup-tamda");
}

/** Undoes one batch (a mis-click, or the order was not placed after all). */
export async function undoPurchaseBatch(batch: string) {
  await requireAdmin();
  const res = await prisma.orderItem.updateMany({ where: { purchaseBatch: batch }, data: { purchasedAt: null, purchaseBatch: null } });
  await logAdminActivity({ action: `purchase.${batch.split("-")[0]}_undo`, entityType: "OrderItem", detail: `${batch}: vráceno ${res.count} řádků` });
  revalidatePath("/admin/nakup-tamda");
}
