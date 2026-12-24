// "Try before you sign up" (/try): a signed-out visitor designs a card, and
// the design is kept in THIS browser until they create an account, then
// replayed through the normal signed-in API (/dashboard/finish-draft).
//
// - One draft per kind, JSON in localStorage (small: text fields + design
//   overrides, a few KB at most).
// - The photo, which can be up to 12 MB, goes to IndexedDB instead: a data
//   URL that size would blow the ~5 MB localStorage quota.
// - Which draft to replay after login rides in sessionStorage, the same way
//   `ev_pending_cohost` carries a co-host invitation through /login.
//
// Pure parts (parse*, finishPath) are tested; storage never throws.

import type { EventInput, GreetingInput, ThemeOverrides } from "./api/host";
import {
  DEFAULT_OWN_CARD_SETTINGS,
  OWN_CARD_CORNERS,
  OWN_CARD_LAYOUTS,
  type OwnCardSettings,
} from "./card/ownCard";

export type TryKind = "greeting" | "holiday" | "quick" | "invite";

const KINDS: readonly TryKind[] = ["greeting", "holiday", "quick", "invite"];

/** A draft older than this is dropped rather than replayed, and deleted
 *  the next time it is read (readDraftRaw). */
export const DRAFT_KEEP_MS = 14 * 24 * 60 * 60 * 1000;

export const PENDING_KEY = "ev_pending_try";
const draftKey = (kind: TryKind) => `rv-try-draft:${kind}`;

export type GreetingDraft = {
  v: 1;
  input: GreetingInput;
  /** True when a photo for this draft is waiting in IndexedDB. */
  hasPhoto: boolean;
  savedAt: number;
};

export type QuickDraft = {
  v: 1;
  category: string;
  ideaId: string | null;
  title: string;
  message: string;
  fromName: string;
  custom: boolean;
  hindi: boolean;
  savedAt: number;
};

/**
 * An invitation in progress: the event form's request body, then (once the
 * host reaches the designer) the card design. Replayed as createEvent, then
 * updateEvent with the design, then the photo and the rendered card image.
 */
export type InviteDraft = {
  v: 1;
  event: EventInput;
  /** The occasion chip (template category) picked on Details. Drafts saved
   *  before 2026-12-23 have none: the design's own category is used then. */
  occasion?: string;
  /** null until the host has opened the card designer. */
  design: { themeOverrides: ThemeOverrides; description: string | null } | null;
  /** Which screen to reopen on (and, after sign-up, to land back on): the
   *  details, the card ("design"), the guest list or Send. See lib/newFlow. */
  step: "details" | "design" | "guests" | "send";
  /** The pasted guest list (lib/newFlow parseGuestLines), added to the event
   *  after sign-up without contacting anyone. */
  guests?: string;
  hasPhoto: boolean;
  /** "Upload my own" on the Card step: the picture waits in IndexedDB
   *  (saveDraftOwnCard), this is its size and how we add the RSVP details.
   *  `use` = the visitor went on from the Upload tab, so after sign-up the
   *  own card (not the designed one) becomes the event's card. */
  ownCard?: DraftOwnCard;
  savedAt: number;
};

export type DraftOwnCard = OwnCardSettings & { width: number; height: number; use: boolean };

/** A stored own-card entry, or undefined when missing or malformed. */
export function parseDraftOwnCard(v: unknown): DraftOwnCard | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const size = (x: unknown) => typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 20000;
  if (!size(o.width) || !size(o.height)) return undefined;
  const pick = <T extends string>(x: unknown, all: readonly T[], d: T): T =>
    typeof x === "string" && (all as readonly string[]).includes(x) ? (x as T) : d;
  const flag = (x: unknown, d: boolean) => (typeof x === "boolean" ? x : d);
  const d = DEFAULT_OWN_CARD_SETTINGS;
  return {
    width: o.width as number,
    height: o.height as number,
    layout: pick(o.layout, OWN_CARD_LAYOUTS, d.layout),
    corner: pick(o.corner, OWN_CARD_CORNERS, d.corner),
    showDate: flag(o.showDate, d.showDate),
    showTime: flag(o.showTime, d.showTime),
    showPlace: flag(o.showPlace, d.showPlace),
    use: o.use === true,
  };
}

export function isTryKind(v: unknown): v is TryKind {
  return typeof v === "string" && (KINDS as readonly string[]).includes(v);
}

function parseJson(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** True when a stored draft's savedAt is past the keep window (or in the
 *  future, a clock that jumped): it is deleted instead of restored. Junk
 *  without a savedAt is left to the parsers, which refuse it. */
export function isExpiredDraft(raw: string | null, now = Date.now()): boolean {
  const v = parseJson(raw);
  if (!v || typeof v.savedAt !== "number") return false;
  return now - v.savedAt >= DRAFT_KEEP_MS || v.savedAt > now + 60_000;
}

