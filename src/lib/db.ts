/** Convenience row/enum types derived from the generated Supabase schema. */
import type { Database, Tables } from "@/integrations/supabase/types";

type Enums = Database["public"]["Enums"];
export type AppRole = Enums["app_role"];
export type EntityType = Enums["entity_type"];
export type DocCategory = Enums["doc_category"];
export type DocAccess = Enums["doc_access"];
export type GrantStage = Enums["grant_stage"];
export type TaskPriority = Enums["task_priority"];
export type TaskStatus = Enums["task_status"];

export type CompanyRow = Tables<"companies">;
export type GrantRow = Tables<"grants">;
export type TaskRow = Tables<"tasks">;

/** Grant joined with its company's name (select "*, companies(name)"). */
export type GrantWithCompany = GrantRow & { companies: { name: string } | null };
/** Task joined with company and grant names. */
export type TaskWithRefs = TaskRow & { companies: { name: string } | null; grants: { name: string } | null };
