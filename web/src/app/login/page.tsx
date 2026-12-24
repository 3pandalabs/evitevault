"use client";

import { Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import Link from "next/link";
import { API_URL } from "@/lib/api/browser";
import { Turnstile, type TurnstileHandle } from "@/components/Turnstile";
import { setTokens } from "@/lib/api/host";
import { STICKER } from "@/app/dashboard/palette";
import { StudioBackdrop } from "@/app/dashboard/studio";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { WordmarkName, WordmarkTag } from "@/components/Wordmark";
import { geistSans } from "@/lib/fonts";
import { storedUtm } from "@/lib/attribution";
import { signupRefFields } from "@/lib/referral";
import { finishPath, peekPendingTry } from "@/lib/tryDraft";

// useSearchParams needs a Suspense boundary on a prerendered page.
export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const router = useRouter();
  // Opens on "Create an account" for ?mode=register (the create / try
  // buttons) and whenever a signed-out draft is waiting (lib/tryDraft), unless
  // the link asked for ?mode=login ("I have an account"). Sign in stays one
  // tap away either way (the switch under the form).
  const params = useSearchParams();
  const [mode, setMode] = useState<"login" | "register">(() => {
    const asked = params?.get("mode");
    if (asked === "login") return "login";
    return asked === "register" || peekPendingTry() ? "register" : "login";
  });
  // A design made on /try is waiting to be saved to the new account. Client
  // only (the Suspense boundary above), so sessionStorage is readable here.
  const [pendingTry] = useState(() => peekPendingTry());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Turnstile token, only for registration (login isn't gated).
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`${API_URL}/auth/${mode === "login" ? "login" : "register"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          mode === "login"
            ? { email, password }
            : {
                email,
                password,
                displayName,
                ...storedUtm(),
                // Referral code (first ?ref= seen, 30 days) + random device id; no reward to the user.
                ...signupRefFields(),
                ...(turnstileToken ? { "cf-turnstile-response": turnstileToken } : {}),
              },
        ),
      });

      if (!res.ok) {
        // The register endpoint answers 409 for an address that already exists
        // without confirming it — keep the copy equally uninformative here.
        setError(
          mode === "login"
            ? "Incorrect email or password."
            : "Couldn't create that account. Try signing in instead.",
        );
        // The form stays mounted; a Turnstile token is single-use, so get a
        // fresh one before they retry.
        turnstileRef.current?.reset();
        return;
      }

      const data = (await res.json()) as { accessToken: string; refreshToken: string };
      setTokens(data.accessToken, data.refreshToken);
      // A co-host invitation opened while signed out waits here (see
      // /cohost); go back to it instead of the dashboard.
      let next = "/dashboard";
      try {
        const pending = sessionStorage.getItem("ev_pending_cohost");
        if (pending && /^[0-9a-f-]{36}$/i.test(pending)) next = `/cohost?token=${pending}`;
      } catch {
        // Storage blocked: the dashboard is the right fallback.
      }
      // A design made signed-out on /try: save it to the account and open it.
      const tryKind = peekPendingTry();
      if (next === "/dashboard" && tryKind) next = finishPath(tryKind);
      router.push(next);
    } catch {
      setError("Couldn't reach the server. Please try again.");
      turnstileRef.current?.reset();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className={`flex min-h-screen flex-col items-center justify-center px-6 relative isolate ${geistSans.className}`}
    >
      <StudioBackdrop />
      <span className="mb-8 inline-flex items-center rounded-full border border-zinc-200 bg-white px-5 py-2 shadow-sm">
        <Link href="/" className="text-lg font-semibold text-zinc-900">
          <WordmarkName />
        </Link>
        <WordmarkTag />
      </span>

      <Card className={`w-full max-w-sm ${STICKER}`}>
        <CardHeader>
          <CardTitle className="text-zinc-900">
            {mode === "login" ? "Sign in" : "Create an account"}
          </CardTitle>
          <CardDescription className="text-zinc-500">
            {pendingTry
              ? "Your design is saved. Sign up free (or sign in) and it's waiting in your account, ready to download and send."
              : "Host events and track RSVPs on RsvpVault."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            {mode === "register" ? (
              <div className="space-y-1.5">
                <Label htmlFor="name" className="text-zinc-700">
                  Your name
                </Label>
                <Input
                  id="name"
                  className="rounded-lg border-zinc-300 focus-visible:ring-zinc-400"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  autoComplete="name"
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="email" className="text-zinc-700">
                Email
              </Label>
              <Input
                id="email"
                type="email"
                required
                className="rounded-lg border-zinc-300 focus-visible:ring-zinc-400"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor="password" className="text-zinc-700">
                  Password
                </Label>
                {/* Only on the sign-in tab: offering a reset to someone
                    creating an account makes no sense. */}
                {mode === "login" ? (
                  <Link
                    href={`/forgot-password${email ? `?email=${encodeURIComponent(email)}` : ""}`}
                    className="text-xs text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline"
                  >
                    Forgot password?
                  </Link>
                ) : null}
              </div>
              <PasswordInput
                id="password"
                required
                minLength={10}
                className="rounded-lg border-zinc-300 focus-visible:ring-zinc-400"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
              />
              {mode === "register" ? (
                <p className="text-xs text-zinc-500">At least 10 characters.</p>
              ) : null}
            </div>

            {/* Bot protection on sign-up only. Renders nothing when no sitekey
                is configured (local dev). */}
            {mode === "register" ? (
              <Turnstile ref={turnstileRef} action="signup" onToken={setTurnstileToken} />
            ) : null}

            {error ? (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            ) : null}

            <Button
              type="submit"
              className="w-full rounded-full bg-gradient-to-r from-violet-600 to-rose-600 hover:opacity-90"
              disabled={submitting}
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
              {mode === "login" ? "Sign in" : "Create account"}
            </Button>
            {/* Consent at sign-up (incl. India's DPDP Act notice, in the privacy policy). */}
            {mode === "register" ? (
              <p className="text-center text-xs text-zinc-500">
                By creating an account you agree to our{" "}
                <Link href="/terms" className="font-medium text-zinc-700 underline hover:text-zinc-900">
                  Terms
                </Link>{" "}
                and consent to the use of your information as described in our{" "}
                <Link href="/privacy" className="font-medium text-zinc-700 underline hover:text-zinc-900">
                  Privacy Policy
                </Link>
                .
              </p>
            ) : null}
          </form>

          <button
            type="button"
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setError(null);
              // The widget unmounts/remounts across the toggle; drop any token
              // captured from the previous render.
              setTurnstileToken(null);
            }}
            className="mt-2 min-h-11 w-full text-center text-sm text-zinc-600 hover:text-zinc-900"
          >
            {mode === "login" ? "Need an account? Create one" : "Already have an account? Sign in"}
          </button>
        </CardContent>
      </Card>
    </div>
  );
}
