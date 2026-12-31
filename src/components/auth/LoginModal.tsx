"use client";

import React, { useState, useRef } from "react";
import Link from "next/link";
import { GlassDialog } from "../glass/GlassDialog";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import { GlassBadge } from "../glass/GlassBadge";
import { ThemeSelector } from "../glass/ThemeSelector";
import { useAuth, SendOtpResponse } from "../../modules/auth/AuthContext";
import { UserSession } from "../../modules/auth/types";
import { useShowroom } from "../../context/ShowroomContext";
import { OtpTwofold, type OtpTwofoldHandle } from "./otp-twofold";
import { PermissionKey } from "../../modules/auth/types";
import { getRoleBadgeColor, ROLE_PERMISSIONS } from "../../modules/auth/permissions";
import {
  ShieldCheck,
  User,
  KeyRound,
  CheckCircle2,
  XCircle,
  Sparkles,
  Mail,
  Phone,
  UserPlus,
  Send,
  Crown,
  Store,
  Eye,
  EyeOff,
  AlertTriangle,
  Sun,
  Moon,
} from "lucide-react";

type AuthTab = "quick_switch" | "pin_login" | "otp_login" | "signup" | "reset_pin";
type OtpMethod = "EMAIL" | "PHONE";

const PERMISSION_CHECKLIST: { key: PermissionKey; label: string }[] = [
  { key: "VIEW_PURCHASE_COSTS", label: "View Purchase Cost" },
  { key: "VIEW_PROFIT_MARGINS", label: "View Profit Margins" },
  { key: "VIEW_OWNER_REPORTS", label: "Owner Financial Reports" },
  { key: "MANAGE_GIRVI", label: "Girvi / Loan Vault" },
  { key: "MANAGE_KARIGAR", label: "Karigar Metal Ledger" },
  { key: "MANAGE_EMPLOYEES", label: "Staff & Salary Control" },
];

