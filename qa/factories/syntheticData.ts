import crypto from "node:crypto";
import { QA_IDS } from "../config/env";

export interface QaMerchantFixture {
  businessId: string;
  branchId: string;
  name: string;
  gstin: string;
  city: string;
  state: string;
  phone: string;
  email: string;
  planSlug: "starter" | "growth" | "enterprise" | "trial";
  subscriptionStatus: "ACTIVE" | "TRIALING" | "SUSPENDED" | "EXPIRED" | "CANCELLED";
}

export const QA_MERCHANTS: Record<string, QaMerchantFixture> = {
  merchantA: {
    businessId: QA_IDS.MERCHANT_A_ID,
    branchId: QA_IDS.BRANCH_A_MAIN_ID,
    name: "QA Golden Crown Jewellers",
    gstin: "08QAGCA1234F1Z5",
    city: "Jaipur",
    state: "Rajasthan",
    phone: "+919000010001",
    email: "owner.a@jewelbill.qa",
    planSlug: "growth",
    subscriptionStatus: "ACTIVE",
  },
  merchantB: {
    businessId: QA_IDS.MERCHANT_B_ID,
    branchId: QA_IDS.BRANCH_B_MAIN_ID,
    name: "QA Navratna Heritage Ornaments",
    gstin: "27QAGCB5678K1Z2",
    city: "Mumbai",
    state: "Maharashtra",
    phone: "+919000020001",
    email: "owner.b@jewelbill.qa",
    planSlug: "enterprise",
    subscriptionStatus: "ACTIVE",
  },
  merchantC: {
    businessId: QA_IDS.MERCHANT_C_ID,
    branchId: QA_IDS.BRANCH_C_MAIN_ID,
    name: "QA Sunrise Bullion Starter",
    gstin: "07QAGCC9012M1Z8",
    city: "Delhi",
    state: "Delhi",
    phone: "+919000030001",
    email: "owner.c@jewelbill.qa",
    planSlug: "starter",
    subscriptionStatus: "TRIALING",
  },
  merchantSuspended: {
    businessId: QA_IDS.MERCHANT_SUSPENDED_ID,
    branchId: "qa_branch_susp_main",
    name: "QA Suspended Showroom",
    gstin: "08QASUSP001F1Z1",
    city: "Jodhpur",
    state: "Rajasthan",
    phone: "+919000040001",
    email: "suspended@jewelbill.qa",
    planSlug: "starter",
    subscriptionStatus: "SUSPENDED",
  },
  merchantExpired: {
    businessId: QA_IDS.MERCHANT_EXPIRED_ID,
    branchId: "qa_branch_exp_main",
    name: "QA Expired Trial Showroom",
    gstin: "08QAEXPD001F1Z1",
    city: "Udaipur",
    state: "Rajasthan",
    phone: "+919000050001",
    email: "expired@jewelbill.qa",
    planSlug: "trial",
    subscriptionStatus: "EXPIRED",
  },
};

export interface QaPersonaUser {
  id: string;
  businessId: string;
  branchId: string;
  fullName: string;
  email: string;
  phone: string;
  role:
    | "OWNER"
    | "ADMIN"
    | "MANAGER"
    | "ACCOUNTANT"
    | "SALESPERSON"
    | "INVENTORY_CLERK"
    | "KARIGAR_MANAGER";
  isActive: boolean;
}

