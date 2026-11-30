/**
 * NIC / IRP Standard E-Invoice Schema (INV-01) Types for JewelBill
 * Statutory compliance with Rule 48(4) of the CGST Rules.
 */

export interface EInvoiceDocDetails {
  Typ: "INV" | "CRN" | "DBN";
  No: string;
  Dt: string; // DD/MM/YYYY
}

export interface EInvoiceSellerDetails {
  Gstin: string;
  LglNm: string;
  TrdNm?: string;
  Addr1: string;
  Loc: string;
  Pin: number;
  Stcd: string; // 2-digit state code (e.g., "08", "24")
  Ph?: string;
  Em?: string;
}

export interface EInvoiceBuyerDetails {
  Gstin: string;
  LglNm: string;
  TrdNm?: string;
  Pos: string; // 2-digit state code for Place of Supply
  Addr1: string;
  Loc: string;
  Pin: number;
  Stcd: string;
  Ph?: string;
}

export interface EInvoiceItem {
  SlNo: string;
  PrdDesc: string;
  IsServc: "Y" | "N";
  HsnCd: string; // e.g., "711319" for Gold Jewellery, "711311" for Silver
  Qty: number;
  Unit: "GMS" | "NOS" | "KGS";
  UnitPrice: number;
  TotAmt: number;
  Discount: number;
  AssAmt: number; // Assessable value
  GstRt: number;  // 3.0 for Sarafa jewellery
  IgstAmt: number;
  CgstAmt: number;
  SgstAmt: number;
  CesRt?: number;
  CesAmt?: number;
  TotItemVal: number;
}

export interface EInvoiceValDetails {
  AssVal: number;
  CgstVal: number;
  SgstVal: number;
  IgstVal: number;
  CesVal?: number;
  RndOffAmt: number;
  TotInvVal: number;
}

export interface EInvoicePayload {
  Version: "1.1";
  TranDtls: {
    TaxSch: "GST";
    SupTyp: "B2B" | "B2G" | "EXPWP" | "SEZWP";
    RegRev?: "Y" | "N";
    EcmGstin?: string | null;
  };
  DocDtls: EInvoiceDocDetails;
  SellerDtls: EInvoiceSellerDetails;
  BuyerDtls: EInvoiceBuyerDetails;
  ItemList: EInvoiceItem[];
  ValDtls: EInvoiceValDetails;
}

export interface EInvoiceGenerationResult {
  success: boolean;
  status: "GENERATED" | "NOT_APPLICABLE" | "FAILED";
  irn?: string;
  ackNo?: string;
  ackDate?: string;
  signedQrCode?: string;
  signedInvoice?: string;
  errorMessage?: string;
  einvoicePayload?: EInvoicePayload;
}
