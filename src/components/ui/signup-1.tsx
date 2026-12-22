import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Gift,
  Eye,
  EyeOff,
  ArrowRight,
  Mail,
  Lock,
  Check,
  Search,
  GraduationCap,
  Camera,
  AudioLines,
} from "lucide-react";

import { Button } from "./button";
import { Input } from "./input";
import { GoogleSignInButton } from "../GoogleSignInButton";
import { UserAccountStore } from "../../lib/userAccountStore";
import {
  getPendingReferral,
  captureInboundReferral,
  PendingReferralInfo,
} from "../../lib/referralClient";
import { apiFetch } from "../../lib/apiBase";
import { auth } from "../../lib/firebase";
import { recordUserLegalConsent, SiteFooter } from "../LegalAndInfoPages";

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

const SHOWCASE_FEATURES = [
  {
    id: "research",
    icon: Search,
    title: "Cited Web & Research",
    summary: "Real-time answers backed by live sources, academic papers, and structured synthesis.",
    previewLabel: "Source synthesis",
    previewLines: [
      { title: "Primary web findings", meta: "Verified citations" },
      { title: "arXiv & PDF grounding", meta: "Inline equations" },
    ],
  },
  {
    id: "study",
    icon: GraduationCap,
    title: "YouTube & PDF Study",
    summary: "Convert any lecture or paper into timed transcripts, flashcards, quizzes, and notes.",
    previewLabel: "Study workspace",
    previewLines: [
      { title: "Timed transcript cards", meta: "Chapter synced" },
      { title: "Active recall quiz bank", meta: "Adaptive review" },
    ],
  },
  {
    id: "snap",
    icon: Camera,
    title: "Snap & Solve",
    summary: "Point your camera at math, physics, or chemistry problems for step-by-step derivations.",
    previewLabel: "Visual solver",
    previewLines: [
      { title: "Crop & recognize", meta: "LaTeX output" },
      { title: "Step-by-step proof", meta: "Instant check" },
    ],
  },
  {
    id: "hitaishi",
    icon: AudioLines,
    title: "Hitaishi Stage",
    summary: "Talk through tough concepts aloud with expressive real-time voice companions.",
    previewLabel: "Voice companion",
    previewLines: [
      { title: "Live voice dialogue", meta: "Low latency" },
      { title: "Workspace context", meta: "Notes aware" },
    ],
  },
] as const;

function computePasswordStrength(pw: string): { score: number; label: string } {
  if (!pw) return { score: 0, label: "" };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d|[^A-Za-z0-9]/.test(pw)) score += 1;
  const clamped = Math.min(3, Math.max(1, Math.ceil(score * 0.75)));
  const labels = ["", "Weak", "Good", "Strong"];
  return { score: clamped, label: labels[clamped] };
}

