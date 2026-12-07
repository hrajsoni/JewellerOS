"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { GlassDialog } from "../glass/GlassDialog";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import { GlassBadge } from "../glass/GlassBadge";
import { useAuth, SendOtpResponse } from "../../modules/auth/AuthContext";
import { PhoneEmailWidget } from "./PhoneEmailWidgets";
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
  RefreshCw,
  AlertTriangle,
} from "lucide-react";

type AuthTab = "quick_switch" | "pin_login" | "otp_login" | "signup";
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
    challenge.deliveredVia === "brevo_email" ||
    challenge.deliveredVia === "resend_email" ||
    challenge.deliveredVia === "sms_gateway";

  return (
    <div className="p-3.5 rounded-xl bg-black/50 border border-white/[0.08] text-xs space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--text-secondary)]">
          OTP sent via{" "}
          <span className="font-semibold text-[#DFC488]">
            {challenge.channel === "EMAIL" ? "Email" : "SMS"}
          </span>{" "}
          to{" "}
          <span className="font-mono text-[var(--text-primary)]">{challenge.maskedTarget}</span>
        </span>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
            isLive
              ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
              : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
          }`}
        >
          {challenge.deliveredVia === "brevo_email" || challenge.deliveredVia === "resend_email"
            ? "Live Email"
            : challenge.deliveredVia === "sms_gateway"
            ? "Live SMS"
            : "Sandbox Mode"}
        </span>
      </div>

      {challenge.deliveryError && (
        <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300 flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>{challenge.deliveryError}</span>
        </div>
      )}

      {challenge.devOtpPreview && (
        <div className="pt-1 flex items-center justify-between text-[11px] text-amber-300 border-t border-white/[0.06]">
          <span>
            Sandbox OTP:{" "}
            <strong className="font-mono text-sm tracking-widest text-white">
              {challenge.devOtpPreview}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => onAutofill(challenge.devOtpPreview || "")}
            className="px-2.5 py-1 rounded-md bg-[#C5A059]/20 hover:bg-[#C5A059]/30 text-[#DFC488] font-medium transition-colors"
          >
            Auto-fill
          </button>
        </div>
      )}
    </div>
  );
};

const AuthPanels: React.FC<{ isGateMode?: boolean }> = ({ isGateMode = false }) => {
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
    verifyWithPhoneEmail,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<AuthTab>(
    isGateMode || !isAuthenticated ? "pin_login" : "quick_switch"
  );

  // Shared Feedback
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [resendTimer, setResendTimer] = useState<number>(0);

  // PIN Login State
  const [emailOrPhone, setEmailOrPhone] = useState("");
  const [pin, setPin] = useState("");
  const [showLoginPin, setShowLoginPin] = useState(false);

  // OTP Login State
  const [otpLoginMethod, setOtpLoginMethod] = useState<OtpMethod>("EMAIL");
  const [otpLoginEmail, setOtpLoginEmail] = useState("");
  const [otpLoginPhone, setOtpLoginPhone] = useState("");
  const [otpLoginChallenge, setOtpLoginChallenge] = useState<SendOtpResponse | null>(null);
  const [otpLoginCode, setOtpLoginCode] = useState("");

  // Signup State
  const [signupName, setSignupName] = useState("");
  const [signupBusinessName, setSignupBusinessName] = useState("");
  const [signupMethod, setSignupMethod] = useState<OtpMethod>("EMAIL");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupPin, setSignupPin] = useState("");
  const [showSignupPin, setShowSignupPin] = useState(false);
  const [signupChallenge, setSignupChallenge] = useState<SendOtpResponse | null>(null);
  const [signupOtpCode, setSignupOtpCode] = useState("");

  useEffect(() => {
    if (resendTimer <= 0) return;
    const id = setTimeout(() => setResendTimer((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [resendTimer]);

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
    switchUser(userId);
    setSuccessToast("Staff profile switched!");
    setTimeout(() => {
      setSuccessToast(null);
      closeLoginModal();
    }, 450);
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
    setOtpLoginCode("");
    setResendTimer(30);
    setSuccessToast(
      res.deliveredVia === "dev_sandbox"
        ? `Sandbox OTP generated for ${res.maskedTarget}`
        : `6-digit OTP sent to ${res.maskedTarget}`
    );
  };

  const handleSendLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await dispatchLoginOtp();
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!otpLoginChallenge?.challengeId || otpLoginCode.trim().length !== 6) {
      setErrorMsg("Enter the 6-digit OTP code.");
      return;
    }
    setBusy(true);
    const res = await loginWithOtp({
      email: otpLoginMethod === "EMAIL" ? otpLoginEmail.trim() : undefined,
      phone: otpLoginMethod === "PHONE" ? otpLoginPhone.trim() : undefined,
      challengeId: otpLoginChallenge.challengeId,
      otp: otpLoginCode.trim(),
    });
    setBusy(false);

    if (res.success) {
      setSuccessToast("OTP verified! Signing in...");
      setOtpLoginChallenge(null);
      if (!isGateMode) {
        setTimeout(() => {
          setSuccessToast(null);
          closeLoginModal();
        }, 450);
      }
    } else {
      setErrorMsg(res.error || "OTP verification failed.");
    }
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
    setSignupOtpCode("");
    setResendTimer(30);
    setSuccessToast(
      res.deliveredVia === "dev_sandbox"
        ? `Sandbox OTP generated for ${res.maskedTarget}`
        : `Verification OTP sent to ${res.maskedTarget}`
    );
  };

  const handleSendSignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await dispatchSignupOtp();
  };

  const handleCompleteSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!signupChallenge?.challengeId || signupOtpCode.trim().length !== 6) {
      setErrorMsg("Enter the 6-digit OTP to verify your showroom account.");
      return;
    }

    setBusy(true);
    const res = await registerAccount({
      fullName: signupName.trim(),
      email: signupMethod === "EMAIL" ? signupEmail.trim() : undefined,
      phone: signupMethod === "PHONE" ? signupPhone.trim() : undefined,
      pin: signupPin.trim(),
      role: "OWNER",
      businessName: signupBusinessName.trim(),
      challengeId: signupChallenge.challengeId,
      otp: signupOtpCode.trim(),
    });
    setBusy(false);

    if (res.success) {
      setSuccessToast("Showroom account created & verified!");
      setSignupChallenge(null);
      if (!isGateMode) {
        setTimeout(() => {
          setSuccessToast(null);
          closeLoginModal();
        }, 500);
      }
    } else {
      setErrorMsg(res.error || "Registration failed.");
    }
  };

  const handlePhoneEmailLogin = async (userJsonUrl: string) => {
    resetMessages();
    setBusy(true);
    const res = await verifyWithPhoneEmail({
      user_json_url: userJsonUrl,
      mode: "login",
    });
    setBusy(false);

    if (res.success) {
      setSuccessToast("Verified via Phone.email! Signing in...");
      if (!isGateMode) {
        setTimeout(() => {
          setSuccessToast(null);
          closeLoginModal();
        }, 450);
      }
    } else {
      setErrorMsg(res.error || "Instant sign-in failed.");
    }
  };

  const handlePhoneEmailSignup = async (userJsonUrl: string) => {
    resetMessages();
    if (!signupPin.trim() || signupPin.trim().length < 4) {
      setErrorMsg("Please set a 4 to 6-digit Security PIN above before verifying.");
      return;
    }
    setBusy(true);
    const res = await verifyWithPhoneEmail({
      user_json_url: userJsonUrl,
      mode: "signup",
      fullName: signupName.trim() || undefined,
      businessName: signupBusinessName.trim() || undefined,
      pin: signupPin.trim(),
    });
    setBusy(false);

    if (res.success) {
      setSuccessToast("Showroom verified & created via Phone.email!");
      if (!isGateMode) {
        setTimeout(() => {
          setSuccessToast(null);
          closeLoginModal();
        }, 500);
      }
    } else {
      setErrorMsg(res.error || "Instant registration failed.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Segmented Tab Selector */}
      <div
        className={`grid gap-1.5 p-1 rounded-xl bg-white/[0.03] border border-white/[0.06] ${
          !isGateMode && isAuthenticated ? "grid-cols-4" : "grid-cols-3"
        }`}
      >
        {!isGateMode && isAuthenticated && (
          <button
            type="button"
            onClick={() => {
              setActiveTab("quick_switch");
              resetMessages();
            }}
            className={`py-2 px-2.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === "quick_switch"
                ? "bg-[#C5A059] text-[#08090C] shadow-sm"
                : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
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
          className={`py-2 px-2.5 rounded-lg text-xs font-semibold transition-all ${
            activeTab === "pin_login"
              ? "bg-[#C5A059] text-[#08090C] shadow-sm"
              : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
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
          className={`py-2 px-2.5 rounded-lg text-xs font-semibold transition-all ${
            activeTab === "otp_login"
              ? "bg-[#C5A059] text-[#08090C] shadow-sm"
              : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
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
          className={`py-2 px-2.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
            activeTab === "signup"
              ? "bg-[#C5A059] text-[#08090C] shadow-sm"
              : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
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
                    <span>PIN: {u.pin}</span>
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

              <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
                <div className="text-[11px] text-center text-[var(--text-tertiary)] uppercase tracking-wider">
                  Or Instant Verify via Phone.email ({otpLoginMethod === "EMAIL" ? "Email" : "SMS"})
                </div>
                <PhoneEmailWidget channel={otpLoginMethod} onVerified={handlePhoneEmailLogin} />
              </div>
            </form>
          ) : (
            <form onSubmit={handleVerifyLoginOtp} className="space-y-4">
              <OtpDeliveryBanner
                challenge={otpLoginChallenge}
                onAutofill={(code) => setOtpLoginCode(code)}
              />

              <GlassInput
                label="Enter 6-Digit Verification OTP"
                type="text"
                maxLength={6}
                placeholder="123456"
                value={otpLoginCode}
                onChange={(e) => setOtpLoginCode(e.target.value.replace(/[^0-9]/g, ""))}
                prefixSymbol={<KeyRound size={14} className="text-[var(--text-tertiary)]" />}
                required
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setOtpLoginChallenge(null)}
                    className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline"
                  >
                    Change Contact
                  </button>
                  <button
                    type="button"
                    disabled={resendTimer > 0 || busy}
                    onClick={dispatchLoginOtp}
                    className="text-xs text-[#DFC488] disabled:text-[var(--text-tertiary)] flex items-center gap-1"
                  >
                    <RefreshCw size={11} />
                    {resendTimer > 0 ? `Resend in ${resendTimer}s` : "Resend OTP"}
                  </button>
                </div>
                <GlassButton variant="primary" size="md" type="submit" disabled={busy}>
                  {busy ? "Signing In..." : "Verify & Sign In"}
                </GlassButton>
              </div>
            </form>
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

              <div className="pt-3 border-t border-white/[0.06] space-y-2">
                <div className="text-[11px] text-center text-[var(--text-tertiary)] uppercase tracking-wider">
                  Or Instant Verify & Launch via Phone.email ({signupMethod === "EMAIL" ? "Email" : "SMS"})
                </div>
                <p className="text-[10px] text-center text-[var(--text-tertiary)]">
                  Enter your Name, Showroom Name & PIN above first, then click below:
                </p>
                <PhoneEmailWidget channel={signupMethod} onVerified={handlePhoneEmailSignup} />
              </div>
            </form>
          ) : (
            <form onSubmit={handleCompleteSignup} className="space-y-4">
              <div className="text-xs text-[var(--text-secondary)]">
                Creating showroom <strong className="text-white">{signupBusinessName}</strong> for{" "}
                <strong className="text-[#DFC488]">{signupName}</strong>
              </div>

              <OtpDeliveryBanner
                challenge={signupChallenge}
                onAutofill={(code) => setSignupOtpCode(code)}
              />

              <GlassInput
                label="Enter 6-Digit Verification OTP *"
                type="text"
                maxLength={6}
                placeholder="123456"
                value={signupOtpCode}
                onChange={(e) => setSignupOtpCode(e.target.value.replace(/[^0-9]/g, ""))}
                prefixSymbol={<KeyRound size={14} className="text-[var(--text-tertiary)]" />}
                required
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSignupChallenge(null)}
                    className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline"
                  >
                    Edit Details
                  </button>
                  <button
                    type="button"
                    disabled={resendTimer > 0 || busy}
                    onClick={dispatchSignupOtp}
                    className="text-xs text-[#DFC488] disabled:text-[var(--text-tertiary)] flex items-center gap-1"
                  >
                    <RefreshCw size={11} />
                    {resendTimer > 0 ? `Resend in ${resendTimer}s` : "Resend OTP"}
                  </button>
                </div>
                <GlassButton variant="primary" size="md" type="submit" disabled={busy}>
                  {busy ? "Creating Showroom..." : "Verify & Launch Showroom"}
                </GlassButton>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
};

export const AuthGateScreen: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#08090C] text-[var(--text-primary)] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[var(--surface-primary)] border border-white/[0.08] shadow-2xl backdrop-blur-xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3.5 border-b border-white/[0.06] pb-4">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#C5A059] to-[#8E6D2F] flex items-center justify-center text-[#08090C] shadow-lg shadow-[#C5A059]/20 shrink-0">
            <Crown size={22} />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
              JewelBill <span className="text-[#C5A059]">· Showroom Access</span>
            </h1>
            <p className="text-xs text-[var(--text-tertiary)]">
              Sign in with your PIN or OTP, or register a new jewellery showroom.
            </p>
          </div>
        </div>

        <AuthPanels isGateMode />

        <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
          <span>14-Day Free Trial · GST & BIS HUID Compliant</span>
          <div className="flex items-center gap-3">
            <Link href="/terms" className="hover:text-[#DFC488] transition-colors">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-[#DFC488] transition-colors">
              Privacy (DPDP)
            </Link>
            <Link href="/contact" className="hover:text-[#DFC488] transition-colors">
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