function fresh(v: Record<string, unknown>, now: number): boolean {
  return v.v === 1 && typeof v.savedAt === "number" && now - v.savedAt < DRAFT_KEEP_MS && v.savedAt <= now + 60_000;
}

/** A stored greeting draft, or null when missing, malformed or stale. */
export function parseGreetingDraft(raw: string | null, now = Date.now()): GreetingDraft | null {
  const v = parseJson(raw);
  if (!v || !fresh(v, now)) return null;
  const input = v.input as Record<string, unknown> | undefined;
  if (!input || typeof input !== "object" || typeof input.title !== "string") return null;
  return { v: 1, input: input as unknown as GreetingInput, hasPhoto: v.hasPhoto === true, savedAt: v.savedAt as number };
}

/** A stored Quick greeting draft, or null when missing, malformed or stale. */
export function parseQuickDraft(raw: string | null, now = Date.now()): QuickDraft | null {
  const v = parseJson(raw);
  if (!v || !fresh(v, now)) return null;
  const str = (x: unknown) => (typeof x === "string" ? x : null);
  const category = str(v.category);
  if (!category) return null;
  return {
    v: 1,
    category,
    ideaId: str(v.ideaId),
    title: str(v.title) ?? "",
    message: str(v.message) ?? "",
    fromName: str(v.fromName) ?? "",
    custom: v.custom === true,
    hindi: v.hindi === true,
    savedAt: v.savedAt as number,
  };
}

/** A stored invitation draft, or null when missing, malformed or stale. */
export function parseInviteDraft(raw: string | null, now = Date.now()): InviteDraft | null {
  const v = parseJson(raw);
  if (!v || !fresh(v, now)) return null;
  const event = v.event as Record<string, unknown> | undefined;
  if (!event || typeof event !== "object") return null;
  if (typeof event.title !== "string" || typeof event.startsAt !== "string" || typeof event.timezone !== "string") {
    return null;
  }
  if (Number.isNaN(new Date(event.startsAt).getTime())) return null;
  const d = v.design as Record<string, unknown> | null | undefined;
  const design =
    d && typeof d === "object" && d.themeOverrides && typeof d.themeOverrides === "object"
      ? {
          themeOverrides: d.themeOverrides as ThemeOverrides,
          description: typeof d.description === "string" ? d.description : null,
        }
      : null;
  return {
    v: 1,
    event: event as unknown as EventInput,
    design,
    ...(typeof v.occasion === "string" && /^[a-z0-9_-]{1,40}$/.test(v.occasion) ? { occasion: v.occasion } : {}),
    step: v.step === "design" || v.step === "guests" || v.step === "send" ? v.step : "details",
    ...(typeof v.guests === "string" && v.guests.trim() ? { guests: v.guests.slice(0, 50_000) } : {}),
    hasPhoto: v.hasPhoto === true,
    ...(parseDraftOwnCard(v.ownCard) ? { ownCard: parseDraftOwnCard(v.ownCard) } : {}),
    savedAt: v.savedAt as number,
  };
}

export type InviteDraftPatch = Partial<Omit<InviteDraft, "v" | "savedAt" | "ownCard">> & {
  ownCard?: InviteDraft["ownCard"] | null;
};

/**
 * The stored invitation draft with a patch merged in (the /new steps save
 * through this). Needs an event (Details has been filled in) unless the patch
 * carries one. The occasion is kept across steps that don't send it.
 */
export function mergeInviteDraft(current: InviteDraft | null, patch: InviteDraftPatch, now = Date.now()): InviteDraft | null {
  const event = patch.event ?? current?.event;
  if (!event) return null;
  const occasion = patch.occasion ?? current?.occasion;
  const guests = patch.guests ?? current?.guests;
  // null removes it.
  const ownCard = patch.ownCard !== undefined ? patch.ownCard : current?.ownCard;
  return {
    v: 1,
    event,
    ...(occasion ? { occasion } : {}),
    design: patch.design !== undefined ? patch.design : (current?.design ?? null),
    step: patch.step ?? current?.step ?? "details",
    hasPhoto: patch.hasPhoto ?? current?.hasPhoto ?? false,
    ...(guests ? { guests } : {}),
    ...(ownCard ? { ownCard } : {}),
    savedAt: now,
  };
}

/** Where /login sends a new account that has a draft waiting. */
export function finishPath(kind: TryKind): string {
  return `/dashboard/finish-draft?kind=${kind}`;
}

/** The /try editor a kind lives in (the "back to my design" link). */
export function tryPath(kind: TryKind): string {
  if (kind === "invite") return "/new/details";
  return kind === "quick" ? "/try/quick" : kind === "holiday" ? "/try/greeting?holiday=1" : "/try/greeting";
}

// --- localStorage --------------------------------------------------------

/** The stored draft, or null. An expired one is deleted here (with its
 *  photo), so an old test draft never comes back on a later visit. */
