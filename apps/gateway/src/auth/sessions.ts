import { randomUUID } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { AppError, type AuthTokens, type Role } from "@mydoc/shared";
import { randomToken, sha256 } from "../lib/crypto";
import type { AppUser, SessionRecord, Storage } from "../storage/types";

const ISSUER = "mydoc-gateway";
const AUDIENCE = "mydoc-mobile";

export interface SessionServiceOptions {
  storage: Storage;
  jwtSecret: string;
  accessTokenTtlSec: number;
  refreshTokenTtlDays: number;
  now?: () => number;
  onRefreshReplay?: () => void;
}

export interface AuthContext {
  user: AppUser;
  session: SessionRecord;
  role: Role;
}

/**
 * Our own sessions (MyDoc has none for app users): short access JWT (15 min) + rotating refresh
 * token (30 days). Only hashes are stored. Re-use of a recently rotated credential revokes
 * the session. Unknown credentials fail without affecting the device's session.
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
      generation: 0,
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
    const [sessionId, secret, extra] = refreshToken.split(".");
    if (!sessionId || !secret || extra !== undefined) throw new AppError("UNAUTHORIZED");
    const session = sessionId ? await this.options.storage.sessions.get(sessionId) : null;
    const at = new Date(this.now());
    if (!session || session.revokedAt || session.expiresAt <= at) {
      throw new AppError("UNAUTHORIZED");
    }
    const hash = sha256(secret);
    const next = randomToken();
    const updated = await this.options.storage.sessions.rotate(session.id, {
      expectedGeneration: session.generation,
      expectedHash: hash,
      nextHash: sha256(next),
      at,
      expiresAt: new Date(at.getTime() + this.options.refreshTokenTtlDays * 86_400_000),
      role: session.activeRole,
    });
    if (!updated) {
      if (await this.options.storage.sessions.revokeReused(session.id, hash, at)) {
        this.options.onRefreshReplay?.();
      }
      throw new AppError("UNAUTHORIZED");
    }
    return { session: updated, tokens: await this.tokensFor(updated, next) };
  }

  /** Switching never grants a role that was not proven at login (ТЗ 2.3). */
  async switchRole(session: SessionRecord, role: Role) {
    if (!session.roles.includes(role)) {
      throw new AppError("FORBIDDEN", "Эта роль недоступна для вашей учётной записи.");
    }
    const secret = randomToken();
    const updated = await this.options.storage.sessions.rotate(session.id, {
      expectedGeneration: session.generation,
      expectedHash: session.refreshTokenHash,
      nextHash: sha256(secret),
      at: new Date(this.now()),
      expiresAt: session.expiresAt,
      role,
    });
    if (!updated) throw new AppError("UNAUTHORIZED");
    return { session: updated, tokens: await this.tokensFor(updated, secret) };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.options.storage.sessions.revoke(sessionId, new Date(this.now()));
  }

  /** Verifies the access token AND that the session is still alive (logout is immediate). */
  async authenticate(accessToken: string): Promise<AuthContext> {
    let sid: unknown;
    let role: unknown;
    let generation: unknown;
    let subject: unknown;
    try {
      const { payload } = await jwtVerify(accessToken, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ["HS256"],
        requiredClaims: ["exp", "iat", "sub"],
        currentDate: new Date(this.now()),
      });
      sid = payload.sid;
      role = payload.role;
      generation = payload.generation;
      subject = payload.sub;
    } catch {
      throw new AppError("UNAUTHORIZED");
    }
    const session = typeof sid === "string" ? await this.options.storage.sessions.get(sid) : null;
    if (!session || session.revokedAt || session.expiresAt.getTime() <= this.now()) {
      throw new AppError("UNAUTHORIZED");
    }
    // A token minted before a role switch must not act in the new role (or vice versa).
    if (
      role !== session.activeRole ||
      generation !== session.generation ||
      subject !== session.userId
    )
      throw new AppError("UNAUTHORIZED");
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
      generation: session.generation,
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
