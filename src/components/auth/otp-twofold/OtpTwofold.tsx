"use client";

import "./otp-twofold.css";
import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import gsap from "gsap";
import { Crown } from "lucide-react";
import { Fold, type Palette } from "./fold";
import * as C from "./choreography";
import { Swap } from "./Swap";
import {
  CAPSULE,
  CHIP,
  DASH_W,
  DIGIT_BASELINE,
  FIELD_H,
  FIELD_W,
  GROUP,
  LENGTH,
  MID_Y,
  slotX,
} from "./layout";
import { SPRINGS, springDuration, springEase } from "./spring";

export interface VerifyResult {
  ok: boolean;
  attemptsLeft: number;
}

export interface OtpTwofoldHandle {
  focus(): void;
  typeDigit(digit: string): void;
  backspace(): void;
  paste(text: string): void;
  submit(): void;
  reset(): void;
}

export interface OtpTwofoldProps {
  ref?: Ref<OtpTwofoldHandle>;
  theme?: "light" | "dark";
  accent?: string;
  brandLabel?: string;
  title?: string;
  verifiedTitle?: string;
  verifiedSubtitle?: ReactNode;
  continueLabel?: string;
  destination?: string;
  resendAfter?: number;
  autoFocus?: boolean;
  verify: (code: string) => Promise<VerifyResult>;
  resend?: () => Promise<void>;
  onResult?: (result: VerifyResult) => void;
  onVerified?: (code: string) => void;
  onContinue?: () => void;
}

type Stage = "entry" | "checking" | "verified" | "locked";
type Notice =
  | { kind: "none" }
  | { kind: "checking" }
  | { kind: "wrong"; left: number }
  | { kind: "evidence"; code: string; left: number }
  | { kind: "locked" }
  | { kind: "offline" }
  | { kind: "sending" }
  | { kind: "sent" }
  | { kind: "resendFailed" };

const ERR = { light: "#E5484D", dark: "#FF6369" };
const PALETTE = {
  light: { hinge: "#FFFFFF", dash: "#0A0A0B", shadow: "#0A0A0B", shadowAlpha: 0.24 },
  dark: { hinge: "#0A0A0B", dash: "#F4F4F5", shadow: "#000000", shadowAlpha: 0.6 },
};

function lightenHex(hex: string, t: number) {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return (
    "#" +
    [(n >> 16) & 255, (n >> 8) & 255, n & 255]
      .map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, "0"))
      .join("")
  );
}

function toHex(color: string, fallback = "#16A34A") {
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) return color;
  if (typeof document === "undefined") return fallback;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return fallback;
  const probe = "#010203";
  ctx.fillStyle = probe;
  ctx.fillStyle = color;
  const v = String(ctx.fillStyle);
  if (v === probe) return fallback;
  if (v.startsWith("#")) return v;
  const n = v.match(/\d+(\.\d+)?/g);
  return n && n.length >= 3
    ? "#" +
        n
          .slice(0, 3)
          .map((c) => Math.round(Number(c)).toString(16).padStart(2, "0"))
          .join("")
    : fallback;
}

function extractCode(text: string) {
  const grouped = text.match(/(?<!\d)(\d{3})[\s-]?(\d{3})(?!\d)/);
  return grouped ? grouped[1] + grouped[2] : text.replace(/\D/g, "");
}

