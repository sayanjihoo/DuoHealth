import { z } from "zod";

const phone = z.string().trim().min(10, "Введите номер телефона").max(20);

export const RoleSchema = z.enum(["patient", "doctor"]);
export type Role = z.infer<typeof RoleSchema>;

export const PasswordLoginBodySchema = z.object({
  phone,
  password: z.string().min(1, "Введите пароль").max(128),
});
export type PasswordLoginBody = z.infer<typeof PasswordLoginBodySchema>;

export const OtpRequestBodySchema = z.object({ phone });
export type OtpRequestBody = z.infer<typeof OtpRequestBodySchema>;

export const OtpRequestResponseSchema = z.object({
  sent: z.literal(true),
  channel: z.literal("whatsapp"),
  expiresInSec: z.number().int().positive(),
  /** Present only with AUTH_PROVIDER=demo: tells testers the fixed demo code. */
  demoHint: z.string().optional(),
});
export type OtpRequestResponse = z.infer<typeof OtpRequestResponseSchema>;

export const OtpVerifyBodySchema = z.object({
  phone,
  code: z.string().regex(/^\d{6}$/, "Код — 6 цифр"),
});
export type OtpVerifyBody = z.infer<typeof OtpVerifyBodySchema>;

export const RefreshBodySchema = z.object({ refreshToken: z.string().min(20).max(512) });
export type RefreshBody = z.infer<typeof RefreshBodySchema>;

export const AuthTokensSchema = z.object({
  tokenType: z.literal("Bearer"),
  accessToken: z.string(),
  /** ISO 8601 instant. */
  accessTokenExpiresAt: z.string(),
  refreshToken: z.string(),
});
export type AuthTokens = z.infer<typeof AuthTokensSchema>;
