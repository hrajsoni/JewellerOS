# JewellerOS API Contracts & Error Handling Specification

All standardized API handlers under `/api/*` use the shared contract layer in [`src/lib/api/contracts.ts`](file:///e:/Downloadss/jewellery-os/src/lib/api/contracts.ts).

## 1. Request & Response Correlation (`X-Request-Id`)

- Clients may send an optional `X-Request-Id` header (sanitized to `[a-zA-Z0-9._:-]`, max 64 chars).
- If omitted, the server generates a UUIDv4 `requestId`.
- Every JSON response (success and error) echoes `X-Request-Id` in HTTP headers and includes `requestId` in the JSON body.

## 2. Standard Success Response

```json
{
  "success": true,
  "requestId": "6f8a0f3b-42b0-42f8-8c28-c912d602a8f4",
  "invoices": []
}
```

Paginated module responses (`/api/bootstrap?mode=module`, `/api/products/search`) also attach:
- `pageInfo`: `{ limit, cursor, nextCursor, hasMore, totalCount }`
- `meta`: `{ mode, module?, queryCount, payloadBytes }`

## 3. Standard Error Response & Codes

```json
{
  "success": false,
  "error": "Validation Error: Stock item title is required.",
  "code": "VALIDATION_ERROR",
  "requestId": "6f8a0f3b-42b0-42f8-8c28-c912d602a8f4",
  "details": {
    "issues": [
      { "path": "title", "message": "Stock item title is required.", "code": "custom" }
    ]
  }
}
```

| Code | HTTP Status | Description |
| --- | --- | --- |
| `VALIDATION_ERROR` | `400` | Malformed JSON, Zod schema failure, negative numbers, or business validation rule |
| `UNAUTHORIZED` | `401` | Missing, expired, or forged merchant session |
| `FORBIDDEN` | `403` | Insufficient RBAC permission, cross-tenant spoofing, or cross-branch violation |
| `ENTITLEMENT_RESTRICTED` | `403` | Plan feature lock, quota reached, or suspended/expired subscription |
| `NOT_FOUND` | `404` | Record missing inside authenticated tenant scope (`P2025` / domain not found) |
| `CONFLICT` | `409` | Idempotency hash mismatch, duplicate voucher/invoice/stock (`P2002`), locked shift, or double-sell |
| `INTERNAL_ERROR` | `500` | Unhandled server error with SQL/Prisma connection/table/stack details **stripped** publicly |

## 4. Security Redaction Guarantee

On HTTP `500` internal failures, `sanitizePublicErrorMessage` strips PostgreSQL/Prisma connection strings, SQL queries, schema/table names, constraint identifiers, and stack traces before returning the response, while logging the full diagnostic context server-side under `[API_ERROR][<requestId>]`.
