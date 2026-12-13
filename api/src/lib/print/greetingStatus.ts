import { hostOrderState, mixedHostState } from "./orderPolicy.js";
import type { PrintOrderStatus } from "./policy.js";

// The print badge on each greeting in the list (home + Greetings page): the
// newest PAID print order of that greeting, rolled up with its hand-out pack
// part exactly like the order card does. Pure, tested.

export type GreetingOrderRow = {
  id: string;
  greetingId: string | null;
  parentOrderId: string | null;
  status: string;
  refundNeeded: boolean;
  quantity: number;
  mode: string;
  sendDate: string | null;
  createdAt: Date;
};

export type GreetingPrintBadge = {
  /** Host-facing state (ORDER_STATE_TEXT keys on the web). */
  state: string;
  /** Postcards mailed by this order (0 when it is only a hand-out pack). */
  postcards: number;
  /** Cards shipped to the host to hand out (0 when none). */
  packCards: number;
  sendDate: string | null;
  /** Paid orders for this greeting in all. */
  orders: number;
};

/** Rows: paid print orders (and parts) of the host's greetings. */
export function greetingPrintBadges(rows: readonly GreetingOrderRow[]): Map<string, GreetingPrintBadge> {
  const out = new Map<string, GreetingPrintBadge>();
  const tops = rows.filter((r) => r.greetingId && !r.parentOrderId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  for (const top of tops) {
    const gid = top.greetingId!;
    const prev = out.get(gid);
    if (prev) {
      prev.orders += 1;
      continue;
    }
    const part = rows.find((r) => r.parentOrderId === top.id) ?? null;
    const ship = (r: GreetingOrderRow) => r.mode === "ship_to_host";
    const state = part
      ? (mixedHostState([top, part].map((p) => ({ status: p.status as PrintOrderStatus, refundNeeded: p.refundNeeded }))) ??
        hostOrderState(top.status as PrintOrderStatus, top.refundNeeded))
      : hostOrderState(top.status as PrintOrderStatus, top.refundNeeded);
    out.set(gid, {
      state,
      postcards: ship(top) ? 0 : top.quantity,
      packCards: (ship(top) ? top.quantity : 0) + (part && ship(part) ? part.quantity : 0),
      sendDate: top.sendDate,
      orders: 1,
    });
  }
  return out;
}
