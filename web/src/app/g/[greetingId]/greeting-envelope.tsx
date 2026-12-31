"use client";

import { useEffect, useRef, useState } from "react";
import { burstConfetti } from "../../dashboard/studio";

// The tap-to-open envelope a greeting recipient sees first (2026-12-31). Unlike
// the invitation's EnvelopeIntro, a greeting first invites the tap, and opens by
// itself after AUTO_OPEN_MS if nobody taps. Shown once per browser session per
// greeting, never for reduced motion, and without JS the card underneath is
// already fully rendered (this only overlays it).
const AUTO_OPEN_MS = 1000;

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
    // Opens by itself after a moment if nobody taps it.
    const auto = window.setTimeout(() => setPhase((p) => (p === "closed" ? "opening" : p)), AUTO_OPEN_MS);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(auto);
    };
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

  if (phase === "hidden") return null;
  if (phase === "gone") return <Celebration title={title} />;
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
          className="absolute left-1/2 top-[58%] z-[4] flex h-[72px] w-[72px] items-center justify-center rounded-2xl p-1 shadow-lg"
          style={{
            transform: "translate(-50%,-50%)",
            background: "radial-gradient(circle at 35% 30%, #ffe08a, #e8a317)",
            animation: opening ? "rv-genv-seal 0.3s ease forwards" : undefined,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="RsvpVault" width={64} height={64} className="h-16 w-16 rounded-xl" />
        </span>
      </button>

      <p className="text-sm font-bold text-white">
        RsvpVault <span className="font-semibold text-amber-300">by 3PandaLabs</span>
      </p>
    </div>
  );
}

// After the envelope opens: fireworks over the page for a few seconds and the
// greeting's title as a banner that pops in, then both fade away so the card
// underneath is all that stays. Pointer events pass through to the page.
function Celebration({ title }: { title: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth;
    const H = window.innerHeight;
    c.width = W * dpr;
    c.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const COLS = ["#ffd76a", "#ff9ad5", "#8be9ff", "#b69cff", "#ffffff", "#7dffb2"];
    type P = { x: number; y: number; vx: number; vy: number; life: number; col: string };
    const parts: P[] = [];
    const firework = () => {
      const cx = W * (0.15 + Math.random() * 0.7);
      const cy = H * (0.12 + Math.random() * 0.35);
      const col = COLS[Math.floor(Math.random() * COLS.length)];
      for (let i = 0; i < 60; i++) {
        const a = (Math.PI * 2 * i) / 60;
        const sp = 1.5 + Math.random() * 3;
        parts.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, col });
      }
    };
    const timers: number[] = [];
    for (let i = 0; i < 12; i++) timers.push(window.setTimeout(firework, i * 450));
    let raf = 0;
    const frame = () => {
      ctx.clearRect(0, 0, W, H);
      for (let j = parts.length - 1; j >= 0; j--) {
        const p = parts[j];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.03;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.life -= 0.012;
        if (p.life <= 0) {
          parts.splice(j, 1);
          continue;
        }
        ctx.globalAlpha = Math.min(1, p.life);
        ctx.fillStyle = p.col;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    timers.push(window.setTimeout(() => setDone(true), 8000));
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  if (done) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[55]">
      <style>{`
        @keyframes rv-cel-banner { 0% { opacity: 0; transform: translateY(-30px) scale(.6); } 12% { opacity: 1; transform: translateY(0) scale(1.08); }
          18% { transform: scale(1); } 80% { opacity: 1; } 100% { opacity: 0; transform: translateY(-10px); } }
        @keyframes rv-cel-shine { to { background-position: 200% center; } }
        @keyframes rv-cel-out { 85% { opacity: 1; } 100% { opacity: 0; } }
      `}</style>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" style={{ animation: "rv-cel-out 8s linear forwards" }} />
      <div className="absolute inset-x-0 top-[8%] flex justify-center px-4" style={{ animation: "rv-cel-banner 6s ease forwards" }}>
        <span className="rounded-2xl px-5 py-3 shadow-2xl" style={{ backgroundColor: "rgba(20,13,51,.88)" }}>
        <span
          className="block text-center text-3xl font-black sm:text-5xl"
          style={{
            background: "linear-gradient(90deg,#ffe08a,#ffc23d,#ff9ad5,#ffe08a) 0 0 / 200% auto",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
            filter: "drop-shadow(0 2px 6px rgba(42,22,96,.55))",
            animation: "rv-cel-shine 2.5s linear infinite",
          }}
        >
          {title}
        </span>
        </span>
      </div>
    </div>
  );
}
