"use client";

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from "react";
import { UserSession, RoleType, PermissionKey, LoginCredentials, UserProfile } from "./types";
import { neonApi } from "../../lib/neonApi";
import {
  getCurrentSession,
  setCurrentSession,
  switchActiveUser,
  loginWithCredentials,
  logoutUser,
  getTenantUsers,
  changeUserPin,
  adminResetPin as storeAdminResetPin,
  isLoggedOutState,
  setLoggedOutState,
  registerLocalUserProfile,
  DEFAULT_SESSION,
} from "./store";
import { hasPermission as checkPermission } from "./permissions";

export interface SendOtpResponse {
  success: boolean;
  challengeId?: string;
  channel?: "EMAIL" | "PHONE";
  maskedTarget?: string;
  deliveredVia?: "brevo_email" | "brevo_sms" | "dev_sandbox";
  devOtpPreview?: string;
  deliveryError?: string;
  error?: string;
}

export interface RegisterWithOtpInput {
  fullName: string;
  email?: string;
  phone?: string;
  pin: string;
  role?: RoleType;
  businessId?: string;
  businessName?: string;
  businessType?: string;
  gstRegistered?: boolean;
  gstin?: string;
  state?: string;
  city?: string;
  businessCategory?: string;
  challengeId: string;
  otp: string;
}

export interface AuthContextType {
  user: UserSession;
  role: RoleType;
  isAuthenticated: boolean;
  authLoading: boolean;
  hasPermission: (permission: PermissionKey) => boolean;
  switchUser: (userId: string) => void;
  login: (credentials: LoginCredentials) => { success: boolean; error?: string };
  authenticateWithPin: (emailOrPhone: string, pin: string) => Promise<{ success: boolean; error?: string }>;
  sendOtp: (payload: { email?: string; phone?: string; purpose: "SIGNUP" | "LOGIN" | "RESET_PIN" }) => Promise<SendOtpResponse>;
  verifyOtp: (
    challengeId: string,
    otp: string,
    purpose?: "SIGNUP" | "LOGIN" | "RESET_PIN"
  ) => Promise<{ success: boolean; error?: string }>;
  loginWithOtp: (payload: {
    email?: string;
    phone?: string;
    emailOrPhone?: string;
    challengeId: string;
    otp: string;
    deferSessionApply?: boolean;
  }) => Promise<{ success: boolean; error?: string; session?: UserSession }>;
  registerAccount: (
    input: RegisterWithOtpInput & { deferSessionApply?: boolean }
  ) => Promise<{ success: boolean; error?: string; session?: UserSession }>;
  resetPinWithOtp: (payload: {
    email?: string;
    phone?: string;
    challengeId: string;
    otp: string;
    newPin: string;
  }) => Promise<{ success: boolean; error?: string; message?: string }>;
  commitPendingSession: (session: UserSession, pinForLocalCache?: string) => void;
  logout: () => void;
  updatePin: (currentPin: string, newPin: string) => { success: boolean; error?: string };
  adminResetPin: (targetUserId: string, newPin: string) => { success: boolean; error?: string };
  isLoginModalOpen: boolean;
  openLoginModal: () => void;
  closeLoginModal: () => void;
  allUsers: (UserProfile & { pin: string })[];
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserSession>(() => {
    if (typeof window !== "undefined") {
      return getCurrentSession();
    }
    return DEFAULT_SESSION;
  });

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(true);

  const [allUsers, setAllUsers] = useState<(UserProfile & { pin: string })[]>(() => {
    if (typeof window !== "undefined") {
      const session = getCurrentSession();
      return getTenantUsers(session.businessId);
    }
    return getTenantUsers(DEFAULT_SESSION.businessId);
  });

  const [isLoginModalOpen, setIsLoginModalOpen] = useState<boolean>(false);

  const refreshUsers = useCallback(
    (tenantId?: string) => {
      setAllUsers(getTenantUsers(tenantId || user.businessId));
    },
    [user.businessId]
  );