export function readDraftRaw(kind: TryKind, now = Date.now()): string | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(draftKey(kind));
  } catch {
    return null;
  }
  if (raw && isExpiredDraft(raw, now)) {
    clearDraft(kind);
    return null;
  }
  return raw;
}

/** False when storage is blocked or full; the editor keeps working either way. */
export function writeDraft(kind: TryKind, draft: GreetingDraft | QuickDraft | InviteDraft): boolean {
  markDraftSeen(kind);
  try {
    window.localStorage.setItem(draftKey(kind), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(kind: TryKind): void {
  try {
    window.localStorage.removeItem(draftKey(kind));
  } catch {
    // nothing to clear
  }
  void deleteDraftPhoto(kind);
  if (kind === "invite") void deleteDraftOwnCard();
}

// --- "Continuing your saved draft" (sessionStorage) ------------------------
//
// A draft found when a try page opens in a tab that hasn't touched it yet was
// left by an EARLIER visit: the page says so ("Continuing your saved draft
// from <date>", Start over). Once this tab has seen or written the draft, the
// later /new steps open it without the notice: that is the same visit.

const seenKey = (kind: TryKind) => `rv-try-seen:${kind}`;

/** True when this tab has already opened or written the kind's draft. */
export function draftSeenThisVisit(kind: TryKind): boolean {
  try {
    return window.sessionStorage.getItem(seenKey(kind)) === "1";
  } catch {
    return true; // no sessionStorage: no notice rather than one on every step
  }
}

export function markDraftSeen(kind: TryKind): void {
  try {
    window.sessionStorage.setItem(seenKey(kind), "1");
  } catch {
    // nothing to remember
  }
}

/** savedAt of a draft left by an earlier visit (show the notice), else null.
 *  Read once when the page opens, BEFORE anything writes the draft. */
export function restoredDraftSavedAt(kind: TryKind, now = Date.now()): number | null {
  if (draftSeenThisVisit(kind)) return null;
  const v = parseJson(readDraftRaw(kind, now));
  return v && fresh(v, now) ? (v.savedAt as number) : null;
}

/**
 * "Start over": delete the kind's draft (and its photo / own card) and wait
 * for IndexedDB, so a reload that follows finds nothing. The Hindi switch is
 * the visitor's own setting and is left alone; the form comes back on its
 * defaults (English words, the first occasion).
 */
export async function startOverDraft(kind: TryKind): Promise<void> {
  try {
    window.localStorage.removeItem(draftKey(kind));
  } catch {
    // nothing to clear
  }
  markDraftSeen(kind);
  await Promise.all([deleteDraftPhoto(kind), kind === "invite" ? deleteDraftOwnCard() : Promise.resolve()]);
}

// --- pending replay (sessionStorage) ---------------------------------------

export function setPendingTry(kind: TryKind): void {
  try {
    window.sessionStorage.setItem(PENDING_KEY, kind);
  } catch {
    // Storage blocked: after login they land on the dashboard, draft intact.
  }
}

/** The kind waiting to be replayed after login, without clearing it. */
export function peekPendingTry(): TryKind | null {
  try {
    const v = window.sessionStorage.getItem(PENDING_KEY);
    return isTryKind(v) ? v : null;
  } catch {
    return null;
  }
}

export function clearPendingTry(): void {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // nothing to clear
  }
}

// --- the photo (IndexedDB) -----------------------------------------------

const DB_NAME = "rv-try";
const STORE = "photos";

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => {
        resolve(req.result);
        db.close();
      };
      req.onerror = () => {
        resolve(null);
        db.close();
      };
    } catch {
      resolve(null);
      db.close();
    }
  });
}

export async function saveDraftPhoto(kind: TryKind, blob: Blob): Promise<boolean> {
  return (await tx("readwrite", (s) => s.put(blob, kind))) !== null;
}

export async function loadDraftPhoto(kind: TryKind): Promise<Blob | null> {
  const v = await tx<unknown>("readonly", (s) => s.get(kind));
  return v instanceof Blob ? v : null;
}

export async function deleteDraftPhoto(kind: TryKind): Promise<void> {
  await tx("readwrite", (s) => s.delete(kind));
}

// The invitation's own uploaded card, beside its photo in the same store.
const OWN_CARD_KEY = "invite:own-card";

export async function saveDraftOwnCard(blob: Blob): Promise<boolean> {
  return (await tx("readwrite", (s) => s.put(blob, OWN_CARD_KEY))) !== null;
}

export async function loadDraftOwnCard(): Promise<Blob | null> {
  const v = await tx<unknown>("readonly", (s) => s.get(OWN_CARD_KEY));
  return v instanceof Blob ? v : null;
}

export async function deleteDraftOwnCard(): Promise<void> {
  await tx("readwrite", (s) => s.delete(OWN_CARD_KEY));
}