const OtpDeliveryBanner: React.FC<{
  challenge: SendOtpResponse;
  onAutofill: (code: string) => void;
}> = ({ challenge, onAutofill }) => {
  const isLive =
    challenge.deliveredVia === "brevo_email" || challenge.deliveredVia === "brevo_sms";

  return (
    <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-xs space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[var(--text-secondary)]">
          OTP sent via{" "}
          <span className="font-semibold text-[var(--accent-gold-text)]">
            {challenge.channel === "EMAIL" ? "Email" : "SMS"}
          </span>{" "}
          to{" "}
          <span className="font-mono text-[var(--text-primary)]">{challenge.maskedTarget}</span>
        </span>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
            isLive
              ? "bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] border border-[var(--accent-emerald-border)]"
              : "bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)]"
          }`}
        >
          {challenge.deliveredVia === "brevo_email"
            ? "Brevo Email"
            : challenge.deliveredVia === "brevo_sms"
            ? "Brevo SMS"
            : "Sandbox Mode"}
        </span>
      </div>

      {challenge.deliveryError && (
        <div className="p-2 rounded-lg bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[11px] text-[var(--accent-gold-text)] flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span className="break-words">{challenge.deliveryError}</span>
        </div>
      )}

      {challenge.devOtpPreview && (
        <div className="pt-1.5 flex items-center justify-between text-[11px] text-[var(--accent-gold-text)] border-t border-[var(--border-subtle)]">
          <span>
            Sandbox OTP:{" "}
            <strong className="font-mono text-sm tracking-widest text-[var(--text-primary)]">
              {challenge.devOtpPreview}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => onAutofill(challenge.devOtpPreview || "")}
            className="px-2.5 py-1 rounded-md bg-[var(--accent-gold-soft)] hover:brightness-95 border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] font-medium transition-colors"
          >
            Auto-fill
          </button>
        </div>
      )}
    </div>
  );
};

export const AuthPanels: React.FC<{ isGateMode?: boolean }> = ({ isGateMode = false }) => {
  const {
    user,
    allUsers,
    isAuthenticated,
    closeLoginModal,
    switchUser,
    authenticateWithPin,
    sendOtp,
    loginWithOtp,
    registerAccount,
    resetPinWithOtp,
    commitPendingSession,
  } = useAuth();
  const { theme } = useShowroom();
  const otpCardTheme: "light" | "dark" = theme === "light" ? "light" : "dark";
  const loginOtpRef = useRef<OtpTwofoldHandle>(null);
  const signupOtpRef = useRef<OtpTwofoldHandle>(null);
  const loginAttemptsRef = useRef(5);
  const signupAttemptsRef = useRef(5);
  const pendingVerifiedSessionRef = useRef<{ session: UserSession; pin?: string } | null>(null);
  const committedSessionRef = useRef(false);

  const [activeTab, setActiveTab] = useState<AuthTab>(
    isGateMode || !isAuthenticated ? "pin_login" : "quick_switch"
  );

  // Shared Feedback
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // PIN Login State
  const [emailOrPhone, setEmailOrPhone] = useState("");
  const [pin, setPin] = useState("");
  const [showLoginPin, setShowLoginPin] = useState(false);

  // OTP Login State
  const [otpLoginMethod, setOtpLoginMethod] = useState<OtpMethod>("EMAIL");
  const [otpLoginEmail, setOtpLoginEmail] = useState("");
  const [otpLoginPhone, setOtpLoginPhone] = useState("");
  const [otpLoginChallenge, setOtpLoginChallenge] = useState<SendOtpResponse | null>(null);

  // Signup State
  const [signupName, setSignupName] = useState("");
  const [signupBusinessName, setSignupBusinessName] = useState("");
  const [signupBusinessType, setSignupBusinessType] = useState("PROPRIETORSHIP");
  const [signupState, setSignupState] = useState("Rajasthan");
  const [signupGstRegistered, setSignupGstRegistered] = useState(false);
  const [signupGstin, setSignupGstin] = useState("");
  const [signupMethod, setSignupMethod] = useState<OtpMethod>("EMAIL");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupPin, setSignupPin] = useState("");
  const [showSignupPin, setShowSignupPin] = useState(false);
  const [signupChallenge, setSignupChallenge] = useState<SendOtpResponse | null>(null);

  // Reset PIN State
  const [resetMethod, setResetMethod] = useState<OtpMethod>("EMAIL");
  const [resetEmail, setResetEmail] = useState("");
  const [resetPhone, setResetPhone] = useState("");
  const [resetNewPin, setResetNewPin] = useState("");
  const [resetOtpInput, setResetOtpInput] = useState("");
  const [resetChallenge, setResetChallenge] = useState<SendOtpResponse | null>(null);

  const resetMessages = () => {
    setErrorMsg(null);
    setSuccessToast(null);
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!emailOrPhone.trim() || !pin.trim()) {
      setErrorMsg("Please enter both your email/mobile and security PIN.");
      return;
    }

    setBusy(true);
    const res = await authenticateWithPin(emailOrPhone.trim(), pin.trim());
    setBusy(false);

    if (res.success) {
      setSuccessToast("Signed in successfully!");
      if (!isGateMode) {
        setTimeout(() => {
          setSuccessToast(null);
          closeLoginModal();
        }, 450);
      }
    } else {
      setErrorMsg(res.error || "Authentication failed");
    }
  };

  const handleSelectUser = (userId: string) => {
    const targetUser = allUsers.find((u) => u.id === userId);
    if (!targetUser) return;
    if (targetUser.id === user.id) {
      closeLoginModal();
      return;
    }
    setEmailOrPhone(targetUser.email || targetUser.phone || "");
    setPin("");
    setErrorMsg(null);
    setSuccessToast(`Enter PIN for ${targetUser.fullName} to switch profile.`);
    setActiveTab("pin_login");
  };

  const dispatchLoginOtp = async () => {
    resetMessages();
    const emailPayload = otpLoginMethod === "EMAIL" ? otpLoginEmail.trim() : undefined;
    const phonePayload = otpLoginMethod === "PHONE" ? otpLoginPhone.trim() : undefined;

    if (otpLoginMethod === "EMAIL" && !emailPayload) {
      setErrorMsg("Please enter your registered email address.");
      return;
    }
    if (otpLoginMethod === "PHONE" && !phonePayload) {
      setErrorMsg("Please enter your registered 10-digit mobile number.");
      return;
    }

    setBusy(true);
    const res = await sendOtp({
      email: emailPayload,
      phone: phonePayload,
      purpose: "LOGIN",
    });
    setBusy(false);

    if (!res.success) {
      setErrorMsg(res.error || "Could not send login OTP.");
      return;
    }
    setOtpLoginChallenge(res);
    loginAttemptsRef.current = 5;
    pendingVerifiedSessionRef.current = null;
    committedSessionRef.current = false;
    setSuccessToast(null);
  };

  const commitVerifiedNow = () => {
    if (committedSessionRef.current || !pendingVerifiedSessionRef.current) return;
    committedSessionRef.current = true;
    const pending = pendingVerifiedSessionRef.current;
    pendingVerifiedSessionRef.current = null;
    setOtpLoginChallenge(null);
    setSignupChallenge(null);
    commitPendingSession(pending.session, pending.pin);
    if (!isGateMode) {
      closeLoginModal();
    }
  };

  const verifyLoginOtpTwofold = async (code: string) => {
    if (!otpLoginChallenge?.challengeId) {
      return { ok: false, attemptsLeft: 0 };
    }
    const res = await loginWithOtp({
      email: otpLoginMethod === "EMAIL" ? otpLoginEmail.trim() : undefined,
      phone: otpLoginMethod === "PHONE" ? otpLoginPhone.trim() : undefined,
      challengeId: otpLoginChallenge.challengeId,
      otp: code,
      deferSessionApply: true,
    });
    if (res.success && res.session) {
      pendingVerifiedSessionRef.current = { session: res.session };
      committedSessionRef.current = false;
      return { ok: true, attemptsLeft: 0 };
    }
    const errText = (res.error || "").toLowerCase();
    if (errText.includes("network") || errText.includes("failed to fetch")) {
      throw new Error(res.error || "Network error");
    }
    if (errText.includes("too many") || errText.includes("expired") || errText.includes("not found")) {
      loginAttemptsRef.current = 0;
      return { ok: false, attemptsLeft: 0 };
    }
    loginAttemptsRef.current = Math.max(0, loginAttemptsRef.current - 1);
    return { ok: false, attemptsLeft: loginAttemptsRef.current };
  };

  const verifySignupOtpTwofold = async (code: string) => {
    if (!signupChallenge?.challengeId) {
      return { ok: false, attemptsLeft: 0 };
    }
    const res = await registerAccount({
      fullName: signupName.trim(),
      email: signupMethod === "EMAIL" ? signupEmail.trim() : undefined,
      phone: signupMethod === "PHONE" ? signupPhone.trim() : undefined,
      pin: signupPin.trim(),
      role: "OWNER",
      businessName: signupBusinessName.trim(),
      businessType: signupBusinessType,
      gstRegistered: signupGstRegistered,
      gstin: signupGstRegistered && signupGstin.trim() ? signupGstin.trim().toUpperCase() : undefined,
      state: signupState.trim() || undefined,
      challengeId: signupChallenge.challengeId,
      otp: code,
      deferSessionApply: true,
    });
    if (res.success && res.session) {
      pendingVerifiedSessionRef.current = { session: res.session, pin: signupPin.trim() };
      committedSessionRef.current = false;
      return { ok: true, attemptsLeft: 0 };
    }
    const errText = (res.error || "").toLowerCase();
    if (errText.includes("network") || errText.includes("failed to fetch")) {
      throw new Error(res.error || "Network error");
    }
    if (errText.includes("too many") || errText.includes("expired") || errText.includes("not found")) {
      signupAttemptsRef.current = 0;
      return { ok: false, attemptsLeft: 0 };
    }
    signupAttemptsRef.current = Math.max(0, signupAttemptsRef.current - 1);
    return { ok: false, attemptsLeft: signupAttemptsRef.current };
  };

  const handleSendLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await dispatchLoginOtp();
  };

  const dispatchSignupOtp = async () => {
    resetMessages();
    if (!signupName.trim()) {
      setErrorMsg("Please enter your Full Name.");
      return;
    }
    if (!signupBusinessName.trim()) {
      setErrorMsg("Please enter your Showroom / Business Name.");
      return;
    }
    if (signupPin.trim().length < 4) {
      setErrorMsg("Please choose a 4 to 6-digit Security PIN.");
      return;
    }

    const emailPayload = signupMethod === "EMAIL" ? signupEmail.trim() : undefined;
    const phonePayload = signupMethod === "PHONE" ? signupPhone.trim() : undefined;

    if (signupMethod === "EMAIL" && !emailPayload) {
      setErrorMsg("Please enter your email address for verification.");
      return;
    }
    if (signupMethod === "PHONE" && !phonePayload) {
      setErrorMsg("Please enter your 10-digit mobile number for SMS verification.");
      return;
    }

    setBusy(true);
    const res = await sendOtp({
      email: emailPayload,
      phone: phonePayload,
      purpose: "SIGNUP",
    });
    setBusy(false);

    if (!res.success) {
      setErrorMsg(res.error || "Failed to send verification OTP.");
      return;
    }

    setSignupChallenge(res);
    signupAttemptsRef.current = 5;
    pendingVerifiedSessionRef.current = null;
    committedSessionRef.current = false;
    setSuccessToast(null);
  };

  const handleSendSignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await dispatchSignupOtp();
  };

  return (
    <div className="space-y-5">
      {/* Segmented Tab Selector */}
      <div
        className={`grid gap-1.5 p-1 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] ${
          !isGateMode && isAuthenticated ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"
        }`}
      >
        {!isGateMode && isAuthenticated && (
          <button
            type="button"
            onClick={() => {
              setActiveTab("quick_switch");
              resetMessages();
            }}
            className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all ${
              activeTab === "quick_switch"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Staff Switcher
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setActiveTab("pin_login");
            resetMessages();
          }}
          className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all ${
            activeTab === "pin_login"
              ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] shadow-sm"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          PIN Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab("otp_login");
            resetMessages();
          }}
          className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all ${
            activeTab === "otp_login"
              ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] shadow-sm"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          OTP Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab("signup");
            resetMessages();
          }}
          className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
            activeTab === "signup"
              ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] shadow-sm"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <UserPlus size={13} />
          Register
        </button>
      </div>

      {/* Feedback Alerts */}
      {successToast && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{successToast}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
          <XCircle size={16} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 1: Fast Role Switcher */}
      {activeTab === "quick_switch" && !isGateMode && isAuthenticated && (
        <div className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)]">
            Select any staff profile below to switch showroom permissions immediately.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto pr-1">
            {allUsers.map((u) => {
              const isSelected = u.id === user.id;
              const badgeColor = getRoleBadgeColor(u.role);

              return (
                <button
                  key={u.id}
                  onClick={() => handleSelectUser(u.id)}
                  className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between gap-2 ${
                    isSelected
                      ? "bg-[#C5A059]/15 border-[#C5A059] shadow-md shadow-[#C5A059]/10"
                      : "bg-white/[0.02] border-white/[0.06] hover:bg-white/[0.05] hover:border-white/[0.12]"
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${
                          isSelected
                            ? "bg-[#C5A059] text-black"
                            : "bg-white/10 text-[var(--text-secondary)]"
                        }`}
                      >
                        {u.fullName.charAt(0)}
                      </div>
                      <div>
                        <div className="font-semibold text-xs text-[var(--text-primary)]">
                          {u.fullName}
                        </div>
                        <div className="text-[10px] text-[var(--text-tertiary)]">
                          {u.phone || u.email}
                        </div>
                      </div>
                    </div>
                    <GlassBadge variant={badgeColor}>{u.role.replace("_", " ")}</GlassBadge>
                  </div>

                  <div className="text-[10px] text-[var(--text-tertiary)] flex items-center justify-between pt-1 border-t border-white/[0.04]">
                    <span>{isSelected ? "Current Session" : "Requires PIN to switch"}</span>
                    {isSelected && (
                      <span className="text-[#DFC488] font-medium flex items-center gap-1">
                        <CheckCircle2 size={11} /> Active Now
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="p-3.5 rounded-xl bg-black/40 border border-white/[0.06] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-[#DFC488]" />
                Active Permissions: {user.fullName} ({user.role})
              </span>
              <span className="text-[10px] text-[var(--text-tertiary)]">
                Tenant: {user.businessName}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
              {PERMISSION_CHECKLIST.map((item) => {
                const allowed = ROLE_PERMISSIONS[user.role]?.[item.key];
                return (
                  <div
                    key={item.key}
                    className={`px-2 py-1.5 rounded-lg border text-[11px] flex items-center gap-1.5 ${
                      allowed
                        ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                        : "bg-red-500/5 border-red-500/15 text-red-400/80"
                    }`}
                  >
                    {allowed ? (
                      <CheckCircle2 size={12} className="shrink-0 text-emerald-400" />
                    ) : (
                      <XCircle size={12} className="shrink-0 text-red-400" />
                    )}
                    <span className="truncate">{item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PIN Sign In */}
      {activeTab === "pin_login" && (
        <form onSubmit={handlePinSubmit} className="space-y-4">
          <GlassInput
            label="Mobile Number or Registered Email"
            type="text"
            placeholder="+91 94140 12345 or owner@yourshowroom.com"
            value={emailOrPhone}
            onChange={(e) => setEmailOrPhone(e.target.value)}
            prefixSymbol={<User size={14} className="text-[var(--text-tertiary)]" />}
            required
          />

          <div className="relative">
            <GlassInput
              label="Security PIN (4–6 Digits)"
              type={showLoginPin ? "text" : "password"}
              placeholder="••••••"
              maxLength={12}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              prefixSymbol={<KeyRound size={14} className="text-[var(--text-tertiary)]" />}
              required
            />
            <button
              type="button"
              onClick={() => setShowLoginPin((v) => !v)}
              className="absolute right-3 top-[34px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              title={showLoginPin ? "Hide PIN" : "Show PIN"}
            >
              {showLoginPin ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>

          <div className="flex justify-end -mt-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab("reset_pin");
                setResetChallenge(null);
                setResetOtpInput("");
                resetMessages();
              }}
              className="text-[11px] font-medium text-[var(--accent-gold-text)] hover:underline"
            >
              Forgot / Reset Security PIN?
            </button>
          </div>

          <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.05] text-[11px] text-[var(--text-tertiary)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles size={14} className="text-[#DFC488] shrink-0" />
              <span>
                Demo Showroom: <code className="text-[var(--text-secondary)]">harshit@sandhyajewellers.com</code> · PIN{" "}
                <code className="text-[#DFC488] font-mono">884219</code>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setEmailOrPhone("harshit@sandhyajewellers.com");
                setPin("884219");
              }}
              className="shrink-0 px-2.5 py-1 rounded-md bg-[#C5A059]/15 hover:bg-[#C5A059]/25 text-[#DFC488] font-medium transition-colors"
            >
              Fill Demo
            </button>
          </div>

          <div className="flex justify-end gap-3 pt-1">
            {!isGateMode && (
              <GlassButton variant="ghost" size="md" type="button" onClick={closeLoginModal}>
                Cancel
              </GlassButton>
            )}
            <GlassButton variant="primary" size="md" type="submit" disabled={busy} className="w-full sm:w-auto">
              {busy ? "Verifying..." : "Sign In to Showroom"}
            </GlassButton>
          </div>
        </form>
      )}

      {/* TAB 3: OTP Sign In */}
      {activeTab === "otp_login" && (
        <div className="space-y-4">
          {!otpLoginChallenge ? (
            <form onSubmit={handleSendLoginOtp} className="space-y-4">
              {/* Channel Switcher */}
              <div className="flex items-center gap-2 p-1 rounded-lg bg-black/40 border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    setOtpLoginMethod("EMAIL");
                    resetMessages();
                  }}
                  className={`flex-1 py-1.5 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
                    otpLoginMethod === "EMAIL"
                      ? "bg-white/10 text-[#DFC488] border border-[#C5A059]/40"
                      : "text-[var(--text-tertiary)] hover:text-white"
                  }`}
                >
                  <Mail size={13} />
                  Email OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpLoginMethod("PHONE");
                    resetMessages();
                  }}
                  className={`flex-1 py-1.5 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
                    otpLoginMethod === "PHONE"
                      ? "bg-white/10 text-[#DFC488] border border-[#C5A059]/40"
                      : "text-[var(--text-tertiary)] hover:text-white"
                  }`}
                >
                  <Phone size={13} />
                  SMS OTP
                </button>
              </div>

              {otpLoginMethod === "EMAIL" ? (
                <GlassInput
                  label="Registered Email Address"
                  type="email"
                  placeholder="owner@yourshowroom.com"
                  value={otpLoginEmail}
                  onChange={(e) => setOtpLoginEmail(e.target.value)}
                  prefixSymbol={<Mail size={14} className="text-[var(--text-tertiary)]" />}
                  required
                />
              ) : (
                <GlassInput
                  label="Registered Mobile Number"
                  type="tel"
                  placeholder="9829012345"
                  value={otpLoginPhone}
                  onChange={(e) => setOtpLoginPhone(e.target.value)}
                  prefixSymbol={<Phone size={14} className="text-[var(--text-tertiary)]" />}
                  required
                />
              )}

              <div className="flex justify-end gap-3 pt-1">
                {!isGateMode && (
                  <GlassButton variant="ghost" size="md" type="button" onClick={closeLoginModal}>
                    Cancel
                  </GlassButton>
                )}
                <GlassButton
                  variant="primary"
                  size="md"
                  type="submit"
                  icon={<Send size={13} />}
                  disabled={busy}
                  className="w-full sm:w-auto"
                >
                  {busy ? "Sending OTP..." : `Send ${otpLoginMethod === "EMAIL" ? "Email" : "SMS"} OTP`}
                </GlassButton>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <OtpDeliveryBanner
                challenge={otpLoginChallenge}
                onAutofill={(code) => loginOtpRef.current?.paste(code)}
              />

              <OtpTwofold
                ref={loginOtpRef}
                theme={otpCardTheme}
                brandLabel="JewelBill · Showroom Access"
                destination={otpLoginChallenge.maskedTarget || ""}
                resendAfter={30}
                autoFocus
                verify={verifyLoginOtpTwofold}
                resend={dispatchLoginOtp}
                verifiedTitle="Verified"
                verifiedSubtitle={
                  <>
                    Welcome back to JewelBill.
                    <br />
                    Entering your showroom...
                  </>
                }
                continueLabel="Enter Showroom"
                onVerified={commitVerifiedNow}
                onContinue={commitVerifiedNow}
              />

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setOtpLoginChallenge(null)}
                  className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline"
                >
                  Change Contact
                </button>
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  Auto-verifies on 6th digit
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Register Showroom */}
      {activeTab === "signup" && (
        <div className="space-y-4">
          {!signupChallenge ? (
            <form onSubmit={handleSendSignupOtp} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <GlassInput
                  label="Owner Full Name *"
                  placeholder="e.g. Rajesh Soni"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  prefixSymbol={<User size={14} className="text-[var(--text-tertiary)]" />}
                  required
                />
                <GlassInput
                  label="Showroom / Business Name *"
                  placeholder="e.g. Royal Jewellers"
                  value={signupBusinessName}
                  onChange={(e) => setSignupBusinessName(e.target.value)}
                  prefixSymbol={<Store size={14} className="text-[var(--text-tertiary)]" />}
                  required
                />
              </div>

              {/* Explicit Verification Method Toggle */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-[var(--text-secondary)] block">
                  Verify Account Via
                </label>
                <div className="flex items-center gap-2 p-1 rounded-lg bg-black/40 border border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      setSignupMethod("EMAIL");
                      resetMessages();
                    }}
                    className={`flex-1 py-1.5 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
                      signupMethod === "EMAIL"
                        ? "bg-white/10 text-[#DFC488] border border-[#C5A059]/40"
                        : "text-[var(--text-tertiary)] hover:text-white"
                    }`}
                  >
                    <Mail size={13} />
                    Email Address
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSignupMethod("PHONE");
                      resetMessages();
                    }}
                    className={`flex-1 py-1.5 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
                      signupMethod === "PHONE"
                        ? "bg-white/10 text-[#DFC488] border border-[#C5A059]/40"
                        : "text-[var(--text-tertiary)] hover:text-white"
                    }`}
                  >
                    <Phone size={13} />
                    Mobile SMS
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {signupMethod === "EMAIL" ? (
                  <GlassInput
                    label="Owner Email Address *"
                    type="email"
                    placeholder="owner@royaljewels.in"
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    prefixSymbol={<Mail size={14} className="text-[var(--text-tertiary)]" />}
                    required
                  />
                ) : (
                  <GlassInput
                    label="Owner Mobile Number *"
                    type="tel"
                    placeholder="9829012345"
                    value={signupPhone}
                    onChange={(e) => setSignupPhone(e.target.value)}
                    prefixSymbol={<Phone size={14} className="text-[var(--text-tertiary)]" />}
                    required
                  />
                )}

                <div className="relative">
                  <GlassInput
                    label="Set 4–6 Digit Security PIN *"
                    type={showSignupPin ? "text" : "password"}
                    placeholder="••••••"
                    maxLength={6}
                    value={signupPin}
                    onChange={(e) => setSignupPin(e.target.value)}
                    prefixSymbol={<KeyRound size={14} className="text-[var(--text-tertiary)]" />}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowSignupPin((v) => !v)}
                    className="absolute right-3 top-[34px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                    title={showSignupPin ? "Hide PIN" : "Show PIN"}
                  >
                    {showSignupPin ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                    Business Constitution
                  </label>
                  <select
                    value={signupBusinessType}
                    onChange={(e) => setSignupBusinessType(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[#C5A059]"
                  >
                    <option value="PROPRIETORSHIP">Sole Proprietorship</option>
                    <option value="PARTNERSHIP">Partnership Firm</option>
                    <option value="LLP">LLP / Pvt Ltd</option>
                  </select>
                </div>
                <GlassInput
                  label="Showroom State (for GST Place of Supply)"
                  placeholder="e.g. Rajasthan, Maharashtra"
                  value={signupState}
                  onChange={(e) => setSignupState(e.target.value)}
                />
              </div>

              <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={signupGstRegistered}
                      onChange={(e) => setSignupGstRegistered(e.target.checked)}
                    />
                    GST Registered Showroom? (Optional — unregistered can start immediately)
                  </label>
                </div>
                {signupGstRegistered && (
                  <GlassInput
                    label="GSTIN (15-Character)"
                    placeholder="e.g. 08AABCU9603R1ZM"
                    value={signupGstin}
                    onChange={(e) => setSignupGstin(e.target.value.toUpperCase())}
                    maxLength={15}
                  />
                )}
              </div>

              <div className="flex justify-end gap-3 pt-1">
                {!isGateMode && (
                  <GlassButton variant="ghost" size="md" type="button" onClick={closeLoginModal}>
                    Cancel
                  </GlassButton>
                )}
                <GlassButton
                  variant="primary"
                  size="md"
                  type="submit"
                  icon={<Send size={13} />}
                  disabled={busy}
                  className="w-full sm:w-auto"
                >
                  {busy ? "Sending OTP..." : "Continue & Verify OTP"}
                </GlassButton>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="text-xs text-[var(--text-secondary)]">
                Creating showroom <strong className="text-[var(--text-primary)]">{signupBusinessName}</strong> for{" "}
                <strong className="text-[var(--accent-gold-text)]">{signupName}</strong>
              </div>

              <OtpDeliveryBanner
                challenge={signupChallenge}
                onAutofill={(code) => signupOtpRef.current?.paste(code)}
              />

              <OtpTwofold
                ref={signupOtpRef}
                theme={otpCardTheme}
                brandLabel="JewelBill · Showroom Setup"
                destination={signupChallenge.maskedTarget || ""}
                resendAfter={30}
                autoFocus
                verify={verifySignupOtpTwofold}
                resend={dispatchSignupOtp}
                verifiedTitle="Showroom Verified"
                verifiedSubtitle={
                  <>
                    <strong>{signupBusinessName}</strong> is ready.
                    <br />
                    Launching your vault...
                  </>
                }
                continueLabel="Launch Showroom"
                onVerified={commitVerifiedNow}
                onContinue={commitVerifiedNow}
              />

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setSignupChallenge(null)}
                  className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline"
                >
                  Edit Details
                </button>
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  Auto-verifies on 6th digit
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Forgot / Reset Security PIN */}
      {activeTab === "reset_pin" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Reset Security PIN via OTP
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveTab("pin_login");
                resetMessages();
              }}
              className="text-xs text-[var(--accent-gold-text)] hover:underline"
            >
              Back to PIN Sign In
            </button>
          </div>

          {!resetChallenge ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                resetMessages();
                setBusy(true);
                const res = await sendOtp({
                  email: resetMethod === "EMAIL" ? resetEmail.trim() : undefined,
                  phone: resetMethod === "PHONE" ? resetPhone.trim() : undefined,
                  purpose: "RESET_PIN",
                });
                setBusy(false);
                if (!res.success) {
                  setErrorMsg(res.error || "Unable to dispatch reset OTP.");
                } else {
                  setResetChallenge(res);
                }
              }}
              className="space-y-3"
            >
              <div className="flex items-center gap-2 p-1 rounded-lg bg-black/40 border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setResetMethod("EMAIL")}
                  className={`flex-1 py-1.5 rounded-md text-xs font-medium ${
                    resetMethod === "EMAIL"
                      ? "bg-white/10 text-[#DFC488] border border-[#C5A059]/40"
                      : "text-[var(--text-tertiary)]"
                  }`}
                >
                  Email OTP
                </button>
                <button
                  type="button"
                  onClick={() => setResetMethod("PHONE")}
                  className={`flex-1 py-1.5 rounded-md text-xs font-medium ${
                    resetMethod === "PHONE"
                      ? "bg-white/10 text-[#DFC488] border border-[#C5A059]/40"
                      : "text-[var(--text-tertiary)]"
                  }`}
                >
                  SMS OTP
                </button>
              </div>

              {resetMethod === "EMAIL" ? (
                <GlassInput
                  label="Registered Email Address"
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="owner@yourshowroom.com"
                  required
                />
              ) : (
                <GlassInput
                  label="Registered Mobile Number"
                  type="tel"
                  value={resetPhone}
                  onChange={(e) => setResetPhone(e.target.value)}
                  placeholder="9829012345"
                  required
                />
              )}

              <GlassButton variant="primary" size="md" type="submit" disabled={busy} className="w-full">
                {busy ? "Sending Reset OTP..." : "Send Reset Verification OTP"}
              </GlassButton>
            </form>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                resetMessages();
                if (resetNewPin.trim().length < 4) {
                  setErrorMsg("New PIN must be 4 to 12 characters.");
                  return;
                }
                setBusy(true);
                const res = await resetPinWithOtp({
                  email: resetMethod === "EMAIL" ? resetEmail.trim() : undefined,
                  phone: resetMethod === "PHONE" ? resetPhone.trim() : undefined,
                  challengeId: resetChallenge.challengeId || "",
                  otp: resetOtpInput.trim(),
                  newPin: resetNewPin.trim(),
                });
                setBusy(false);
                if (!res.success) {
                  setErrorMsg(res.error || "Failed to reset Security PIN.");
                } else {
                  setSuccessToast(res.message || "PIN updated! Sign in with your new PIN.");
                  setResetChallenge(null);
                  setResetNewPin("");
                  setResetOtpInput("");
                  setActiveTab("pin_login");
                }
              }}
              className="space-y-3"
            >
              <OtpDeliveryBanner
                challenge={resetChallenge}
                onAutofill={(code) => setResetOtpInput(code)}
              />
              <GlassInput
                label="6-Digit OTP"
                value={resetOtpInput}
                onChange={(e) => setResetOtpInput(e.target.value)}
                placeholder="123456"
                maxLength={6}
                required
              />
              <GlassInput
                label="New Security PIN (4–6 Digits)"
                type="password"
                value={resetNewPin}
                onChange={(e) => setResetNewPin(e.target.value)}
                placeholder="••••••"
                maxLength={12}
                required
              />
              <GlassButton variant="primary" size="md" type="submit" disabled={busy} className="w-full">
                {busy ? "Updating PIN..." : "Verify OTP & Save New PIN"}
              </GlassButton>
            </form>
          )}
        </div>
      )}
    </div>
  );
};