  useEffect(() => {
    let active = true;
    const isAdminRoute = typeof window !== "undefined" && window.location.pathname.startsWith("/admin");
    if (isAdminRoute) {
      setAuthLoading(false);
      return;
    }

    fetch("/api/auth/me?optional=1")
      .then(async (res) => {
        if (!res.ok) {
          if (active) {
            setIsAuthenticated(false);
          }
          return;
        }
        const data = await res.json();
        if (active && data?.authenticated && data?.session) {
          const verifiedSession: UserSession = {
            id: data.session.id || DEFAULT_SESSION.id,
            fullName: data.session.fullName || "Showroom User",
            email: data.session.email || "",
            phone: data.session.phone || "",
            role: (data.session.role as RoleType) || "OWNER",
            businessId: data.session.businessId,
            businessName: data.session.businessName || "Showroom Workspace",
            branchName: data.session.branchName || "Main Showroom",
          };
          setLoggedOutState(false);
          setCurrentSession(verifiedSession);
          setUser(verifiedSession);
          setIsAuthenticated(true);
          if (Array.isArray(data.teamUsers) && data.teamUsers.length > 0) {
            setAllUsers(
              data.teamUsers.map((u: any) => ({
                ...u,
                pin: "",
              }))
            );
          } else {
            refreshUsers(verifiedSession.businessId);
          }
        } else if (active) {
          setIsAuthenticated(false);
        }
      })
      .catch(() => {
        if (active) setIsAuthenticated(false);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshUsers]);

  const applyAuthenticatedSession = useCallback(
    (session: UserSession, pinForLocalCache?: string) => {
      setLoggedOutState(false);
      setCurrentSession(session);
      if (pinForLocalCache) {
        registerLocalUserProfile(session, pinForLocalCache);
      }
      setUser(session);
      setIsAuthenticated(true);
      refreshUsers(session.businessId);
      setIsLoginModalOpen(false);
      fetch("/api/auth/me?optional=1")
        .then((r) => (r.ok ? r.json() : null))
        .then((meData) => {
          if (Array.isArray(meData?.teamUsers) && meData.teamUsers.length > 0) {
            setAllUsers(meData.teamUsers.map((u: any) => ({ ...u, pin: "" })));
          }
        })
        .catch(() => {});
    },
    [refreshUsers]
  );

  const switchUser = (userId: string) => {
    const nextSession = switchActiveUser(userId, user.businessId);
    if (nextSession) {
      setLoggedOutState(false);
      setUser(nextSession);
      setIsAuthenticated(true);
      refreshUsers(nextSession.businessId);
    }
  };

  const login = (credentials: LoginCredentials): { success: boolean; error?: string } => {
    const result = loginWithCredentials(credentials, user.businessId);
    if (result.session) {
      applyAuthenticatedSession(result.session);
      void neonApi.login(credentials.emailOrPhone, credentials.pinOrPassword, result.session.businessId);
      return { success: true };
    }
    return { success: false, error: result.error || "Login failed" };
  };

  const authenticateWithPin = async (
    emailOrPhone: string,
    pin: string
  ): Promise<{ success: boolean; error?: string }> => {
    const apiRes = await neonApi.loginWithPinApi(emailOrPhone, pin);
    if (apiRes.ok && apiRes.data?.session) {
      applyAuthenticatedSession(apiRes.data.session, pin);
      return { success: true };
    }

    // Fall back to local cache only if network/DB unreachable, not on wrong PIN
    if (!apiRes.ok && apiRes.error.toLowerCase().includes("network")) {
      return login({ emailOrPhone, pinOrPassword: pin });
    }

    // If user belongs to a local-only demo cache entry not yet synced, still verify PIN safely
    const localCheck = loginWithCredentials({ emailOrPhone, pinOrPassword: pin }, user.businessId);
    if (localCheck.session) {
      applyAuthenticatedSession(localCheck.session);
      return { success: true };
    }

    return { success: false, error: apiRes.ok ? "Login failed" : apiRes.error };
  };

  const sendOtp = async (payload: {
    email?: string;
    phone?: string;
    purpose: "SIGNUP" | "LOGIN" | "RESET_PIN";
  }): Promise<SendOtpResponse> => {
    const res = await neonApi.sendOtp(payload);
    if (!res.ok) {
      return { success: false, error: res.error };
    }
    return {
      success: true,
      challengeId: res.data.challengeId,
      channel: res.data.channel,
      maskedTarget: res.data.maskedTarget,
      deliveredVia: res.data.deliveredVia,
      devOtpPreview: res.data.devOtpPreview,
      deliveryError: res.data.deliveryError,
    };
  };

  const verifyOtp = async (
    challengeId: string,
    otp: string,
    purpose: "SIGNUP" | "LOGIN" | "RESET_PIN" = "LOGIN"
  ): Promise<{ success: boolean; error?: string }> => {
    const res = await neonApi.verifyOtp(challengeId, otp, purpose);
    if (!res.ok) {
      return { success: false, error: res.error };
    }
    return { success: true };
  };

  const loginWithOtp = async (payload: {
    email?: string;
    phone?: string;
    emailOrPhone?: string;
    challengeId: string;
    otp: string;
    deferSessionApply?: boolean;
  }): Promise<{ success: boolean; error?: string; session?: UserSession }> => {
    const res = await neonApi.loginWithOtpApi(payload);
    if (!res.ok || !res.data?.session) {
      return { success: false, error: res.ok ? "OTP sign-in failed" : res.error };
    }
    if (!payload.deferSessionApply) {
      applyAuthenticatedSession(res.data.session);
    }
    return { success: true, session: res.data.session };
  };

  const registerAccount = async (
    input: RegisterWithOtpInput & { deferSessionApply?: boolean }
  ): Promise<{ success: boolean; error?: string; session?: UserSession }> => {
    const res = await neonApi.registerAccount(input);
    if (!res.ok || !res.data?.session) {
      return { success: false, error: res.ok ? "Registration failed" : res.error };
    }
    if (!input.deferSessionApply) {
      applyAuthenticatedSession(res.data.session, input.pin);
    }
    return { success: true, session: res.data.session };
  };

  const resetPinWithOtp = async (payload: {
    email?: string;
    phone?: string;
    challengeId: string;
    otp: string;
    newPin: string;
  }): Promise<{ success: boolean; error?: string; message?: string }> => {
    const res = await neonApi.resetPinWithOtp(payload);
    if (!res.ok) {
      return { success: false, error: res.error };
    }
    return { success: true, message: res.data?.message || "Security PIN updated." };
  };

  const commitPendingSession = useCallback(
    (session: UserSession, pinForLocalCache?: string) => {
      applyAuthenticatedSession(session, pinForLocalCache);
    },
    [applyAuthenticatedSession]
  );

  const logout = () => {
    logoutUser();
    setIsAuthenticated(false);
    setIsLoginModalOpen(false);
    void neonApi.logoutApi();
  };

  const updatePin = (currentPin: string, newPin: string): { success: boolean; error?: string } => {
    const result = changeUserPin(user.id, currentPin, newPin, user.businessId);
    if (result.success) {
      refreshUsers(user.businessId);
    }
    return result;
  };

  const adminResetPin = (targetUserId: string, newPin: string): { success: boolean; error?: string } => {
    const result = storeAdminResetPin(user.role, targetUserId, newPin, user.businessId);
    if (result.success) {
      refreshUsers(user.businessId);
    }
    return result;
  };

  const hasPermission = (permission: PermissionKey): boolean => {
    return checkPermission(user.role, permission);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user.role,
        isAuthenticated,
        authLoading,
        hasPermission,
        switchUser,
        login,
        authenticateWithPin,
        sendOtp,
        verifyOtp,
        loginWithOtp,
        registerAccount,
        resetPinWithOtp,
        commitPendingSession,
        logout,
        updatePin,
        adminResetPin,
        isLoginModalOpen,
        openLoginModal: () => setIsLoginModalOpen(true),
        closeLoginModal: () => setIsLoginModalOpen(false),
        allUsers,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
