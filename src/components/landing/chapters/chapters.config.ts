export type ObjectId =
  | "shutter"
  | "invoiceCard"
  | "thermalTag"
  | "counterTray"
  | "vaultDoor"
  | "scannerBeam"
  | "locationPins"
  | "scale"
  | "goldDust"
  | "ledgerCard"
  | "lockerDoor"
  | "pledgePacket"
  | "interestCounter"
  | "cashDrawer"
  | "journalLines"
  | "kharchaSlip"
  | "dashboardCards";

export interface ChipDef {
  label: string;
  objectId?: ObjectId;
  tooltip: string;
}

export interface CameraKey {
  position: [number, number, number];
  target: [number, number, number];
  fov?: number;
}

export interface ChapterDef {
  id: string;
  displayIndex: number; // 0 = entrance hero, 1..6 = workflow zones, 7 = owner desk
  eyebrow: string;
  title: string;
  subtitle: string;
  chips: ChipDef[];
  cta: { label: string; href: string };
  secondaryCta?: { label: string; href: string; action?: "tour" };
  side: "left" | "right" | "center";
  analyticsId: string;
  camera: CameraKey;
  accentHex: string;
}

export const LOADER_CAMERA: CameraKey = {
  position: [0, 1.6, 5.2],
  target: [0, 1.4, 0],
  fov: 40,
};

export const PROOF_CAMERA: CameraKey = {
  position: [0, 1.4, -28.5],
  target: [0, 1.2, -29.0],
  fov: 40,
};

