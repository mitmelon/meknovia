import { create } from "zustand";
import { api, ApiError } from "../lib/api.js";
import type { User } from "@meknovia/shared";

interface AuthState {
  user: User | null;
  /** True once the session has been checked against the server. */
  checked: boolean;
  loading: boolean;
  error: string | null;
  fetchMe: () => Promise<void>;
  /** Resolves null when signed in, or with a challenge token when 2FA is on. */
  login: (email: string, password: string) => Promise<{ mfaToken: string } | null>;
  loginMfa: (mfaToken: string, code: string) => Promise<void>;
  register: (email: string, password: string, displayName?: string) => Promise<void>;
  onboard: (input: unknown) => Promise<void>;
  logout: () => Promise<void>;
  clear: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  checked: false,
  loading: false,
  error: null,

  async fetchMe() {
    try {
      const user = await api.get<User>("/auth/me");
      set({ user, error: null, checked: true });
    } catch {
      set({ user: null, checked: true });
    }
  },

  async login(email, password) {
    set({ loading: true, error: null });
    try {
      const res = await api.post<User | { mfaRequired: true; mfaToken: string }>("/auth/login", { email, password });
      if ("mfaRequired" in res) {
        set({ loading: false });
        return { mfaToken: res.mfaToken };
      }
      set({ user: res, loading: false, checked: true });
      return null;
    } catch (e) {
      set({ loading: false, error: e instanceof ApiError ? e.message : "Login failed" });
      throw e;
    }
  },

  async loginMfa(mfaToken, code) {
    set({ loading: true, error: null });
    try {
      const user = await api.post<User>("/auth/login/mfa", { mfaToken, code: code.trim() });
      set({ user, loading: false, checked: true });
    } catch (e) {
      set({ loading: false, error: e instanceof ApiError ? e.message : "Verification failed" });
      throw e;
    }
  },

  async register(email, password, displayName) {
    set({ loading: true, error: null });
    try {
      const user = await api.post<User>("/auth/register", {
        email,
        password,
        displayName,
      });
      set({ user, loading: false, checked: true });
    } catch (e) {
      set({ loading: false, error: e instanceof ApiError ? e.message : "Registration failed" });
      throw e;
    }
  },

  async onboard(input) {
    set({ loading: true, error: null });
    try {
      const user = await api.put<User>("/auth/onboarding", input);
      set({ user, loading: false });
    } catch (e) {
      set({ loading: false, error: e instanceof ApiError ? e.message : "Onboarding failed" });
      throw e;
    }
  },

  async logout() {
    try {
      await api.post("/auth/logout");
    } catch {
      /* ignore */
    }
    set({ user: null });
  },

  clear() {
    set({ user: null, error: null, loading: false });
  },
}));
