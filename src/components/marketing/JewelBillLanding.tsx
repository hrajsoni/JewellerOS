import React from "react";
import { LandingShell } from "../landing/LandingShell";

export interface PublicPlanSummary {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  badge?: string | null;
  monthlyPrice: number;
  yearlyPrice?: number | null;
  trialDays: number;
  highlights: string[];
}

export const JewelBillLanding: React.FC<{ plans: PublicPlanSummary[] }> = ({ plans }) => {
  return <LandingShell plans={plans} />;
};
