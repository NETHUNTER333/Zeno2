import React, { useState, useEffect, useRef } from "react";
import { Check, Eye, EyeOff } from "lucide-react";

import { GoogleSignInButton } from "../GoogleSignInButton";
import { UserAccountStore } from "../../lib/userAccountStore";
import {
  getPendingReferral,
  captureInboundReferral,
  PendingReferralInfo,
} from "../../lib/referralClient";
import { apiFetch } from "../../lib/apiBase";
import { auth } from "../../lib/firebase";
import { recordUserLegalConsent } from "../LegalAndInfoPages";

interface Signup1Props {
  heading?: string;
  logo?: {
    url: string;
    src: string;
    alt: string;
    title?: string;
  };
  signupText?: string;
  googleText?: string;
  loginText?: string;
  loginUrl?: string;
  isDark?: boolean;
  onSuccess?: () => void;
}

const Signup1 = ({
  heading = "Create account",
  signupText = "Create account",
  googleText = "Continue with Google",
  loginText = "Already have an account?",
  isDark = true,
  onSuccess,
}: Signup1Props) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoginMode, setIsLoginMode] = useState(true);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const consentAcceptedRef = useRef(false);
  const checkboxRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  const [pendingReferral, setPendingReferral] = useState<PendingReferralInfo | null>(() =>
    getPendingReferral()
  );

  useEffect(() => {
    let cancelled = false;

    async function detectAndVerifyReferral() {
      try {
        let targetCode = "";
        if (typeof window !== "undefined") {
          const urlParams = new URLSearchParams(window.location.search);
          const qRef = urlParams.get("ref");
          if (qRef && qRef.trim()) {
            targetCode = qRef.trim();
          } else {
            const rawRef =
              localStorage.getItem("ref") || localStorage.getItem("kinich_pending_ref_code");
            if (rawRef) {
              try {
                const parsed = JSON.parse(rawRef);
                targetCode = parsed?.code || rawRef;
              } catch {
                targetCode = rawRef;
              }
            }
          }
        }

        const captured = await captureInboundReferral();
        const codeToValidate = targetCode || captured?.code;

        if (cancelled) return;

        if (codeToValidate) {
          setIsLoginMode(false);
          const res = await apiFetch(
            `/api/referral/validate/${encodeURIComponent(codeToValidate)}`
          );
          if (res.ok && !cancelled) {
            const data = await res.json();
            if (data.valid) {
              setPendingReferral({
                code: data.code || codeToValidate,
                referrerName: data.referrerName,
                capturedAt: Date.now(),
              });
            }
          }
        }
      } catch {
        // Silent — referral lookup is optional.
      }
    }

    detectAndVerifyReferral();
    return () => {
      cancelled = true;
    };
  }, []);

  const isConsentChecked = () =>
    consentAccepted || consentAcceptedRef.current || Boolean(checkboxRef.current?.checked);

  const switchMode = (nextLoginMode: boolean) => {
    setError(null);
    setResetSuccess(null);
    setNotice(null);
    setIsLoginMode(nextLoginMode);
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!isConsentChecked()) {
      setError("Confirm you are 18+ and accept the Terms to continue.");
      return;
    }
    if (!cleanEmail || !password) return;
    try {
      setLoading(true);
      setError(null);
      setResetSuccess(null);
      if (isLoginMode) {
        await UserAccountStore.loginWithEmail(cleanEmail, password);
      } else {
        await UserAccountStore.signUp(cleanEmail, password);
      }
      await recordUserLegalConsent(
        auth.currentUser?.uid,
        isLoginMode ? "email_login" : "email_signup"
      );
      if (onSuccess) onSuccess();
    } catch (err: any) {
      const code = err?.code || "";
      if (code === "auth/invalid-credential" || code === "auth/wrong-password") {
        setError("Incorrect email or password.");
      } else if (code === "auth/user-not-found") {
        try {
          await UserAccountStore.signUp(cleanEmail, password);
          await recordUserLegalConsent(auth.currentUser?.uid, "email_signup");
          if (onSuccess) onSuccess();
          return;
        } catch {
          setError("No account found. Switch to create account.");
        }
      } else if (code === "auth/weak-password") {
        setError("Password must be at least 6 characters.");
      } else {
        setError(err?.message || "Sign-in failed. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setResetSuccess(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Enter your email address first to reset your password.");
      return;
    }
    try {
      setResetLoading(true);
      await UserAccountStore.resetPassword(trimmedEmail);
      setResetSuccess(`Password reset link sent to ${trimmedEmail}.`);
    } catch (err: any) {
      const code = err?.code || "";
      if (code === "auth/user-not-found") {
        setError("No account found with this email.");
      } else if (code === "auth/invalid-email") {
        setError("Enter a valid email address.");
      } else {
        setError(err?.message || "Could not send reset email.");
      }
    } finally {
      setResetLoading(false);
    }
  };

  const checkConsentBeforeGoogle = () => {
    if (!isConsentChecked()) {
      setError("Confirm you are 18+ and accept the Terms to continue.");
      return false;
    }
    setError(null);
    setNotice(null);
    setResetSuccess(null);
    return true;
  };

  const navigateRoute = (path: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    window.dispatchEvent(new CustomEvent("kinich-navigate-route", { detail: { path } }));
  };

  const pageTone = isDark ? "bg-black text-white" : "bg-white text-black";
  const mutedText = isDark ? "text-white/55" : "text-black/55";
  const hairline = isDark ? "border-white/15" : "border-black/15";
  const dividerBg = isDark ? "bg-white/12" : "bg-black/12";
  const inputTone = isDark
    ? "bg-black text-white border-white/20 placeholder:text-white/35 focus:border-white"
    : "bg-white text-black border-black/20 placeholder:text-black/35 focus:border-black";
  const primaryBtn = isDark
    ? "bg-white text-black hover:bg-white/90"
    : "bg-black text-white hover:bg-black/90";
  const secondaryBtn = isDark
    ? "bg-transparent text-white border-white/20 hover:bg-white/[0.06]"
    : "bg-transparent text-black border-black/20 hover:bg-black/[0.04]";
  const messageTone = isDark
    ? "border-white/40 text-white"
    : "border-black/40 text-black";

  return (
    <div
      className={`fixed inset-0 z-50 flex min-h-[100dvh] w-full flex-col overflow-y-auto ${pageTone}`}
    >
      {/* Minimal Header */}
      <header className="flex w-full items-center justify-between px-6 py-6 sm:px-10">
        <span className="font-['Outfit',sans-serif] text-base font-semibold tracking-[-0.03em]">
          Kinich
        </span>
      </header>

      {/* Centered Single-Column Auth Stage */}
      <main className="flex flex-1 items-center justify-center px-6 py-10">
        <div className="w-full max-w-[360px]">
          <div className="mb-8 space-y-2">
            <h1 className="font-['Outfit',sans-serif] text-[32px] font-semibold leading-none tracking-[-0.04em]">
              {isLoginMode ? "Sign in" : heading}
            </h1>
            <p className={`text-sm ${mutedText}`}>
              {isLoginMode
                ? "Enter your details to continue."
                : "Create an account with your email."}
            </p>
            {pendingReferral?.code && (
              <p className={`pt-1 text-xs font-mono ${mutedText}`}>
                Invite code applied: {pendingReferral.code}
              </p>
            )}
          </div>

          {/* Primary Google Sign-In */}
          <GoogleSignInButton
            testId="google-continue-btn"
            isDark={isDark}
            monochrome
            disabled={loading || resetLoading}
            className={`h-11 rounded-lg ${!consentAccepted ? "opacity-55" : ""}`}
            label={isLoginMode ? "Continue with Google" : googleText}
            beforeSignIn={checkConsentBeforeGoogle}
            onNotice={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
            onSuccess={async (outcome) => {
              if (outcome.user) {
                await recordUserLegalConsent(outcome.user.uid, "google_signin");
                if (onSuccess) onSuccess();
              }
            }}
          />

          {/* Hairline Divider */}
          <div className="my-6 flex items-center gap-3">
            <div className={`h-px flex-1 ${dividerBg}`} />
            <span className={`text-xs ${mutedText}`}>or</span>
            <div className={`h-px flex-1 ${dividerBg}`} />
          </div>

          {/* Email & Password Form */}
          <form onSubmit={handleEmailAuth} className="space-y-4">
            {notice && (
              <div
                role="status"
                className={`border-l-2 pl-3 py-1 text-xs leading-relaxed ${messageTone}`}
              >
                {notice}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className={`border-l-2 pl-3 py-1 text-xs leading-relaxed ${messageTone}`}
              >
                {error}
              </div>
            )}

            {resetSuccess && (
              <div
                role="status"
                className={`border-l-2 pl-3 py-1 text-xs leading-relaxed ${messageTone}`}
              >
                {resetSuccess}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="kinich-auth-email" className="block text-xs font-medium">
                Email
              </label>
              <input
                id="kinich-auth-email"
                type="email"
                autoComplete="email"
                aria-label="Email address"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className={`h-11 w-full rounded-lg border px-3.5 text-sm outline-none transition-colors ${inputTone}`}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="kinich-auth-password" className="block text-xs font-medium">
                  Password
                </label>
                {isLoginMode && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={resetLoading || loading}
                    className={`text-xs underline-offset-4 hover:underline cursor-pointer transition-colors ${mutedText}`}
                  >
                    {resetLoading ? "Sending…" : "Forgot?"}
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="kinich-auth-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={isLoginMode ? "current-password" : "new-password"}
                  aria-label="Password"
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={6}
                  required
                  className={`h-11 w-full rounded-lg border px-3.5 pr-11 text-sm outline-none transition-colors ${inputTone}`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className={`absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md cursor-pointer transition-colors ${mutedText} ${
                    isDark ? "hover:text-white" : "hover:text-black"
                  }`}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Minimal 18+ Terms Consent */}
            <label className="flex items-start gap-2.5 pt-1 text-xs leading-snug cursor-pointer select-none">
              <span className="relative mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                <input
                  ref={checkboxRef}
                  data-testid="guest-age-checkbox"
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => {
                    const next = e.target.checked;
                    consentAcceptedRef.current = next;
                    setConsentAccepted(next);
                    if (next) setError(null);
                  }}
                  className={`peer h-4 w-4 appearance-none rounded-[4px] border bg-transparent cursor-pointer transition-colors ${
                    isDark
                      ? "border-white/35 checked:bg-white checked:border-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                      : "border-black/35 checked:bg-black checked:border-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                  }`}
                />
                <Check
                  aria-hidden="true"
                  className={`pointer-events-none absolute h-3 w-3 opacity-0 peer-checked:opacity-100 transition-opacity stroke-[3] ${
                    isDark ? "text-black" : "text-white"
                  }`}
                />
              </span>
              <span className={mutedText}>
                I am 18+ and accept the{" "}
                <a
                  href="/terms"
                  onClick={navigateRoute("/terms")}
                  className={`underline underline-offset-2 ${isDark ? "text-white" : "text-black"}`}
                >
                  Terms
                </a>{" "}
                and{" "}
                <a
                  href="/privacy"
                  onClick={navigateRoute("/privacy")}
                  className={`underline underline-offset-2 ${isDark ? "text-white" : "text-black"}`}
                >
                  Privacy Policy
                </a>
                .
              </span>
            </label>

            {/* Primary Submit */}
            <button
              type="submit"
              disabled={loading || resetLoading}
              className={`h-11 w-full rounded-lg text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${primaryBtn}`}
            >
              {loading
                ? isLoginMode
                  ? "Signing in…"
                  : "Creating account…"
                : isLoginMode
                ? "Sign in"
                : signupText}
            </button>

            {/* Secondary Guest Access */}
            <button
              data-testid="guest-continue-btn"
              type="button"
              onClick={() => {
                if (!isConsentChecked()) {
                  setError("Confirm you are 18+ and accept the Terms to continue.");
                  return;
                }
                setGuestLoading(true);
                setError(null);
                UserAccountStore.loginAsGuest();
                if (onSuccess) onSuccess();
                void recordUserLegalConsent("guest", "guest_signin_card").catch(() => {});
                setGuestLoading(false);
              }}
              disabled={loading || resetLoading || guestLoading || !consentAccepted}
              className={`h-11 w-full rounded-lg border text-sm font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${secondaryBtn}`}
            >
              {guestLoading ? "Entering…" : "Continue as guest"}
            </button>
          </form>

          {/* Mode Toggle */}
          <div className={`mt-8 pt-6 border-t text-xs flex items-center justify-between ${hairline}`}>
            <span className={mutedText}>
              {isLoginMode ? "No account yet?" : loginText}
            </span>
            <button
              type="button"
              onClick={() => switchMode(!isLoginMode)}
              className="font-medium underline underline-offset-4 cursor-pointer"
            >
              {isLoginMode ? "Create account" : "Sign in"}
            </button>
          </div>
        </div>
      </main>

      {/* Quiet Monochrome Legal Footer */}
      <footer className={`flex w-full items-center justify-center gap-6 px-6 py-6 text-xs ${mutedText}`}>
        <a
          href="/terms"
          onClick={navigateRoute("/terms")}
          className="hover:underline underline-offset-4"
        >
          Terms
        </a>
        <a
          href="/privacy"
          onClick={navigateRoute("/privacy")}
          className="hover:underline underline-offset-4"
        >
          Privacy
        </a>
        <a
          href="/acceptable-use"
          onClick={navigateRoute("/acceptable-use")}
          className="hover:underline underline-offset-4"
        >
          Acceptable Use
        </a>
      </footer>
    </div>
  );
};

export { Signup1 };
