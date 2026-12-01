"use client";

import React, { useEffect, useRef } from "react";

const PHONE_EMAIL_CLIENT_ID =
  process.env.NEXT_PUBLIC_PHONE_EMAIL_CLIENT_ID || "11178203280990684052";

declare global {
  interface Window {
    phoneEmailListener?: (userObj: { user_json_url: string }) => void;
    phoneEmailReceiver?: (userObj: { user_json_url: string }) => void;
  }
}

interface PhoneEmailWidgetsProps {
  channel: "PHONE" | "EMAIL";
  onVerified: (userJsonUrl: string, channel: "PHONE" | "EMAIL") => void;
}

export const PhoneEmailWidget: React.FC<PhoneEmailWidgetsProps> = ({
  channel,
  onVerified,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onVerified);

  useEffect(() => {
    callbackRef.current = onVerified;
  }, [onVerified]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Clear previous widget DOM before re-mounting
    container.innerHTML = "";

    const widgetDiv = document.createElement("div");
    widgetDiv.className = channel === "PHONE" ? "pe_signin_button" : "pe_verify_email";
    widgetDiv.setAttribute("data-client-id", PHONE_EMAIL_CLIENT_ID);

    const script = document.createElement("script");
    script.src =
      channel === "PHONE"
        ? "https://www.phone.email/sign_in_button_v1.js"
        : "https://www.phone.email/verify_email_v1.js";
    script.async = true;

    if (channel === "PHONE") {
      window.phoneEmailListener = (userObj) => {
        if (userObj?.user_json_url) {
          callbackRef.current(userObj.user_json_url, "PHONE");
        }
      };
    } else {
      window.phoneEmailReceiver = (userObj) => {
        if (userObj?.user_json_url) {
          callbackRef.current(userObj.user_json_url, "EMAIL");
        }
      };
    }

    widgetDiv.appendChild(script);
    container.appendChild(widgetDiv);

    return () => {
      container.innerHTML = "";
    };
  }, [channel]);

  return (
    <div
      ref={containerRef}
      className="min-h-[42px] flex items-center justify-center rounded-lg overflow-hidden"
    />
  );
};
