import { z } from "zod";
import prisma from "@/lib/prisma";
import { requirePermission, requireBranchScope } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  ApiContractError,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  validateWithSchema,
} from "@/lib/api/contracts";
import {
  autoMatchStatementLinesInTx,
  confirmReconciliationMatchInTx,
  importBankStatementCsvInTx,
  loadReconCandidatesInTx,
  recordBankFeeOrDisputeInTx,
} from "@/lib/accounting/bankReconciliationService";

const BankReconPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("import_csv"),
    accountCode: z.enum(["1020", "1030"]).default("1020"),
    csvText: z.string().min(5),
    branchId: z.string().optional(),
  }),
  z.object({
    action: z.literal("auto_match"),
  }),
  z.object({
    action: z.literal("confirm_match"),
    statementLineId: z.string().min(1),
    targetType: z.enum([
      "INVOICE_PAYMENT",
      "SERVICE_PAYMENT",
      "SUPPLIER_PAYMENT",
      "JOURNAL_ENTRY",
    ]),
    targetId: z.string().min(1),
    matchedAmount: z.coerce.number().positive().optional(),
    notes: z.string().max(400).optional(),
  }),
  z.object({
    action: z.literal("bank_fee_adjustment"),
    statementLineId: z.string().min(1),
    feeAmount: z.coerce.number().positive().optional(),
    notes: z.string().min(3).max(400),
  }),
  z.object({
    action: z.literal("mark_disputed"),
    statementLineId: z.string().min(1),
    notes: z.string().min(3).max(400),
  }),
]);

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const session = await requirePermission(request, "VIEW_OWNER_REPORTS");
    const businessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session);
    const { searchParams } = new URL(request.url);
    const statusFilter = searchParams.get("status")?.toUpperCase();

    const [lines, candidates] = await prisma.$transaction(async (tx) => {
      const where: any = { businessId };
      if (scopedBranchId) where.branchId = scopedBranchId;
      if (statusFilter) where.status = statusFilter;

      const rows = await (tx as any).bankStatementLine.findMany({
        where,
        include: { matches: true },
        orderBy: { txnDate: "desc" },
        take: 150,
      });
      const cands = await loadReconCandidatesInTx(tx, businessId);
      return [rows, cands] as const;
    });

    const summary = {
      totalLines: lines.length,
      matched: lines.filter((l: any) => l.status === "MATCHED").length,
      unmatched: lines.filter((l: any) => l.status === "UNMATCHED").length,
      suggested: lines.filter((l: any) => l.status === "SUGGESTED").length,
      ambiguous: lines.filter((l: any) => l.status === "AMBIGUOUS").length,
      partial: lines.filter((l: any) => l.status === "PARTIAL").length,
      disputed: lines.filter((l: any) => l.status === "DISPUTED").length,
    };

    return apiSuccessResponse({ lines, candidates, summary }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/accounts/bank-reconcile",
      fallbackMessage: "Failed to load bank reconciliation queue.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "VIEW_OWNER_REPORTS", rawBody);
    const businessId = session.businessId;
    const access = await checkFeatureAccess(businessId, "module.accounts");
    if (!access.allowed) {
      throw new ApiContractError("ENTITLEMENT_RESTRICTED", access.reason || "Accounts subscription restricted.");
    }
    const scopedBranchId = await requireBranchScope(request, session, rawBody);

    const parsed = validateWithSchema(BankReconPostSchema, rawBody);

    const result = await prisma.$transaction(
      async (tx) => {
        if (parsed.action === "import_csv") {
          return importBankStatementCsvInTx(tx, {
            businessId,
            branchId: scopedBranchId || parsed.branchId || null,
            accountCode: parsed.accountCode,
            csvText: parsed.csvText,
            importedById: session.id || null,
          });
        }

        if (parsed.action === "auto_match") {
          return autoMatchStatementLinesInTx(tx, businessId, {
            actorId: session.id || null,
          });
        }

        if (parsed.action === "confirm_match") {
          return confirmReconciliationMatchInTx(tx, {
            businessId,
            statementLineId: parsed.statementLineId,
            targetType: parsed.targetType,
            targetId: parsed.targetId,
            matchedAmount: parsed.matchedAmount,
            matchedById: session.id || null,
            notes: parsed.notes,
          });
        }

        return recordBankFeeOrDisputeInTx(tx, {
          businessId,
          statementLineId: parsed.statementLineId,
          action: parsed.action,
          feeAmount: parsed.action === "bank_fee_adjustment" ? parsed.feeAmount : undefined,
          actorId: session.id || null,
          actorRole: session.role || null,
          notes: parsed.notes,
        });
      },
      { maxWait: 15000, timeout: 60000 }
    );

    return apiSuccessResponse({ result }, { status: 200, requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/accounts/bank-reconcile",
      fallbackMessage: "Failed to execute bank reconciliation action.",
    });
  }
}
