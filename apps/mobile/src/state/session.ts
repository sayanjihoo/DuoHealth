import { create } from "zustand";
import type { AuthResponse, AuthTokens, Me, Role } from "@mydoc/shared";
import { REFRESH_TOKEN_KEY, secureStorage } from "@/lib/secureStorage";
import { clearVisitQuestions } from "@/lib/visitQuestions";

export type SessionStatus = "booting" | "signedOut" | "signedIn" | "expired";

interface SessionState {
  status: SessionStatus;
  generation: number;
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
  setTokens(tokens: AuthTokens, generation: number): Promise<boolean>;
  discardRefreshToken(generation: number): Promise<void>;
  setMe(me: Me): void;
  /** App start: refresh succeeded and /v1/me loaded. */
  restore(me: Me): void;
  setActiveClinic(slot: Role | "booking", clinicId: string, branchId?: number | null): void;
  markRoleChosen(): void;
  signOut(): Promise<void>;
  /** Refresh failed: keep the screen, show "session expired", then sign out. */
  expire(): void;
}

let refreshWrites: Promise<unknown> = Promise.resolve();

/** Token rotation, sign-in and sign-out share the same SecureStore key. */
function queueRefreshWrite<T>(write: () => Promise<T>): Promise<T> {
  const result = refreshWrites.then(write);
  refreshWrites = result.catch(() => undefined);
  return result;
}

export const useSession = create<SessionState>((set, get) => ({
  status: "booting",
  generation: 0,
  accessToken: null,
  me: null,
  roleChosen: false,
  activeClinic: { patient: null, doctor: null, booking: null },
  activeBranch: {},

  async signIn(auth) {
    const previous = get();
    const write = queueRefreshWrite(() =>
      secureStorage.set(REFRESH_TOKEN_KEY, auth.tokens.refreshToken),
    );
    set({
      status: "signedIn",
      generation: previous.generation + 1,
      accessToken: auth.tokens.accessToken,
      me: auth.me,
      roleChosen: previous.status === "signedIn" ? true : auth.me.roles.length < 2,
    });
    await write;
  },

  setTokens(tokens, generation) {
    return queueRefreshWrite(async () => {
      if (get().generation !== generation) return false;
      await secureStorage.set(REFRESH_TOKEN_KEY, tokens.refreshToken);
      if (get().generation !== generation) return false;
      set({ accessToken: tokens.accessToken });
      return true;
    });
  },

  discardRefreshToken(generation) {
    return queueRefreshWrite(async () => {
      if (get().generation === generation) await secureStorage.remove(REFRESH_TOKEN_KEY);
    });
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
    const cleanup = Promise.all([
      queueRefreshWrite(() => secureStorage.remove(REFRESH_TOKEN_KEY)),
      clearVisitQuestions(),
    ]);
    set({
      status: "signedOut",
      generation: get().generation + 1,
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
