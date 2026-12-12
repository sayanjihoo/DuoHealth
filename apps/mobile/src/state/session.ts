import { create } from "zustand";
import type { AuthResponse, AuthTokens, Me, Role } from "@mydoc/shared";
import { REFRESH_TOKEN_KEY, secureStorage } from "@/lib/secureStorage";
import { clearVisitQuestions } from "@/lib/visitQuestions";

export type SessionStatus = "booting" | "signedOut" | "signedIn" | "expired";

interface SessionState {
  status: SessionStatus;
  accessToken: string | null;
  me: Me | null;
  /** A person with two roles picks one right after login (ТЗ 2.3). */
  roleChosen: boolean;
  /** Active clinic per role — switching role never carries a clinic over. */
  /** Active clinic per role; "booking" — the clinic in the booking wizard (may have no card). */
  activeClinic: Record<Role | "booking", string | null>;
  /** Active branch per clinic. */
  activeBranch: Record<string, number | null>;
  signIn(auth: AuthResponse): Promise<void>;
  setTokens(tokens: AuthTokens): Promise<void>;
  setMe(me: Me): void;
  /** App start: refresh succeeded and /v1/me loaded. */
  restore(me: Me): void;
  setActiveClinic(slot: Role | "booking", clinicId: string, branchId?: number | null): void;
  markRoleChosen(): void;
  signOut(): Promise<void>;
  /** Refresh failed: keep the screen, show "session expired", then sign out. */
  expire(): void;
}

export const useSession = create<SessionState>((set, get) => ({
  status: "booting",
  accessToken: null,
  me: null,
  roleChosen: false,
  activeClinic: { patient: null, doctor: null, booking: null },
  activeBranch: {},

  async signIn(auth) {
    await secureStorage.set(REFRESH_TOKEN_KEY, auth.tokens.refreshToken);
    set({
      status: "signedIn",
      accessToken: auth.tokens.accessToken,
      me: auth.me,
      roleChosen: get().status === "signedIn" ? true : auth.me.roles.length < 2,
    });
  },

  async setTokens(tokens) {
    await secureStorage.set(REFRESH_TOKEN_KEY, tokens.refreshToken);
    set({ accessToken: tokens.accessToken });
  },

  setMe(me) {
    set({ me });
  },

  restore(me) {
    set({ status: "signedIn", me, roleChosen: true });
  },

  markRoleChosen() {
    set({ roleChosen: true });
  },

  setActiveClinic(slot, clinicId, branchId) {
    set({
      activeClinic: { ...get().activeClinic, [slot]: clinicId },
      ...(branchId !== undefined
        ? { activeBranch: { ...get().activeBranch, [clinicId]: branchId } }
        : {}),
    });
  },

  async signOut() {
    const cleanup = Promise.all([secureStorage.remove(REFRESH_TOKEN_KEY), clearVisitQuestions()]);
    set({
      status: "signedOut",
      accessToken: null,
      me: null,
      roleChosen: false,
      activeClinic: { patient: null, doctor: null, booking: null },
      activeBranch: {},
    });
    await cleanup;
  },

  expire() {
    if (get().status === "signedIn") set({ status: "expired", accessToken: null });
  },
}));
