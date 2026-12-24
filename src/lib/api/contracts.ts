import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse } from "@/lib/authSessionHelper";
import {
  InvoicePermissionError,
  InvoiceQuotaError,
  InvoiceValidationError,
  SyncConflictError,
} from "@/lib/invoicing/finalizeInvoiceService";

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "ENTITLEMENT_RESTRICTED"
  | "INTERNAL_ERROR";

export const API_ERROR_STATUS: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  ENTITLEMENT_RESTRICTED: 403,
  INTERNAL_ERROR: 500,
};

export interface ApiErrorBody {
  success: false;
  error: string;
  code: ApiErrorCode;
  requestId: string;
  details?: unknown;
}

export class ApiContractError extends Error {
  public readonly code: ApiErrorCode;
  public readonly status: number;
  public readonly details?: unknown;

  constructor(
    code: ApiErrorCode,
    message: string,
    options?: { status?: number; details?: unknown }
  ) {
    super(message);
    this.name = "ApiContractError";
    this.code = code;
    this.status = options?.status ?? API_ERROR_STATUS[code];
    this.details = options?.details;
  }
}

const SAFE_REQUEST_ID_RE = /[^a-zA-Z0-9._:-]/g;

/**
 * Extracts and sanitizes a client-supplied `x-request-id` header or generates a UUIDv4.
 */
export function getOrCreateRequestId(request?: Request | null): string {
  const raw = request?.headers?.get("x-request-id")?.trim();
  if (raw) {
    const sanitized = raw.replace(SAFE_REQUEST_ID_RE, "").slice(0, 64);
    if (sanitized.length >= 1) {
      return sanitized;
    }
  }
  return crypto.randomUUID();
}

/**
 * Wraps a successful JSON payload with `success: true`, `requestId`, and `X-Request-Id` header.
 */
export function apiSuccessResponse<T extends Record<string, unknown>>(
  payload: T,
  options?: { status?: number; requestId?: string; headers?: HeadersInit }
): NextResponse {
  const requestId = options?.requestId || crypto.randomUUID();
  const headers = new Headers(options?.headers);
  headers.set("X-Request-Id", requestId);
  return NextResponse.json(
    {
      ...payload,
      success: true,
      requestId,
    },
    {
      status: options?.status ?? 200,
      headers,
    }
  );
}

const SENSITIVE_INTERNAL_PATTERNS: RegExp[] = [
  /postgres(?:ql)?:\/\//i,
  /mysql:\/\//i,
  /mongodb(?:\+srv)?:\/\//i,
  /redis:\/\//i,
  /\bprisma\b/i,
  /PrismaClient/i,
  /ConnectorError/i,
  /Query engine/i,
  /Raw query failed/i,
  /Can't reach database server/i,
  /\bECONNREFUSED\b/i,
  /\bETIMEDOUT\b/i,
  /\bENOTFOUND\b/i,
  /\bP[12]\d{3}\b/,
  /\b(?:SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|ALTER\s+TABLE|DROP\s+TABLE)\b/i,
  /\b(?:relation|table|column|constraint|schema)\s+["'`]/i,
  /Unique constraint failed/i,
  /Foreign key constraint/i,
  /\b(?:password|secret|api_?key|access_?token)\s*[:=]/i,
  /\bat\s+(?:async\s+)?[\w.$<>]+\s+\([^)]+\)/,
  /[a-zA-Z]:\\(?:Users|Windows|Program Files|Downloadss|app|src|node_modules)/i,
  /\/(?:var|usr|app|home|srv|node_modules)\//i,
];

const DEFAULT_PUBLIC_INTERNAL_ERROR =
  "An unexpected internal server error occurred. Please reference your requestId if contacting support.";

/**
 * Strips raw SQL, Prisma schema/table/constraint details, file paths, and connection strings
 * so internal DB or infrastructure details never leak in public 500 error responses.
 */
export function sanitizePublicErrorMessage(
  err: unknown,
  fallback = DEFAULT_PUBLIC_INTERNAL_ERROR
): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : String(err ?? "");
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  for (const pattern of SENSITIVE_INTERNAL_PATTERNS) {
    if (pattern.test(trimmed)) {
      return fallback;
    }
  }

  return trimmed.slice(0, 240);
}

