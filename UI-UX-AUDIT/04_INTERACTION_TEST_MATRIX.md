# 04. Interaction Test Matrix (Baseline)

| Route / Area | Control / Interaction | Test Method | Baseline Outcome | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `/` (AuthGate) | `PIN Sign In`, `OTP Sign In`, `Register` tabs | Live Browser | **PASS** | Tabs switch cleanly |
| `/` (AuthGate) | `Fill Demo` + `Sign In to Showroom` | Live Browser | **PASS** | Populates credentials, `POST /api/auth/login` 200 OK |
| `LoginModal` | Staff Switcher profile click | Code Audit | **BROKEN (P0)** | Exposes plaintext PINs & switches to Owner without PIN check |
| `FastRoleSwitcher` | Click staff row in header dropdown | Code Audit | **MISWIRED (P1)** | Opens modal without selecting target user |
| `CommandPalette` | `Ctrl+K` -> Live Metal Rates / Stock / Customer | Code Audit | **MISWIRED (P0)** | Missing props in `AppShell`; routes to `/calculator` / `/invoices` |
| `/` (Dashboard) | Quick-links & KPI cards | Live Browser | **PASS (P3 trunc)** | Navigates cleanly; minor label truncation at 1280px |
| `/pos` | `+ Add to Active Cart & Weigh More` -> `Tax Invoice Cart` | Live Browser | **PASS** | Cart increments to 1, subtotal `₹1,32,750` |
| `/pos` (Cart Drawer) | `Generate Tax Invoice` with Old Gold + GST + Split Pay | Code Audit | **BROKEN (P0)** | Drops Old Gold, GST toggle & split payments on handoff |
| `/pos` (`CounterCalculator`) | `Owner View` button (as Salesperson) | Code Audit | **DEAD (P1)** | Does nothing when `!canViewPurchaseCost` |
| `/pos` (`BillingWorkspace`) | PAN input on >= ₹2L bill / Section 269ST cash block | Code Audit | **INCOMPLETE (P1)** | Warns PAN required but no PAN input exists |
| `/inventory` | `Add New Ornament` -> Category / Metal / Purity | Live Browser | **PASS (P2 trunc)** | `GlassSelect` & Metal pill toggle work; Purity text truncates |
| `/inventory` | Unknown barcode scan | Code Audit | **INCOMPLETE (P1)** | Fails silently without feedback |
| `/catalogue` | `Print Tag` button -> `/inventory?barcode=...` | Code Audit | **MISWIRED (P1)** | `/inventory` ignores `?barcode=` param |
| `/invoices` | `Print Invoice` / `Print Tag` / `Print Credit Note` | Code Audit | **BROKEN (P0)** | No `@media print` CSS; prints full app shell |
| `/girvi` | New Girvi -> select `925 Pure Silver` | Code Audit | **MISWIRED (P1)** | Saves `metal: "gold"` |
| `/karigar` | Complete Job Card -> Cancel HUID `prompt()` | Code Audit | **BROKEN (P1)** | Marks completed with fake `"HM916-OK"` |
| `/purchases` | Click `Cancel` in any modal | Code Audit | **BROKEN (P1)** | `GlassButton` defaults to `type="submit"` inside `<form>` |
| `/wholesale` | `Convert to Invoice` / Delete staged memo item | Code Audit | **DEAD / INCOMPLETE (P2)** | Handler unwired; no delete button on staged items |
| `/repairs` | Mark Custom Booking as `delivered` | Code Audit | **INCOMPLETE (P2)** | No UI button for `ready` -> `delivered` |
| `/accounts` | Cash Closing denomination tally | Code Audit | **BROKEN (P1)** | Hardcodes ₹81,100 default notes; ignores `count10` |
| `/settings` (Billing) | Submit manual UPI/Bank UTR | Code Audit | **BROKEN (P1)** | Leaves `upgrading=true` permanently |
| `/admin/subscriptions` | Click `Reject` on manual payment | Code Audit | **BROKEN (P1)** | Sends `"Approved via Super Admin Review Ledger"` note |
| `/admin/businesses` | `SET_OVERRIDE` with default `20` untouched | Code Audit | **BROKEN (P2)** | Sends `NaN` (`null`) to API |
| `/contact` | Light mode render & text visibility | Live Browser | **PASS (P2)** | Readable via CSS override; mixes demo tenant GSTIN |
