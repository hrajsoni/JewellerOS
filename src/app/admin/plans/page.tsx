"use client";

import React, { useState, useEffect } from "react";
import { CreditCard, Check, X, Sparkles, Plus, RefreshCw, Shield, Layers } from "lucide-react";

export default function AdminPlansPage() {
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingPlan, setEditingPlan] = useState<any>(null);
  const [formState, setFormState] = useState({
    name: "",
    slug: "",
    description: "",
    badge: "",
    monthlyPrice: 1999,
    yearlyPrice: 19990,
    trialDays: 14,
    isPublished: true,
    staffLimit: 5,
    branchLimit: 1,
    stockLimit: 5000,
    girvi: true,
    karigar: true,
    consignment: false,
    multiBranch: false,
  });
  const [saving, setSaving] = useState(false);
  const [planError, setPlanError] = useState("");

  const fetchPlans = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/plans");
      if (res.ok) {
        const json = await res.json();
        setPlans(json.plans || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
  }, []);

  const openCreateModal = () => {
    setPlanError("");
    setEditingPlan({ isNew: true });
    setFormState({
      name: "",
      slug: "",
      description: "",
      badge: "",
      monthlyPrice: 2999,
      yearlyPrice: 29990,
      trialDays: 14,
      isPublished: true,
      staffLimit: 10,
      branchLimit: 2,
      stockLimit: 10000,
      girvi: true,
      karigar: true,
      consignment: true,
      multiBranch: false,
    });
  };

  const openEditModal = (p: any) => {
    setPlanError("");
    setEditingPlan(p);
    const getLim = (k: string, d: number) => p.entitlements?.find((e: any) => e.featureKey === k)?.limitValue ?? d;
    const getMod = (k: string) => Boolean(p.entitlements?.find((e: any) => e.featureKey === k)?.enabled);
    setFormState({
      name: p.name || "",
      slug: p.slug || "",
      description: p.description || "",
      badge: p.badge || "",
      monthlyPrice: Number(p.monthlyPrice || 0),
      yearlyPrice: Number(p.yearlyPrice || 0),
      trialDays: Number(p.trialDays || 14),
      isPublished: p.isPublished !== false,
      staffLimit: getLim("limit.staff_seats", 5),
      branchLimit: getLim("limit.branches", 1),
      stockLimit: getLim("limit.stock_items", 5000),
      girvi: getMod("module.girvi"),
      karigar: getMod("module.karigar"),
      consignment: getMod("module.consignment"),
      multiBranch: getMod("module.multi_branch"),
    });
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setPlanError("");
    try {
      const entitlements = [
        { featureKey: "limit.staff_seats", enabled: true, limitValue: Number(formState.staffLimit), unit: "seats" },
        { featureKey: "limit.branches", enabled: true, limitValue: Number(formState.branchLimit), unit: "branches" },
        { featureKey: "limit.stock_items", enabled: true, limitValue: Number(formState.stockLimit), unit: "items" },
        { featureKey: "module.girvi", enabled: formState.girvi },
        { featureKey: "module.karigar", enabled: formState.karigar },
        { featureKey: "module.consignment", enabled: formState.consignment },
        { featureKey: "module.multi_branch", enabled: formState.multiBranch },
      ];
      const isNew = Boolean(editingPlan?.isNew);
      const res = await fetch("/api/admin/plans", {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isNew ? { slug: formState.slug } : { id: editingPlan.id }),
          name: formState.name,
          description: formState.description,
          badge: formState.badge || null,
          monthlyPrice: Number(formState.monthlyPrice),
          yearlyPrice: Number(formState.yearlyPrice),
          trialDays: Number(formState.trialDays),
          isPublished: formState.isPublished,
          entitlements,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to save plan.");
      setEditingPlan(null);
      fetchPlans();
    } catch (err: any) {
      setPlanError(err?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const featureLabels: Record<string, string> = {
    "module.pos": "Showroom POS & Fast Invoicing",
    "module.inventory": "Inventory & Physical Tray Tracking",
    "module.barcode": "Thermal Barcode Printing & Scanning",
    "module.metal_rates": "Live Gold/Silver Rate Board",
    "module.accounts": "Double-entry Accounting & GST Reports",
    "module.customers": "Customer Khata & Credit Ledger",
    "module.girvi": "Girvi Lending & Gold Loan Accounting",
    "module.karigar": "Karigar & Workshop Order Tracking",
    "module.consignment": "Wholesale & Consignment Approval",
    "module.advanced_reports": "Executive Intelligence & GSTR Exporters",
    "module.multi_branch": "Multi-branch Vaults & Stock Transfers",
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            Plans & Pricing Studio
            <span className="text-xs font-mono font-normal bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded-full">
              4 Active Tiers
            </span>
          </h1>
          <p className="text-xs text-slate-400">
            Configure commercial plan tiers, module entitlements, and allowance thresholds.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={openCreateModal}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-lg transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Plan
          </button>
          <button
            onClick={fetchPlans}
            className="flex items-center gap-2 px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 rounded-lg transition-colors border border-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-amber-400" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Plan Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {plans.map((p) => {
          const staffLimit = p.entitlements?.find((e: any) => e.featureKey === "limit.staff_seats")?.limitValue;
          const branchLimit = p.entitlements?.find((e: any) => e.featureKey === "limit.branches")?.limitValue;
          const stockLimit = p.entitlements?.find((e: any) => e.featureKey === "limit.stock_items")?.limitValue;

          return (
            <div
              key={p.id}
              className={`rounded-2xl p-5 border flex flex-col justify-between ${
                p.slug === "growth"
                  ? "bg-gradient-to-b from-slate-900 via-slate-900 to-amber-950/20 border-amber-500/40 shadow-xl shadow-amber-500/5 relative"
                  : "bg-slate-900 border-slate-800"
              }`}
            >
              {p.badge && (
                <span className="absolute -top-2.5 right-4 text-[10px] uppercase font-bold tracking-wider bg-amber-500 text-slate-950 px-2 py-0.5 rounded-full">
                  {p.badge}
                </span>
              )}

              <div>
                <h3 className="font-bold text-slate-100 text-base">{p.name}</h3>
                <p className="text-xs text-slate-400 mt-1 min-h-[32px]">{p.description}</p>

                <div className="mt-4 mb-4 pb-4 border-b border-slate-800">
                  <div className="text-2xl font-bold font-mono text-slate-100">
                    ₹{Number(p.monthlyPrice).toLocaleString("en-IN")}
                    <span className="text-xs text-slate-400 font-normal"> / mo</span>
                  </div>
                  {p.yearlyPrice && (
                    <div className="text-[11px] text-amber-400 mt-0.5">
                      ₹{Number(p.yearlyPrice).toLocaleString("en-IN")} / year (billed annually)
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="font-semibold text-slate-400 text-[11px] uppercase tracking-wider mb-2">
                    Included Allowances
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Staff Accounts:</span>
                    <span className="font-mono font-semibold">{staffLimit || "Custom"} seats</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Showroom Branches:</span>
                    <span className="font-mono font-semibold">{branchLimit || "Custom"}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Stock Capacity:</span>
                    <span className="font-mono font-semibold">{stockLimit?.toLocaleString("en-IN") || "Unlimited"}</span>
                  </div>
                </div>

                <div className="mt-4 pt-4 border-t border-slate-800 space-y-2 text-xs">
                  <div className="font-semibold text-slate-400 text-[11px] uppercase tracking-wider mb-2">
                    Specialized Modules
                  </div>
                  {["module.girvi", "module.karigar", "module.consignment", "module.multi_branch"].map((fk) => {
                    const ent = p.entitlements?.find((e: any) => e.featureKey === fk);
                    const enabled = ent?.enabled;
                    return (
                      <div key={fk} className="flex items-center gap-2">
                        {enabled ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <X className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                        )}
                        <span className={enabled ? "text-slate-200" : "text-slate-500 line-through"}>
                          {featureLabels[fk] || fk}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {p._count?.subscriptions || 0} active · v{p.versions?.[0]?.version || 1}
                </span>
                <button
                  type="button"
                  onClick={() => openEditModal(p)}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-400 font-semibold border border-slate-700"
                >
                  Edit Plan
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {editingPlan && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl relative">
            <button onClick={() => setEditingPlan(null)} className="absolute top-4 right-4 text-slate-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-base font-bold text-slate-100 mb-3">
              {editingPlan.isNew ? "Create New Commercial Plan" : `Edit Plan · ${editingPlan.name}`}
            </h3>
            {planError && <div className="p-2.5 mb-3 rounded bg-red-500/10 border border-red-500/30 text-xs text-red-400">{planError}</div>}
            <form onSubmit={handleSavePlan} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">Plan Name</label>
                  <input required value={formState.name} onChange={(e) => setFormState({ ...formState, name: e.target.value })} className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100" />
                </div>
                {editingPlan.isNew && (
                  <div>
                    <label className="block text-slate-300 mb-1">Slug</label>
                    <input required value={formState.slug} onChange={(e) => setFormState({ ...formState, slug: e.target.value })} placeholder="heritage-pro" className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 font-mono" />
                  </div>
                )}
                <div>
                  <label className="block text-slate-300 mb-1">Monthly Price (₹)</label>
                  <input type="number" required value={formState.monthlyPrice} onChange={(e) => setFormState({ ...formState, monthlyPrice: Number(e.target.value) })} className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 font-mono" />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Yearly Price (₹)</label>
                  <input type="number" value={formState.yearlyPrice} onChange={(e) => setFormState({ ...formState, yearlyPrice: Number(e.target.value) })} className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-400 mb-1">Staff Seats</label>
                  <input type="number" value={formState.staffLimit} onChange={(e) => setFormState({ ...formState, staffLimit: Number(e.target.value) })} className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 font-mono" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Branches</label>
                  <input type="number" value={formState.branchLimit} onChange={(e) => setFormState({ ...formState, branchLimit: Number(e.target.value) })} className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 font-mono" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Stock Items</label>
                  <input type="number" value={formState.stockLimit} onChange={(e) => setFormState({ ...formState, stockLimit: Number(e.target.value) })} className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                {(["girvi", "karigar", "consignment", "multiBranch"] as const).map((k) => (
                  <label key={k} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={formState[k]} onChange={(e) => setFormState({ ...formState, [k]: e.target.checked })} />
                    <span>Enable {k}</span>
                  </label>
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button type="button" onClick={() => setEditingPlan(null)} className="px-4 py-2 bg-slate-800 rounded-lg text-slate-300">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-amber-500 text-slate-950 font-bold rounded-lg">{saving ? "Saving..." : "Save & Version Plan"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
