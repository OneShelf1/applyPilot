import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, onSignedOut, refreshSession, setAccessToken } from "./api";

export interface User {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  avatarUrl?: string;
  hasPassword: boolean;
  providers: ("google" | "linkedin")[];
}

interface Providers {
  email: boolean;
  google: boolean;
  linkedin: boolean;
}

interface SessionResponse {
  accessToken: string;
  user: User;
}

interface Auth {
  status: "loading" | "authed" | "guest";
  user: User | null;
  providers: Providers;
  /** The server didn't answer on page load, so the available sign-in options are unknown. */
  serverDown: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<string>;
  verifyEmail: (token: string) => Promise<void>;
  resendVerification: (email: string) => Promise<string>;
  forgotPassword: (email: string) => Promise<string>;
  resetPassword: (token: string, password: string) => Promise<void>;
  /** After Google/LinkedIn: the session cookie is set; exchange it for an access token. */
  completeOAuth: () => Promise<boolean>;
  logout: (everywhere?: boolean) => Promise<void>;
  signedOutLocally: () => void;
}

const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Auth["status"]>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [providers, setProviders] = useState<Providers>({ email: true, google: false, linkedin: false });
  const [serverDown, setServerDown] = useState(false);

  const signedIn = useCallback((r: SessionResponse) => {
    setAccessToken(r.accessToken);
    setUser(r.user);
    setStatus("authed");
  }, []);

  const signedOutLocally = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus("guest");
  }, []);

  useEffect(() => {
    onSignedOut(signedOutLocally);
    // Restore the session from the refresh cookie on page load.
    refreshSession<User>().then((u) => {
      if (u) {
        setUser(u);
        setStatus("authed");
      } else setStatus("guest");
    });
    api<Providers>("/api/auth/providers").then(setProviders, (e) => {
      // 0: no connection. 5xx: the dev proxy (or a host's gateway) couldn't reach the API.
      if (e instanceof ApiError && (e.status === 0 || e.status >= 500)) setServerDown(true);
    });
  }, [signedOutLocally]);

  const value = useMemo<Auth>(
    () => ({
      status,
      user,
      providers,
      serverDown,
      async login(email, password) {
        signedIn(await api<SessionResponse>("/api/auth/login", { method: "POST", body: { email, password } }));
      },
      async register(name, email, password) {
        const r = await api<{ message: string }>("/api/auth/register", { method: "POST", body: { name, email, password, acceptTerms: true } });
        return r.message;
      },
      async verifyEmail(token) {
        signedIn(await api<SessionResponse>("/api/auth/verify-email", { method: "POST", body: { token } }));
      },
      async resendVerification(email) {
        return (await api<{ message: string }>("/api/auth/resend-verification", { method: "POST", body: { email } })).message;
      },
      async forgotPassword(email) {
        return (await api<{ message: string }>("/api/auth/forgot-password", { method: "POST", body: { email } })).message;
      },
      async resetPassword(token, password) {
        signedIn(await api<SessionResponse>("/api/auth/reset-password", { method: "POST", body: { token, password } }));
      },
      async completeOAuth() {
        const u = await refreshSession<User>();
        if (!u) return false;
        setUser(u);
        setStatus("authed");
        return true;
      },
      async logout(everywhere = false) {
        try {
          await api(everywhere ? "/api/auth/logout-all" : "/api/auth/logout", { method: "POST" });
        } finally {
          signedOutLocally();
        }
      },
      signedOutLocally,
    }),
    [status, user, providers, serverDown, signedIn, signedOutLocally],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const a = useContext(Ctx);
  if (!a) throw new Error("useAuth must be used inside <AuthProvider>");
  return a;
}
