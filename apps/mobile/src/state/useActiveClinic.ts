import { useEffect } from "react";
import type { ClinicsQuery } from "@mydoc/shared";
import { useClinics } from "@/api/queries";
import { clinicAccent } from "@/theme/tokens";
import { useSession } from "./session";

/** The clinic (and branch) the current role is looking at, with its ribbon colour. */
export function useActiveClinic(purpose: ClinicsQuery["purpose"] = "records") {
  const role = useSession((s) => s.me?.activeRole ?? "patient");
  // The booking wizard lists every clinic, also ones without the patient's card: its choice is
  // kept apart, so the cabinet's screens (records only) never fight over the active clinic.
  const slot = purpose === "booking" && role === "patient" ? "booking" : role;
  const activeId = useSession((s) =>
    slot === "booking" ? (s.activeClinic.booking ?? s.activeClinic.patient) : s.activeClinic[slot],
  );
  const activeBranch = useSession((s) => s.activeBranch);
  const setActiveClinic = useSession((s) => s.setActiveClinic);
  const query = useClinics(purpose);
  const clinics = query.data?.clinics ?? [];

  const clinic = clinics.find((c) => c.id === activeId) ?? clinics[0] ?? null;
  useEffect(() => {
    if (clinic && clinic.id !== activeId) setActiveClinic(slot, clinic.id);
  }, [clinic, activeId, slot, setActiveClinic]);

  const branchId = clinic ? (activeBranch[clinic.id] ?? null) : null;
  const branch = clinic?.branches.find((b) => b.id === branchId) ?? null;
  const order = clinics.map((c) => c.id);

  return {
    query,
    clinics,
    clinic,
    branch,
    accent: clinic ? clinicAccent(clinic.id, order) : undefined,
    accentOf: (clinicId: string) => clinicAccent(clinicId, order),
    select: (clinicId: string, branch: number | null = null) =>
      setActiveClinic(slot, clinicId, branch),
  };
}