/**
 * Validates `data` against a Zod schema, throwing a structured `ApiContractError` (`VALIDATION_ERROR`, 400)
 * on failure.
 */
export function validateWithSchema<T>(
  schema: z.ZodType<T>,
  data: unknown,
  contextLabel?: string
): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join(".") : "(root)",
      message: issue.message,
      code: issue.code,
    }));
    const firstMsg = issues[0]?.message || "Invalid request payload.";
    const message = contextLabel
      ? `${contextLabel}: ${firstMsg}`
      : firstMsg.startsWith("Validation Error:")
        ? firstMsg
        : `Validation Error: ${firstMsg}`;

    throw new ApiContractError("VALIDATION_ERROR", message, {
      status: 400,
      details: { issues },
    });
  }
  return parsed.data;
}

/**
 * Reads and parses the JSON body of an HTTP Request, optionally validating against a Zod schema.
 * Rejects malformed JSON or invalid payloads before any database mutation occurs.
 */
export async function parseJsonBody<T = Record<string, any>>(
  request: Request,
  schema?: z.ZodType<T>
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiContractError("VALIDATION_ERROR", "Invalid JSON request payload.");
  }

  if (!schema) {
    if (raw === null || typeof raw !== "object") {
      throw new ApiContractError(
        "VALIDATION_ERROR",
        "Validation Error: Request body must be a JSON object or array."
      );
    }
    return raw as T;
  }

  return validateWithSchema(schema, raw);
}

/**
 * Extracts URL query parameters into a plain record and optionally validates them with a Zod schema.
 */
export function parseQueryParams<T = Record<string, string>>(
  request: Request,
  schema?: z.ZodType<T>
): T {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    throw new ApiContractError("VALIDATION_ERROR", "Invalid request URL.");
  }

  const params: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    params[key] = value;
  }

  if (!schema) {
    return params as T;
  }

  return validateWithSchema(schema, params);
}

function isZodErrorLike(err: unknown): err is { name: string; issues: Array<{ path: Array<string | number>; message: string; code?: string }> } {
  return Boolean(
    err &&
      typeof err === "object" &&
      (err as any).name === "ZodError" &&
      Array.isArray((err as any).issues)
  );
}

function getPrismaKnownErrorCode(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const anyErr = err as Record<string, any>;
  const name = String(anyErr.name || "");
  const code = typeof anyErr.code === "string" ? anyErr.code : "";
  if (
    (name === "PrismaClientKnownRequestError" || name.includes("Prisma")) &&
    /^P\d{4}$/.test(code)
  ) {
    return code;
  }
  return null;
}

function buildErrorJsonResponse(
  body: ApiErrorBody,
  status: number
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "X-Request-Id": body.requestId,
    },
  });
}

/**
 * Maps any thrown error (ApiContractError, ZodError, authErrorResponse, Prisma P2002/P2025/P2003,
 * domain conflict/validation/entitlement errors, or unknown internal errors) into a uniform JSON error
 * response `{ success: false, error, code, requestId, details? }` with `X-Request-Id` header.
 */