export const AuthGateScreen: React.FC = () => {
  const { theme, setThemeMode } = useShowroom();

  return (
    <div className="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] flex flex-col items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-lg rounded-2xl glass-elevated p-5 sm:p-8 space-y-5 sm:space-y-6">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[var(--accent-cta)] flex items-center justify-center text-[var(--accent-cta-text)] shadow-sm shrink-0">
              <Crown size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--text-primary)]">
                JewelBill <span className="text-[var(--accent-emerald)]">· Showroom Access</span>
              </h1>
              <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-0.5">
                Sign in with your PIN or OTP, or register a new jewellery showroom.
              </p>
            </div>
          </div>

          <div className="shrink-0">
            <ThemeSelector
              theme={theme}
              onSelectTheme={setThemeMode}
              variant="pill"
              align="right"
            />
          </div>
        </div>

        <AuthPanels isGateMode />

        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
          <Link href="/" className="font-semibold text-[var(--accent-gold-text)] hover:underline">
            &larr; JewelBill Website
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/terms" className="hover:text-[var(--accent-gold-text)] transition-colors">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-[var(--accent-gold-text)] transition-colors">
              Privacy (DPDP)
            </Link>
            <Link href="/contact" className="hover:text-[var(--accent-gold-text)] transition-colors">
              Support
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export const LoginModal: React.FC = () => {
  const { isLoginModalOpen, closeLoginModal } = useAuth();

  if (!isLoginModalOpen) return null;

  return (
    <GlassDialog
      isOpen={isLoginModalOpen}
      onClose={closeLoginModal}
      title="Staff Identity & Showroom Access"
      description="Switch showroom roles, sign in via PIN or OTP, or register a new showroom."
      maxWidth="lg"
    >
      <AuthPanels />
    </GlassDialog>
  );
};
