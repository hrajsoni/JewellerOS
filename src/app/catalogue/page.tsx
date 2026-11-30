"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { CatalogueManager } from "../../components/catalogue/CatalogueManager";
import { useShowroom } from "../../context/ShowroomContext";
import { useRouter } from "next/navigation";

function CatalogueContent() {
  const router = useRouter();
  const { activeTenant } = useShowroom();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Product Catalogue & Design Variants</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Master jewellery designs, multi-purity SKU variants, high-definition showcase images, and thermal tag generation.
        </p>
      </div>

      <CatalogueManager
        shopName={activeTenant.businessName}
        onSelectForBarcodePrint={(code) => {
          router.push(`/inventory?barcode=${encodeURIComponent(code)}`);
        }}
      />
    </div>
  );
}

export default function CataloguePage() {
  return (
    <AppShell>
      <CatalogueContent />
    </AppShell>
  );
}
