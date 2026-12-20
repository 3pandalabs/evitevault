import { env } from "../../env.js";
import { adminStanding } from "../testMode/index.js";
import { freeOnlyUser } from "../market/access.js";
import { featureMode, priceCents, videoInvitesVisibleTo } from "./policy.js";

/**
 * Whether this signed-in account sees and can use video invites, computed on
 * the SERVER from VIDEO_INVITES and the database role (never the JWT). The web
 * reads it from /auth/me `features.videoInvites`; the host routes 404 when it
 * is false, exactly as if the feature were off.
 */
export async function videoInvitesVisible(userId: string): Promise<boolean> {
  const mode = featureMode(env.VIDEO_INVITES);
  if (mode === "off") return false;
  // Free-only market (India): visible only while a free tier exists; the
  // routes hide and refuse every paid tier (videoInviteFreeOnly).
  if ((await freeOnlyUser(userId)) && !freeTierExists()) return false;
  if (mode === "on") return true;
  return videoInvitesVisibleTo(mode, await adminStanding(userId));
}

/** Whether this host may only use free tiers (free-only market). */
export async function videoInviteFreeOnly(userId: string): Promise<boolean> {
  return freeOnlyUser(userId);
}

/** Whether any tier is priced at 0 (only Simple can be: Pro is never free). */
export function freeTierExists(): boolean {
  return priceCents("simple", env.VIDEO_INVITE_PRICE_SIMPLE_CENTS) === 0;
}
