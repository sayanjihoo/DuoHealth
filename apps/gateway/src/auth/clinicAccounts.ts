import { hash, verify } from "@node-rs/argon2";
import { PRIORITY, type MyDocPatient, type MyDocUser } from "@mydoc/mydoc-client";
import { AppError, normalizePhone, phoneSearchVariants, type Role } from "@mydoc/shared";
import type { ClinicRegistry } from "../clinics/registry";
import type { ClinicAccount } from "./accountsEnv";
import type { AuthIdentity, AuthProvider } from "./provider";

interface PreparedAccount extends Omit<ClinicAccount, "password"> {
  passwordHash: Promise<string>;
}

/** Verifying against a dummy hash keeps response time equal for unknown phones. */
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hash("dummy-password-for-timing"));

/**
 * Sign-in for people the clinic already registered in MyDoc (docs: accountsEnv.ts). The password
 * the clinic issued is kept only as a hash in memory. After it matches, the person is resolved
 * LIVE in MyDoc — a patient to their card in the clinic, a doctor to their MyDoc user — and every
 * later screen reads that record from MyDoc. Nothing about the person is stored or invented here:
 * a card that is missing, ambiguous or has another phone means no access.
 */
export class ClinicAccountsAuthProvider implements AuthProvider {
  readonly kind = "mydoc" as const;
  readonly available = true;
  private readonly accounts: PreparedAccount[];

  constructor(
    accounts: ClinicAccount[],
    private readonly registry: ClinicRegistry,
  ) {
    this.accounts = accounts.map(({ password, ...rest }) => ({
      ...rest,
      passwordHash: hash(password),
    }));
  }

  async loginWithPassword(
    phone: string,
    password: string,
    role: Role,
  ): Promise<AuthIdentity | null> {
    const account = this.accounts.find((a) => a.phone === phone && a.role === role);
    const valid = await verify(
      account ? await account.passwordHash : await getDummyHash(),
      password,
    ).catch(() => false);
    if (!account || !valid) return null;
    try {
      return account.role === "patient"
        ? await this.patientIdentity(account)
        : await this.doctorIdentity(account);
    } catch (error) {
      if (error instanceof AppError) throw error;
      // MyDoc did not answer: say so, never «wrong password».
      throw new AppError("MYDOC_UNAVAILABLE", undefined, { cause: error });
    }
  }

  /** Same MyDoc lookup as at login; the refresh token already proved the password once. */
  async reverify(phone: string, role: Role): Promise<AuthIdentity | null> {
    const account = this.accounts.find((a) => a.phone === phone && a.role === role);
    if (!account) return null;
    return account.role === "patient"
      ? this.patientIdentity(account)
      : this.doctorIdentity(account);
  }

  async requestOtp(): Promise<{ expiresInSec: number }> {
    throw new AppError(
      "CAPABILITY_UNAVAILABLE",
      "Код в WhatsApp пока не подключён к MyDoc. Войдите по паролю от клиники.",
    );
  }

  async loginWithOtp(): Promise<AuthIdentity | null> {
    return this.requestOtp().then(() => null);
  }

  /**
   * The card in the clinic. ТЗ 2.4: ИИН is the primary key, so when the clinic confirmed the
   * patient's ИИН the card is found by it (documented GET /patients?iin=); otherwise by the
   * configured card id, or the only card with this phone. In every case the card must carry the
   * login phone, and anything but exactly one card means no access: medical data is never shown
   * for a guessed card.
   */
  private async patientIdentity(account: PreparedAccount): Promise<AuthIdentity> {
    const client = await this.registry.client(account.clinicId);
    let candidates: MyDocPatient[] = [];
    if (account.iin !== undefined) {
      const res = await client.patients(
        { iin: account.iin, limit: 10 },
        { maxPages: 1, priority: PRIORITY.interactive },
      );
      candidates = res.items.filter((p) => p.iin === account.iin);
    } else if (account.patientId !== undefined) {
      const res = await client.patients(
        { id: account.patientId, limit: 5 },
        { maxPages: 1, priority: PRIORITY.interactive },
      );
      candidates = res.items.filter((p) => p.id === account.patientId);
    } else {
      // The filter format of ?phone= is undocumented: try the known spellings until one answers.
      for (const variant of phoneSearchVariants(account.phone)) {
        const res = await client.patients(
          { phone: variant, limit: 10 },
          { maxPages: 1, priority: PRIORITY.interactive },
        );
        candidates = res.items;
        if (candidates.length) break;
      }
    }
    if (account.patientId !== undefined) {
      candidates = candidates.filter((p) => p.id === account.patientId);
    }
    const owned = candidates.filter((p) => normalizePhone(p.phone ?? "") === account.phone);
    if (owned.length !== 1) {
      throw new AppError(
        "FORBIDDEN",
        owned.length
          ? "По этому номеру в клинике несколько карточек. Обратитесь в регистратуру."
          : candidates.length
            ? "Телефон в карточке клиники не совпадает с номером входа. Обратитесь в регистратуру."
            : "Карточка с этим номером в клинике не найдена. Обратитесь в регистратуру.",
      );
    }
    const card = owned[0]!;
    return {
      phone: account.phone,
      displayName: card.fio,
      patient: { iin: card.iin, cards: [{ clinicId: account.clinicId, patientId: card.id }] },
      doctor: null,
    };
  }

  /** The doctor's MyDoc user must exist in the clinic; branches default to all of the clinic's. */
  private async doctorIdentity(account: PreparedAccount): Promise<AuthIdentity> {
    const client = await this.registry.client(account.clinicId);
    let found: MyDocUser[] = [];
    if (account.userId !== undefined) {
      const users = await client.users({ id: account.userId }, PRIORITY.interactive);
      found = users.items.filter((u) => u.id === account.userId);
    } else {
      // Staff have no phone field in /users; their MyDoc login (username) is the phone number.
      for (const variant of phoneSearchVariants(account.phone)) {
        const users = await client.users({ username: variant }, PRIORITY.interactive);
        found = users.items.filter((u) => normalizePhone(u.username ?? "") === account.phone);
        if (found.length) break;
      }
    }
    if (found.length !== 1) {
      throw new AppError(
        "FORBIDDEN",
        found.length
          ? "В MyDoc несколько сотрудников с этим логином. Укажите USER_ID врача."
          : "Сотрудник не найден в MyDoc. Обратитесь к управляющему клиники.",
      );
    }
    const user = found[0]!;
    const branches = await this.registry.branches(account.clinicId);
    const branchIds = account.branchIds?.length
      ? account.branchIds.filter((id) => branches.some((b) => b.id === id))
      : branches.map((b) => b.id);
    return {
      phone: account.phone,
      displayName: user.fullname,
      patient: null,
      doctor: { clinics: [{ clinicId: account.clinicId, mydocUserId: user.id, branchIds }] },
    };
  }
}
