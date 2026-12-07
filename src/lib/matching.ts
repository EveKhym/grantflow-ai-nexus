// Recommendations (Phase 7, §9.5): tiers, labels and the daily briefing shape. Scores and tiers are computed in the
// database (compute_matches); this file only presents them.
export type Tier = "high_priority" | "good_possibility" | "long_shot" | "not_eligible" | "go" | "prepare" | "partner" | "subcontract" | "no_go";
export type MatchStatus = "new" | "seen" | "saved" | "dismissed";
export type MatchAction = { label: string; detail?: string; url?: string | null };

export type BriefingItem = {
  opportunity_id: string; title: string; provider_name: string | null; opportunity_kind: "grant" | "contract";
  close_date: string | null; tier: Tier; score: number; eligibility: string | null;
};
export type Briefing = {
  date: string;
  counts: Partial<Record<Tier, number>> | null;
  new: BriefingItem[];
  ready_to_apply: BriefingItem[];
  closing_soon: BriefingItem[];
  registration_gaps: { label: string; url: string | null; matches: number }[];
  note: string;
};

export const TIER_META: Record<Tier, { label: string; chip: string; help: string; rank: number }> = {
  high_priority: { label: "High priority", rank: 0, chip: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30", help: "Strong fit and eligible as published." },
  go: { label: "Go", rank: 0, chip: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30", help: "Strong fit; you appear able to respond as the prime." },
  good_possibility: { label: "Good possibility", rank: 1, chip: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30", help: "Relevant; check the requirements." },
  prepare: { label: "Prepare", rank: 1, chip: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30", help: "Relevant, but a registration is needed before you can respond." },
  partner: { label: "Partner", rank: 2, chip: "bg-violet-500/10 text-violet-700 dark:text-violet-400 border-violet-500/30", help: "Partial fit; consider teaming with another firm." },
  subcontract: { label: "Subcontract", rank: 2, chip: "bg-violet-500/10 text-violet-700 dark:text-violet-400 border-violet-500/30", help: "Set aside for a certification you don't hold; you may join a certified prime." },
  long_shot: { label: "Long shot", rank: 3, chip: "bg-muted text-muted-foreground", help: "Weak fit; listed for completeness." },
  not_eligible: { label: "Not eligible", rank: 4, chip: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30", help: "A published requirement is not met." },
  no_go: { label: "No-go", rank: 4, chip: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30", help: "Not a realistic fit as published." },
};

export const isPursuable = (t: Tier) => TIER_META[t].rank < 4;

export type MatchRow = {
  opportunity_id: string; score: number; tier: Tier; eligibility: string | null; reasons: string[]; actions: MatchAction[];
  status: MatchStatus; first_matched_at: string; is_current: boolean;
  ai_adjust?: number | null; ai_review?: AiReview | null;
};
export type AiReview = { relevance: "strong" | "moderate" | "weak" | "unclear"; explanation: string; concerns: string[]; evidence: string[]; reviewed_at?: string };

/** Ranking key within a tier: the deterministic score plus the bounded AI nudge (-10..+10). Tiers never change. */
export const rankScore = (r: Pick<MatchRow, "score" | "ai_adjust">) => r.score + Math.max(-10, Math.min(10, r.ai_adjust ?? 0));

/** Order: best tier first (deterministic), then score with the AI nudge, then the earliest deadline. */
export function sortMatches<T extends Pick<MatchRow, "tier" | "score" | "ai_adjust">>(rows: T[], closeDate: (r: T) => string | null = () => null): T[] {
  return [...rows].sort((a, b) => TIER_META[a.tier].rank - TIER_META[b.tier].rank || rankScore(b) - rankScore(a)
    || (closeDate(a) ?? "9999").localeCompare(closeDate(b) ?? "9999"));
}

/** "New" means first recommended in the last 36 hours and not yet acted on. */
export const isNew = (r: Pick<MatchRow, "first_matched_at" | "status">, now = Date.now()) =>
  r.status === "new" && now - new Date(r.first_matched_at).getTime() < 36 * 3600 * 1000;
