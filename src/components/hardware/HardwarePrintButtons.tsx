"use client";

import React, { useState } from "react";
import { Printer, Tag, Check, AlertCircle, Loader2 } from "lucide-react";
import { FinalizedInvoice } from "@/modules/invoicing/types";
import { buildEscposReceipt, printDirectWebUsb } from "@/lib/hardware/escposPrinter";
import { buildTsplJewelleryTag, sendTsplToSerial, JewelleryTagData } from "@/lib/hardware/tsplPrinter";

interface DirectReceiptButtonProps {
  invoice: FinalizedInvoice;
  className?: string;
}

export function DirectReceiptButton({ invoice, className }: DirectReceiptButtonProps) {
  const [printing, setPrinting] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "fallback" | "error">("idle");
  const [msg, setMsg] = useState("");

  const handlePrint = async () => {
    setPrinting(true);
    setStatus("idle");

    try {
      const bytes = buildEscposReceipt(invoice, { cutPaper: true, openCashDrawer: true });
      const res = await printDirectWebUsb(bytes);

      if (res.success) {
        setStatus("success");
        setMsg("Printed to USB thermal printer!");
      } else {
        // Fallback to standard browser print
        setStatus("fallback");
        setMsg(res.error || "WebUSB not connected, opening system print dialog...");
        window.print();
      }
    } catch (e: any) {
      setStatus("error");
      setMsg(e.message || "Print failed");
      window.print();
    } finally {
      setPrinting(false);
      setTimeout(() => setStatus("idle"), 4000);
    }
  };

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        onClick={handlePrint}
        disabled={printing}
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition shadow-sm ${className || ""}`}
      >
        {printing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
        Direct Thermal Print (USB)
      </button>
      {status === "success" && (
        <span className="text-[10px] text-emerald-400 flex items-center gap-1">
          <Check className="w-3 h-3" /> {msg}
        </span>
      )}
      {(status === "fallback" || status === "error") && (
        <span className="text-[10px] text-amber-400 flex items-center gap-1">
          <AlertCircle className="w-3 h-3" /> {msg}
        </span>
      )}
    </div>
  );
}

interface DirectTagPrintButtonProps {
  tagData: JewelleryTagData;
  className?: string;
}

export function DirectTagPrintButton({ tagData, className }: DirectTagPrintButtonProps) {
  const [printing, setPrinting] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [msg, setMsg] = useState("");

  const handlePrint = async () => {
    setPrinting(true);
    setStatus("idle");

    try {
      const tspl = buildTsplJewelleryTag(tagData);
      const res = await sendTsplToSerial(tspl);

      if (res.success) {
        setStatus("success");
        setMsg("Sent to TSC tag printer!");
      } else {
        setStatus("error");
        setMsg(res.error || "Serial port not connected");
      }
    } catch (e: any) {
      setStatus("error");
      setMsg(e.message || "Tag print failed");
    } finally {
      setPrinting(false);
      setTimeout(() => setStatus("idle"), 4000);
    }
  };

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        onClick={handlePrint}
        disabled={printing}
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition shadow-sm ${className || ""}`}
      >
        {printing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Tag className="w-3.5 h-3.5" />}
        Print Tag (TSPL)
      </button>
      {status === "success" && (
        <span className="text-[10px] text-emerald-400 flex items-center gap-1">
          <Check className="w-3 h-3" /> {msg}
        </span>
      )}
      {status === "error" && (
        <span className="text-[10px] text-amber-400 flex items-center gap-1">
          <AlertCircle className="w-3 h-3" /> {msg}
        </span>
      )}
    </div>
  );
}