const Signup1 = ({
  heading = "Create your Kinich account",
  logo = {
    url: "#",
    src: "/assets/aistudio/kinich-icon-1024_544040c6.png",
    alt: "Kinich logo",
    title: "Kinich",
  },
  googleText = "Continue with Google",
  signupText = "Create Account",
  loginText = "Already have an account?",
  isDark = true,
  onSuccess,
}: Signup1Props) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoginMode, setIsLoginMode] = useState(true);
  const [activeFeatureIdx, setActiveFeatureIdx] = useState(0);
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
  const [isValidatingReferral, setIsValidatingReferral] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function detectAndVerifyReferral() {
      try {
        setIsValidatingReferral(true);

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
      } catch (err) {
        console.warn("[Referral] Failed to verify stored referral code on landing:", err);
      } finally {
        if (!cancelled) setIsValidatingReferral(false);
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
      setError("Please confirm you're 18+ and accept the Terms to continue.");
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
          setError("No account found with this email. Switch to Create Account.");
        }
      } else if (code === "auth/weak-password") {
        setError("Password must be at least 6 characters.");
      } else {
        setError(err?.message || "Authentication failed. Please try again.");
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
      setError("Enter your email address above first to reset your password.");
      return;
    }
    try {
      setResetLoading(true);
      await UserAccountStore.resetPassword(trimmedEmail);
      setResetSuccess(`Password reset link sent to ${trimmedEmail}. Check your inbox.`);
    } catch (err: any) {
      const code = err?.code || "";
      if (code === "auth/user-not-found") {
        setError("No account found with this email address.");
      } else if (code === "auth/invalid-email") {
        setError("Please enter a valid email address.");
      } else {
        setError(err?.message || "Failed to send password reset email.");
      }
    } finally {
      setResetLoading(false);
    }
  };

  const checkConsentBeforeGoogle = () => {
    if (!isConsentChecked()) {
      setError("Please confirm you're 18+ and accept the Terms to continue.");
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

  const strength = !isLoginMode ? computePasswordStrength(password) : { score: 0, label: "" };
  const activeFeature = SHOWCASE_FEATURES[activeFeatureIdx];
  const ActiveFeatureIcon = activeFeature.icon;

  return (
    <section
      className={`relative min-h-[100dvh] w-full z-40 overflow-x-hidden overflow-y-auto transition-colors duration-300 ${
        isDark ? "bg-[#060607] text-zinc-100" : "bg-[#F7F6F3] text-zinc-950"
      }`}
    >
      {/* Subtle architectural background depth */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className={`absolute -top-40 left-1/4 h-[520px] w-[720px] -translate-x-1/2 rounded-full blur-[140px] ${
            isDark ? "bg-[#FC4C01]/[0.09]" : "bg-[#FC4C01]/[0.07]"
          }`}
        />
        <div
          className={`absolute bottom-0 right-0 h-[420px] w-[520px] rounded-full blur-[130px] ${
            isDark ? "bg-zinc-600/[0.08]" : "bg-zinc-400/[0.12]"
          }`}
        />
        <div
          className={`absolute inset-0 ${
            isDark
              ? "bg-[linear-gradient(to_right,rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.035)_1px,transparent_1px)]"
              : "bg-[linear-gradient(to_right,rgba(15,15,20,0.045)_1px,transparent_1px),linear-gradient(to_bottom,rgba(15,15,20,0.045)_1px,transparent_1px)]"
          } bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_30%,#000_25%,transparent_100%)]`}
        />
      </div>

      <div className="relative mx-auto flex min-h-[100dvh] w-full max-w-[1360px] flex-col lg:grid lg:grid-cols-12">
        {/* Desktop Editorial Showcase Column */}
        <aside
          className={`hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between px-12 xl:px-16 py-12 border-r ${
            isDark ? "border-white/[0.06]" : "border-black/[0.07]"
          }`}
        >
          {/* Brand lockup */}
          <a href={logo.url} className="inline-flex items-center gap-3 w-fit group">
            <img
              src={logo.src}
              alt={logo.alt}
              title={logo.title}
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-xl object-cover ring-1 ring-white/10 transition-transform duration-300 group-hover:scale-105"
            />
            <span
              className={`font-['Outfit',sans-serif] text-[19px] font-bold tracking-[-0.02em] ${
                isDark ? "text-white" : "text-zinc-950"
              }`}
            >
              Kinich
            </span>
          </a>

          {/* Headline + Interactive Capability Preview */}
          <div className="max-w-xl space-y-10 my-auto py-8">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-4"
            >
              <h2
                className={`font-['Outfit',sans-serif] text-4xl xl:text-[52px] font-semibold tracking-[-0.04em] leading-[1.06] [text-wrap:balance] ${
                  isDark ? "text-white" : "text-zinc-950"
                }`}
              >
                Think sharper.{" "}
                <span className={isDark ? "text-zinc-400" : "text-zinc-500"}>
                  Study, search, and solve in one place.
                </span>
              </h2>
              <p
                className={`text-[15px] leading-relaxed max-w-lg ${
                  isDark ? "text-zinc-400" : "text-zinc-600"
                }`}
              >
                From cited deep research to timed YouTube study cards and real-time voice tutoring,
                Kinich keeps every idea connected across devices.
              </p>
            </motion.div>

            {/* Interactive Feature Selector */}
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2.5">
                {SHOWCASE_FEATURES.map((feat, idx) => {
                  const Icon = feat.icon;
                  const active = idx === activeFeatureIdx;
                  return (
                    <button
                      key={feat.id}
                      type="button"
                      onMouseEnter={() => setActiveFeatureIdx(idx)}
                      onFocus={() => setActiveFeatureIdx(idx)}
                      onClick={() => setActiveFeatureIdx(idx)}
                      className={`relative rounded-xl border px-4 py-3.5 text-left transition-colors cursor-pointer ${
                        active
                          ? isDark
                            ? "border-white/[0.16] bg-white/[0.05] text-white"
                            : "border-zinc-900/15 bg-white text-zinc-950 shadow-sm"
                          : isDark
                          ? "border-white/[0.06] bg-transparent text-zinc-400 hover:border-white/[0.12] hover:text-zinc-200"
                          : "border-black/[0.06] bg-transparent text-zinc-600 hover:border-black/[0.12] hover:text-zinc-900"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="signin-feature-accent"
                          className="absolute inset-x-4 top-0 h-[2px] rounded-full bg-[#FC4C01]"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                        />
                      )}
                      <div className="flex items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? "text-[#FC4C01]" : isDark ? "text-zinc-500" : "text-zinc-400"
                          }`}
                        />
                        <span className="text-[13px] font-semibold tracking-tight whitespace-nowrap truncate">
                          {feat.title}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Clean Preview Surface */}
              <div
                className={`rounded-2xl border p-5 transition-colors ${
                  isDark
                    ? "border-white/[0.08] bg-white/[0.025]"
                    : "border-black/[0.08] bg-white/80"
                }`}
              >
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeFeature.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: "easeOut" }}
                    className="space-y-4"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <p
                          className={`text-xs font-medium ${
                            isDark ? "text-zinc-400" : "text-zinc-500"
                          }`}
                        >
                          {activeFeature.previewLabel}
                        </p>
                        <p
                          className={`text-sm leading-relaxed ${
                            isDark ? "text-zinc-200" : "text-zinc-800"
                          }`}
                        >
                          {activeFeature.summary}
                        </p>
                      </div>
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                          isDark
                            ? "border-white/[0.08] bg-white/[0.04] text-[#FC4C01]"
                            : "border-black/[0.06] bg-[#FC4C01]/[0.08] text-[#FC4C01]"
                        }`}
                      >
                        <ActiveFeatureIcon className="h-4 w-4" />
                      </span>
                    </div>

                    <div
                      className={`grid grid-cols-2 gap-3 pt-3 border-t ${
                        isDark ? "border-white/[0.07]" : "border-black/[0.07]"
                      }`}
                    >
                      {activeFeature.previewLines.map((line) => (
                        <div key={line.title} className="space-y-0.5">
                          <div
                            className={`text-xs font-semibold ${
                              isDark ? "text-zinc-100" : "text-zinc-900"
                            }`}
                          >
                            {line.title}
                          </div>
                          <div
                            className={`text-[11px] ${
                              isDark ? "text-zinc-500" : "text-zinc-500"
                            }`}
                          >
                            {line.meta}
                          </div>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>

          <div
            className={`flex items-center justify-between text-xs pt-6 border-t ${
              isDark ? "border-white/[0.06] text-zinc-500" : "border-black/[0.07] text-zinc-500"
            }`}
          >
            <span>Built for focused study, research, and fast synthesis.</span>
            <span className="font-mono text-[11px]">kinich.app</span>
          </div>
        </aside>

        {/* Right Auth Stage */}
        <main className="flex flex-1 flex-col justify-between px-4 py-8 sm:px-8 lg:col-span-6 xl:col-span-5 lg:px-12 xl:px-14 lg:py-10">
          {/* Mobile Brand Header */}
          <div className="flex items-center justify-center lg:hidden mb-6">
            <a href={logo.url} className="inline-flex items-center gap-2.5">
              <img
                src={logo.src}
                alt={logo.alt}
                title={logo.title}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-xl object-cover"
              />
              <span
                className={`font-['Outfit',sans-serif] text-lg font-bold tracking-[-0.02em] ${
                  isDark ? "text-white" : "text-zinc-950"
                }`}
              >
                Kinich
              </span>
            </a>
          </div>

          {/* Auth Card */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto my-auto w-full max-w-[420px]"
          >
            <div
              className={`rounded-3xl border p-6 sm:p-8 backdrop-blur-xl transition-colors ${
                isDark
                  ? "border-white/[0.09] bg-[#0D0D10]/90 shadow-[0_24px_70px_rgba(0,0,0,0.6)]"
                  : "border-black/[0.08] bg-white/95 shadow-[0_24px_60px_rgba(15,15,20,0.07)]"
              }`}
            >
              {/* Animated Mode Switcher */}
              <div
                role="tablist"
                aria-label="Authentication mode"
                className={`relative mb-6 grid grid-cols-2 rounded-xl p-1 ${
                  isDark ? "bg-white/[0.045]" : "bg-zinc-100"
                }`}
              >
                {[
                  { id: "signin", label: "Sign In", login: true },
                  { id: "signup", label: "Create Account", login: false },
                ].map((tab) => {
                  const isActive = isLoginMode === tab.login;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => switchMode(tab.login)}
                      className={`relative z-10 h-9 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        isActive
                          ? isDark
                            ? "text-white"
                            : "text-zinc-950"
                          : isDark
                          ? "text-zinc-400 hover:text-zinc-200"
                          : "text-zinc-500 hover:text-zinc-900"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="signin-mode-pill"
                          transition={{ type: "spring", stiffness: 450, damping: 34 }}
                          className={`absolute inset-0 -z-10 rounded-lg ${
                            isDark
                              ? "bg-zinc-800 shadow-[0_2px_10px_rgba(0,0,0,0.35)] ring-1 ring-white/[0.08]"
                              : "bg-white shadow-sm ring-1 ring-black/[0.06]"
                          }`}
                        />
                      )}
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Heading */}
              <div className="mb-5 space-y-1.5">
                <h1
                  className={`font-['Outfit',sans-serif] text-[26px] font-semibold tracking-[-0.03em] leading-tight [text-wrap:balance] ${
                    isDark ? "text-white" : "text-zinc-950"
                  }`}
                >
                  {isLoginMode ? "Welcome back" : heading}
                </h1>
                <p
                  className={`text-[13px] leading-relaxed ${
                    isDark ? "text-zinc-400" : "text-zinc-600"
                  }`}
                >
                  {isLoginMode
                    ? "Sign in to sync your chats, study spaces, and research."
                    : "Start researching, studying, and solving in seconds."}
                </p>
              </div>

              {/* Referral Notice */}
              {pendingReferral?.code && (
                <div
                  className={`mb-4 flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                    isDark
                      ? "border-[#FC4C01]/35 bg-[#FC4C01]/[0.08] text-orange-100"
                      : "border-[#FC4C01]/30 bg-[#FC4C01]/[0.06] text-orange-950"
                  }`}
                >
                  <Gift className="mt-0.5 h-4 w-4 shrink-0 text-[#FC4C01]" />
                  <div className="min-w-0 leading-snug">
                    <span className="font-semibold">
                      Invite applied
                      {pendingReferral.referrerName ? ` from ${pendingReferral.referrerName}` : ""}
                    </span>
                    <span className={`block mt-0.5 ${isDark ? "text-orange-200/80" : "text-orange-900/80"}`}>
                      Code <span className="font-mono font-semibold">{pendingReferral.code}</span>
                      {isValidatingReferral ? " — verifying..." : " — bonus unlocked on signup."}
                    </span>
                  </div>
                </div>
              )}

              {/* Primary Form */}
              <form onSubmit={handleEmailAuth} className="space-y-4">
                {notice && (
                  <div
                    role="status"
                    className={`rounded-xl border px-3.5 py-2.5 text-xs leading-snug ${
                      isDark
                        ? "border-amber-500/25 bg-amber-500/10 text-amber-200"
                        : "border-amber-300 bg-amber-50 text-amber-900"
                    }`}
                  >
                    {notice}
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className={`rounded-xl border px-3.5 py-2.5 text-xs leading-snug ${
                      isDark
                        ? "border-red-500/30 bg-red-500/10 text-red-200"
                        : "border-red-200 bg-red-50 text-red-800"
                    }`}
                  >
                    {error}
                  </div>
                )}

                {resetSuccess && (
                  <div
                    role="status"
                    className={`rounded-xl border px-3.5 py-2.5 text-xs leading-snug ${
                      isDark
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800"
                    }`}
                  >
                    {resetSuccess}
                  </div>
                )}

                {/* Email Input */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="kinich-auth-email"
                    className={`block text-xs font-medium ${
                      isDark ? "text-zinc-300" : "text-zinc-700"
                    }`}
                  >
                    Email
                  </label>
                  <div className="relative">
                    <Mail
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 ${
                        isDark ? "text-zinc-500" : "text-zinc-400"
                      }`}
                    />
                    <Input
                      id="kinich-auth-email"
                      type="email"
                      autoComplete="email"
                      aria-label="Email address"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      className={`h-11 rounded-xl pl-10 text-sm transition-colors ${
                        isDark
                          ? "border-white/[0.1] bg-white/[0.035] text-white placeholder:text-zinc-500 focus-visible:border-[#FC4C01]/70 focus-visible:ring-[#FC4C01]/20"
                          : "border-zinc-200 bg-zinc-50/70 text-zinc-950 placeholder:text-zinc-400 focus-visible:border-[#FC4C01]/70 focus-visible:ring-[#FC4C01]/15"
                      }`}
                    />
                  </div>
                </div>

                {/* Password Input */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="kinich-auth-password"
                      className={`block text-xs font-medium ${
                        isDark ? "text-zinc-300" : "text-zinc-700"
                      }`}
                    >
                      Password
                    </label>
                    {isLoginMode && (
                      <button
                        type="button"
                        onClick={handleForgotPassword}
                        disabled={resetLoading || loading}
                        className={`text-[11px] font-medium hover:underline cursor-pointer transition-colors ${
                          isDark
                            ? "text-zinc-400 hover:text-white"
                            : "text-zinc-500 hover:text-zinc-950"
                        }`}
                      >
                        {resetLoading ? "Sending..." : "Forgot password?"}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 ${
                        isDark ? "text-zinc-500" : "text-zinc-400"
                      }`}
                    />
                    <Input
                      id="kinich-auth-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={isLoginMode ? "current-password" : "new-password"}
                      aria-label="Password"
                      placeholder="6+ characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      minLength={6}
                      required
                      className={`h-11 rounded-xl pl-10 pr-11 text-sm transition-colors ${
                        isDark
                          ? "border-white/[0.1] bg-white/[0.035] text-white placeholder:text-zinc-500 focus-visible:border-[#FC4C01]/70 focus-visible:ring-[#FC4C01]/20"
                          : "border-zinc-200 bg-zinc-50/70 text-zinc-950 placeholder:text-zinc-400 focus-visible:border-[#FC4C01]/70 focus-visible:ring-[#FC4C01]/15"
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className={`absolute right-1.5 top-1/2 -translate-y-1/2 size-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                        isDark
                          ? "text-zinc-400 hover:text-white hover:bg-white/[0.07]"
                          : "text-zinc-500 hover:text-zinc-900 hover:bg-black/[0.05]"
                      }`}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Subtle Password Strength Meter in Signup Mode */}
                  {!isLoginMode && password.length > 0 && (
                    <div className="flex items-center gap-2 pt-1">
                      <div className="grid flex-1 grid-cols-3 gap-1.5">
                        {[1, 2, 3].map((level) => (
                          <div
                            key={level}
                            className={`h-1 rounded-full transition-colors duration-200 ${
                              strength.score >= level
                                ? strength.score === 1
                                  ? "bg-red-500"
                                  : strength.score === 2
                                  ? "bg-amber-500"
                                  : "bg-emerald-500"
                                : isDark
                                ? "bg-white/[0.08]"
                                : "bg-zinc-200"
                            }`}
                          />
                        ))}
                      </div>
                      <span
                        className={`text-[11px] font-medium ${
                          strength.score === 1
                            ? "text-red-400"
                            : strength.score === 2
                            ? "text-amber-400"
                            : "text-emerald-500"
                        }`}
                      >
                        {strength.label}
                      </span>
                    </div>
                  )}
                </div>

                {/* Accessible 18+ Terms Consent */}
                <label
                  className={`group flex items-start gap-3 rounded-xl border p-3 text-left text-xs leading-snug cursor-pointer transition-colors ${
                    consentAccepted
                      ? "border-[#FC4C01]/50 bg-[#FC4C01]/[0.06]"
                      : isDark
                      ? "border-white/[0.08] bg-white/[0.02] hover:border-white/[0.15]"
                      : "border-zinc-200 bg-zinc-50/70 hover:border-zinc-300"
                  }`}
                >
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
                      className="peer h-4 w-4 appearance-none rounded-[5px] border border-zinc-400/60 bg-transparent checked:border-[#FC4C01] checked:bg-[#FC4C01] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FC4C01] cursor-pointer transition-colors"
                    />
                    <Check
                      aria-hidden="true"
                      className="pointer-events-none absolute h-3 w-3 text-white opacity-0 peer-checked:opacity-100 transition-opacity stroke-[3]"
                    />
                  </span>
                  <span className={`select-none ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                    I am 18+ and agree to the{" "}
                    <a
                      href="/terms"
                      onClick={navigateRoute("/terms")}
                      className={`font-semibold underline underline-offset-2 transition-colors ${
                        isDark ? "text-white hover:text-[#FC4C01]" : "text-zinc-950 hover:text-[#FC4C01]"
                      }`}
                    >
                      Terms
                    </a>
                    ,{" "}
                    <a
                      href="/privacy"
                      onClick={navigateRoute("/privacy")}
                      className={`font-semibold underline underline-offset-2 transition-colors ${
                        isDark ? "text-white hover:text-[#FC4C01]" : "text-zinc-950 hover:text-[#FC4C01]"
                      }`}
                    >
                      Privacy
                    </a>
                    , and{" "}
                    <a
                      href="/acceptable-use"
                      onClick={navigateRoute("/acceptable-use")}
                      className={`font-semibold underline underline-offset-2 transition-colors ${
                        isDark ? "text-white hover:text-[#FC4C01]" : "text-zinc-950 hover:text-[#FC4C01]"
                      }`}
                    >
                      Acceptable Use
                    </a>
                    .
                  </span>
                </label>

                {/* Primary Submit */}
                <Button
                  type="submit"
                  disabled={loading || resetLoading}
                  className={`group w-full h-11 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-all ${
                    isDark
                      ? "bg-white text-zinc-950 hover:bg-zinc-100"
                      : "bg-zinc-950 text-white hover:bg-zinc-800"
                  } ${
                    !consentAccepted || loading || resetLoading
                      ? "opacity-60"
                      : "cursor-pointer active:scale-[0.99] shadow-sm"
                  }`}
                >
                  <span>
                    {loading
                      ? isLoginMode
                        ? "Signing in..."
                        : "Creating account..."
                      : isLoginMode
                      ? "Sign In"
                      : pendingReferral?.code
                      ? "Claim Rewards & Create Account"
                      : signupText}
                  </span>
                  {!loading && (
                    <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                  )}
                </Button>

                {/* Divider */}
                <div className="flex items-center gap-3 py-0.5">
                  <div className={`h-px flex-1 ${isDark ? "bg-white/[0.08]" : "bg-black/[0.08]"}`} />
                  <span className={`text-[11px] font-medium ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
                    or continue with
                  </span>
                  <div className={`h-px flex-1 ${isDark ? "bg-white/[0.08]" : "bg-black/[0.08]"}`} />
                </div>

                {/* Secondary Actions */}
                <div className="space-y-2.5">
                  <GoogleSignInButton
                    testId="google-continue-btn"
                    isDark={isDark}
                    disabled={loading || resetLoading}
                    className={`h-11 rounded-xl ${!consentAccepted ? "opacity-60" : ""}`}
                    label={
                      isLoginMode
                        ? "Continue with Google"
                        : pendingReferral?.code
                        ? "Claim Rewards with Google"
                        : googleText
                    }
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

                  <Button
                    data-testid="guest-continue-btn"
                    type="button"
                    variant="outline"
                    className={`w-full h-11 rounded-xl transition-all ${
                      isDark
                        ? "border-white/[0.09] bg-white/[0.02] text-zinc-200 hover:bg-white/[0.06] hover:border-white/[0.16]"
                        : "border-zinc-200 bg-transparent text-zinc-800 hover:bg-zinc-100"
                    } ${
                      !consentAccepted || loading || resetLoading || guestLoading
                        ? "opacity-60"
                        : "cursor-pointer active:scale-[0.99]"
                    }`}
                    onClick={() => {
                      if (!isConsentChecked()) {
                        setError("Please confirm you're 18+ and accept the Terms to continue.");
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
                  >
                    <span className="text-[13px] font-medium flex items-center justify-center gap-2 whitespace-nowrap">
                      {guestLoading && (
                        <span className="size-3.5 border-2 border-[#FC4C01] border-t-transparent rounded-full animate-spin shrink-0" />
                      )}
                      <span>{guestLoading ? "Entering as guest..." : "Continue as Guest"}</span>
                    </span>
                  </Button>

                  {!consentAccepted && (
                    <p
                      data-testid="tick-box-hint"
                      className={`text-[11px] text-center ${
                        isDark ? "text-zinc-500" : "text-zinc-500"
                      }`}
                    >
                      Tick the 18+ agreement above to continue
                    </p>
                  )}
                </div>
              </form>

              <div
                className={`mt-5 flex items-center justify-between border-t pt-4 text-xs ${
                  isDark ? "border-white/[0.07] text-zinc-400" : "border-black/[0.07] text-zinc-600"
                }`}
              >
                <span>{isLoginMode ? "New to Kinich?" : loginText}</span>
                <button
                  type="button"
                  onClick={() => switchMode(!isLoginMode)}
                  className={`font-semibold hover:underline cursor-pointer ${
                    isDark ? "text-white" : "text-zinc-950"
                  }`}
                >
                  {isLoginMode ? "Create an account" : "Sign In"}
                </button>
              </div>
            </div>
          </motion.div>

          {/* Compact Legal Footer */}
          <div className="mx-auto mt-6 w-full max-w-[420px] flex justify-center text-center">
            <SiteFooter
              compact
              isDark={isDark}
              onNavigate={(path) =>
                window.dispatchEvent(new CustomEvent("kinich-navigate-route", { detail: { path } }))
              }
            />
          </div>
        </main>
      </div>
    </section>
  );
};

export { Signup1 };
