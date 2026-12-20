"use client";

import { QuickShare } from "./quick-share";

// The screen itself lives in quick-share.tsx so the signed-out /try/quick
// page can render the same thing (see QuickShare).
export default function QuickSharePage() {
  return <QuickShare />;
}
