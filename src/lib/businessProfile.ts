export type ProfileSource = {
  label: string;
  url: string;
  status: "verified" | "unavailable";
  note?: string;
};

export type ProfileService = {
  name: string;
  status: "website_verified" | "founder_provided" | "planned_unverified";
  note?: string;
};

export type ClassificationCode = {
  code: string;
  title: string;
  rationale: string;
  conditional?: boolean;
};

export type RegistrationDetails = {
  legal_name: string;
  state_registration: string;
  ubi: string;
  uei: string;
  cage_code: string;
  sam_status: string;
};

export const EMPTY_REGISTRATION: RegistrationDetails = {
  legal_name: "",
  state_registration: "",
  ubi: "",
  uei: "",
  cage_code: "",
  sam_status: "",
};

export type BusinessProfile = {
  schema_version: 1;
  review_status: "needs_founder_review" | "founder_reviewed";
  checked_at: string;
  registration: RegistrationDetails;
  sources: ProfileSource[];
  services: ProfileService[];
  opportunity_targets: string[];
  procurement_keywords: string[];
  eligibility_checklist: string[];
  naics: ClassificationCode[];
  psc: ClassificationCode[];
  founder_confirmation_required: string[];
  founder_confirmed_items: string[];
  notes: string[];
};

export const BASE_FOUNDER_CONFIRMATIONS = [
  "Legal business name and legal entity type",
  "EIN and state registration / UBI",
  "UEI and CAGE code, or confirmation that none has been assigned",
  "Business address, service geography, and contact details",
  "Revenue and employee count for size-standard and eligibility checks",
  "Certifications, licenses, registrations, insurance, and past performance",
  "Primary NAICS code and which secondary codes reflect actual business activity",
  "Current versus planned services, delivery capacity, and fulfillment model",
  "Funding needs and target award range",
] as const;

export const canEditBusinessProfile = (role: string | null): boolean => role === "owner" || role === "admin";

export function founderChecklist(profile: BusinessProfile | null): string[] {
  return [...new Set([...BASE_FOUNDER_CONFIRMATIONS, ...(profile?.founder_confirmation_required ?? [])])];
}

export function setFounderConfirmation(
  profile: BusinessProfile,
  item: string,
  confirmed: boolean,
): BusinessProfile {
  const checklist = founderChecklist(profile);
  if (!checklist.includes(item)) return profile;

  const confirmedItems = new Set(
    profile.founder_confirmed_items.filter((confirmedItem) => checklist.includes(confirmedItem)),
  );
  if (confirmed) confirmedItems.add(item);
  else confirmedItems.delete(item);

  const founderConfirmedItems = checklist.filter((checklistItem) => confirmedItems.has(checklistItem));
  return {
    ...profile,
    founder_confirmed_items: founderConfirmedItems,
    review_status: founderConfirmedItems.length === checklist.length ? "founder_reviewed" : "needs_founder_review",
  };
}

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

export function registrationDetails(value: unknown): RegistrationDetails {
  const registration = record(record(value)?.registration);
  return Object.fromEntries(
    Object.keys(EMPTY_REGISTRATION).map((key) => [key, typeof registration?.[key] === "string" ? registration[key] : ""]),
  ) as unknown as RegistrationDetails;
}

export function withRegistrationDetails(value: unknown, details: RegistrationDetails): Record<string, unknown> {
  return { ...(record(value) ?? {}), registration: details };
}

export function parseBusinessProfile(value: unknown): BusinessProfile | null {
  const input = record(value);
  if (!input || input.schema_version !== 1) return null;

  const sources = Array.isArray(input.sources) ? input.sources.flatMap((item) => {
    const source = record(item);
    if (!source || typeof source.label !== "string" || typeof source.url !== "string") return [];
    if (source.status !== "verified" && source.status !== "unavailable") return [];
    return [{
      label: source.label,
      url: source.url,
      status: source.status as ProfileSource["status"],
      note: typeof source.note === "string" ? source.note : undefined,
    }];
  }) : [];

  const services = Array.isArray(input.services) ? input.services.flatMap((item) => {
    const service = record(item);
    if (!service || typeof service.name !== "string") return [];
    if (!["website_verified", "founder_provided", "planned_unverified"].includes(String(service.status))) return [];
    return [{
      name: service.name,
      status: service.status as ProfileService["status"],
      note: typeof service.note === "string" ? service.note : undefined,
    }];
  }) : [];

  const classifications = (value: unknown): ClassificationCode[] =>
    Array.isArray(value) ? value.flatMap((item) => {
      const code = record(item);
      if (!code || typeof code.code !== "string" || typeof code.title !== "string" || typeof code.rationale !== "string") return [];
      return [{
        code: code.code,
        title: code.title,
        rationale: code.rationale,
        conditional: code.conditional === true,
      }];
    }) : [];

  return {
    schema_version: 1,
    review_status: input.review_status === "founder_reviewed" ? "founder_reviewed" : "needs_founder_review",
    checked_at: typeof input.checked_at === "string" ? input.checked_at : "",
    registration: registrationDetails(input),
    sources,
    services,
    opportunity_targets: strings(input.opportunity_targets),
    procurement_keywords: strings(input.procurement_keywords),
    eligibility_checklist: strings(input.eligibility_checklist),
    naics: classifications(input.naics),
    psc: classifications(input.psc),
    founder_confirmation_required: strings(input.founder_confirmation_required),
    founder_confirmed_items: strings(input.founder_confirmed_items),
    notes: strings(input.notes),
  };
}
