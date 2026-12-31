"use client";

import { useEffect, useState } from "react";
import { burstConfetti } from "../../dashboard/studio";

// The tap-to-open envelope a greeting recipient sees first (2026-12-31). Unlike
// the invitation's EnvelopeIntro (which opens by itself), a greeting waits for
// the tap: opening it is the moment. Shown once per browser session per
// greeting, never for reduced motion, and without JS the card underneath is
// already fully rendered (this only overlays it).
export function GreetingEnvelope({ greetingId, title, from }: { greetingId: string; title: string; from: string | null }) {
  const [phase, setPhase] = useState<"hidden" | "closed" | "opening" | "gone">("hidden");

  useEffect(() => {
    const key = `rv_greeting_envelope_${greetingId}`;
    let seen = false;
    try {
      seen = sessionStorage.getItem(key) === "1";
    } catch {
      // Private mode / blocked storage: just show it.
    }
    if (seen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const raf = requestAnimationFrame(() => setPhase("closed"));
    return () => cancelAnimationFrame(raf);
  }, [greetingId]);

  useEffect(() => {
    if (phase !== "opening") return;
    try {
      sessionStorage.setItem(`rv_greeting_envelope_${greetingId}`, "1");
    } catch {
      // ignore
    }
    const t1 = window.setTimeout(() => burstConfetti(), 900);
    const t2 = window.setTimeout(() => setPhase("gone"), 1700);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [phase, greetingId]);

  if (phase === "hidden" || phase === "gone") return null;
  const opening = phase === "opening";

  return (
    <div
      className="rv-greet-env fixed inset-0 z-[55] flex flex-col items-center justify-center gap-6 px-4"
      style={{
        background: "radial-gradient(120% 80% at 50% 0%, #3b1d7a 0%, #1a1040 50%, #0a0720 100%)",
        animation: opening ? "rv-genv-fade 0.6s ease 1.1s forwards" : undefined,
      }}
    >
      <style>{`
        @keyframes rv-genv-flap { to { transform: rotateX(180deg); } }
        @keyframes rv-genv-card { to { transform: translateY(-58%); } }
        @keyframes rv-genv-fade { to { opacity: 0; visibility: hidden; } }
        @keyframes rv-genv-bob { 0%,100% { transform: translateY(0) rotate(-1deg); } 50% { transform: translateY(-8px) rotate(1deg); } }
        @keyframes rv-genv-seal { to { opacity: 0; transform: translate(-50%,-50%) scale(1.6); } }
        @media (prefers-reduced-motion: reduce) { .rv-greet-env { display: none !important; } }
      `}</style>

      <p className="text-center text-lg font-semibold text-amber-200">
        You&apos;ve got a greeting 💌
        <span className="mt-1 block text-sm font-normal text-violet-200">
          {from ? `From ${from} · ` : ""}Tap the envelope to open it
        </span>
      </p>

      <button
        type="button"
        onClick={() => setPhase("opening")}
        disabled={opening}
        aria-label="Open the greeting"
        className="relative cursor-pointer rounded-lg border-0 bg-transparent p-0 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-8 focus-visible:outline-amber-300"
        style={{
          width: "min(80vw, 320px)",
          height: "min(53vw, 214px)",
          perspective: "900px",
          animation: opening ? undefined : "rv-genv-bob 2.4s ease-in-out infinite",
        }}
      >
        <span className="absolute inset-0 rounded-lg shadow-2xl" style={{ backgroundColor: "#c8324f" }} />
        {/* The card inside, rising out as the flap opens. */}
        <span
          className="absolute inset-x-[7%] top-[8%] bottom-[6%] z-[1] flex items-center justify-center rounded-md px-3 text-center"
          style={{
            backgroundColor: "#fff8e7",
            color: "#7a2440",
            animation: opening ? "rv-genv-card 0.8s cubic-bezier(.2,.8,.2,1) 0.4s forwards" : undefined,
          }}
        >
          <span className="line-clamp-2 text-base font-extrabold">{title}</span>
        </span>
        {/* Front pocket. */}
        <span
          className="absolute inset-0 z-[2] rounded-lg"
          style={{ backgroundColor: "#e0435f", clipPath: "polygon(0 0, 50% 55%, 100% 0, 100% 100%, 0 100%)" }}
        />
        <span
          className="absolute inset-0 z-[2] rounded-lg"
          style={{ backgroundColor: "#d23a56", clipPath: "polygon(0 100%, 50% 48%, 100% 100%)" }}
        />
        {/* Flap. */}
        <span
          className="absolute inset-x-0 top-0 h-[58%] origin-top"
          style={{
            zIndex: opening ? 0 : 3,
            backgroundColor: "#f0506d",
            clipPath: "polygon(0 0, 100% 0, 50% 100%)",
            animation: opening ? "rv-genv-flap 0.55s ease forwards" : undefined,
          }}
        />
        {/* Seal. */}
        <span
          className="absolute left-1/2 top-[58%] z-[4] flex h-16 w-16 items-center justify-center rounded-full text-3xl shadow-lg"
          style={{
            transform: "translate(-50%,-50%)",
            background: "radial-gradient(circle at 35% 30%, #ffe08a, #e8a317)",
            animation: opening ? "rv-genv-seal 0.3s ease forwards" : undefined,
          }}
        >
          🐼
        </span>
      </button>

      <p className="text-sm font-bold text-white">
        RsvpVault <span className="font-semibold text-amber-300">by 3PandaLabs</span>
      </p>
    </div>
  );
}