export const QA_USERS: QaPersonaUser[] = [
  // Merchant A full 7-role matrix + 1 disabled user
  {
    id: "qa_user_a_owner",
    businessId: QA_IDS.MERCHANT_A_ID,
    branchId: QA_IDS.BRANCH_A_MAIN_ID,
    fullName: "Aarav Soni (Owner A)",
    email: "owner.a@jewelbill.qa",
    phone: "+919000010001",
    role: "OWNER",
    isActive: true,
  },
  {
    id: "qa_user_a_admin",
    businessId: QA_IDS.MERCHANT_A_ID,
    branchId: QA_IDS.BRANCH_A_MAIN_ID,
    fullName: "Meera Kapoor (Admin A)",
    email: "admin.a@jewelbill.qa",
    phone: "+919000010002",
    role: "ADMIN",
    isActive: true,
  },
  {
    id: "qa_user_a_manager",
    businessId: QA_IDS.MERCHANT_A_ID,
    branchId: QA_IDS.BRANCH_A_MAIN_ID,
    fullName: "Vikram Joshi (Manager A)",
    email: "manager.a@jewelbill.qa",
    phone: "+919000010003",
    role: "MANAGER",
    isActive: true,
  },
  {
    id: "qa_user_a_accountant",
    businessId: QA_IDS.MERCHANT_A_ID,
    branchId: QA_IDS.BRANCH_A_MAIN_ID,
    fullName: "Ramesh Munim (Accountant A)",
    email: "accountant.a@jewelbill.qa",
    phone: "+919000010004",
    role: "ACCOUNTANT",
    isActive: true,
  },
  {
    id: "qa_user_a_salesperson",
    businessId: QA_IDS.MERCHANT_A_ID,
    branchId: QA_IDS.BRANCH_A_MAIN_ID,
    fullName: "Sunil Sales (Salesperson A)",
    email: "sales.a@jewelbill.qa",
    phone: "+919000010005",
    role: "SALESPERSON",
    isActive: true,
  },
  {
    id: "qa_user_a_clerk",
    businessId: QA_IDS.MERCHANT_A_ID,
    branchId: QA_IDS.BRANCH_A_MAIN_ID,
    fullName: "Kiran Vault (Clerk A)",
    email: "clerk.a@jewelbill.qa",
    phone: "+919000010006",
    role: "INVENTORY_CLERK",
    isActive: true,
  },
  {
    id: "qa_user_a_karigar",
    businessId: QA_IDS.MERCHANT_A_ID,
    branchId: QA_IDS.BRANCH_A_MAIN_ID,
    fullName: "Gopal KarigarMgr (KarigarMgr A)",
    email: "karigarmgr.a@jewelbill.qa",
    phone: "+919000010007",
    role: "KARIGAR_MANAGER",
    isActive: true,
  },
  {
    id: "qa_user_a_disabled",
    businessId: QA_IDS.MERCHANT_A_ID,
    branchId: QA_IDS.BRANCH_A_MAIN_ID,
    fullName: "Former Staff (Disabled)",
    email: "disabled.a@jewelbill.qa",
    phone: "+919000010008",
    role: "SALESPERSON",
    isActive: false,
  },
  // Merchant B Owner
  {
    id: "qa_user_b_owner",
    businessId: QA_IDS.MERCHANT_B_ID,
    branchId: QA_IDS.BRANCH_B_MAIN_ID,
    fullName: "Siddharth Shah (Owner B)",
    email: "owner.b@jewelbill.qa",
    phone: "+919000020001",
    role: "OWNER",
    isActive: true,
  },
  // Merchant C Owner
  {
    id: "qa_user_c_owner",
    businessId: QA_IDS.MERCHANT_C_ID,
    branchId: QA_IDS.BRANCH_C_MAIN_ID,
    fullName: "Rohit Verma (Owner C)",
    email: "owner.c@jewelbill.qa",
    phone: "+919000030001",
    role: "OWNER",
    isActive: true,
  },
  // Suspended & Expired owners
  {
    id: "qa_user_suspended_owner",
    businessId: QA_IDS.MERCHANT_SUSPENDED_ID,
    branchId: "qa_branch_susp_main",
    fullName: "Suspended Owner",
    email: "suspended@jewelbill.qa",
    phone: "+919000040001",
    role: "OWNER",
    isActive: true,
  },
  {
    id: "qa_user_expired_owner",
    businessId: QA_IDS.MERCHANT_EXPIRED_ID,
    branchId: "qa_branch_exp_main",
    fullName: "Expired Trial Owner",
    email: "expired@jewelbill.qa",
    phone: "+919000050001",
    role: "OWNER",
    isActive: true,
  },
];

export function signTestWebhookPayload(rawBody: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function uniqueQaRunTag(): string {
  return `QA-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
}
