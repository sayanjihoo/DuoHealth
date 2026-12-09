import { randomUUID } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { AppError, type AuthTokens, type Role } from "@mydoc/shared";
import { randomToken, safeEqual, sha256 } from "../lib/crypto";
import type { AppUser, SessionRecord, Storage } from "../storage/types";

const ISSUER = "mydoc-gateway";
const AUDIENCE = "mydoc-mobile";

export interface SessionServiceOptions {
  storage: Storage;
  jwtSecret: string;
  accessTokenTtlSec: number;
  refreshTokenTtlDays: number;
  now?: () => number;
}

export interface AuthContext {
  user: AppUser;
  session: SessionRecord;
  role: Role;
}

/**
 * Our own sessions (MyDoc has none for app users): short access JWT (15 min) + rotating refresh
 * token (30 days). Only the refresh token HASH is stored. Re-use of a rotated refresh token
 * revokes the whole session (token theft signal).
 */
export class SessionService {
  private readonly key: Uint8Array;
  private readonly now: () => number;

  constructor(private readonly options: SessionServiceOptions) {
    this.key = new TextEncoder().encode(options.jwtSecret);
    this.now = options.now ?? Date.now;
  }

  async create(user: AppUser, roles: Role[], activeRole: Role, deviceInfo: string | null) {
    if (!roles.includes(activeRole)) throw new AppError("FORBIDDEN");
    const secret = randomToken();
    const now = new Date(this.now());
    const session: SessionRecord = {
      id: randomUUID(),
      userId: user.id,
      roles,
      activeRole,
      refreshTokenHash: sha256(secret),
      expiresAt: new Date(this.now() + this.options.refreshTokenTtlDays * 86_400_000),
      createdAt: now,
      lastUsedAt: now,
      revokedAt: null,
      deviceInfo: deviceInfo?.slice(0, 200) ?? null,
    };
    await this.options.storage.sessions.create(session);
    return { session, tokens: await this.tokensFor(session, secret) };
  }

  async refresh(refreshToken: string) {
    const [sessionId, secret] = refreshToken.split(".");
    const session = sessionId ? await this.options.storage.sessions.get(sessionId) : null;
    if (!session || !secret || session.revokedAt || session.expiresAt.getTime() <= this.now()) {
      throw new AppError("UNAUTHORIZED");
    }
    if (!safeEqual(session.refreshTokenHash, sha256(secret))) {
      await this.revoke(session.id);
      throw new AppError("UNAUTHORIZED");
    }
    const next = randomToken();
    const patch = {
      refreshTokenHash: sha256(next),
      lastUsedAt: new Date(this.now()),
      expiresAt: new Date(this.now() + this.options.refreshTokenTtlDays * 86_400_000),
    };
    await this.options.storage.sessions.update(session.id, patch);
    const updated = { ...session, ...patch };
    return { session: updated, tokens: await this.tokensFor(updated, next) };
  }

  /** Switching never grants a role that was not proven at login (ТЗ 2.3). */
  async switchRole(session: SessionRecord, role: Role) {
    if (!session.roles.includes(role)) {
      throw new AppError("FORBIDDEN", "Эта роль недоступна для вашей учётной записи.");
    }
    const secret = randomToken();
    const patch = {
      activeRole: role,
      refreshTokenHash: sha256(secret),
      lastUsedAt: new Date(this.now()),
    };
    await this.options.storage.sessions.update(session.id, patch);
    const updated = { ...session, ...patch };
    return { session: updated, tokens: await this.tokensFor(updated, secret) };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.options.storage.sessions.update(sessionId, { revokedAt: new Date(this.now()) });
  }

  /** Verifies the access token AND that the session is still alive (logout is immediate). */
  async authenticate(accessToken: string): Promise<AuthContext> {
    let sid: unknown;
    let role: unknown;
    try {
      const { payload } = await jwtVerify(accessToken, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        currentDate: new Date(this.now()),
      });
      sid = payload.sid;
      role = payload.role;
    } catch {
      throw new AppError("UNAUTHORIZED");
    }
    const session = typeof sid === "string" ? await this.options.storage.sessions.get(sid) : null;
    if (!session || session.revokedAt || session.expiresAt.getTime() <= this.now()) {
      throw new AppError("UNAUTHORIZED");
    }
    // A token minted before a role switch must not act in the new role (or vice versa).
    if (role !== session.activeRole) throw new AppError("UNAUTHORIZED");
    const user = await this.options.storage.users.findById(session.userId);
    if (!user) throw new AppError("UNAUTHORIZED");
    return { user, session, role: session.activeRole };
  }

  private async tokensFor(session: SessionRecord, refreshSecret: string): Promise<AuthTokens> {
    const issuedAt = Math.floor(this.now() / 1000);
    const expiresAt = issuedAt + this.options.accessTokenTtlSec;
    const accessToken = await new SignJWT({
      sid: session.id,
      role: session.activeRole,
      roles: session.roles,
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(session.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAt)
      .setJti(randomUUID())
      .sign(this.key);
    return {
      tokenType: "Bearer",
      accessToken,
      accessTokenExpiresAt: new Date(expiresAt * 1000).toISOString(),
      refreshToken: `${session.id}.${refreshSecret}`,
    };
  }
}
