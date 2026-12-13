// "Save for later" on the print pages (events and holiday cards): the host's
// choices (who is mailed, hand-out packs, date, back message, ship-to) kept
// in this browser's localStorage until they come back, order, or start over.
// On this device only; nothing is sent to the server. Pure parsing here
// (tested); the storage calls are thin wrappers that never throw.

export type PrintOrientation = "print-6x9" | "print-6x9-landscape";

export type PrintShipTo = {
  name: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
};

export type PrintDraft = {
  v: 1;
  savedAt: string;
  /** People set to "Mail it". */
  mailIt: string[];
  /** Everyone who could be mailed when saved: people added since get the default. */
  known: string[];
  packOn: boolean;
  qtyText: string;
  backMessage: string;
  sendDate: string;
  arriveBy: string;
  orientation: PrintOrientation;
  ship: PrintShipTo;
};

export function printDraftKey(kind: "event" | "greeting", id: string): string {
  return `rv-print-draft:${kind}:${id}`;
}

const isStr = (x: unknown): x is string => typeof x === "string";
const isStrArr = (x: unknown): x is string[] => Array.isArray(x) && x.every(isStr);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A stored draft, or null when missing or not ours. Past dates move to today (send) or are dropped (arrive by). */
export function parsePrintDraft(raw: string | null, today: string): PrintDraft | null {
  if (!raw) return null;
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!d || typeof d !== "object" || d.v !== 1) return null;
  const s = d.ship as Record<string, unknown> | undefined;
  const shipOk = !!s && ["name", "addressLine1", "addressLine2", "city", "region", "postalCode"].every((k) => isStr(s[k]));
  if (
    !isStr(d.savedAt) ||
    !isStrArr(d.mailIt) ||
    !isStrArr(d.known) ||
    typeof d.packOn !== "boolean" ||
    !isStr(d.qtyText) ||
    !isStr(d.backMessage) ||
    !isStr(d.sendDate) ||
    !isStr(d.arriveBy) ||
    (d.orientation !== "print-6x9" && d.orientation !== "print-6x9-landscape") ||
    !shipOk
  )
    return null;
  const sendDate = DATE.test(d.sendDate) && d.sendDate >= today ? d.sendDate : today;
  const arriveBy = DATE.test(d.arriveBy) && d.arriveBy >= today ? d.arriveBy : "";
  return { ...(d as unknown as PrintDraft), sendDate, arriveBy };
}

/**
 * Who is "Mail it" after coming back: saved choices for people still mailable,
 * and the default (Mail it, when mailing is on) for anyone added since.
 */
export function restoreMailIt(draft: PrintDraft, readyIds: readonly string[], mailAvailable: boolean): Set<string> {
  if (!mailAvailable) return new Set();
  const chosen = new Set(draft.mailIt);
  const known = new Set(draft.known);
  return new Set(readyIds.filter((id) => chosen.has(id) || !known.has(id)));
}

export function loadPrintDraft(key: string, today: string): PrintDraft | null {
  try {
    return parsePrintDraft(window.localStorage.getItem(key), today);
  } catch {
    return null;
  }
}

/** False when the browser refuses (private mode, storage full). */
export function savePrintDraft(key: string, draft: PrintDraft): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearPrintDraft(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // nothing to clear
  }
}
