import { AppShell } from "@/components/layout/AppShell";
import { MetalCustodyManager } from "@/components/inventory/MetalCustodyManager";

export default function MetalLedgerPage() {
  return (
    <AppShell>
      <MetalCustodyManager />
    </AppShell>
  );
}
