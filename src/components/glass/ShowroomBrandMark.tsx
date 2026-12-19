import React from "react";
import {
  Gem,
  Crown,
  Sparkles,
  ShieldCheck,
  Scale,
  Sun,
  Flower2,
  ChevronDown,
} from "lucide-react";
import { cn } from "../../lib/utils";
import { BrandLogoConfig, BrandIconId } from "../../modules/settings/types";

export function getFirmMonogram(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(and|&|the|of)$/i.test(w));
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const single = words[0] || "JB";
  return single.slice(0, 2).toUpperCase();
}

export function renderBrandIcon(iconId: BrandIconId | undefined, size: number, color?: string) {
  const props = { size, style: color ? { color } : undefined };
  switch (iconId) {
    case "crown":
      return <Crown {...props} />;
    case "gem":
    case "diamond":
      return <Gem {...props} />;
    case "sparkles":
      return <Sparkles {...props} />;
    case "shield":
      return <ShieldCheck {...props} />;
    case "scale":
      return <Scale {...props} />;
    case "sun":
      return <Sun {...props} />;
    case "lotus":
      return <Flower2 {...props} />;
    default:
      return null;
  }
}

export interface ShowroomBrandMarkProps {
  name: string;
  subtitle?: string;
  cityBadge?: string;
  logoConfig?: BrandLogoConfig;
  variant?: "hero" | "header" | "sidebar" | "invoice";
  showChevron?: boolean;
  className?: string;
}

