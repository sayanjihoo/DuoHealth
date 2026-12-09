import { describe, expect, it } from "vitest";
import { hasValidIinChecksum, isIinFormat, maskIin } from "./iin";
import { formatPhone, maskPhone, normalizePhone, phoneSearchVariants } from "./phone";

describe("phone", () => {
  it("normalises common Kazakhstan inputs to 7XXXXXXXXXX", () => {
    expect(normalizePhone("+7 777 123 45 67")).toBe("77771234567");
    expect(normalizePhone("8 (777) 123-45-67")).toBe("77771234567");
    expect(normalizePhone("7771234567")).toBe("77771234567");
    expect(normalizePhone("77771234567")).toBe("77771234567");
  });

  it("rejects garbage and wrong lengths", () => {
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("+7 777 123 45 678")).toBeNull();
  });

  it("formats and masks for display", () => {
    expect(formatPhone("77001234567")).toBe("+7 700 123 45 67");
    expect(maskPhone("77001234567")).toBe("+7 700 ••• •• 67");
  });

  it("produces search variants for the undocumented /patients phone filter", () => {
    expect(phoneSearchVariants("77771234567")).toEqual([
      "77771234567",
      "+77771234567",
      "+7 777 123 45 67",
      "87771234567",
    ]);
  });
});

describe("ИИН", () => {
  it("checks the 12-digit format", () => {
    expect(isIinFormat("000000000001")).toBe(true);
    expect(isIinFormat("00000000001")).toBe(false);
    expect(isIinFormat("00000000000a")).toBe(false);
  });

  it("validates the control digit", () => {
    // 1·0+2·0+…+11·0 = 0 → control 0
    expect(hasValidIinChecksum("000000000000")).toBe(true);
    expect(hasValidIinChecksum("000000000001")).toBe(false);
    // weights 1..11 on 00000000001x → 11 % 11 = 0
    expect(hasValidIinChecksum("000000000010")).toBe(true);
  });

  it("masks all but the last four digits", () => {
    expect(maskIin("900101300123")).toBe("••••••••0123");
  });
});
