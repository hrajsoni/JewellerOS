import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import prisma from "@/lib/prisma";
import { requireMerchantSession, requirePermission } from "@/lib/authSessionHelper";
import {
  exportTenantBackupPackageInTx,
  verifyBackupDryRun,
} from "@/lib/backup/drService";

export async function GET(req: NextRequest) {
  try {
    const exportPackage = req.nextUrl.searchParams.get("exportPackage") === "1";
    if (exportPackage) {
      const session = await requirePermission(req, "DELETE_RECORDS");
      const pkg = await prisma.$transaction((tx) =>
        exportTenantBackupPackageInTx(tx, session.businessId)
      );
      return NextResponse.json({ success: true, package: pkg });
    }

    const session = await requireMerchantSession(req);
    return NextResponse.json({
      status: "HEALTHY",
      service: "JewelleryOS Disaster Recovery & Cloud Backup Agent",
      businessId: session.businessId,
      supportedProviders: [
        { id: "aws_s3", name: "Amazon S3 Dedicated Bucket (ap-south-1)", protocol: "HTTPS/S3-SigV4" },
        { id: "google_drive", name: "Google Cloud Storage / Drive Vault", protocol: "GCS/OAuth2" },
      ],
      supportedSchedules: ["hourly", "daily", "weekly"],
      encryptionStandard: "AES-256-GCM / SHA-256 Audit Digest",
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: "Unauthorized. Merchant session is required to inspect backup configuration." },
      { status: 401 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
    }

    // Backup creation & DR verification strictly require OWNER privileges
    const session = await requirePermission(req, "DELETE_RECORDS", body);
    const tenantId = session.businessId;

    if (body.action === "verify_restore_dry_run") {
      const report = verifyBackupDryRun(body.package);
      return NextResponse.json({
        success: report.valid,
        dryRun: true,
        ...report,
      }, { status: report.valid ? 200 : 400 });
    }

    const { provider, targetBucket, snapshot } = body;

    if (!snapshot || typeof snapshot !== "object") {
      return NextResponse.json({ error: "Invalid snapshot payload structure" }, { status: 400 });
    }

    const snapshotString = JSON.stringify(snapshot);
    const sha256 = crypto.createHash("sha256").update(snapshotString).digest("hex");
    const backupId = `BCK-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const timestamp = new Date().toISOString();

    const recordCounts = {
      invoices: snapshot.data?.invoices?.length || 0,
      stockItems: snapshot.data?.stockItems?.length || 0,
      customers: snapshot.data?.customers?.length || 0,
      karigars: snapshot.data?.karigars?.length || 0,
      suppliers: snapshot.data?.suppliers?.length || 0,
      girviLoans: snapshot.data?.girviLoans?.length || 0,
      memos: snapshot.data?.memos?.length || 0,
      repairs: snapshot.data?.repairs?.length || 0,
      accounts: snapshot.data?.accounts?.length || 0,
    };

    // Safe server-controlled webhook dispatch (SSRF eliminated: caller cannot supply arbitrary endpointUrl)
    let webhookDispatched = false;
    const configuredWebhook = process.env.BACKUP_NOTIFICATION_WEBHOOK_URL;
    if (configuredWebhook && configuredWebhook.startsWith("https://")) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);

        const res = await fetch(configuredWebhook, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Jewellery-Tenant": tenantId,
            "X-Backup-Digest": sha256,
          },
          body: JSON.stringify({
            event: "BACKUP_SNAPSHOT_ARCHIVED",
            backupId,
            tenantId,
            provider: provider || "aws_s3",
            targetBucket: targetBucket || "default-vault",
            sha256,
            recordCounts,
            timestamp,
          }),
          signal: controller.signal,
        }).catch((err) => {
          console.warn("External backup webhook notification timeout:", err.message);
          return null;
        });
        if (res && res.ok) webhookDispatched = true;
        clearTimeout(timeout);
      } catch (e: any) {
        console.warn("Webhook dispatch error:", e?.message);
      }
    }

    const archiveMode = webhookDispatched
      ? "WEBHOOK_METADATA_DISPATCHED"
      : "METADATA_LOGGED_DOWNLOAD_LOCAL";
    const payloadBytes = Buffer.byteLength(snapshotString, "utf8");

    await prisma.auditLog.create({
      data: {
        action: "BACKUP_SNAPSHOT_CREATED",
        entityType: "BusinessBackup",
        entityId: tenantId,
        newData: {
          backupId,
          archiveMode,
          provider: provider || "local_json_vault",
          targetBucket: targetBucket || "local-download",
          sha256,
          checksumSha256: sha256,
          payloadBytes,
          recordCounts,
          timestamp,
        },
      },
    });

    return NextResponse.json({
      success: true,
      archiveMode,
      message: webhookDispatched
        ? "Backup snapshot checksum & metadata logged and dispatched to configured webhook. Use local JSON download for full file retention."
        : "Backup snapshot checksum & metadata logged in audit trail. Download the JSON snapshot locally for disaster recovery (remote S3 bucket upload is not configured).",
      backupId,
      tenantId,
      provider: provider || "local_json_vault",
      targetBucket: targetBucket || "local-download",
      sha256,
      checksumSha256: sha256,
      payloadBytes,
      recordCounts,
      timestamp,
    });
  } catch (error: any) {
    if (error.message?.startsWith("Security Exception:") || error.message?.startsWith("Authentication Required:")) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    console.error("Backup API error:", error);
    return NextResponse.json({ error: "Failed to create backup archive." }, { status: 500 });
  }
}
