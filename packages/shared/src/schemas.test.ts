import { describe, expect, it } from "vitest";
import { AppError, ApiErrorSchema, ERROR_CODES, ERROR_DEFAULTS } from "./errors";
import { CAPABILITIES, ClinicSchema } from "./api/clinics";
import { OtpVerifyBodySchema, PasswordLoginBodySchema } from "./api/auth";
import { NewPatientSchema } from "./api/patient";

describe("errors", () => {
  it("has defaults for every code", () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_DEFAULTS[code].message.length).toBeGreaterThan(0);
    }
  });

  it("serialises AppError into the documented error shape", () => {
    const body = new AppError("SLOT_TAKEN").toBody();
    expect(ApiErrorSchema.parse(body)).toEqual({
      error: {
        code: "SLOT_TAKEN",
        message: ERROR_DEFAULTS.SLOT_TAKEN.message,
        retryable: false,
      },
    });
  });
});

describe("api schemas", () => {
  it("validates login bodies", () => {
    expect(
      PasswordLoginBodySchema.safeParse({ phone: "+7 700 000 00 01", password: "x" }).success,
    ).toBe(true);
    expect(PasswordLoginBodySchema.safeParse({ phone: "1", password: "" }).success).toBe(false);
    expect(OtpVerifyBodySchema.safeParse({ phone: "77000000101", code: "12345" }).success).toBe(
      false,
    );
  });

  it("requires a mode for every capability of a clinic", () => {
    const capabilities = Object.fromEntries(CAPABILITIES.map((c) => [c, "demo"]));
    const clinic = {
      id: "alpha",
      name: "Альфа",
      city: null,
      source: "mock",
      branches: [],
      capabilities,
    };
    expect(ClinicSchema.safeParse(clinic).success).toBe(true);
    const { booking: _omit, ...partial } = capabilities;
    expect(ClinicSchema.safeParse({ ...clinic, capabilities: partial }).success).toBe(false);
  });
});

describe("first-visit form (ТЗ 2.4)", () => {
  const base = {
    fullName: "Иванова Анна-Мария Сергеевна",
    birthDate: "1990-02-01",
    sex: "female",
    iin: "000000000555",
    consent: true,
  };

  it("accepts a resident with IIN and no phone (signed in: the login phone is used)", () => {
    expect(NewPatientSchema.safeParse(base).success).toBe(true);
  });

  it("needs consent, a surname and a name, and the right document", () => {
    expect(NewPatientSchema.safeParse({ ...base, consent: false }).success).toBe(false);
    expect(NewPatientSchema.safeParse({ ...base, fullName: "Анна" }).success).toBe(false);
    expect(NewPatientSchema.safeParse({ ...base, fullName: "Анна 123" }).success).toBe(false);
    expect(NewPatientSchema.safeParse({ ...base, iin: undefined }).success).toBe(false);
    expect(NewPatientSchema.safeParse({ ...base, iin: undefined, resident: false }).success).toBe(
      false,
    );
    expect(
      NewPatientSchema.safeParse({ ...base, iin: undefined, resident: false, passport: "N1234567" })
        .success,
    ).toBe(true);
  });
});
