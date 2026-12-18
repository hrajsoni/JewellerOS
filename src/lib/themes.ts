export type AppThemeId = "light" | "dark" | "emerald" | "sapphire";

export interface AppThemeOption {
  id: AppThemeId;
  optionCode: string;
  label: string;
  shortLabel: string;
  description: string;
  isDark: boolean;
  swatches: [string, string, string];
}

export const APP_THEMES: readonly AppThemeOption[] = [
  {
    id: "light",
    optionCode: "Option A",
    label: "Warm Ivory & Champagne Gold",
    shortLabel: "Ivory",
    description: "Bright editorial daylight for high-visibility showroom desks",
    isDark: false,
    swatches: ["#F5F6F7", "#FFFFFF", "#B67B14"],
  },
  {
    id: "dark",
    optionCode: "Option B",
    label: "Deep Obsidian & Amber Gold",
    shortLabel: "Obsidian",
    description: "Low-glare charcoal studio with warm bullion amber glow",
    isDark: true,
    swatches: ["#121315", "#1B1C1E", "#E8B44E"],
  },
  {
    id: "emerald",
    optionCode: "Option C",
    label: "Forest Emerald & Warm Cream",
    shortLabel: "Emerald",
    description: "Royal emerald frosted glass paired with warm ivory hero cards",
    isDark: true,
    swatches: ["#0D241C", "#F6EFE0", "#DFBA62"],
  },
  {
    id: "sapphire",
    optionCode: "Option D",
    label: "Midnight Sapphire & Platinum",
    shortLabel: "Sapphire",
    description: "Deep midnight sapphire glass with crisp platinum silver rims",
    isDark: true,
    swatches: ["#0B1422", "#142238", "#D7E3F2"],
  },
] as const;

export function isValidThemeId(value: string | null | undefined): value is AppThemeId {
  return value === "light" || value === "dark" || value === "emerald" || value === "sapphire";
}

export function getThemeOption(id: AppThemeId): AppThemeOption {
  return APP_THEMES.find((t) => t.id === id) ?? APP_THEMES[0];
}

export function getNextThemeId(current: AppThemeId): AppThemeId {
  const idx = APP_THEMES.findIndex((t) => t.id === current);
  if (idx === -1) return "light";
  return APP_THEMES[(idx + 1) % APP_THEMES.length].id;
}
