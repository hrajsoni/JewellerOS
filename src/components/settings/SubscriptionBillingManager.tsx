"use client";

import React, { useState, useEffect } from "react";
import {
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  TicketPercent,
  Check,
  X,
  CreditCard,
  Building2,
  Users,
  HardDrive,
  Receipt,
  Layers,
  ChevronRight,
} from "lucide-react";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassButton } from "../glass/GlassButton";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassBadge } from "../glass/GlassBadge";

export interface SubscriptionBillingManagerProps {
  tenantId: string;
}

export const SubscriptionBillingManager: React.FC<SubscriptionBillingManagerProps> = ({ tenantId }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Upgrade Modal State
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [selectedPlanSlug, setSelectedPlanSlug] = useState<string>("growth");
  const [billingInterval, setBillingInterval] = useState<"MONTHLY" | "YEARLY">("YEARLY");
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [promoResult, setPromoResult] = useState<any>(null);
  const [validatingPromo, setValidatingPromo] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("GATEWAY_ONLINE");
  const [manualUtr, setManualUtr] = useState("");
  const [upgrading, setUpgrading] = useState(false);
  const [upgradeSuccess, setUpgradeSuccess] = useState<any>(null);
  const [manualPending, setManualPending] = useState<any>(null);
  const [manageBusy, setManageBusy] = useState(false);
  const [manageNotice, setManageNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [downgradePlanSlug, setDowngradePlanSlug] = useState("");
  const [invoiceReceipt, setInvoiceReceipt] = useState<any>(null);

  const fetchSubscription = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/billing/subscription?businessId=${encodeURIComponent(tenantId)}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubscription();
  }, [tenantId]);

  const summary = data?.summary;
  const sub = summary?.subscription;
  const limits = summary?.limits || {};
  const features = summary?.features || {};
  const availablePlans = data?.availablePlans || [];
  const addonCatalog = data?.addonCatalog || [];
  const recentPayments = data?.recentPayments || [];

  const handleManageSubscription = async (payload: Record<string, any>) => {
    setManageBusy(true);
    setManageNotice(null);
    try {
      const res = await fetch("/api/billing/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId: tenantId, ...payload }),
      });
      const json = await res.json();
      if (!res.ok) {
        setManageNotice({ ok: false, text: json.error || "Unable to update subscription." });
      } else {
        setManageNotice({ ok: true, text: json.message || "Subscription updated." });
        fetchSubscription();
      }
    } catch {
      setManageNotice({ ok: false, text: "Network error while updating subscription." });
    } finally {
      setManageBusy(false);
    }
  };

  // Selected plan calculation
  const targetPlan = availablePlans.find((p: any) => p.slug === selectedPlanSlug) || availablePlans[1];
  const basePrice = targetPlan
    ? billingInterval === "YEARLY"
      ? Number(targetPlan.yearlyPrice || targetPlan.monthlyPrice * 10)
      : Number(targetPlan.monthlyPrice)
    : 4999;

  const handleApplyPromo = async () => {
    if (!promoCodeInput.trim()) return;
    setValidatingPromo(true);
    setPromoError("");
    setPromoResult(null);

    try {
      const res = await fetch("/api/billing/promo-validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          promoCode: promoCodeInput.trim(),
          planSlug: selectedPlanSlug,
          basePrice,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.valid) {
        setPromoError(json.error || "Invalid promo code.");
      } else {
        setPromoResult(json);
      }
    } catch (err: any) {
      setPromoError("Failed to validate promo code.");
    } finally {
      setValidatingPromo(false);
    }
  };

  const handleConfirmUpgrade = async () => {
    setUpgrading(true);
    setPromoError("");

    try {
      if (paymentMethod === "UPI_MANUAL" || paymentMethod === "BANK_TRANSFER") {
        if (!manualUtr.trim()) {
          setPromoError("Please enter your Bank UTR or UPI Transaction Reference Number.");
          setUpgrading(false);
          return;
        }

        const res = await fetch("/api/billing/manual-submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            planSlug: selectedPlanSlug,
            billingInterval,
            promoCode: promoResult?.valid ? promoResult.code : undefined,
            paymentMethod: paymentMethod === "UPI_MANUAL" ? "UPI" : "BANK_TRANSFER",
            referenceNumber: manualUtr.trim(),
          }),
        });

        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Submission failed.");

        setManualPending({
          referenceNumber: manualUtr.trim(),
          planName: targetPlan?.name,
          amount: netPayable,
        });
        setUpgrading(false);
        fetchSubscription();
        return;
      }

      // Online Gateway Flow: Create Verified Payment Order
      const res = await fetch("/api/billing/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planSlug: selectedPlanSlug,
          billingInterval,
          promoCode: promoResult?.valid ? promoResult.code : undefined,
          paymentMethod: "GATEWAY_ONLINE",
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Order creation failed.");

      const order = json.order;

      // Load Razorpay Checkout SDK dynamically
      const loadScript = (): Promise<boolean> => {
        return new Promise((resolve) => {
          if (typeof window === "undefined") return resolve(false);
          if ((window as any).Razorpay) return resolve(true);
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.async = true;
          script.onload = () => resolve(true);
          script.onerror = () => resolve(false);
          document.body.appendChild(script);
        });
      };

      const scriptLoaded = await loadScript();
      if (!scriptLoaded || !(window as any).Razorpay) {
        throw new Error("Unable to load Razorpay checkout script. Please check your internet connection.");
      }

      const options = {
        key: order.keyId,
        amount: Math.round(Number(order.amount) * 100),
        currency: order.currency || "INR",
        name: "JewelBill SaaS",
        description: `Upgrade to ${order.planName} (${order.billingInterval})`,
        order_id: order.orderId,
        handler: async function (response: any) {
          try {
            setUpgrading(true);
            const verifyRes = await fetch("/api/billing/upgrade", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                businessId: tenantId,
                targetPlanSlug: selectedPlanSlug,
                billingInterval,
                promoCode: promoResult?.valid ? promoResult.code : undefined,
                paymentMethod: "GATEWAY_ONLINE",
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });

            const verifyJson = await verifyRes.json();
            if (!verifyRes.ok) throw new Error(verifyJson.error || "Payment verification failed.");

            setUpgradeSuccess({
              planName: order.planName,
              invoiceNumber: verifyJson.invoiceNumber,
              netAmount: order.amount,
            });
            fetchSubscription();
          } catch (err: any) {
            setPromoError(err?.message || "Failed to verify payment with gateway.");
          } finally {
            setUpgrading(false);
          }
        },
        prefill: {
          name: sub?.businessName || "",
          email: sub?.businessEmail || "",
        },
        theme: {
          color: "#C5A059",
        },
        modal: {
          ondismiss: function () {
            setUpgrading(false);
          },
        },
      };

      const rzp = new (window as any).Razorpay(options);
      rzp.on("payment.failed", function (resp: any) {
        setPromoError(resp.error?.description || "Payment failed at checkout gateway.");
        setUpgrading(false);
      });
      rzp.open();
    } catch (err: any) {
      setPromoError(err?.message || "Failed to complete plan upgrade.");
    } finally {
      // setUpgrading(false) is handled in modal callbacks for online checkout
    }
  };

  const taxableAmount = promoResult?.valid ? promoResult.finalPrice : basePrice;
  const gstAmount = Math.round(taxableAmount * 18) / 100;
  const netPayable = Math.round((taxableAmount + gstAmount) * 100) / 100;

  return (
    <div className="space-y-6">
      {/* Active Subscription Banner */}
      <GlassPanel className="p-6 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-[#C5A059]/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xs uppercase tracking-wider font-bold text-[#DFC488] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#DFC488]" />
                Current JewelBill Subscription
              </span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase tracking-wider border ${
                  sub?.status === "ACTIVE"
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                    : sub?.isTrial || sub?.status === "GRACE_PERIOD" || sub?.status === "PAST_DUE"
                    ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                    : "bg-red-500/10 text-red-400 border-red-500/20"
                }`}
              >
                {sub?.status || "TRIALING"}
              </span>
            </div>

            <h2 className="text-2xl font-bold text-[var(--text-primary)]">
              {sub?.planName || "14-Day Free Evaluation"}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-xl">
              {sub?.isTrial ? (
                <span className="text-amber-400 font-medium">
                  {sub.daysRemaining} days remaining in your free trial. All features unlocked for evaluation.
                </span>
              ) : (
                <span>
                  Billed {sub?.billingInterval?.toLowerCase()} · Next renewal date:{" "}
                  {sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString("en-IN") : "Active"}
                </span>
              )}
            </p>
            {(sub?.status === "GRACE_PERIOD" || sub?.status === "PAST_DUE") && (
              <p className="text-xs text-amber-400 font-medium mt-1.5">
                Renewal grace window active until{" "}
                {sub?.graceEndsAt ? new Date(sub.graceEndsAt).toLocaleDateString("en-IN") : "7 days"}. Please renew to avoid read-only lock.
              </p>
            )}
            {sub?.cancelAtPeriodEnd && (
              <p className="text-xs text-amber-300 mt-1.5">
                Scheduled to cancel at period end. Paid modules remain active until{" "}
                {sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString("en-IN") : "expiry"}.
              </p>
            )}
            {sub?.scheduledPlan && (
              <p className="text-xs text-sky-300 mt-1">
                Scheduled transition to <strong>{sub.scheduledPlan.name}</strong> ({sub.scheduledPlan.billingInterval}) on{" "}
                {new Date(sub.scheduledPlan.effectiveAt).toLocaleDateString("en-IN")}.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!sub?.isTrial && sub?.status === "ACTIVE" && (
              <GlassButton
                variant="secondary"
                size="sm"
                disabled={manageBusy}
                onClick={() => handleManageSubscription({ action: "cancel_at_period_end", cancelAtPeriodEnd: !sub?.cancelAtPeriodEnd })}
              >
                {sub?.cancelAtPeriodEnd ? "Resume Auto-Renewal" : "Cancel at Period End"}
              </GlassButton>
            )}
            <GlassButton
              variant="primary"
              size="md"
              onClick={() => {
                setUpgradeSuccess(null);
                setShowUpgradeModal(true);
              }}
              className="flex items-center gap-2 shadow-lg shadow-amber-500/10"
            >
              <Sparkles className="w-4 h-4" />
              {sub?.isTrial ? "Upgrade to Paid Plan" : "Change or Renew Plan"}
            </GlassButton>
          </div>
        </div>

        {manageNotice && (
          <div
            className={`mt-4 p-3 rounded-xl border text-xs relative z-10 ${
              manageNotice.ok
                ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-400"
                : "bg-red-500/10 border-red-500/25 text-red-400"
            }`}
          >
            {manageNotice.text}
          </div>
        )}
      </GlassPanel>

      {/* Real-time Usage & Allowance Quotas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            key: "limit.staff_seats",
            label: "Staff Accounts",
            icon: Users,
            data: limits["limit.staff_seats"] || { current: 1, limit: 3, unit: "seats", percentage: 33 },
          },
          {
            key: "limit.branches",
            label: "Showroom Branches",
            icon: Building2,
            data: limits["limit.branches"] || { current: 1, limit: 1, unit: "branches", percentage: 100 },
          },
          {
            key: "limit.stock_items",
            label: "Stock Item Capacity",
            icon: Layers,
            data: limits["limit.stock_items"] || { current: 0, limit: 1000, unit: "items", percentage: 0 },
          },
          {
            key: "limit.storage_mb",
            label: "Cloud Media Storage",
            icon: HardDrive,
            data: limits["limit.storage_mb"] || { current: 10, limit: 1024, unit: "mb", percentage: 1 },
          },
        ].map((item) => {
          const Icon = item.icon;
          const d = item.data;
          const isNearLimit = d.percentage >= 85;

          return (
            <GlassPanel key={item.key} className="p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-[var(--text-tertiary)]">
                <span className="font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5 text-[#DFC488]" />
                  {item.label}
                </span>
                <span className="font-mono text-[11px]">
                  {d.current} / {d.limit} {d.unit}
                </span>
              </div>

              <div className="w-full bg-white/[0.06] rounded-full h-2 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isNearLimit ? "bg-amber-400" : "bg-[#C5A059]"
                  }`}
                  style={{ width: `${Math.min(100, d.percentage)}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)]">
                <span>{d.remaining} remaining</span>
                <span className="font-mono">{d.percentage}% used</span>
              </div>
            </GlassPanel>
          );
        })}
      </div>

      {/* Feature Modules Status Grid */}
      <GlassPanel className="p-5">
        <h3 className="text-xs uppercase tracking-wider font-bold text-[#DFC488] mb-4 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#DFC488]" />
          Plan Feature Modules Entitlement
        </h3>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 text-xs">
          {[
            { key: "module.pos", label: "Showroom POS Billing" },
            { key: "module.inventory", label: "Tray & Showcase Inventory" },
            { key: "module.barcode", label: "Thermal Barcode Labels" },
            { key: "module.metal_rates", label: "Live Gold Rate Board" },
            { key: "module.accounts", label: "Accounting & GST" },
            { key: "module.customers", label: "Customer Ledger (Khata)" },
            { key: "module.girvi", label: "Girvi Gold Loans" },
            { key: "module.karigar", label: "Karigar Workshop Orders" },
            { key: "module.consignment", label: "Wholesale & Consignment" },
            { key: "module.advanced_reports", label: "Executive Intelligence" },
            { key: "module.multi_branch", label: "Multi-branch Vaults" },
          ].map((mod) => {
            const isUnlocked = features[mod.key] !== false;
            return (
              <div
                key={mod.key}
                className={`p-2.5 rounded-xl border flex items-center gap-2.5 ${
                  isUnlocked
                    ? "bg-white/[0.02] border-white/[0.08] text-[var(--text-primary)]"
                    : "bg-white/[0.01] border-white/[0.04] text-[var(--text-tertiary)] opacity-60"
                }`}
              >
                {isUnlocked ? (
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <X className="w-4 h-4 text-slate-500 shrink-0" />
                )}
                <span className="font-medium truncate">{mod.label}</span>
              </div>
            );
          })}
        </div>
      </GlassPanel>

      {/* Add-on Capacity Packs & Scheduled Downgrade */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <GlassPanel className="p-5 lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs uppercase tracking-wider font-bold text-[#DFC488] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#DFC488]" />
              Add-on Capacity Packs (Instant Unlock)
            </h3>
            {(sub?.addons || []).length > 0 && (
              <span className="text-[11px] text-emerald-400 font-mono">
                {sub.addons.length} active override pack(s)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {addonCatalog.map((addon: any) => (
              <div
                key={addon.addonType}
                className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.08] flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">{addon.label}</div>
                  <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">{addon.unitLabel}</div>
                  <div className="text-base font-bold font-mono text-[#DFC488] mt-2">
                    ₹{Number(addon.unitPriceInr).toLocaleString("en-IN")}
                    <span className="text-[10px] font-normal text-[var(--text-tertiary)]"> +18% GST</span>
                  </div>
                </div>
                <GlassButton
                  variant="secondary"
                  size="sm"
                  disabled={manageBusy}
                  onClick={() => handleManageSubscription({ action: "purchase_addon", addonType: addon.addonType, quantity: 1 })}
                >
                  Add Pack
                </GlassButton>
              </div>
            ))}
          </div>
        </GlassPanel>

        <GlassPanel className="p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-2">
            <h3 className="text-xs uppercase tracking-wider font-bold text-[var(--text-secondary)]">
              Schedule Next-Cycle Tier Change
            </h3>
            <p className="text-[11px] text-[var(--text-tertiary)]">
              Move to a smaller plan on your next renewal without losing existing branches, invoices, or inventory.
            </p>
            <GlassSelect
              size="sm"
              value={downgradePlanSlug}
              onChange={(val) => setDowngradePlanSlug(val)}
              options={[
                { value: "", label: "Select target tier..." },
                ...availablePlans
                  .filter((p: any) => p.slug !== "trial" && p.slug !== sub?.planSlug)
                  .map((p: any) => ({
                    value: p.slug,
                    label: `${p.name} (₹${Number(p.monthlyPrice).toLocaleString("en-IN")}/mo)`,
                  })),
              ]}
            />
          </div>
          <GlassButton
            variant="secondary"
            size="sm"
            disabled={manageBusy || !downgradePlanSlug}
            onClick={() => handleManageSubscription({ action: "schedule_downgrade", targetPlanSlug: downgradePlanSlug })}
          >
            Schedule for Renewal Date
          </GlassButton>
        </GlassPanel>
      </div>

      {/* Subscription Payment & GST Invoice History */}
      <GlassPanel className="p-5 space-y-3">
        <h3 className="text-xs uppercase tracking-wider font-bold text-[#DFC488] flex items-center gap-2">
          <Receipt className="w-4 h-4 text-[#DFC488]" />
          Subscription Payments &amp; GST Tax Invoices (SAC 998314)
        </h3>
        {recentPayments.length === 0 ? (
          <p className="text-xs text-[var(--text-tertiary)] py-3">
            No subscription invoices recorded yet. Upgrades and add-ons automatically generate GST tax invoices here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase text-[var(--text-tertiary)] border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="py-2 pr-3">Invoice #</th>
                  <th className="py-2 pr-3">Plan / Method</th>
                  <th className="py-2 pr-3">GST (18%)</th>
                  <th className="py-2 pr-3">Net Paid</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {recentPayments.map((pay: any) => (
                  <tr key={pay.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[var(--text-primary)]">{pay.invoiceNumber}</td>
                    <td className="py-2.5 pr-3">
                      <div className="text-[var(--text-primary)]">{pay.planName}</div>
                      <div className="text-[10px] text-[var(--text-tertiary)]">
                        {pay.paymentMethod} {pay.referenceNumber ? `· ${pay.referenceNumber}` : ""}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[var(--text-secondary)]">
                      ₹{Number(pay.taxAmount || 0).toLocaleString("en-IN")}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-bold text-[#DFC488]">
                      ₹{Number(pay.netPaid || 0).toLocaleString("en-IN")}
                    </td>
                    <td className="py-2.5 pr-3">
                      <GlassBadge variant={pay.status === "COMPLETED" ? "emerald" : pay.status === "REFUNDED" ? "coral" : "gold"} size="sm">
                        {pay.status}
                      </GlassBadge>
                    </td>
                    <td className="py-2.5 text-right space-x-2">
                      {pay.status === "PENDING" && (
                        <button
                          type="button"
                          onClick={async () => {
                            setManageBusy(true);
                            try {
                              const r = await fetch("/api/billing/reconcile", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ paymentId: pay.id }),
                              });
                              const j = await r.json();
                              setManageNotice({
                                ok: r.ok,
                                text: r.ok
                                  ? j.message || `Gateway sync complete (${j.status})`
                                  : j.error || "Unable to reconcile payment.",
                              });
                              fetchSubscription();
                            } finally {
                              setManageBusy(false);
                            }
                          }}
                          className="text-[11px] font-medium text-sky-400 hover:underline"
                        >
                          Sync Status
                        </button>
                      )}
                      {pay.invoiceNumber && (
                        <button
                          type="button"
                          onClick={() => setInvoiceReceipt(pay)}
                          className="text-[11px] font-medium text-[#DFC488] hover:underline"
                        >
                          Tax Invoice
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>

      {/* SaaS Tax Invoice Printable Slip Modal */}
      {invoiceReceipt && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--surface-primary)] border border-[var(--border-strong)] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl relative">
            <button
              onClick={() => setInvoiceReceipt(null)}
              className="absolute top-3.5 right-3.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#DFC488] font-bold">JewelBill SaaS Tax Invoice</div>
              <h4 className="text-lg font-bold font-mono text-[var(--text-primary)]">{invoiceReceipt.invoiceNumber}</h4>
              <p className="text-xs text-[var(--text-tertiary)]">SAC Code: 998314 · Cloud ERP Subscription</p>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-1.5 text-xs font-mono">
              <div className="flex justify-between"><span>Plan:</span><span>{invoiceReceipt.planName} ({invoiceReceipt.billingInterval})</span></div>
              <div className="flex justify-between"><span>Base Taxable:</span><span>₹{Number(invoiceReceipt.amount - (invoiceReceipt.discountAmount || 0)).toLocaleString("en-IN")}</span></div>
              <div className="flex justify-between"><span>GST @ 18%:</span><span>₹{Number(invoiceReceipt.taxAmount || 0).toLocaleString("en-IN")}</span></div>
              <div className="flex justify-between pt-1.5 border-t border-white/[0.08] font-bold text-[#DFC488]">
                <span>Net Total:</span><span>₹{Number(invoiceReceipt.netPaid || 0).toLocaleString("en-IN")}</span>
              </div>
              <div className="flex justify-between text-[11px] text-[var(--text-tertiary)] pt-1">
                <span>Date:</span>
                <span>{new Date(invoiceReceipt.paidAt || invoiceReceipt.createdAt).toLocaleDateString("en-IN")}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <GlassButton variant="ghost" size="sm" onClick={() => setInvoiceReceipt(null)}>Close</GlassButton>
              <GlassButton variant="primary" size="sm" onClick={() => window.print()}>Print Invoice</GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* Plan Upgrade & Promo Code Modal */}
      {showUpgradeModal && (
        <div className="fixed inset-0 bg-black/50 dark:bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-[var(--surface-primary)] border border-[var(--border-strong)] rounded-2xl max-w-3xl w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6 shadow-2xl relative">
            <button
              onClick={() => setShowUpgradeModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] transition-colors"
              aria-label="Close upgrade modal"
            >
              <X className="w-5 h-5" />
            </button>

            {manualPending ? (
              <div className="text-center py-8 space-y-4">
                <div className="w-16 h-16 rounded-full bg-amber-500/10 text-amber-400 flex items-center justify-center mx-auto border border-amber-500/30">
                  <Clock className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold text-[var(--text-primary)]">
                  Payment Reference Submitted for Verification
                </h3>
                <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                  Your reference <strong className="font-mono text-amber-400">{manualPending.referenceNumber}</strong> has been
                  submitted for Super Admin verification. Once bank confirmation is complete, your{" "}
                  <strong className="text-[#DFC488]">{manualPending.planName}</strong> plan will activate automatically.
                </p>
                <GlassButton variant="primary" size="md" onClick={() => setShowUpgradeModal(false)}>
                  Close
                </GlassButton>
              </div>
            ) : upgradeSuccess ? (
              <div className="text-center py-8 space-y-4">
                <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/30">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold text-[var(--text-primary)]">
                  Plan Upgraded & Activated Successfully!
                </h3>
                <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                  Your showroom is now active on the <strong className="text-[#DFC488]">{upgradeSuccess.planName}</strong> plan.
                  New allowances and modules have been unlocked with immediate cross-system propagation.
                </p>
                <div className="p-3 bg-white/[0.03] border border-white/[0.08] rounded-xl max-w-sm mx-auto text-xs font-mono text-left">
                  <div className="flex justify-between py-1 border-b border-white/[0.06]">
                    <span className="text-slate-400">Invoice Number:</span>
                    <span className="text-white font-bold">{upgradeSuccess.invoiceNumber}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">Net Amount Paid:</span>
                    <span className="text-emerald-400 font-bold">
                      ₹{Number(upgradeSuccess.netAmount).toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>
                <GlassButton variant="primary" size="md" onClick={() => setShowUpgradeModal(false)}>
                  Back to Showroom Settings
                </GlassButton>
              </div>
            ) : (
              <div className="space-y-6">
                <div>
                  <h3 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-[#DFC488]" />
                    Select Your JewelBill Plan
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    All plans include cloud backups, thermal barcode printing, and GST compliance.
                  </p>
                </div>

                {/* Interval Toggle */}
                <div className="flex items-center justify-center gap-3 p-1.5 bg-white/[0.03] border border-white/[0.08] rounded-xl max-w-xs mx-auto text-xs">
                  <button
                    onClick={() => {
                      setBillingInterval("MONTHLY");
                      setPromoResult(null);
                    }}
                    className={`flex-1 py-1.5 rounded-lg font-medium transition-all ${
                      billingInterval === "MONTHLY"
                        ? "bg-[#C5A059] text-black font-bold shadow"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    Monthly Billing
                  </button>
                  <button
                    onClick={() => {
                      setBillingInterval("YEARLY");
                      setPromoResult(null);
                    }}
                    className={`flex-1 py-1.5 rounded-lg font-medium transition-all flex items-center justify-center gap-1 ${
                      billingInterval === "YEARLY"
                        ? "bg-[#C5A059] text-black font-bold shadow"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    Annual Billing
                    <span className="text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-1 rounded">
                      2 Mo Free
                    </span>
                  </button>
                </div>

                {/* Plan Selector Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {availablePlans
                    .filter((p: any) => p.slug !== "trial")
                    .map((p: any) => {
                      const isSelected = selectedPlanSlug === p.slug;
                      const price =
                        billingInterval === "YEARLY"
                          ? Number(p.yearlyPrice || p.monthlyPrice * 10)
                          : Number(p.monthlyPrice);

                      return (
                        <div
                          key={p.id}
                          onClick={() => {
                            setSelectedPlanSlug(p.slug);
                            setPromoResult(null);
                          }}
                          className={`p-4 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                            isSelected
                              ? "bg-[#C5A059]/10 border-[#C5A059] shadow-lg shadow-amber-500/10"
                              : "bg-white/[0.02] border-white/[0.08] hover:border-white/[0.2]"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <h4 className="font-bold text-sm text-[var(--text-primary)]">{p.name}</h4>
                              {p.badge && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-[#DFC488] font-bold">
                                  {p.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--text-tertiary)] mb-3">{p.description}</p>
                            <div className="font-mono text-xl font-bold text-[#DFC488] mb-2">
                              ₹{price.toLocaleString("en-IN")}
                              <span className="text-xs font-normal text-slate-400">
                                /{billingInterval === "YEARLY" ? "year" : "mo"}
                              </span>
                            </div>
                          </div>

                          <div className="pt-3 border-t border-white/[0.06] text-[11px] space-y-1 text-slate-300">
                            <div>✓ Full POS & Barcodes</div>
                            <div>
                              {p.slug === "growth" || p.slug === "enterprise"
                                ? "✓ Girvi & Karigar Included"
                                : "✕ Girvi / Karigar (Growth only)"}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>

                {/* Promo Code Input Box */}
                <div className="p-4 bg-white/[0.02] border border-white/[0.06] rounded-xl space-y-2">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Promotional / Referral Code
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <TicketPercent className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        placeholder="Try: WELCOME2026 or SARAFABAZAR"
                        value={promoCodeInput}
                        onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                        className="w-full pl-9 pr-3 py-2 bg-black/40 border border-white/[0.1] rounded-lg text-xs text-white uppercase font-mono tracking-wider focus:outline-none focus:border-[#C5A059]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyPromo}
                      disabled={validatingPromo || !promoCodeInput.trim()}
                      className="px-4 py-2 bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold rounded-lg text-white transition-colors disabled:opacity-50"
                    >
                      {validatingPromo ? "Verifying..." : "Apply"}
                    </button>
                  </div>

                  {promoError && <p className="text-xs text-red-400 mt-1">{promoError}</p>}

                  {promoResult?.valid && (
                    <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-400 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-medium">
                        <Check className="w-4 h-4" />
                        Code <strong className="font-mono">{promoResult.code}</strong> applied! (
                        {promoResult.description || "Discount confirmed"})
                      </span>
                      <span className="font-bold font-mono">
                        -₹{promoResult.discountAmount?.toLocaleString("en-IN")}
                      </span>
                    </div>
                  )}
                </div>

                {/* Net Summary & Checkout Button */}
                <div className="p-4 bg-[#C5A059]/10 border border-[#C5A059]/20 rounded-xl space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="text-xs text-slate-400">Total Net Amount Payable (Incl. 18% GST):</div>
                      <div className="text-2xl font-bold font-mono text-[#DFC488] flex items-baseline gap-2">
                        ₹{netPayable.toLocaleString("en-IN")}
                        <span className="text-[11px] font-normal text-slate-400">
                          (SAC 998314 · Instant Activation)
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <GlassSelect
                        size="sm"
                        className="min-w-[230px]"
                        value={paymentMethod}
                        onChange={(val) => setPaymentMethod(val)}
                        options={[
                          { value: "GATEWAY_ONLINE", label: "Online Gateway (Instant)", dotColor: "#1B7F46" },
                          { value: "UPI_MANUAL", label: "Offline UPI QR (Manual Review)", dotColor: "#D99B26" },
                          { value: "BANK_TRANSFER", label: "NEFT / RTGS Wire (Manual Review)", dotColor: "#4F8FF7" },
                        ]}
                      />

                      {(paymentMethod === "UPI_MANUAL" || paymentMethod === "BANK_TRANSFER") && (
                        <input
                          type="text"
                          required
                          placeholder="Enter 12-digit UTR / Ref #"
                          value={manualUtr}
                          onChange={(e) => setManualUtr(e.target.value)}
                          className="p-2 bg-black/60 border border-amber-500/40 rounded-lg text-xs text-amber-300 font-mono"
                        />
                      )}

                      <GlassButton
                        variant="primary"
                        size="md"
                        onClick={handleConfirmUpgrade}
                        disabled={upgrading}
                        className="font-bold flex items-center justify-center gap-2"
                      >
                        {upgrading ? (
                          <span>Processing...</span>
                        ) : (
                          <>
                            <span>
                              {paymentMethod === "GATEWAY_ONLINE" ? "Pay & Activate Now" : "Submit for Verification"}
                            </span>
                            <ChevronRight className="w-4 h-4" />
                          </>
                        )}
                      </GlassButton>
                    </div>
                  </div>

                  {/* Itemized GST Breakdown */}
                  <div className="pt-2 border-t border-white/[0.08] grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono text-slate-400">
                    <div>
                      <span>Base Plan: </span>
                      <strong className="text-white">₹{basePrice.toLocaleString("en-IN")}</strong>
                    </div>
                    {promoResult?.valid && (
                      <div>
                        <span>Discount: </span>
                        <strong className="text-emerald-400">-₹{Number(promoResult.discountAmount).toLocaleString("en-IN")}</strong>
                      </div>
                    )}
                    <div>
                      <span>Taxable Value: </span>
                      <strong className="text-white">₹{taxableAmount.toLocaleString("en-IN")}</strong>
                    </div>
                    <div>
                      <span>18% SaaS GST: </span>
                      <strong className="text-amber-300">₹{gstAmount.toLocaleString("en-IN")}</strong>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
