"use client";

import React from "react";
import { AuthProvider } from "../../modules/auth/AuthContext";
import { ShowroomProvider } from "../../context/ShowroomContext";

export const RootProviders: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <AuthProvider>
      <ShowroomProvider>{children}</ShowroomProvider>
    </AuthProvider>
  );
};