export const ShowroomBrandMark: React.FC<ShowroomBrandMarkProps> = ({
  name,
  subtitle,
  cityBadge,
  logoConfig,
  variant = "hero",
  showChevron = false,
  className,
}) => {
  const displayName = name?.trim() || "Sandhya Jewellers";
  const monogram = getFirmMonogram(displayName);
  const frameShape = logoConfig?.frameShape ?? "shield";
  const fontStyle = logoConfig?.fontStyle ?? "royal_serif";
  const iconId = logoConfig?.iconId ?? "diamond";
  const accentColor = logoConfig?.monochromeThermal
    ? "#111317"
    : logoConfig?.accentColor || (variant === "invoice" ? "#8C6A22" : undefined);
  const useUploaded =
    logoConfig?.mode === "uploaded" && Boolean(logoConfig?.uploadedLogoDataUrl);

  const fontClass =
    fontStyle === "royal_serif"
      ? "font-brand-house tracking-[0.06em]"
      : fontStyle === "heritage_bold"
        ? "font-brand-house tracking-[0.03em]"
        : fontStyle === "condensed"
          ? "font-sans tracking-[0.08em]"
          : "font-sans tracking-tight";

  const frameRadiusClass =
    frameShape === "circle"
      ? "rounded-full"
      : frameShape === "octagon"
        ? "rounded-[14px] rotate-0"
        : frameShape === "square"
          ? "rounded-md"
          : frameShape === "none"
            ? "rounded-lg border-transparent bg-transparent shadow-none"
            : "rounded-xl";

  const renderCrest = (sizeClass: string, textClass: string, iconPx: number) => {
    if (useUploaded && logoConfig?.uploadedLogoDataUrl) {
      return (
        <div
          className={cn(
            "relative flex items-center justify-center shrink-0 overflow-hidden bg-white border border-[var(--border-subtle)]",
            sizeClass,
            frameRadiusClass
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logoConfig.uploadedLogoDataUrl}
            alt={displayName}
            className={cn(
              "w-full h-full object-contain p-0.5",
              logoConfig.monochromeThermal && "grayscale contrast-200"
            )}
          />
        </div>
      );
    }

    const activeAccent = accentColor || (variant === "invoice" ? "#1C1B18" : undefined);
    const showCornerIcon = iconId !== "none" && variant === "hero";
    const iconCenterOnly = iconId !== "none" && frameShape !== "none" && variant !== "hero" && variant !== "header";

    return (
      <div
        className={cn(
          "relative flex items-center justify-center shrink-0",
          frameShape !== "none" &&
            (variant === "invoice"
              ? "border-2 bg-[#FAF7F2]"
              : "bg-gradient-to-br from-[var(--accent-gold-soft)] to-[var(--surface-secondary)] border shadow-sm"),
          sizeClass,
          frameRadiusClass
        )}
        style={
          frameShape !== "none" && activeAccent
            ? { borderColor: activeAccent }
            : undefined
        }
      >
        {frameShape === "shield" && (
          <div
            className="absolute inset-[2px] rounded-[9px] border opacity-30 pointer-events-none"
            style={activeAccent ? { borderColor: activeAccent } : undefined}
          />
        )}
        {iconCenterOnly ? (
          <div className="flex flex-col items-center justify-center leading-none gap-0.5">
            {renderBrandIcon(iconId, Math.max(10, iconPx - 2), activeAccent)}
            <span
              className={cn(fontClass, "font-extrabold text-[8px] leading-none")}
              style={activeAccent ? { color: activeAccent } : undefined}
            >
              {monogram}
            </span>
          </div>
        ) : (
          <span
            className={cn(
              fontClass,
              "font-extrabold text-[var(--accent-gold-text)]",
              textClass
            )}
            style={activeAccent ? { color: activeAccent } : undefined}
          >
            {monogram}
          </span>
        )}
        {showCornerIcon && (
          <span
            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[var(--surface-primary)] border flex items-center justify-center shadow-xs"
            style={activeAccent ? { borderColor: activeAccent } : undefined}
          >
            {renderBrandIcon(iconId, 10, activeAccent)}
          </span>
        )}
      </div>
    );
  };

  if (variant === "invoice") {
    return (
      <div className={cn("space-y-1", className)}>
        <div className="flex items-center gap-2.5">
          {renderCrest("w-10 h-10", "text-sm", 14)}
          <div>
            <h1
              className={cn(
                fontClass,
                "text-2xl sm:text-[26px] font-extrabold text-[#1C1B18] uppercase leading-tight"
              )}
            >
              {displayName}
            </h1>
            <div
              className="h-[2px] w-24 mt-0.5"
              style={{
                background: `linear-gradient(to right, ${accentColor || "#8C6A22"}, transparent)`,
              }}
            />
          </div>
        </div>
        {subtitle && (
          <p
            className="text-xs font-semibold tracking-wide uppercase"
            style={{ color: accentColor || "#8C6A22" }}
          >
            {subtitle}
          </p>
        )}
      </div>
    );
  }

  if (variant === "sidebar") {
    return (
      <div className={cn("flex items-center gap-2.5 min-w-0", className)}>
        {renderCrest("w-9 h-9", "text-xs", 13)}
        <div className="min-w-0 flex-1">
          <div
            className={cn(
              fontClass,
              "font-extrabold text-[13px] uppercase text-[var(--text-primary)] truncate leading-snug"
            )}
          >
            {displayName}
          </div>
          <div className="flex items-center gap-1 mt-0.5">
            <span
              className="h-[1.5px] w-3 bg-[var(--accent-gold)] rounded-full shrink-0"
              style={accentColor ? { backgroundColor: accentColor } : undefined}
            />
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--accent-gold-text)] truncate">
              {subtitle || "JewelBill ERP"}
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (variant === "header") {
    return (
      <div className={cn("flex items-center gap-2.5 min-w-0", className)}>
        {renderCrest("w-8 h-8", "text-[11px]", 12)}
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={cn(
                fontClass,
                "font-extrabold text-[13px] sm:text-[15px] uppercase text-[var(--text-primary)] truncate leading-none"
              )}
            >
              {displayName}
            </span>
            {showChevron && (
              <ChevronDown size={12} className="text-[var(--accent-gold-text)] shrink-0" />
            )}
          </div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--accent-gold-text)]/90 truncate mt-1 leading-none">
            {cityBadge || "Showroom"} · Flagship Vault
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("flex items-start gap-3.5 sm:gap-4 min-w-0", className)}>
      {renderCrest("w-12 h-12 sm:w-14 sm:h-14", "text-base sm:text-lg", 16)}

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1
            className={cn(
              fontClass,
              "text-xl sm:text-[28px] font-extrabold uppercase text-[var(--text-primary)] leading-tight"
            )}
          >
            {displayName}
          </h1>
          {cityBadge && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-[0.1em] bg-[var(--accent-gold)]/15 border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] shrink-0">
              {cityBadge} · Flagship Vault
            </span>
          )}
        </div>
        <div
          className="h-[2px] w-24 sm:w-32 rounded-full mt-1.5"
          style={{
            background: `linear-gradient(to right, ${accentColor || "var(--accent-gold)"}, transparent)`,
          }}
        />
        {subtitle && (
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1.5">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
};
