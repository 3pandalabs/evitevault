import { redirect } from "next/navigation";

// /new on its own starts at the first step.
export default function NewInviteIndex() {
  redirect("/new/details");
}
