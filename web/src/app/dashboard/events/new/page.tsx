import { redirect } from "next/navigation";

// New invitations are made in the guided steps (/new/details, see
// infra/plans/simple-flow.md). Old links and bookmarks land there.
export default function NewEventPage() {
  redirect("/new/details");
}
