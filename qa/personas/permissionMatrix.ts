import { RoleType, PermissionKey } from "../../src/modules/auth/types";

export interface PersonaRouteExpectation {
  role: RoleType;
  allowedRoutes: string[];
  restrictedRoutes: string[];
  canViewPurchaseCosts: boolean;
  canViewOwnerReports: boolean;
  canManageEmployees: boolean;
  canManageRates: boolean;
}

export const PERSONA_ROUTE_MATRIX: PersonaRouteExpectation[] = [
  {
    role: "OWNER",
    allowedRoutes: ["/", "/pos", "/invoices", "/inventory", "/catalogue", "/customers", "/girvi", "/karigar", "/purchases", "/wholesale", "/repairs", "/accounts", "/staff", "/reports", "/settings"],
    restrictedRoutes: [],
    canViewPurchaseCosts: true,
    canViewOwnerReports: true,
    canManageEmployees: true,
    canManageRates: true,
  },
  {
    role: "ADMIN",
    allowedRoutes: ["/", "/pos", "/invoices", "/inventory", "/customers", "/girvi", "/karigar", "/purchases", "/accounts", "/staff", "/reports"],
    restrictedRoutes: [],
    canViewPurchaseCosts: true,
    canViewOwnerReports: true,
    canManageEmployees: true,
    canManageRates: true,
  },
  {
    role: "MANAGER",
    allowedRoutes: ["/", "/pos", "/invoices", "/inventory", "/customers", "/girvi", "/karigar", "/purchases", "/repairs"],
    restrictedRoutes: ["/accounts", "/staff", "/reports"],
    canViewPurchaseCosts: true,
    canViewOwnerReports: false,
    canManageEmployees: false,
    canManageRates: true,
  },
  {
    role: "ACCOUNTANT",
    allowedRoutes: ["/", "/invoices", "/customers", "/purchases", "/accounts", "/reports"],
    restrictedRoutes: ["/girvi", "/karigar", "/staff"],
    canViewPurchaseCosts: true,
    canViewOwnerReports: true,
    canManageEmployees: false,
    canManageRates: false,
  },
  {
    role: "SALESPERSON",
    allowedRoutes: ["/", "/pos", "/invoices", "/inventory", "/catalogue", "/customers", "/repairs"],
    restrictedRoutes: ["/girvi", "/karigar", "/purchases", "/wholesale", "/accounts", "/staff", "/reports"],
    canViewPurchaseCosts: false,
    canViewOwnerReports: false,
    canManageEmployees: false,
    canManageRates: false,
  },
  {
    role: "INVENTORY_CLERK",
    allowedRoutes: ["/", "/inventory", "/catalogue", "/purchases", "/repairs"],
    restrictedRoutes: ["/girvi", "/karigar", "/accounts", "/staff", "/reports"],
    canViewPurchaseCosts: true,
    canViewOwnerReports: false,
    canManageEmployees: false,
    canManageRates: false,
  },
  {
    role: "KARIGAR_MANAGER",
    allowedRoutes: ["/", "/karigar", "/repairs"],
    restrictedRoutes: ["/girvi", "/purchases", "/accounts", "/staff", "/reports"],
    canViewPurchaseCosts: false,
    canViewOwnerReports: false,
    canManageEmployees: false,
    canManageRates: false,
  },
];

export type { RoleType, PermissionKey };