export function apiErrorResponse(
  err: unknown,
  requestId: string,
  options?: { route?: string; fallbackMessage?: string }
): NextResponse {
  const rid = requestId || crypto.randomUUID();

  // 1. Explicit ApiContractError
  if (err instanceof ApiContractError) {
    if (err.status >= 500) {
      console.error(`[API_ERROR][${rid}]`, {
        route: options?.route,
        code: err.code,
        status: err.status,
        message: err.message,
      });
      return buildErrorJsonResponse(
        {
          success: false,
          error: options?.fallbackMessage || sanitizePublicErrorMessage(err.message),
          code: err.code,
          requestId: rid,
        },
        err.status
      );
    }
    return buildErrorJsonResponse(
      {
        success: false,
        error: err.message,
        code: err.code,
        requestId: rid,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      err.status
    );
  }

  // 2. Direct ZodError
  if (isZodErrorLike(err)) {
    const issues = err.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join(".") : "(root)",
      message: issue.message,
      code: issue.code,
    }));
    const firstMsg = issues[0]?.message || "Invalid request payload.";
    return buildErrorJsonResponse(
      {
        success: false,
        error: firstMsg.startsWith("Validation Error:")
          ? firstMsg
          : `Validation Error: ${firstMsg}`,
        code: "VALIDATION_ERROR",
        requestId: rid,
        details: { issues },
      },
      400
    );
  }

  // 3. Auth / RBAC / Tenant / Branch helper errors
  const authRes = authErrorResponse(err);
  if (authRes) {
    const status = authRes.status;
    const code: ApiErrorCode = status === 401 ? "UNAUTHORIZED" : "FORBIDDEN";
    const rawMessage = err instanceof Error ? err.message : String(err || "");
    const message =
      status === 401 && !rawMessage.toLowerCase().includes("unauthorized")
        ? `Unauthorized: ${rawMessage || "Active session is required."}`
        : rawMessage || (status === 401 ? "Unauthorized: Authentication required." : "Access forbidden.");
    return buildErrorJsonResponse(
      {
        success: false,
        error: message,
        code,
        requestId: rid,
      },
      status
    );
  }

  // 4. Prisma known request errors (redacted)
  const prismaCode = getPrismaKnownErrorCode(err);
  if (prismaCode === "P2002") {
    return buildErrorJsonResponse(
      {
        success: false,
        error: "A record with the same unique identifier already exists.",
        code: "CONFLICT",
        requestId: rid,
      },
      409
    );
  }
  if (prismaCode === "P2025") {
    return buildErrorJsonResponse(
      {
        success: false,
        error: "The requested record was not found.",
        code: "NOT_FOUND",
        requestId: rid,
      },
      404
    );
  }
  if (prismaCode === "P2003") {
    return buildErrorJsonResponse(
      {
        success: false,
        error: "Referenced record does not exist or cannot be linked.",
        code: "VALIDATION_ERROR",
        requestId: rid,
      },
      400
    );
  }

  // 5. Domain Invoice / Sync typed errors
  if (err instanceof InvoicePermissionError) {
    return buildErrorJsonResponse(
      {
        success: false,
        error: err.message,
        code: "FORBIDDEN",
        requestId: rid,
      },
      403
    );
  }
  if (err instanceof SyncConflictError) {
    return buildErrorJsonResponse(
      {
        success: false,
        error: err.message,
        code: "CONFLICT",
        requestId: rid,
      },
      409
    );
  }
  if (err instanceof InvoiceQuotaError) {
    return buildErrorJsonResponse(
      {
        success: false,
        error: err.message,
        code: "ENTITLEMENT_RESTRICTED",
        requestId: rid,
      },
      403
    );
  }
  if (err instanceof InvoiceValidationError) {
    return buildErrorJsonResponse(
      {
        success: false,
        error: err.message,
        code: "VALIDATION_ERROR",
        requestId: rid,
      },
      400
    );
  }

  // Domain errors carrying explicit HTTP status & code (e.g. StockAuditError, MetalCustodyError)
  if (
    err instanceof Error &&
    typeof (err as any).status === "number" &&
    (err as any).status >= 400 &&
    (err as any).status < 500 &&
    typeof (err as any).code === "string"
  ) {
    return buildErrorJsonResponse(
      {
        success: false,
        error: err.message,
        code: (err as any).code as ApiErrorCode,
        requestId: rid,
      },
      (err as any).status
    );
  }

  // 6. Domain string-prefixed errors
  const msg = err instanceof Error ? err.message : String(err || "");

  if (
    msg.includes("allowance reached") ||
    msg.includes("limit reached") ||
    msg.includes("limit exceeded") ||
    msg.includes("quota reached") ||
    msg.startsWith("ENTITLEMENT_RESTRICTED:")
  ) {
    return buildErrorJsonResponse(
      {
        success: false,
        error: msg,
        code: "ENTITLEMENT_RESTRICTED",
        requestId: rid,
      },
      403
    );
  }

  if (
    msg.startsWith("DUPLICATE_SUBMISSION:") ||
    msg.startsWith("DUPLICATE_SETTLEMENT:") ||
    msg.startsWith("DUPLICATE_RETURN:") ||
    msg.startsWith("REVERSAL_CONFLICT:") ||
    msg.startsWith("CONFLICT_CLOSING:") ||
    msg.startsWith("LOCKED_PERIOD_CONFLICT:") ||
    msg.startsWith("BARCODE_CONFLICT:") ||
    msg.startsWith("SOLD_BARCODE_CONFLICT:") ||
    msg.startsWith("INVALID_RETURN_STATE:") ||
    msg.includes("Double-Selling Conflict:") ||
    msg.includes("CONFLICT_CLOSING:") ||
    msg.includes("DUPLICATE_SUBMISSION:") ||
    msg.includes("DUPLICATE_SETTLEMENT:") ||
    msg.includes("REVERSAL_CONFLICT:") ||
    msg.includes("LOCKED_PERIOD_CONFLICT:")
  ) {
    return buildErrorJsonResponse(
      {
        success: false,
        error: msg,
        code: "CONFLICT",
        requestId: rid,
      },
      409
    );
  }

  if (
    msg.startsWith("NOT_FOUND:") ||
    msg.startsWith("INVOICE_NOT_FOUND:") ||
    msg.includes("NOT_FOUND:") ||
    /\bnot found\b/i.test(msg)
  ) {
    // Only treat short domain "not found" errors as 404 when not a Prisma/SQL error
    if (!SENSITIVE_INTERNAL_PATTERNS.some((p) => p.test(msg))) {
      return buildErrorJsonResponse(
        {
          success: false,
          error: msg,
          code: "NOT_FOUND",
          requestId: rid,
        },
        404
      );
    }
  }

  if (msg.includes("Double-Entry Accounting Violation:")) {
    return buildErrorJsonResponse(
      {
        success: false,
        error: msg,
        code: "VALIDATION_ERROR",
        requestId: rid,
      },
      422
    );
  }

  if (
    msg.startsWith("VALIDATION_ERROR:") ||
    msg.startsWith("Validation Error:") ||
    msg.startsWith("DISCREPANCY_APPROVAL_REQUIRED:") ||
    msg.startsWith("OVERPAYMENT_CONFLICT:") ||
    msg.startsWith("EXCESSIVE_REFUND:") ||
    msg.startsWith("RETURN_ITEM_MISMATCH:") ||
    msg.includes("VALIDATION_ERROR:") ||
    msg.includes("DISCREPANCY_APPROVAL_REQUIRED:")
  ) {
    return buildErrorJsonResponse(
      {
        success: false,
        error: msg,
        code: "VALIDATION_ERROR",
        requestId: rid,
      },
      400
    );
  }

  // 7. Unhandled internal server error (500): log structured details on server, redact publicly
  console.error(`[API_ERROR][${rid}]`, {
    route: options?.route,
    code: "INTERNAL_ERROR",
    status: 500,
    errorName: err instanceof Error ? err.name : typeof err,
    prismaCode: prismaCode ?? undefined,
    message: msg,
    stack: err instanceof Error ? err.stack : undefined,
  });

  const safeError = options?.fallbackMessage
    ? sanitizePublicErrorMessage(options.fallbackMessage)
    : sanitizePublicErrorMessage(err);

  return buildErrorJsonResponse(
    {
      success: false,
      error: safeError,
      code: "INTERNAL_ERROR",
      requestId: rid,
    },
    500
  );
}

