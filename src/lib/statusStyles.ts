/**
 * Shared jewel-tone badge styling for Synara Funding OS.
 * Every value maps to a `.chip-*` utility defined in index.css, so colors stay
 * token-driven and theme-aware (never hardcoded).
 */

export const STAGE_LABELS: Record<string, string> = {
  new: "New",
  reviewing: "Reviewing",
  preparing_documents: "Preparing Docs",
  drafting_application: "Drafting",
  ready_for_review: "Ready for Review",
  submitted: "Submitted",
  follow_up_needed: "Follow-up",
  approved: "Approved",
  rejected: "Rejected",
  archived: "Archived",
};

/** Distinct jewel accent per pipeline stage. */
export const STAGE_CHIP: Record<string, string> = {
  new: "chip-gold",
  reviewing: "chip-sapphire",
  preparing_documents: "chip-sapphire",
  drafting_application: "chip-sapphire",
  ready_for_review: "chip-amethyst",
  submitted: "chip-gold",
  follow_up_needed: "chip-ruby",
  approved: "chip-emerald",
  rejected: "chip-garnet",
  archived: "chip-bronze",
};

export const stageChip = (stage?: string | null) => STAGE_CHIP[stage ?? ""] ?? "chip-muted";
export const stageLabel = (stage?: string | null) => STAGE_LABELS[stage ?? ""] ?? stage ?? "—";

/** Fit-score badges: emerald / gold / bronze by strength. */
export const FIT_CHIP: Record<string, string> = {
  "Strong Fit": "chip-emerald",
  "Good Fit": "chip-gold",
  "Possible Fit": "chip-bronze",
  "Fair Fit": "chip-bronze",
  "Not Recommended": "chip-muted",
};

export const fitChip = (label?: string | null) => {
  if (!label) return "chip-muted";
  return FIT_CHIP[label] ?? "chip-muted";
};

/** Fit score fallback when only a number is available. */
export const fitChipByScore = (score?: number | null) => {
  if (score == null) return "chip-muted";
  if (score >= 80) return "chip-emerald";
  if (score >= 60) return "chip-gold";
  if (score >= 40) return "chip-bronze";
  return "chip-muted";
};

/** Plan-tier badges (billing): sapphire / gold / amethyst. */
export const TIER_CHIP: Record<string, string> = {
  individual: "chip-sapphire",
  team: "chip-gold",
  agency: "chip-amethyst",
};

export const tierChip = (tier?: string | null) => TIER_CHIP[(tier ?? "").toLowerCase()] ?? "chip-muted";

/** Task status / priority chips reuse the same jewel language. */
export const TASK_STATUS_CHIP: Record<string, string> = {
  todo: "chip-bronze",
  in_progress: "chip-sapphire",
  done: "chip-emerald",
  blocked: "chip-garnet",
};

export const TASK_PRIORITY_CHIP: Record<string, string> = {
  low: "chip-bronze",
  medium: "chip-sapphire",
  high: "chip-gold",
  urgent: "chip-ruby",
};
