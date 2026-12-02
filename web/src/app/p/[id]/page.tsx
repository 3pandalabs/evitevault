import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Volume2 } from "lucide-react";
import { fetchPublicPandaVideo } from "@/lib/api/public";
import { CATEGORY_LABELS } from "@/lib/templateCategories";

// The one public page a panda video export has — where the host's "Copy link"
// / share button points, so a guest can watch without downloading a file. The
// video's own id is the whole credential, the same security shape as an
// event's slug and a greeting's id (CLAUDE.md).

type PageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const video = await fetchPublicPandaVideo(id);
  if (!video) return { title: "Video not found" };

  return {
    title: `A panda video greeting — ${CATEGORY_LABELS[video.category] ?? "RsvpVault"}`,
    description: "Wishes read aloud over a panda clip, made with RsvpVault.",
    // Unlisted by design: the id is the only credential, so it must never end
    // up in a search index — same rule as /e/[slug] and /g/[greetingId].
    robots: { index: false, follow: false },
  };
}

export default async function PandaVideoPage({ params }: PageProps) {
  const { id } = await params;
  const video = await fetchPublicPandaVideo(id);
  if (!video) notFound();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="relative overflow-hidden rounded-3xl shadow-2xl">
          <video src={video.videoUrl} controls autoPlay playsInline className="aspect-[9/16] w-full bg-black object-contain" />
          <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-xs font-semibold text-white">
            <Volume2 className="size-3" /> Sound on
          </span>
        </div>
        <p className="mt-6 text-center text-sm text-zinc-400">
          Made with{" "}
          <Link href="/" className="font-semibold text-white underline underline-offset-2">
            RsvpVault
          </Link>{" "}
          — make your own panda video in minutes, free.
        </p>
      </div>
    </main>
  );
}