function useReducedMotion() {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduce, setReduce] = useState(
    () => typeof window !== "undefined" && !!window.matchMedia?.(query).matches
  );
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setReduce(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduce;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function OtpTwofold({
  ref,
  theme = "light",
  accent = "#16A34A",
  brandLabel = "JewelBill · Verification",
  title = "Enter verification code",
  verifiedTitle = "Verified",
  verifiedSubtitle,
  continueLabel = "Continue",
  destination = "",
  resendAfter = 30,
  autoFocus = true,
  verify,
  resend,
  onResult,
  onVerified,
  onContinue,
}: OtpTwofoldProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const foldRef = useRef<Fold | null>(null);
  const reduce = useReducedMotion();

  const [code, setCode] = useState("");
  const [stage, setStage] = useState<Stage>("entry");
  const [notice, setNotice] = useState<Notice>({ kind: "none" });
  const [verified, setVerified] = useState(false);
  const [done, setDone] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(resendAfter);

  const codeRef = useRef("");
  const stageRef = useRef<Stage>("entry");
  const focusedRef = useRef(false);
  const keyboardRef = useRef(false);
  const setRef = useRef<[boolean, boolean]>([false, false]);
  const chipShown = useRef(false);
  const runRef = useRef(0);
  const busyUntil = useRef(0);
  const live = useRef<gsap.core.Animation[]>([]);
  const failTl = useRef<gsap.core.Timeline | null>(null);
  const pendingFailure = useRef<(() => void) | null>(null);
  const releaseTl = useRef<gsap.core.Timeline | null>(null);
  const dimTween = useRef<gsap.core.Tween | null>(null);
  const blink = useRef<gsap.core.Tween | null>(null);
  const deadline = useRef(0);
  const sendingRef = useRef(false);
  const [sending, setSending] = useState(false);
  const focusAfterCommit = useRef(false);

  const accentHex = useMemo(() => toHex(accent), [accent]);
  const ok = theme === "dark" ? lightenHex(accentHex, 0.16) : accentHex;
  const palette: Palette = { ...PALETTE[theme], ok, err: ERR[theme] };

  const now = () => gsap.globalTimeline.time();
  const track = <T extends gsap.core.Animation>(a: T) => {
    live.current.push(a);
    if (live.current.length > 80)
      live.current = live.current.filter((x) => x.isActive() || x.progress() < 1);
    return a;
  };
  const at = (time: number, fn: () => void) =>
    track(gsap.delayedCall(Math.max(0, time - now()), fn));
  const setStageNow = (s: Stage) => {
    stageRef.current = s;
    setStage(s);
  };

  useLayoutEffect(() => {
    const f = new Fold(rootRef.current!, palette);
    foldRef.current = f;
    gsap.set(chipRef.current, { x: slotX(0) - CHIP / 2, opacity: 0, scale: 0.6 });
    const liveList = live.current;
    const blinkTween = blink.current;
    return () => {
      runRef.current++;
      f.destroy();
      liveList.forEach((a) => a.kill());
      blinkTween?.kill();
      foldRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (focusAfterCommit.current && stage === "entry") {
      focusAfterCommit.current = false;
      focusInput();
    }
  }, [stage]);

  useEffect(() => {
    foldRef.current?.setPalette(palette);
  }, [theme, accent]);

  useEffect(() => {
    if (autoFocus) focusInput();
  }, []);

  const restartCountdown = () => {
    deadline.current = Date.now() + resendAfter * 1000;
    setSecondsLeft(resendAfter);
  };
  useEffect(() => {
    restartCountdown();
    const id = window.setInterval(() => {
      const s = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000));
      setSecondsLeft((prev) => (prev === s ? prev : s));
    }, 200);
    return () => window.clearInterval(id);
  }, [resendAfter]);

  function placeChip(index: number, delay = 0) {
    const chip = chipRef.current;
    if (!chip) return;
    const show = index < LENGTH && stageRef.current === "entry" && focusedRef.current;
    if (!show) {
      if (chipShown.current)
        gsap.to(chip, {
          opacity: 0,
          scale: 0.7,
          duration: 0.16,
          delay,
          ease: "power2.in",
          overwrite: "auto",
        });
      chipShown.current = false;
      return;
    }
    const x = slotX(index) - CHIP / 2;
    if (!chipShown.current) {
      gsap.set(chip, { x });
      gsap.to(chip, {
        opacity: 1,
        scale: 1,
        duration: reduce ? 0.15 : 0.32,
        delay,
        ease: "back.out(2)",
        overwrite: "auto",
      });
    } else {
      gsap.to(chip, {
        x,
        opacity: 1,
        scale: 1,
        delay,
        overwrite: "auto",
        ...(reduce
          ? { duration: 0.12 }
          : { duration: springDuration(SPRINGS.chip), ease: springEase(SPRINGS.chip) }),
      });
    }
    chipShown.current = true;
    restartBlink();
  }

  function restartBlink() {
    const caret = caretRef.current;
    if (!caret) return;
    blink.current?.kill();
    gsap.set(caret, { opacity: 1 });
    if (reduce) return;
    blink.current = gsap.to(caret, {
      opacity: 0,
      duration: 0.1,
      ease: "power1.inOut",
      repeat: -1,
      yoyo: true,
      repeatDelay: 0.43,
      delay: 0.8,
    });
  }

  function focusInput() {
    if (stageRef.current !== "entry") return;
    focusedRef.current = true;
    inputRef.current?.focus({ preventScroll: true });
    placeChip(codeRef.current.length);
  }

  function finishFailure() {
    if (pendingFailure.current) {
      const start = pendingFailure.current;
      pendingFailure.current = null;
      start();
    }
    if (failTl.current) {
      const tl = failTl.current;
      failTl.current = null;
      tl.progress(1);
    }
    if (releaseTl.current) {
      const tl = releaseTl.current;
      releaseTl.current = null;
      tl.progress(1);
    }
  }

  function apply(raw: string, opts: { cascade?: boolean } = {}) {
    if (stageRef.current !== "entry") return;
    const f = foldRef.current;
    if (!f) return;
    const next = raw.replace(/\D/g, "").slice(0, LENGTH);
    const prev = codeRef.current;
    if (next === prev) return;
    finishFailure();

    let k = 0;
    while (k < prev.length && k < next.length && prev[k] === next[k]) k++;
    for (let i = prev.length - 1; i >= k; i--) C.liftOut(f, i);

    const wasSet = setRef.current;
    const keep: [boolean, boolean] = [0, 1].map(
      (s) => wasSet[s] && next.length >= (s + 1) * GROUP && k >= (s + 1) * GROUP
    ) as [boolean, boolean];
    for (const s of [0, 1] as const) if (wasSet[s] && !keep[s]) track(C.unsetHalf(f, s, keep[1 - s]));
    setRef.current = keep;

    const step = opts.cascade ? 0.06 : 0;
    for (let i = k; i < next.length; i++)
      track(C.dropIn(f, i, next[i], (i - k) * step, reduce));
    for (const s of [0, 1] as const) {
      const last = (s + 1) * GROUP - 1;
      if (!setRef.current[s] && next.length > last) {
        const delay = Math.max(0, last - k) * step;
        setRef.current[s] = true;
        track(C.setHalf(f, s, { delay, tease: !reduce }));
        if (s === 1)
          busyUntil.current = Math.max(
            busyUntil.current,
            now() + delay + (reduce ? 0.18 : 0.48)
          );
      }
    }

    codeRef.current = next;
    setCode(next);
    setNotice((n) =>
      n.kind === "wrong" ||
      n.kind === "evidence" ||
      n.kind === "offline" ||
      n.kind === "sent" ||
      n.kind === "resendFailed"
        ? { kind: "none" }
        : n
    );
    placeChip(next.length, Math.max(0, next.length - 1 - k) * step);
    if (next.length === LENGTH) void submit();
  }

  async function submit() {
    const f = foldRef.current;
    const current = codeRef.current;
    if (!f || current.length < LENGTH || stageRef.current !== "entry") return;
    const run = ++runRef.current;
    setStageNow("checking");
    setNotice({ kind: "checking" });
    setAnnounce("Checking the code");
    placeChip(LENGTH);
    blink.current?.kill();

    let answered = false;
    let notches = 0;
    let winding: gsap.core.Timeline | null = null;
    const joinAt = Math.max(now(), busyUntil.current);
    const earliestAnswer = joinAt + 0.22 + C.NOTCH;
    const wind = () => {
      if (run !== runRef.current || (answered && notches > 0)) return;
      notches++;
      winding = track(C.notch(f, notches, reduce));
      at(now() + C.NOTCH, wind);
    };
    const stopWinding = () => {
      winding?.kill();
      winding = null;
    };
    at(joinAt, () => {
      if (run !== runRef.current) return;
      track(C.join(f, reduce));
      at(now() + 0.22, wind);
    });

    let result: VerifyResult | null = null;
    try {
      result = await verify(current);
    } catch {
      result = null;
    }
    if (run !== runRef.current) return;
    answered = true;
    const showAt = Math.max(now(), earliestAnswer);

    if (!result) {
      at(showAt, () => {
        if (run !== runRef.current) return;
        stopWinding();
        releaseTl.current = track(C.release(f, reduce));
        setStageNow("entry");
        setNotice({ kind: "offline" });
        setAnnounce("Couldn’t check the code. Try again.");
      });
      return;
    }

    try {
      onResult?.(result);
    } catch (err) {
      console.error(err);
    }
    if (run !== runRef.current) return;
    if (result.ok) {
      setStageNow("verified");
      setAnnounce("Code verified");
      at(showAt, () => {
        if (run !== runRef.current) return;
        stopWinding();
        setNotice({ kind: "none" });
        track(
          C.success(
            f,
            {
              onSeat: () => {
                const card = cardRef.current;
                if (card && !reduce) {
                  gsap
                    .timeline()
                    .to(card, { y: 1.5, duration: 0.1, ease: "power2.out" })
                    .to(card, {
                      y: 0,
                      duration: springDuration(SPRINGS.rise),
                      ease: springEase(SPRINGS.rise),
                    });
                }
              },
              onText: () => setVerified(true),
              onActions: () => setDone(true),
              onDone: () => {
                if (keyboardRef.current) continueRef.current?.focus({ preventScroll: true });
                onVerified?.(current);
              },
            },
            reduce
          )
        );
      });
      return;
    }

    const left = result.attemptsLeft;
    codeRef.current = "";
    setCode("");
    setRef.current = [false, false];
    setAnnounce(
      left > 0
        ? `Incorrect code. ${left} ${left === 1 ? "attempt" : "attempts"} left.`
        : "Too many attempts. Get a new code."
    );
    const start = () => {
      if (run !== runRef.current) return;
      pendingFailure.current = null;
      stopWinding();
      setStageNow(left > 0 ? "entry" : "locked");
      setNotice(left > 0 ? { kind: "wrong", left } : { kind: "locked" });
      if (left === 0 && fieldRef.current)
        dimTween.current = track(gsap.to(fieldRef.current, { opacity: 0.4, duration: 0.35, delay: 1.2 }));
      failTl.current = track(
        C.failure(
          f,
          {
            onEvidence: () =>
              left > 0 &&
              setNotice((n) => (n.kind === "wrong" ? { kind: "evidence", code: current, left } : n)),
            onReady: () => {
              failTl.current = null;
              if (left > 0) focusInput();
            },
          },
          reduce
        )
      );
    };
    pendingFailure.current = start;
    at(showAt, () => pendingFailure.current === start && start());
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      pasteText(text);
    } catch {
      focusInput();
    }
  }

  function pasteText(text: string) {
    const digits = extractCode(text);
    if (!focusedRef.current) focusInput();
    apply(digits.length >= LENGTH ? digits : codeRef.current + digits, { cascade: true });
  }

  async function doResend() {
    if (
      !resend ||
      sendingRef.current ||
      secondsLeft > 0 ||
      stageRef.current === "verified" ||
      stageRef.current === "checking"
    )
      return;
    sendingRef.current = true;
    setSending(true);
    const run = runRef.current;
    setNotice({ kind: "sending" });
    let sent = true;
    try {
      await resend();
    } catch {
      sent = false;
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
    if (run !== runRef.current) {
      if (sent) restartCountdown();
      return;
    }
    if (!sent) {
      setNotice({ kind: "resendFailed" });
      setAnnounce("Couldn’t send a new code. Try again.");
      return;
    }
    restartCountdown();
    setNotice({ kind: "sent" });
    setAnnounce("New code sent");
    if (stageRef.current === "locked") {
      dimTween.current?.kill();
      dimTween.current = null;
      if (fieldRef.current) gsap.to(fieldRef.current, { opacity: 1, duration: 0.3, overwrite: "auto" });
      focusAfterCommit.current = true;
      setStageNow("entry");
    }
  }

  function reset(opts: { refocus?: boolean } = {}) {
    runRef.current++;
    live.current.forEach((a) => a.kill());
    live.current = [];
    failTl.current = null;
    releaseTl.current = null;
    dimTween.current = null;
    pendingFailure.current = null;
    blink.current?.kill();
    foldRef.current?.rest();
    if (cardRef.current) gsap.set(cardRef.current, { y: 0 });
    if (fieldRef.current) gsap.set(fieldRef.current, { opacity: 1 });
    gsap.set(chipRef.current, { x: slotX(0) - CHIP / 2, opacity: 0, scale: 0.6 });
    chipShown.current = false;
    setRef.current = [false, false];
    busyUntil.current = 0;
    codeRef.current = "";
    setCode("");
    setStageNow("entry");
    setNotice({ kind: "none" });
    setVerified(false);
    setDone(false);
    setAnnounce("");
    restartCountdown();
    focusedRef.current = document.activeElement === inputRef.current;
    if (opts.refocus) focusAfterCommit.current = true;
    if (focusedRef.current) placeChip(0);
  }

  useImperativeHandle(ref, () => ({
    focus: focusInput,
    typeDigit: (d) => {
      if (!focusedRef.current) focusInput();
      apply(codeRef.current + d);
    },
    backspace: () => apply(codeRef.current.slice(0, -1)),
    paste: pasteText,
    submit: () => void submit(),
    reset: () => reset(),
  }));

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const entryRow = root.querySelector<HTMLElement>('[data-part="row-entry"]');
    const doneRow = root.querySelector<HTMLElement>('[data-part="row-done"]');
    if (!entryRow || !doneRow) return;
    if (!done) {
      gsap.set(entryRow, { opacity: 1, y: 0, visibility: "visible" });
      gsap.set(doneRow, { opacity: 0, y: 12, visibility: "hidden" });
      return;
    }
    gsap.to(entryRow, {
      opacity: 0,
      y: -6,
      duration: 0.15,
      ease: "power2.in",
      onComplete: () => gsap.set(entryRow, { visibility: "hidden" }),
    });
    gsap.set(doneRow, { visibility: "visible" });
    gsap.fromTo(
      doneRow,
      { opacity: 0, y: 14 },
      { opacity: 1, duration: 0.24, delay: 0.14, ease: "power1.out" }
    );
    gsap.to(doneRow, {
      y: 0,
      delay: 0.14,
      duration: springDuration(SPRINGS.rise),
      ease: springEase(SPRINGS.rise),
    });
  }, [done]);

  const s = (n: number) => `${n} ${n === 1 ? "attempt" : "attempts"} left`;
  let noticeKey: string = notice.kind;
  let noticeNode: ReactNode = "\u00a0";
  switch (notice.kind) {
    case "checking":
      noticeNode = "Checking…";
      break;
    case "wrong":
      noticeKey = `wrong-${notice.left}`;
      noticeNode = (
        <span className="tf__err">
          Incorrect code · {s(notice.left)}
        </span>
      );
      break;
    case "evidence":
      noticeKey = `evidence-${notice.left}`;
      noticeNode = (
        <>
          <span className="tf__struck">
            {notice.code.slice(0, GROUP)} {notice.code.slice(GROUP)}
          </span>{" "}
          <span className="tf__err">didn’t match · {s(notice.left)}</span>
        </>
      );
      break;
    case "locked":
      noticeNode = <span className="tf__err">Too many attempts · Get a new code</span>;
      break;
    case "offline":
      noticeNode = (
        <>
          Couldn’t check the code ·{" "}
          <button type="button" className="tf__inline" onClick={() => void submit()}>
            Try again
          </button>
        </>
      );
      break;
    case "sending":
      noticeNode = "Sending a new code…";
      break;
    case "sent":
      noticeNode = "New code sent";
      break;
    case "resendFailed":
      noticeNode = (
        <>
          Couldn’t send a new code ·{" "}
          <button type="button" className="tf__inline" onClick={() => void doResend()}>
            Try again
          </button>
        </>
      );
      break;
  }

  const countdown = clock(secondsLeft);

  return (
    <div
      ref={rootRef}
      className="tf"
      data-theme={theme}
      style={{ "--tf-ok": ok, "--tf-err": ERR[theme] } as CSSProperties}
      role="group"
      aria-labelledby={`${uid}-title`}
    >
      <div ref={cardRef} className="tf__card">
        <div className="tf__brand">
          <Crown size={14} className="text-[#C5A059]" />
          <span>{brandLabel}</span>
        </div>

        <h2 className="tf__title" id={`${uid}-title`}>
          <Swap id={verified ? "verified" : "entry"} reduce={reduce}>
            {verified ? verifiedTitle : title}
          </Swap>
        </h2>
        <p className="tf__sub" id={`${uid}-sub`}>
          <Swap id={verified ? "verified" : "entry"} delay={0.05} reduce={reduce}>
            {verified ? (
              verifiedSubtitle || (
                <>
                  You’re signed in to JewelBill.
                  <br />
                  Showroom session verified cleanly.
                </>
              )
            ) : (
              <>
                Enter the 6-digit code sent to
                <br />
                <span className="tf__dest">{destination}</span>
              </>
            )}
          </Swap>
        </p>

        <div
          ref={fieldRef}
          className="tf__field"
          onPointerDown={() => {
            focusedRef.current = true;
            placeChip(codeRef.current.length);
          }}
        >
          <svg
            className="tf__layer"
            width={FIELD_W}
            height={FIELD_H}
            viewBox={`0 0 ${FIELD_W} ${FIELD_H}`}
            aria-hidden
          >
            <defs>
              <linearGradient
                id={`${uid}-shade`}
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1={MID_Y - CAPSULE / 2}
                x2="0"
                y2={MID_Y - 8}
              >
                <stop offset="0" className="tf__shade-stop" />
                <stop offset="1" className="tf__shade-stop" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 1].map((sIdx) => (
              <g key={sIdx} data-part={`well-${sIdx}`}>
                <line className="tf__well-ring" strokeWidth={CAPSULE + 2} strokeLinecap="round" />
                <line className="tf__well-fill" strokeWidth={CAPSULE} strokeLinecap="round" />
                <line stroke={`url(#${uid}-shade)`} strokeWidth={CAPSULE} strokeLinecap="round" />
              </g>
            ))}
            {Array.from({ length: LENGTH }, (_, i) => (
              <circle
                key={i}
                data-part={`slot-dot-${i}`}
                className="tf__slot-dot"
                cx={slotX(i)}
                cy={MID_Y}
                r={2.5}
              />
            ))}
          </svg>

          <div ref={chipRef} className="tf__chip" aria-hidden>
            <span ref={caretRef} className="tf__caret" />
          </div>

          <svg
            className="tf__layer"
            data-part="ink-layer"
            width={FIELD_W}
            height={FIELD_H}
            viewBox={`0 0 ${FIELD_W} ${FIELD_H}`}
            aria-hidden
          >
            <defs>
              {[0, 1].map((sIdx) => (
                <linearGradient
                  key={sIdx}
                  id={`${uid}-band-${sIdx}`}
                  data-part={`band-grad-${sIdx}`}
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0" className="tf__band-stop" stopOpacity="0" />
                  <stop offset="0.5" className="tf__band-stop" />
                  <stop offset="1" className="tf__band-stop" stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>
            {[0, 1].map((sIdx) => (
              <line
                key={`ink-${sIdx}`}
                data-part={`ink-${sIdx}`}
                className="tf__ink-line"
                strokeLinecap="round"
                opacity={0}
              />
            ))}
            {[0, 1].map((sIdx) => (
              <line
                key={`band-${sIdx}`}
                data-part={`band-${sIdx}`}
                stroke={`url(#${uid}-band-${sIdx})`}
                strokeLinecap="round"
                opacity={0}
              />
            ))}
            {[0, 1].map((sIdx) => (
              <line
                key={`green-${sIdx}`}
                data-part={`green-${sIdx}`}
                className="tf__green"
                strokeLinecap="round"
                opacity={0}
              />
            ))}
          </svg>

          <svg
            className="tf__layer"
            width={FIELD_W}
            height={FIELD_H}
            viewBox={`0 0 ${FIELD_W} ${FIELD_H}`}
            aria-hidden
          >
            <defs>
              {Array.from({ length: LENGTH }, (_, i) => (
                <clipPath key={i} id={`${uid}-clip-${i}`}>
                  <rect data-part={`clip-${i}`} x={0} y={-40} width={0} height={80} />
                </clipPath>
              ))}
            </defs>
            {Array.from({ length: LENGTH }, (_, i) => (
              <g key={i} data-part={`digit-${i}`} opacity={0}>
                <text className="tf__digit" textAnchor="middle" y={DIGIT_BASELINE} />
                <text
                  className="tf__digit tf__digit--on"
                  textAnchor="middle"
                  y={DIGIT_BASELINE}
                  clipPath={`url(#${uid}-clip-${i})`}
                  opacity={0}
                />
              </g>
            ))}
          </svg>

          <svg
            className="tf__layer"
            width={FIELD_W}
            height={FIELD_H}
            viewBox={`0 0 ${FIELD_W} ${FIELD_H}`}
            aria-hidden
          >
            <circle data-part="ring" className="tf__ring" r={0} strokeWidth={1.25} opacity={0} />
            <line data-part="dash" strokeWidth={DASH_W} strokeLinecap="round" />
            <line
              data-part="bang"
              className="tf__bang"
              strokeWidth={3.5}
              strokeLinecap="round"
              opacity={0}
            />
            <circle data-part="dot" r={0} opacity={0} />
          </svg>

          <input
            ref={inputRef}
            className="tf__input"
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            name="one-time-code"
            pattern="[0-9]*"
            enterKeyHint="done"
            spellCheck={false}
            aria-label="Verification code"
            aria-describedby={`${uid}-sub ${uid}-status`}
            aria-invalid={notice.kind === "wrong" || notice.kind === "evidence"}
            aria-busy={stage === "checking"}
            readOnly={stage !== "entry"}
            disabled={stage === "verified" || stage === "locked"}
            onFocus={() => {
              focusedRef.current = true;
              placeChip(codeRef.current.length);
            }}
            onBlur={() => {
              focusedRef.current = false;
              placeChip(codeRef.current.length);
            }}
            onChange={(e) => apply(e.target.value)}
            onPaste={(e) => {
              e.preventDefault();
              pasteText(e.clipboardData.getData("text"));
            }}
            onKeyDown={(e) => {
              keyboardRef.current = true;
              if (e.key === "Enter") void submit();
            }}
            onSelect={(e) => {
              const el = e.currentTarget;
              const end = el.value.length;
              if (el.selectionStart !== end || el.selectionEnd !== end) {
                el.setSelectionRange(end, end);
              }
            }}
          />
        </div>

        <div className="tf__status" id={`${uid}-status`}>
          <Swap id={noticeKey} delay={notice.kind === "wrong" ? 0.18 : 0} reduce={reduce}>
            {noticeNode}
          </Swap>
        </div>

        <div className="tf__actions">
          <div className="tf__row" data-part="row-entry">
            <button
              type="button"
              className="tf__link"
              disabled={stage !== "entry"}
              onClick={() => void pasteFromClipboard()}
            >
              <PasteIcon />
              Paste code
            </button>
            <button
              type="button"
              className="tf__resend"
              disabled={
                !resend ||
                sending ||
                secondsLeft > 0 ||
                stage === "checking" ||
                stage === "verified"
              }
              onClick={() => void doResend()}
            >
              {secondsLeft > 0 ? (
                <>
                  {"Resend in\u00a0"}
                  {countdown.split("").map((ch, i) => (
                    <Swap key={i} id={`${i}-${ch}`} reduce={reduce}>
                      {ch}
                    </Swap>
                  ))}
                </>
              ) : (
                "Resend code"
              )}
            </button>
          </div>
          <div className="tf__row tf__row--done" data-part="row-done">
            <button
              ref={continueRef}
              type="button"
              className="tf__continue"
              tabIndex={done ? 0 : -1}
              onClick={() => (onContinue ? onContinue() : reset({ refocus: keyboardRef.current }))}
            >
              {continueLabel}
              <ArrowIcon />
            </button>
          </div>
        </div>
      </div>
      <span className="tf__sr" role="status" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}

function PasteIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="8" y="2" width="8" height="4" rx="1.2" />
      <path d="M16 4h1.5A2.5 2.5 0 0 1 20 6.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 19.5v-13A2.5 2.5 0 0 1 6.5 4H8" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}
