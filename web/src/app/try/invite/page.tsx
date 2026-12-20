import { redirect } from "next/navigation";

// The signed-out invitation editor became the /new steps (same local draft,
// lib/tryDraft "invite"), so old links and ads land there.
export default async function TryInvitePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Keep utm_* so lib/attribution still sees where the visit came from.
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    if (k.startsWith("utm_") && typeof v === "string") params.set(k, v);
  }
  const qs = params.toString();
  redirect(qs ? `/new/details?${qs}` : "/new/details");
}
