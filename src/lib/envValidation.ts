const KNOWN_DEV_SECRETS = new Set([
  "dev_local_merchant_session_secret_at_least_32_characters_for_hmac_safety",
  "dev_local_admin_session_secret_fallback_minimum_32_bytes",
  "changeme",
  "secret",
]);

export interface EnvValidationResult {
  valid: boolean;
  missing: string[];
  weak: string[];
}

/**
 * F-04 Secrets Gate: Verifies that critical signing and database secrets
 * are present and do not rely on known development defaults in production.
 */
export function validateProductionSecrets(env: NodeJS.ProcessEnv = process.env): EnvValidationResult {
  const required = ["DATABASE_URL", "SESSION_SECRET", "ADMIN_SESSION_SECRET"];
  const missing: string[] = [];
  const weak: string[] = [];

  for (const key of required) {
    const val = (env[key] || "").trim();
    if (!val) {
      missing.push(key);
      continue;
    }
    if (key.includes("SECRET") && (val.length < 32 || KNOWN_DEV_SECRETS.has(val))) {
      weak.push(key);
    }
  }

  return {
    valid: missing.length === 0 && weak.length === 0,
    missing,
    weak,
  };
}
