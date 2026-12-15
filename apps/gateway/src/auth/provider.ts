import { hash, verify } from "@node-rs/argon2";
import { AppError, type Role } from "@mydoc/shared";
import type { DoctorClinicAccess, Storage } from "../storage/types";

/** What a successful login proves about a phone number. */
export interface AuthIdentity {
  phone: string;
  displayName: string;
  /**
   * Proven patient: the IIN is the primary key for finding cards in clinics (ТЗ 2.4). `cards` —
   * cards the provider already resolved in MyDoc for this phone; they are linked as they are.
   */
  patient: { iin: string | null; cards?: { clinicId: string; patientId: number }[] } | null;
  /** Proven doctor and the clinics where MyDoc granted access. */
  doctor: { clinics: DoctorClinicAccess[] } | null;
}

/**
 * MyDoc has no login methods in its API today. `demo` stands in with synthetic accounts;
 * `mydoc` is where the real methods plug in (contract: docs/api-gap-proposal.md).
 */
export interface AuthProvider {
  readonly kind: "demo" | "mydoc";
  readonly available: boolean;
  loginWithPassword(phone: string, password: string, role: Role): Promise<AuthIdentity | null>;
  requestOtp(phone: string): Promise<{ expiresInSec: number; demoHint?: string }>;
  loginWithOtp(phone: string, code: string): Promise<AuthIdentity | null>;
  /**
   * Re-checks in MyDoc, without a password, the record an existing session is bound to (on token
   * refresh), so a live link stays current while the session is valid. null — not an account of
   * this provider. Throws when MyDoc refuses or does not answer.
   */
  reverify?(phone: string, role: Role): Promise<AuthIdentity | null>;
}

export const DEMO_PASSWORD = "demo1234";
export const DEMO_OTP = "000000";
const OTP_TTL_SEC = 300;
const OTP_MAX_ATTEMPTS = 5;

/** Verifying against a dummy hash keeps response time equal for unknown phones. */
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hash("dummy-password-for-timing"));

export class DemoAuthProvider implements AuthProvider {
  readonly kind = "demo" as const;
  readonly available = true;
  private readonly otps = new Map<string, { expiresAt: number; attempts: number }>();

  constructor(
    private readonly storage: Storage,
    private readonly now: () => number = Date.now,
  ) {}

  async loginWithPassword(
    phone: string,
    password: string,
    role: Role,
  ): Promise<AuthIdentity | null> {
    const credential = await this.storage.demoCredentials.findByPhone(phone);
    const valid = await verify(credential?.passwordHash ?? (await getDummyHash()), password).catch(
      () => false,
    );
    if (!credential || !valid) return null;
    const identity = this.identityOf(credential);
    if (role === "patient" && !identity.patient) return null;
    if (role === "doctor" && !identity.doctor) return null;
    return identity;
  }

  async requestOtp(phone: string): Promise<{ expiresInSec: number; demoHint?: string }> {
    const credential = await this.storage.demoCredentials.findByPhone(phone);
    // Same answer whether or not the phone exists — no account enumeration.
    if (credential?.otpEnabled && credential.doctorClinics.length) {
      this.otps.set(phone, { expiresAt: this.now() + OTP_TTL_SEC * 1000, attempts: 0 });
    }
    return {
      expiresInSec: OTP_TTL_SEC,
      demoHint: `Демо-режим: код ${DEMO_OTP}. В пилоте код придёт в WhatsApp.`,
    };
  }

  async loginWithOtp(phone: string, code: string): Promise<AuthIdentity | null> {
    const issued = this.otps.get(phone);
    if (!issued || issued.expiresAt < this.now()) return null;
    issued.attempts += 1;
    if (issued.attempts > OTP_MAX_ATTEMPTS) {
      this.otps.delete(phone);
      return null;
    }
    if (code !== DEMO_OTP) return null;
    this.otps.delete(phone);
    const credential = await this.storage.demoCredentials.findByPhone(phone);
    return credential ? this.identityOf(credential) : null;
  }

  private identityOf(
    credential: NonNullable<Awaited<ReturnType<Storage["demoCredentials"]["findByPhone"]>>>,
  ): AuthIdentity {
    return {
      phone: credential.phone,
      displayName: credential.displayName,
      patient: credential.patientIin ? { iin: credential.patientIin } : null,
      doctor: credential.doctorClinics.length ? { clinics: credential.doctorClinics } : null,
    };
  }
}

/** Placeholder for the real MyDoc auth methods, which the API does not provide yet. */
export class MyDocAuthProvider implements AuthProvider {
  readonly kind = "mydoc" as const;
  // The provider remains closed until MyDoc supplies the contract and identity binding is verified.
  readonly available = false;
  private unavailable(): never {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "Вход через MyDoc пока недоступен. За помощью обратитесь в клинику.",
    );
  }
  async loginWithPassword(): Promise<AuthIdentity | null> {
    return this.unavailable();
  }
  async requestOtp(): Promise<{ expiresInSec: number }> {
    return this.unavailable();
  }
  async loginWithOtp(): Promise<AuthIdentity | null> {
    return this.unavailable();
  }
}
