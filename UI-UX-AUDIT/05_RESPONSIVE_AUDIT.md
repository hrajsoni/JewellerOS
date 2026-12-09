# 05. Responsive Design Audit

**Viewports Tested (Live Browser):** Desktop (`1440x900` / 1280 CSS px), Tablet (`768x1024`), Mobile (`390x844`)  
**Code Inspection Range:** `360px` to `1920px`

## Summary by Viewport

| Viewport | Routes Tested Live | Document Horizontal Overflow | Console Errors | Key Findings |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop (1280–1440px)** | `/`, `/inventory`, `/pos`, `/customers`, `/accounts`, `/wholesale`, `/admin/login`, `/contact` | None (`0`) | `0` | Top bar pill (`Sandh...`), KPI labels (`Today's Sales Turn...`), `0 bills` badge wrap, and Inventory Purity `GlassSelect` (`22...`/`92...`) truncate. |
| **Tablet (768x1024)** | `/`, `/pos`, `/inventory`, `/customers`, `/admin/login` | None (`0`) | `0` | Sidebar collapses cleanly to hamburger; fixed bottom Mobile Quick Nav overlays scrolled bottom cards. |
| **Mobile (360–390px)** | `/`, `/pos`, `/inventory`, `/customers`, `/admin/login` | None (`0`) | `0` | Data tables inside horizontal scroll containers; floating Quick Cart bar (`CounterCalculator:1125`) overlaps bottom nav; `admin/layout.tsx` stacks full sidebar above content. |

## Specific Responsive Defects to Fix

1. **`CounterCalculator.tsx:1125` & `AppShell.tsx`:** Floating Quick Cart bar (`bottom-6 z-40`) collides with the mobile bottom quick-nav (`bottom-0 z-30`). Move Quick Cart to `bottom-16 lg:bottom-6` and increase `<main>` bottom padding to `pb-28 lg:pb-8`.
2. **`src/app/admin/layout.tsx:69-153`:** Admin `<aside className="w-full md:w-72">` stacks all 6 nav links above `<main>` on `<768px` instead of using a collapsible mobile drawer, and `<header className="h-14">` crowds 3 items on 360px.
3. **Tables Missing `overflow-x-auto` / Mobile Cards:**
   - `MetalRatesModal.tsx:421`, `TaxInvoiceModal.tsx:230`, `StockAuditModal.tsx:286`, `BulkStockImportModal.tsx:241`.
   - `CustomerLedger.tsx:340-471`, `AccountsManager.tsx:1307-1364`, `PurchaseManager.tsx:586-696`, `ReportsOverview.tsx:473-513,1027-1061`.
4. **Fixed-Width & Non-Wrapping Containers at 360px–390px:**
   - `JewelleryBarcodeTag.tsx:50`: Fixed `w-[360px]` inside padded modal overflows 360px/390px.
   - `CatalogueManager.tsx:273,306`: Design header and metadata flex rows lack `flex-wrap`.
   - `GlassSelect.tsx:66`: `Math.max(rect.width, 160)` can overflow right viewport edge on narrow right-aligned triggers; clamp `left` within `window.innerWidth - width - 8`.
   - Tab bars (`CustomerLedger`, `KarigarManager`, `PurchaseManager`, `RepairsManager`, `StaffManager`, `GirviManager`) and modal `grid-cols-2`/`grid-cols-3` grids need `flex-wrap` / `grid-cols-1 sm:grid-cols-*`.
