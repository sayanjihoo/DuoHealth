import type { Branch, Clinic } from "./api/clinics";
import { normalizeCatalogText } from "./bookingAssistant";

type CatalogClinic = Pick<Clinic, "id" | "name" | "branches">;

function containsPlace(request: string, name: string): boolean {
  const words = (value: string) =>
    normalizeCatalogText(value)
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const term = words(name);
  return Boolean(term) && ` ${words(request)} `.includes(` ${term} `);
}

export function bookingPlaceNames(branch: Branch): string[] {
  const name = normalizeCatalogText(branch.shortName ?? branch.name);
  const center = /(?<!\p{L})(?:центр|орталық)(?!\p{L})/u.test(name);
  const north = /(?<!\p{L})(?:северный|солтүстік)(?!\p{L})/u.test(name);
  return [
    branch.name,
    branch.shortName ?? "",
    ...(center ? ["Центр", "Центре", "Орталық", "Орталықта", "Орталығында"] : []),
    ...(north ? ["Северный", "Северном", "Северного", "Солтүстік", "Солтүстікте"] : []),
  ];
}

function clinicNames(clinic: CatalogClinic): string[] {
  const quoted = clinic.name.match(/[«"]([^»"]+)[»"]/u)?.[1];
  if (!quoted) return [clinic.name];
  const inflected = /а$/iu.test(quoted)
    ? [quoted.replace(/а$/iu, "е"), quoted.replace(/а$/iu, "у")]
    : [];
  return [clinic.name, quoted, ...inflected];
}

export function resolveBookingPlaces<T extends CatalogClinic>(
  text: string,
  clinics: readonly T[],
  activeClinicId: string | undefined,
  activeBranchId: number | undefined,
) {
  const names = clinics.flatMap((clinic) => [
    ...clinicNames(clinic),
    ...clinic.branches.flatMap(bookingPlaceNames),
  ]);
  const places = clinics.flatMap((clinic) => clinic.branches.map((branch) => ({ clinic, branch })));
  const explicitClinics = clinics.filter((c) =>
    clinicNames(c).some((name) => containsPlace(text, name)),
  );
  const validClinic = (id: string) =>
    !explicitClinics.length || explicitClinics.some((c) => c.id === id);
  const mentioned = places.filter((place) =>
    bookingPlaceNames(place.branch).some((name) => containsPlace(text, name)),
  );
  const matching = mentioned.filter((place) => validClinic(place.clinic.id));
  const explicitBranch = /филиал/iu.test(text);
  if (
    (mentioned.length && !matching.length) ||
    (explicitBranch && !matching.length) ||
    (/клиник/iu.test(text) && !explicitClinics.length && !matching.length)
  ) {
    return { names, places: [], needsClarification: true };
  }

  if (matching.length) {
    // A branch explicitly named in a request may be outside the current clinic.
    // If two different names are given, leave both for the user's choice.
    const currentBranches = matching.filter((place) => place.clinic.id === activeClinicId);
    const sameName =
      new Set(
        matching.map((place) => normalizeCatalogText(place.branch.shortName ?? place.branch.name)),
      ).size === 1;
    return {
      names,
      places:
        !explicitClinics.length && sameName && currentBranches.length ? currentBranches : matching,
      needsClarification: false,
    };
  }
  if (explicitClinics.length) {
    return {
      names,
      places: places.filter((place) => validClinic(place.clinic.id)),
      needsClarification: false,
    };
  }
  const inCurrentClinic = places.filter((place) => place.clinic.id === activeClinicId);
  const inCurrentBranch = inCurrentClinic.filter((place) => place.branch.id === activeBranchId);
  return {
    names,
    places: inCurrentBranch.length
      ? inCurrentBranch
      : inCurrentClinic.length
        ? inCurrentClinic
        : places,
    needsClarification: false,
  };
}
