"use client";

/**
 * In-memory staff session. The session token and the *unwrapped* team keypair
 * live only in React state — never localStorage — so they vanish on reload or
 * tab close. A reload therefore requires re-entering the admin code, which is
 * the safe default under E2EE (the team secret key never persists in the clear).
 */
import { createContext, useContext, useState, type ReactNode } from "react";

import type { KeyPair } from "./crypto";

export type Session = {
  businessId: string;
  token: string;
  teamKeyPair: KeyPair;
};

type SessionContextValue = {
  session: Session | null;
  setSession: (session: Session | null) => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  return (
    <SessionContext.Provider value={{ session, setSession }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used within SessionProvider");
  return ctx;
}
