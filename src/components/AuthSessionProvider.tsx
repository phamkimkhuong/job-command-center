"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

export interface AuthSessionState {
  loading: boolean;
  authEnabled: boolean;
  publicReadOnly: boolean;
  authenticated: boolean;
  canMutate: boolean;
  refreshSession: () => Promise<void>;
}

const DEFAULT_SESSION: AuthSessionState = {
  loading: true,
  authEnabled: true,
  publicReadOnly: false,
  authenticated: false,
  canMutate: false,
  refreshSession: async () => {},
};

const AuthSessionContext = createContext<AuthSessionState>(DEFAULT_SESSION);

export function AuthSessionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [session, setSession] = useState<Omit<AuthSessionState, "refreshSession">>({
    loading: true,
    authEnabled: true,
    publicReadOnly: false,
    authenticated: false,
    canMutate: false,
  });
  const [nonce, setNonce] = useState(0);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        authEnabled?: boolean;
        publicReadOnly?: boolean;
        authenticated?: boolean;
        canMutate?: boolean;
      };
      if (!json.ok) return;
      setSession({
        loading: false,
        authEnabled: Boolean(json.authEnabled),
        publicReadOnly: Boolean(json.publicReadOnly),
        authenticated: Boolean(json.authenticated),
        canMutate: Boolean(json.canMutate),
      });
    } catch {
      setNonce((n) => n + 1);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed");
        const json = (await res.json()) as {
          ok?: boolean;
          authEnabled?: boolean;
          publicReadOnly?: boolean;
          authenticated?: boolean;
          canMutate?: boolean;
        };
        if (cancelled || !json.ok) return;
        setSession({
          loading: false,
          authEnabled: Boolean(json.authEnabled),
          publicReadOnly: Boolean(json.publicReadOnly),
          authenticated: Boolean(json.authenticated),
          canMutate: Boolean(json.canMutate),
        });
      })
      .catch(() => {
        if (cancelled) return;
        setSession((prev) => ({ ...prev, loading: false }));
      });

    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return (
    <AuthSessionContext.Provider value={{ ...session, refreshSession }}>
      {children}
    </AuthSessionContext.Provider>
  );
}

export function useAuthSession() {
  return useContext(AuthSessionContext);
}