// ============================================================================
// Reusable Zod Validation Helpers & Route Schemas
// ============================================================================

const optionalTrimmedString = (max = 250) =>
  z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z.string().max(max).optional().nullable()
  );

const nonEmptyTrimmedString = (label: string, max = 200) =>
  z
    .string({ message: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} exceeds maximum length (${max}).`);

const optionalQueryInt = (label: string, min: number, max: number) =>
  z.preprocess(
    (v) => {
      if (v === undefined || v === null || v === "") return undefined;
      return typeof v === "string" ? Number(v) : v;
    },
    z
      .number({ message: `${label} must be a valid integer.` })
      .int(`${label} must be an integer.`)
      .min(min, `${label} must be at least ${min}.`)
      .max(max, `${label} must be at most ${max}.`)
      .optional()
  );

const requiredPositiveNumber = (label: string) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
    z
      .number({ message: `${label} must be a valid number.` })
      .finite(`${label} must be finite.`)
      .gt(0, `${label} must be greater than 0.`)
  );

const optionalNonNegativeNumber = (label: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? undefined : typeof v === "string" ? Number(v) : v),
    z
      .number({ message: `${label} must be a valid number.` })
      .finite(`${label} must be finite.`)
      .min(0, `${label} cannot be negative.`)
      .optional()
  );

const optionalPositiveNumber = (label: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? undefined : typeof v === "string" ? Number(v) : v),
    z
      .number({ message: `${label} must be a valid number.` })
      .finite(`${label} must be finite.`)
      .gt(0, `${label} must be greater than 0.`)
      .optional()
  );

export const PaginationQuerySchema = z
  .object({
    limit: optionalQueryInt("limit", 1, 500),
    page: optionalQueryInt("page", 1, 10000),
    offset: optionalQueryInt("offset", 0, 1000000),
    branchId: optionalTrimmedString(100),
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
  })
  .passthrough();

export const StockQuerySchema = PaginationQuerySchema.extend({
  status: z
    .enum([
      "IN_SHOWCASE",
      "IN_VAULT",
      "RESERVED",
      "SOLD",
      "WITH_KARIGAR",
      "IN_REPAIR",
      "ON_MEMO",
      "DAMAGED",
      "RETURNED_TO_SUPPLIER",
    ])
    .optional(),
  metal: z.enum(["GOLD", "SILVER", "PLATINUM"]).optional(),
}).passthrough();

export const AccountsQuerySchema = PaginationQuerySchema.extend({
  previewClosing: z.enum(["0", "1"]).optional(),
  reconcileBranch: z.enum(["0", "1"]).optional(),
  shiftLabel: optionalTrimmedString(50),
}).passthrough();

export const StaffQuerySchema = z
  .object({
    limit: optionalQueryInt("limit", 10, 200),
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
  })
  .passthrough();

export const CustomerCreateSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    name: nonEmptyTrimmedString("Customer name", 100),
    phone: nonEmptyTrimmedString("Customer phone", 25),
    email: optionalTrimmedString(150),
    city: optionalTrimmedString(50),
    address: optionalTrimmedString(300),
    gstin: optionalTrimmedString(30),
    panNumber: optionalTrimmedString(20),
  })
  .passthrough();

export const CustomerLedgerPatchSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    branchId: optionalTrimmedString(100),
    customerId: optionalTrimmedString(100),
    customerPhone: optionalTrimmedString(30),
    customerName: optionalTrimmedString(100),
    paymentAmount: requiredPositiveNumber("paymentAmount"),
    entryType: z
      .enum(["collect_udhar", "record_advance", "add_udhar", "credit_adjustment"])
      .optional()
      .default("collect_udhar"),
    method: optionalTrimmedString(50),
    notes: optionalTrimmedString(300),
    idempotencyKey: optionalTrimmedString(128),
  })
  .passthrough()
  .refine((data) => Boolean(data.customerId || data.customerPhone), {
    message: "customerId or customerPhone is required.",
  });

const MetalRateEntrySchema = z
  .object({
    metal: optionalTrimmedString(20),
    purityKey: optionalTrimmedString(20),
    purity: optionalTrimmedString(20),
    purityPercent: optionalPositiveNumber("purityPercent"),
    sellingRate: optionalPositiveNumber("sellingRate"),
    rate: optionalPositiveNumber("rate"),
    purchaseRate: optionalNonNegativeNumber("purchaseRate"),
  })
  .passthrough()
  .refine((r) => (r.sellingRate ?? r.rate) !== undefined, {
    message: "Each rate entry must specify a positive sellingRate or rate.",
  });

export const RateUpdateSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    updatedById: optionalTrimmedString(100),
    source: optionalTrimmedString(50),
    notes: optionalTrimmedString(300),
    rates: z
      .array(MetalRateEntrySchema, {
        message: "Rates array must contain at least one metal rate entry.",
      })
      .min(1, "Rates array must contain at least one metal rate entry."),
  })
  .passthrough();

export const StockCreateSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    branchId: optionalTrimmedString(100),
    barcode: nonEmptyTrimmedString("Barcode", 100),
    sku: nonEmptyTrimmedString("SKU", 100),
    title: nonEmptyTrimmedString("Title", 150),
    category: optionalTrimmedString(60),
    metal: optionalTrimmedString(20),
    purityKey: optionalTrimmedString(20),
    grossWeight: requiredPositiveNumber("grossWeight"),
    stoneWeight: optionalNonNegativeNumber("stoneWeight"),
    otherDeductions: optionalNonNegativeNumber("otherDeductions"),
    netWeight: requiredPositiveNumber("netWeight"),
    fineGoldEq: optionalNonNegativeNumber("fineGoldEq"),
    makingType: optionalTrimmedString(30),
    makingValue: optionalNonNegativeNumber("makingValue"),
    acquisitionCost: optionalNonNegativeNumber("acquisitionCost"),
    trayLocation: optionalTrimmedString(100),
    huid: optionalTrimmedString(40),
    supplierId: optionalTrimmedString(100),
    stockMode: z.enum(["single", "bulk_weight"]).optional().default("single"),
    pieceCount: optionalNonNegativeNumber("pieceCount"),
    isUncountedBulk: z.boolean().optional().default(false),
    diamondCarats: optionalNonNegativeNumber("diamondCarats"),
    diamondPieces: optionalNonNegativeNumber("diamondPieces"),
    diamondClarity: optionalTrimmedString(40),
    localSourceJeweller: optionalTrimmedString(120),
    notes: optionalTrimmedString(500),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    const stone = data.stoneWeight ?? 0;
    const ded = data.otherDeductions ?? 0;
    if (stone + ded > data.grossWeight + 0.0001) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stoneWeight"],
        message: "Validation Error: Stone and deduction weights cannot exceed grossWeight.",
      });
    }
    if (data.netWeight > data.grossWeight + 0.0001) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["netWeight"],
        message: "Validation Error: netWeight cannot exceed grossWeight.",
      });
    }
  });

export const StockPatchSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    branchId: optionalTrimmedString(100),
    stockItemId: optionalTrimmedString(100),
    barcode: optionalTrimmedString(100),
    action: z.enum(["reintake", "edit_item", "status_update"]).optional(),
    status: optionalTrimmedString(40),
    trayLocation: optionalTrimmedString(100),
    reason: optionalTrimmedString(300),
    title: optionalTrimmedString(150),
    purityKey: optionalTrimmedString(20),
    grossWeight: optionalPositiveNumber("grossWeight"),
    stoneWeight: optionalNonNegativeNumber("stoneWeight"),
    otherDeductions: optionalNonNegativeNumber("otherDeductions"),
    netWeight: optionalPositiveNumber("netWeight"),
    fineGoldEq: optionalNonNegativeNumber("fineGoldEq"),
    makingType: optionalTrimmedString(30),
    makingValue: optionalNonNegativeNumber("makingValue"),
    acquisitionCost: optionalNonNegativeNumber("acquisitionCost"),
    huid: optionalTrimmedString(40),
    stockMode: z.enum(["single", "bulk_weight"]).optional(),
    pieceCount: optionalNonNegativeNumber("pieceCount"),
    isUncountedBulk: z.boolean().optional(),
    diamondCarats: optionalNonNegativeNumber("diamondCarats"),
    diamondPieces: optionalNonNegativeNumber("diamondPieces"),
    diamondClarity: optionalTrimmedString(40),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    if (!data.stockItemId && !data.barcode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stockItemId"],
        message: "stockItemId or barcode is required.",
      });
    }
    if (data.action === "reintake") {
      const reason = (data.reason || "").trim();
      if (reason.length < 5 || reason === "Status updated") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["reason"],
          message:
            "An explicit audit reason (at least 5 characters) is required for SOLD stock re-intake.",
        });
      }
    }
  });

const JournalLineSchema = z
  .object({
    accountId: optionalTrimmedString(100),
    accountCode: optionalTrimmedString(40),
    debit: optionalNonNegativeNumber("debit"),
    debitAmount: optionalNonNegativeNumber("debitAmount"),
    credit: optionalNonNegativeNumber("credit"),
    creditAmount: optionalNonNegativeNumber("creditAmount"),
  })
  .passthrough()
  .refine((l) => Boolean(l.accountId || l.accountCode), {
    message: "Each journal line must specify a valid accountId or accountCode.",
  });

export const AccountsMutationSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    action: z
      .enum([
        "record_expense",
        "reverse_expense",
        "reverse_journal",
        "branch_cash_transfer",
        "record_closing",
        "reverse_closing",
        "post_journal",
      ])
      .optional(),
    voucherNumber: optionalTrimmedString(100),
    description: optionalTrimmedString(300),
    lines: z.array(JournalLineSchema).optional(),
    payload: z.record(z.string(), z.unknown()).optional(),
    idempotencyKey: optionalTrimmedString(128),
    date: z.union([z.string(), z.date()]).optional(),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    const p = (data.payload || {}) as Record<string, any>;
    if (data.action === "record_expense") {
      const amt = Number(p.amount ?? 0);
      if (!Number.isFinite(amt) || amt <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload", "amount"],
          message: "VALIDATION_ERROR: Expense amount must be greater than ₹0.00.",
        });
      }
      return;
    }
    if (data.action === "reverse_expense") {
      if (!p.expenseId || !String(p.expenseId).trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload", "expenseId"],
          message: "expenseId is required to reverse an expense.",
        });
      }
      return;
    }
    if (data.action === "reverse_journal") {
      if (!p.journalEntryId || !String(p.journalEntryId).trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload", "journalEntryId"],
          message: "journalEntryId is required.",
        });
      }
      return;
    }
    if (data.action === "branch_cash_transfer") {
      const amt = Number(p.amount ?? 0);
      if (!Number.isFinite(amt) || amt <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload", "amount"],
          message: "VALIDATION_ERROR: Transfer amount must be greater than ₹0.00.",
        });
      }
      return;
    }
    if (data.action === "record_closing") {
      const cash = Number(p.physicalCash ?? 0);
      if (!Number.isFinite(cash) || cash < 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload", "physicalCash"],
          message: "VALIDATION_ERROR: physicalCash must be a valid non-negative number.",
        });
      }
      return;
    }
    if (data.action === "reverse_closing") {
      if (!p.closingId || !String(p.closingId).trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload", "closingId"],
          message: "closingId is required to reverse a closing.",
        });
      }
      return;
    }
    // Direct journal voucher
    if (!data.description || !Array.isArray(data.lines) || data.lines.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lines"],
        message:
          "A valid journal voucher requires description and at least 2 balanced monetary lines.",
      });
    }
  });

export const StaffMutationSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    action: z.enum([
      "add_staff",
      "issue_advance",
      "pay_salary",
      "part_salary",
      "add_incentive",
      "add_deduction",
      "resignation_settlement",
      "reverse_payment",
    ]),
    payload: z.record(z.string(), z.unknown()).optional().default({}),
    idempotencyKey: optionalTrimmedString(128),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    const p = (data.payload || {}) as Record<string, any>;
    if (data.action === "add_staff") {
      if (!p.name || !String(p.name).trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload", "name"],
          message: "Staff name is required.",
        });
      }
      if (p.monthlySalary !== undefined && p.monthlySalary !== null) {
        const sal = Number(p.monthlySalary);
        if (!Number.isFinite(sal) || sal < 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["payload", "monthlySalary"],
            message: "monthlySalary must be a valid non-negative number.",
          });
        }
      }
      return;
    }
    if (data.action === "reverse_payment") {
      if (!p.paymentId || !String(p.paymentId).trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload", "paymentId"],
          message: "paymentId is required for reversal.",
        });
      }
      return;
    }
    if (!p.staffId || !String(p.staffId).trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["payload", "staffId"],
        message: "staffId is required.",
      });
    }
  });

export const StaffPatchSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    staffId: nonEmptyTrimmedString("staffId", 100),
    name: optionalTrimmedString(100),
    phone: optionalTrimmedString(25),
    role: optionalTrimmedString(50),
    monthlySalary: optionalNonNegativeNumber("monthlySalary"),
    status: optionalTrimmedString(25),
    branchId: optionalTrimmedString(100),
  })
  .passthrough();

export const WholesaleActionSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    action: z.enum(["add_partner", "local_purchase", "issue_memo"]).optional(),
    payload: z.record(z.string(), z.unknown()).optional().default({}),
    jewellerPartnerName: optionalTrimmedString(150),
    items: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    const p = (data.payload || {}) as Record<string, any>;
    if (data.action === "add_partner") {
      if (!p.businessName || !String(p.businessName).trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload", "businessName"],
          message: "Partner businessName is required.",
        });
      }
      return;
    }
    if (data.action === "local_purchase") {
      const localName = String(p.localJewellerName || "").trim();
      const itemName = String(p.itemName || "").trim();
      const netWeight = Number(p.netWeight ?? 0);
      if (!localName || !itemName || !Number.isFinite(netWeight) || netWeight <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payload"],
          message: "Local jeweller name, item name, and positive netWeight are required.",
        });
      }
      return;
    }
    const partnerName = p.jewellerPartnerName || data.jewellerPartnerName;
    const items = Array.isArray(p.items) ? p.items : Array.isArray(data.items) ? data.items : [];
    if (!partnerName || !String(partnerName).trim() || items.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "jewellerPartnerName and at least one consignment item are required.",
      });
    }
  });

export const WholesalePatchSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    action: z.enum(["settle_lenden", "return", "return_items", "convert"]).optional().default("return"),
    memoId: nonEmptyTrimmedString("memoId", 100),
    itemIds: z.array(z.string()).optional().default([]),
    invoiceNumber: optionalTrimmedString(80),
    returnedWeight: optionalNonNegativeNumber("returnedWeight"),
    returnedPieces: optionalNonNegativeNumber("returnedPieces"),
    soldLines: z.array(z.record(z.string(), z.unknown())).optional(),
    notes: optionalTrimmedString(500),
  })
  .passthrough();

export const SettingsPatchSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    businessName: optionalTrimmedString(150),
    legalFirmName: optionalTrimmedString(150),
    tagline: optionalTrimmedString(200),
    address: optionalTrimmedString(300),
    city: optionalTrimmedString(80),
    stateCode: optionalTrimmedString(10),
    phone: optionalTrimmedString(40),
    email: optionalTrimmedString(150),
    gstin: optionalTrimmedString(30),
    bisLicenseNumber: optionalTrimmedString(60),
    brandLogoConfig: z.record(z.string(), z.unknown()).optional().nullable(),
    printConfig: z.record(z.string(), z.unknown()).optional().nullable(),
    barcodeConfig: z
      .object({
        labelWidthMm: optionalPositiveNumber("barcodeConfig.labelWidthMm"),
      })
      .passthrough()
      .optional()
      .nullable(),
    experienceConfig: z.record(z.string(), z.unknown()).optional().nullable(),
  })
  .passthrough();

export const BranchCreateSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    name: nonEmptyTrimmedString("Branch name", 120),
    code: nonEmptyTrimmedString("Branch code", 32),
    phone: optionalTrimmedString(30),
    address: optionalTrimmedString(300),
    isMainVault: z.boolean().optional().default(false),
  })
  .passthrough();

export const SalesReturnPatchSchema = z
  .object({
    businessId: optionalTrimmedString(100),
    tenantId: optionalTrimmedString(100),
    action: z.literal("sales_return", {
      message: "Valid action='sales_return' is required.",
    }),
    creditNoteNumber: nonEmptyTrimmedString("creditNoteNumber", 80),
    originalInvoiceNumber: nonEmptyTrimmedString("originalInvoiceNumber", 80),
    returnedItems: z
      .array(
        z
          .object({
            stockItemId: optionalTrimmedString(100),
            invoiceItemId: optionalTrimmedString(100),
            barcode: optionalTrimmedString(100),
            description: optionalTrimmedString(200),
            restockDestination: z
              .enum(["showcase", "repair_vault", "melting_scrap"])
              .optional(),
          })
          .passthrough()
      )
      .min(1, "At least one returned item from the original invoice is required."),
    totalRefundAmount: optionalNonNegativeNumber("totalRefundAmount").default(0),
    refundMethod: optionalTrimmedString(50),
    customerPhone: optionalTrimmedString(30),
  })
  .passthrough();

export const OutboxMutationSchema = z
  .object({
    id: optionalTrimmedString(100),
    idempotencyKey: nonEmptyTrimmedString("idempotencyKey", 128),
    businessId: optionalTrimmedString(100),
    deviceId: optionalTrimmedString(100),
    mutationType: optionalTrimmedString(80),
    payload: z.record(z.string(), z.unknown(), {
      message: "Each outbox mutation requires a payload object.",
    }),
  })
  .passthrough();

export const OutboxRequestSchema = z.union([
  z.array(OutboxMutationSchema),
  z
    .object({
      mutations: z.array(OutboxMutationSchema),
      businessId: optionalTrimmedString(100),
      tenantId: optionalTrimmedString(100),
      branchId: optionalTrimmedString(100),
    })
    .passthrough(),
  OutboxMutationSchema,
]);
