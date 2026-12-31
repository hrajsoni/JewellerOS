import crypto from "node:crypto";

export interface GatewayOrderCreationInput {
  amountInr: number;
  currency: string;
  receipt: string;
  notes: Record<string, string>;
}

export interface GatewayOrderCreationResult {
  gatewayOrderId: string;
  keyId: string;
  usedLiveApi: boolean;
}

export interface GatewayPaymentSnapshot {
  gatewayOrderId: string;
  gatewayPaymentId?: string;
  status: "CAPTURED" | "FAILED" | "PENDING";
  amountPaise?: number;
  currency?: string;
  failureReason?: string;
}

/**
 * PaymentProcessor adapter interface inspired by Open SaaS:
 * decouples JewelBill subscription lifecycle from specific payment gateway HTTP APIs.
 */
export interface PaymentProcessor {
  readonly provider: "RAZORPAY" | "MANUAL_UTR";
  createOrder(input: GatewayOrderCreationInput): Promise<GatewayOrderCreationResult>;
  fetchOrderPayments(gatewayOrderId: string): Promise<GatewayPaymentSnapshot | null>;
  verifyWebhookSignature(rawBody: string, signature: string, customSecret?: string): boolean;
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string, secret?: string): boolean;
}

function getWebhookSecret(): string {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error(
      "Configuration Error: PAYMENT_WEBHOOK_SECRET environment variable is missing. Webhook verification strictly fails closed."
    );
  }
  return secret.trim();
}

export class RazorpayPaymentProcessor implements PaymentProcessor {
  readonly provider = "RAZORPAY" as const;

  private resolveCredentials() {
    const keyId = (process.env.RAZORPAY_KEY_ID || process.env.PAYMENT_GATEWAY_KEY_ID || "").trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
    return { keyId, keySecret };
  }

  async createOrder(input: GatewayOrderCreationInput): Promise<GatewayOrderCreationResult> {
    const isProd = process.env.NODE_ENV === "production";
    const { keyId, keySecret } = this.resolveCredentials();

    if (isProd && (!keyId || !keySecret)) {
      throw new Error(
        "Production Error: Live Razorpay credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) must be configured."
      );
    }

    let gatewayOrderId = `order_jb_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
    let usedLiveApi = false;

    if (keyId && keySecret) {
      try {
        const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
        const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Basic ${auth}`,
          },
          body: JSON.stringify({
            amount: Math.round(input.amountInr * 100),
            currency: input.currency || "INR",
            receipt: input.receipt,
            notes: input.notes,
          }),
        });

        if (rzpRes.ok) {
          const rzpData = await rzpRes.json();
          if (rzpData?.id) {
            gatewayOrderId = String(rzpData.id);
            usedLiveApi = true;
          }
        } else if (isProd) {
          const errText = await rzpRes.text();
          throw new Error(`Razorpay Order API rejected request: ${errText}`);
        }
      } catch (e: any) {
        if (isProd) {
          throw new Error(`Razorpay Order Creation Failed in production: ${e?.message || e}`);
        }
      }
    }

    return {
      gatewayOrderId,
      keyId: keyId || "rzp_test_U5rc4zjPtIoLQR",
      usedLiveApi,
    };
  }

  async fetchOrderPayments(gatewayOrderId: string): Promise<GatewayPaymentSnapshot | null> {
    const { keyId, keySecret } = this.resolveCredentials();
    if (!keyId || !keySecret || !gatewayOrderId) return null;

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(gatewayOrderId)}/payments`, {
      method: "GET",
      headers: { Authorization: `Basic ${auth}` },
    });
    if (!res.ok) {
      throw new Error(`Gateway reconciliation check failed (${res.status}).`);
    }

    const data = await res.json();
    const items: any[] = Array.isArray(data?.items) ? data.items : [];
    const captured = items.find((p) => String(p.status).toLowerCase() === "captured");
    if (captured) {
      return {
        gatewayOrderId,
        gatewayPaymentId: String(captured.id),
        status: "CAPTURED",
        amountPaise: typeof captured.amount === "number" ? captured.amount : undefined,
        currency: captured.currency || "INR",
      };
    }

    const failed = items.find((p) => String(p.status).toLowerCase() === "failed");
    if (failed) {
      return {
        gatewayOrderId,
        gatewayPaymentId: String(failed.id),
        status: "FAILED",
        amountPaise: typeof failed.amount === "number" ? failed.amount : undefined,
        currency: failed.currency || "INR",
        failureReason: failed.error_description || failed.error_reason || "Payment declined by issuer",
      };
    }

    return { gatewayOrderId, status: "PENDING" };
  }

  verifyWebhookSignature(rawBody: string, signature: string, customSecret?: string): boolean {
    if (!rawBody || !signature) return false;
    const secret = customSecret || getWebhookSecret();
    try {
      const expectedSignature = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
      const sigBuf = Buffer.from(signature);
      const expectedBuf = Buffer.from(expectedSignature);
      if (sigBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(sigBuf, expectedBuf);
    } catch {
      return false;
    }
  }

  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string, secret?: string): boolean {
    if (!orderId || !paymentId || !signature) return false;
    const rzpSecret = (secret || process.env.RAZORPAY_KEY_SECRET || "").trim();
    if (!rzpSecret) {
      if (process.env.NODE_ENV === "production") {
        throw new Error("Configuration Error: RAZORPAY_KEY_SECRET is required to verify payment signatures.");
      }
      return false;
    }
    try {
      const expected = crypto.createHmac("sha256", rzpSecret).update(`${orderId}|${paymentId}`).digest("hex");
      const sigBuf = Buffer.from(signature);
      const expectedBuf = Buffer.from(expected);
      if (sigBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(sigBuf, expectedBuf);
    } catch {
      return false;
    }
  }
}

export function getActivePaymentProcessor(): PaymentProcessor {
  return new RazorpayPaymentProcessor();
}
