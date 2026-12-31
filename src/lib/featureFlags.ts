export type LaunchModuleFlagKey =
  | "offline_sync"
  | "girvi"
  | "karigar"
  | "wholesale"
  | "repairs"
  | "payroll"
  | "einvoice"
  | "multi_branch";

export const PILOT_DISABLED_MODULES: ReadonlySet<LaunchModuleFlagKey> = new Set([
  "girvi",
  "karigar",
  "wholesale",
  "repairs",
  "payroll",
  "einvoice",
  "multi_branch",
]);

const ENV_VAR_BY_FLAG: Record<LaunchModuleFlagKey, string> = {
  offline_sync: "JEWELBILL_FLAG_OFFLINE_SYNC",
  girvi: "JEWELBILL_FLAG_GIRVI",
  karigar: "JEWELBILL_FLAG_KARIGAR",
  wholesale: "JEWELBILL_FLAG_WHOLESALE",
  repairs: "JEWELBILL_FLAG_REPAIRS",
  payroll: "JEWELBILL_FLAG_PAYROLL",
  einvoice: "JEWELBILL_FLAG_EINVOICE",
  multi_branch: "JEWELBILL_FLAG_MULTI_BRANCH",
};

const MODULE_LABELS: Record<LaunchModuleFlagKey, string> = {
  offline_sync: "Offline Billing Sync",
  girvi: "Girvi & Gold Loans",
  karigar: "Karigar & Job Work",
  wholesale: "Wholesale & Len-Den",
  repairs: "Repairs & Custom Bookings",
  payroll: "Staff Payroll",
  einvoice: "NIC e-Invoice (GSP)",
  multi_branch: "Multi-Branch Transfers",
};

/**
 * Resolves server-enforced F-01 launch scope module flags.
 * In `pilot_retail` launch mode, non-core specialised modules default to disabled
 * unless explicitly opted in via `JEWELBILL_FLAG_<MODULE>=true`.
 */
export function isLaunchModuleEnabled(flag: LaunchModuleFlagKey): boolean {
  const envName = ENV_VAR_BY_FLAG[flag];
  const explicit = process.env[envName]?.trim().toLowerCase();
  if (explicit === "true" || explicit === "1") return true;
  if (explicit === "false" || explicit === "0") return false;

  const launchMode = process.env.JEWELBILL_LAUNCH_MODE?.trim().toLowerCase();
  if (launchMode === "pilot_retail") {
    return !PILOT_DISABLED_MODULES.has(flag);
  }
  return true;
}

export function getAllLaunchModuleFlags(): Record<LaunchModuleFlagKey, boolean> {
  return {
    offline_sync: isLaunchModuleEnabled("offline_sync"),
    girvi: isLaunchModuleEnabled("girvi"),
    karigar: isLaunchModuleEnabled("karigar"),
    wholesale: isLaunchModuleEnabled("wholesale"),
    repairs: isLaunchModuleEnabled("repairs"),
    payroll: isLaunchModuleEnabled("payroll"),
    einvoice: isLaunchModuleEnabled("einvoice"),
    multi_branch: isLaunchModuleEnabled("multi_branch"),
  };
}

export function assertLaunchModuleEnabled(flag: LaunchModuleFlagKey): {
  allowed: boolean;
  reason?: string;
} {
  if (isLaunchModuleEnabled(flag)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `${MODULE_LABELS[flag]} is currently disabled for this release stage (Launch Gate F-01).`,
  };
}

const FEATURE_KEY_TO_LAUNCH_FLAG: Record<string, LaunchModuleFlagKey> = {
  "module.girvi": "girvi",
  "module.karigar": "karigar",
  "module.consignment": "wholesale",
  "module.wholesale": "wholesale",
  "module.repairs": "repairs",
  "module.payroll": "payroll",
  "module.einvoice": "einvoice",
  "module.multi_branch": "multi_branch",
  "module.offline_sync": "offline_sync",
};

export function assertFeatureKeyLaunchFlag(featureKey: string): {
  allowed: boolean;
  reason?: string;
} {
  const mapped = FEATURE_KEY_TO_LAUNCH_FLAG[featureKey];
  if (!mapped) return { allowed: true };
  return assertLaunchModuleEnabled(mapped);
}