export const SHOWROOM_CHAPTERS: ChapterDef[] = [
  {
    id: "entrance",
    displayIndex: 0,
    eyebrow: "Built for Indian jewellers",
    title: "Every gram. Every bill. Every promise.",
    subtitle:
      "JewelBill brings billing, stock, karigar, girvi and accounts into one showroom-to-vault system — on web and Android.",
    chips: [
      {
        label: "GST-ready billing workflows",
        objectId: "shutter",
        tooltip: "Counter billing built around HSN 7113, old-gold deduction, and clean tax splits.",
      },
      {
        label: "Vault-to-counter stock",
        objectId: "locationPins",
        tooltip: "Know whether an ornament sits in vault, display tray, branch, or karigar bench.",
      },
      {
        label: "Karigar job work",
        objectId: "scale",
        tooltip: "Issue fine metal, receive finished ornaments, and track wastage and ghatai.",
      },
      {
        label: "Girvi pledges",
        objectId: "pledgePacket",
        tooltip: "Structured pledge packets, interest schedules, and partial redemptions.",
      },
      {
        label: "Staff & kharcha",
        objectId: "cashDrawer",
        tooltip: "Role-aware counter access, daily cash closing, expenses, and payroll.",
      },
    ],
    cta: { label: "Book a showroom demo", href: "#demo" },
    secondaryCta: { label: "Watch the 90-second tour", href: "#counter", action: "tour" },
    side: "left",
    analyticsId: "entrance",
    camera: { position: [-0.25, 1.45, 1.35], target: [0.35, 1.18, -2.6], fov: 40 },
    accentHex: "#C8A45C",
  },
  {
    id: "counter",
    displayIndex: 1,
    eyebrow: "01 · The Counter",
    title: "Bill in seconds. Stay GST-ready.",
    subtitle:
      "Create invoices with HUID, old-gold exchange, making charges and tax splits — then print a clean thermal tag.",
    chips: [
      {
        label: "HUID capture",
        objectId: "thermalTag",
        tooltip: "Scan or key 6-character BIS HUID codes directly onto each line item.",
      },
      {
        label: "Old-gold exchange",
        objectId: "invoiceCard",
        tooltip: "Adjust melted/unmelted old gold deduction against taxable billing cleanly.",
      },
      {
        label: "CGST / SGST / IGST",
        objectId: "invoiceCard",
        tooltip: "Automatic intra-state vs inter-state GST tax splits with Rule 159 PAN/Form 97 prompts.",
      },
      {
        label: "Thermal barcode tags",
        objectId: "thermalTag",
        tooltip: "Print Code-128 tags via TSPL or receipts via 58mm/80mm ESC/POS printers.",
      },
      {
        label: "Quotation -> invoice",
        objectId: "counterTray",
        tooltip: "Turn quick counter estimates into finalized tax invoices without re-typing.",
      },
    ],
    cta: { label: "See billing flow", href: "#demo" },
    side: "left",
    analyticsId: "counter",
    camera: { position: [1.2, 1.35, -3.2], target: [0, 1.1, -4.5], fov: 39 },
    accentHex: "#C8A45C",
  },
  {
    id: "vault",
    displayIndex: 2,
    eyebrow: "02 · The Vault",
    title: "Know exactly where every piece is.",
    subtitle:
      "Track stock by location — vault, counter, branch or karigar — with barcode stock-takes and piece-level custody.",
    chips: [
      {
        label: "Vault -> counter -> karigar",
        objectId: "locationPins",
        tooltip: "Move stock intentionally between strongroom, tray counters, and artisan hands.",
      },
      {
        label: "Barcode stock-take",
        objectId: "scannerBeam",
        tooltip: "Audit an entire showcase tray using phone camera or USB barcode scanner.",
      },
      {
        label: "Piece + bulk weight",
        objectId: "vaultDoor",
        tooltip: "Manage single HUID pieces alongside gram-weighted bulk chains and nosepins.",
      },
      {
        label: "Branch transfers",
        objectId: "locationPins",
        tooltip: "Transfer ornaments across showroom branches with custody logs.",
      },
      {
        label: "Custody trail",
        objectId: "scannerBeam",
        tooltip: "Traceable status changes across every movement from inwarding to billing.",
      },
    ],
    cta: { label: "See stock custody", href: "#demo" },
    side: "right",
    analyticsId: "vault",
    camera: { position: [-0.8, 1.45, -8.2], target: [0, 1.35, -9.2], fov: 39 },
    accentHex: "#197A56",
  },
  {
    id: "karigar",
    displayIndex: 3,
    eyebrow: "03 · The Karigar Bench",
    title: "Fine-metal balances that actually reconcile.",
    subtitle:
      "Issue metal, receive finished pieces, record wastage and ghatai, and settle labour — with a clear audit trail.",
    chips: [
      {
        label: "Issue / receive",
        objectId: "scale",
        tooltip: "Log pure/standard gold or silver issues and finished ornament returns by weight.",
      },
      {
        label: "Wastage & ghatai",
        objectId: "goldDust",
        tooltip: "Keep approved ghatai separate from unrecovered scrap balances.",
      },
      {
        label: "Labour payout",
        objectId: "ledgerCard",
        tooltip: "Record making remuneration and deductions linked to completed job cards.",
      },
      {
        label: "Karigar metal balance",
        objectId: "scale",
        tooltip: "Track pending fine-metal custody per karigar down to milligram precision.",
      },
      {
        label: "Job-work history",
        objectId: "ledgerCard",
        tooltip: "Timestamped record of every issue, scrap return, and completion batch.",
      },
    ],
    cta: { label: "See karigar flow", href: "#demo" },
    side: "left",
    analyticsId: "karigar",
    camera: { position: [0.6, 1.2, -13.2], target: [0, 1.0, -14.0], fov: 39 },
    accentHex: "#C8A45C",
  },
  {
    id: "girvi",
    displayIndex: 4,
    eyebrow: "04 · The Girvi Locker",
    title: "Pledge packets, interest and redemption — without paper chaos.",
    subtitle:
      "Keep girvi packets, interest accrual, partial redemption and locker custody in one traceable record.",
    chips: [
      {
        label: "Pledge packet",
        objectId: "pledgePacket",
        tooltip: "Store ornament count, weight, fineness, and locker location per pledge packet.",
      },
      {
        label: "Interest accrual",
        objectId: "interestCounter",
        tooltip: "Consistent simple or periodic interest accrual calculation at counter speed.",
      },
      {
        label: "Partial redemption",
        objectId: "lockerDoor",
        tooltip: "Record principal part-payments and recalculate remaining balance cleanly.",
      },
      {
        label: "Locker custody",
        objectId: "lockerDoor",
        tooltip: "Track physical locker slot before release authorization.",
      },
      {
        label: "Customer history",
        objectId: "pledgePacket",
        tooltip: "Complete loan, receipt, and release timeline tied to customer mobile.",
      },
    ],
    cta: { label: "See girvi flow", href: "#demo" },
    side: "right",
    analyticsId: "girvi",
    camera: { position: [-0.5, 1.3, -18.2], target: [0, 1.2, -19.0], fov: 39 },
    accentHex: "#197A56",
  },
  {
    id: "backoffice",
    displayIndex: 5,
    eyebrow: "05 · The Back Office",
    title: "Every rupee lands in the ledger.",
    subtitle:
      "Cash closing, kharcha, staff advances and payroll periods — designed around ledger-first workflows, not scattered spreadsheets.",
    chips: [
      {
        label: "Cash closing",
        objectId: "cashDrawer",
        tooltip: "Count physical note denominations across shifts and reconcile drawer variance.",
      },
      {
        label: "Kharcha / advance",
        objectId: "kharchaSlip",
        tooltip: "Voucher shop expenses and staff salary advances against source cash/bank modes.",
      },
      {
        label: "Payroll periods",
        objectId: "journalLines",
        tooltip: "Accrual-aware salary periods preventing double-counting across advances.",
      },
      {
        label: "Salary revision history",
        objectId: "kharchaSlip",
        tooltip: "Keep staff compensation, incentives, and settlements structured per period.",
      },
      {
        label: "Ledger-first workflows",
        objectId: "journalLines",
        tooltip: "Balanced Debit and Credit journal flows paired with billing and receipts.",
      },
    ],
    cta: { label: "See accounts flow", href: "#demo" },
    side: "left",
    analyticsId: "backoffice",
    camera: { position: [0.7, 1.35, -23.2], target: [0, 1.2, -24.0], fov: 39 },
    accentHex: "#C8A45C",
  },
  {
    id: "owner",
    displayIndex: 6,
    eyebrow: "06 · The Owner's Desk",
    title: "See the shop. Not just the sales.",
    subtitle:
      "Stock value, cash position, karigar balances, girvi book, GST summary and staff dues — one owner view.",
    chips: [
      {
        label: "Stock value",
        objectId: "dashboardCards",
        tooltip: "Summary view of fine-metal stock, showroom trays, and vault holdings.",
      },
      {
        label: "Cash position",
        objectId: "dashboardCards",
        tooltip: "Drawer, UPI, and bank collections across counter shifts.",
      },
      {
        label: "Karigar balances",
        objectId: "dashboardCards",
        tooltip: "Open fine-metal and labour dues across active artisans.",
      },
      {
        label: "Girvi book",
        objectId: "dashboardCards",
        tooltip: "Active principal, interest receivable, and maturing pledges.",
      },
      {
        label: "GST summary",
        objectId: "dashboardCards",
        tooltip: "Tax summary and GSTR-1 invoice exports ready for CA review.",
      },
    ],
    cta: { label: "Walk through your own shop in 20 minutes", href: "#demo" },
    side: "center",
    analyticsId: "owner",
    camera: { position: [0, 1.42, -26.8], target: [0, 1.42, -29.0], fov: 40 },
    accentHex: "#C8A45C",
  },
];
