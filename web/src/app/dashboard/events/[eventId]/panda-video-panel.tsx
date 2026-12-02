"use client";

import { Video } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ExtraPanel } from "../../extra-panel";
import { PRESS } from "../../palette";

/** A pointer to the free panda video maker, prefilled from this event. */
export function PandaVideoPanel({ eventId }: { eventId: string }) {
  return (
    <ExtraPanel
      title="Panda video"
      icon={Video}
      hue="amber"
      description="A video of our pandas reading your invitation aloud — free, ready for WhatsApp."
    >
      <p className="mb-4 text-sm text-zinc-500">
        Pick a panda clip and a voice; your wishes are prefilled from this event and read aloud over the clip with soft
        music underneath.
      </p>
      <Link href={`/dashboard/panda-video?eventId=${eventId}`}>
        <Button variant="outline" className={cn("min-h-10 rounded-full font-bold", PRESS)}>
          <Video className="size-4" />
          Make a panda video
        </Button>
      </Link>
    </ExtraPanel>
  );
}
