import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ApiContractError,
  StockCreateSchema,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  sanitizePublicErrorMessage,
  validateWithSchema,
} from "../src/lib/api/contracts";
import { POST as stockPost } from "../src/app/api/stock/route";
import { POST as branchPost } from "../src/app/api/branches/route";
import { signUserSession } from "../src/lib/authSessionHelper";

describe("Phase 4C: Consistent API Contracts, Zod Validation & Error Redaction", () => {
  it("extracts/sanitizes x-request-id or generates UUID, and attaches X-Request-Id header on success & error", async () => {
    const req = new Request("http://localhost/api/stock", {
      headers: { "x-request-id": "req-123_ABC<script>" },
    });
    const rid = getOrCreateRequestId(req);
    assert.equal(rid, "req-123_ABCscript");

    const okRes = apiSuccessResponse({ count: 5 }, { requestId: rid });
    assert.equal(okRes.headers.get("X-Request-Id"), rid);
    const okJson = await okRes.json();
    assert.equal(okJson.success, true);
    assert.equal(okJson.requestId, rid);

    const errRes = apiErrorResponse(
      new ApiContractError("VALIDATION_ERROR", "Validation Error: Bad input"),
      rid
    );
    assert.equal(errRes.status, 400);
    assert.equal(errRes.headers.get("X-Request-Id"), rid);
    const errJson = await errRes.json();
    assert.equal(errJson.success, false);
    assert.equal(errJson.code, "VALIDATION_ERROR");
    assert.equal(errJson.requestId, rid);
  });

  it("redacts Prisma/PostgreSQL connection strings, table names, and SQL from 500 error responses", async () => {
    const rawMsg =
      'Invalid `prisma.stockItem.create()` invocation in E:\\Downloadss\\jewellery-os\\src\\app\\api\\stock\\route.ts: postgres://user:pw@db.neon.tech/neondb SELECT * FROM "stock_items"';
    const sanitized = sanitizePublicErrorMessage(new Error(rawMsg));
    assert.equal(sanitized.includes("postgres://"), false);
    assert.equal(sanitized.includes("prisma"), false);
    assert.equal(sanitized.includes("stock_items"), false);

    const res = apiErrorResponse(new Error(rawMsg), "req-redact-1");
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.code, "INTERNAL_ERROR");
    assert.equal(body.requestId, "req-redact-1");
    assert.equal(body.error.includes("postgres://"), false);
    assert.equal(body.error.includes("stock_items"), false);
  });

  it("maps Prisma P2002 -> 409 CONFLICT and P2025 -> 404 NOT_FOUND cleanly", async () => {
    const p2002 = Object.assign(new Error("Unique constraint failed on the fields: (`barcode`)"), {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
    });
    const r409 = apiErrorResponse(p2002, "req-409");
    assert.equal(r409.status, 409);
    assert.equal((await r409.json()).code, "CONFLICT");

    const p2025 = Object.assign(new Error("Record to update not found."), {
      name: "PrismaClientKnownRequestError",
      code: "P2025",
    });
    const r404 = apiErrorResponse(p2025, "req-404");
    assert.equal(r404.status, 404);
    assert.equal((await r404.json()).code, "NOT_FOUND");
  });

  it("rejects malformed JSON and invalid Zod payloads before any database mutation", async () => {
    const ownerToken = signUserSession({
      id: "usr-4c-owner",
      businessId: "biz-4c",
      fullName: "Owner 4C",
      email: "owner@4c.local",
      role: "OWNER",
    });

    await assert.rejects(
      () =>
        parseJsonBody(
          new Request("http://localhost/api/stock", {
            method: "POST",
            body: "{bad-json",
          })
        ),
      (err: any) => err instanceof ApiContractError && err.code === "VALIDATION_ERROR"
    );

    assert.throws(
      () =>
        validateWithSchema(StockCreateSchema, {
          title: "Ring",
          grossWeight: -5,
        }),
      (err: any) => err instanceof ApiContractError && err.code === "VALIDATION_ERROR"
    );

    // Real handler rejects malformed JSON immediately with 400 + requestId
    const resBadJson = await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}`, "x-request-id": "req-malformed-1" },
        body: "{broken",
      })
    );
    assert.equal(resBadJson.status, 400);
    const badJsonBody = await resBadJson.json();
    assert.equal(badJsonBody.code, "VALIDATION_ERROR");
    assert.equal(badJsonBody.requestId, "req-malformed-1");

    const unauthBranch = await branchPost(
      new Request("http://localhost/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Main", code: "M1" }),
      })
    );
    assert.equal(unauthBranch.status, 401);
    assert.equal((await unauthBranch.json()).code, "UNAUTHORIZED");
  });
});
