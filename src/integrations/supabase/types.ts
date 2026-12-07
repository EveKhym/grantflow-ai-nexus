export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      briefing_deliveries: {
        Row: {
          attempts: number
          briefing_date: string
          claimed_at: string | null
          company_ids: string[]
          deliver_at: string
          id: string
          last_error: string | null
          next_attempt_at: string | null
          prepared_at: string
          provider_message_id: string | null
          sent_at: string | null
          status: string
          timezone: string
          user_id: string
        }
        Insert: {
          attempts?: number
          briefing_date: string
          claimed_at?: string | null
          company_ids?: string[]
          deliver_at: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string | null
          prepared_at?: string
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string
          timezone: string
          user_id: string
        }
        Update: {
          attempts?: number
          briefing_date?: string
          claimed_at?: string | null
          company_ids?: string[]
          deliver_at?: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string | null
          prepared_at?: string
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string
          timezone?: string
          user_id?: string
        }
        Relationships: []
      }
      daily_briefings: {
        Row: { briefing_date: string; company_id: string; content: Json; created_at: string }
        Insert: { briefing_date: string; company_id: string; content: Json; created_at?: string }
        Update: { briefing_date?: string; company_id?: string; content?: Json; created_at?: string }
        Relationships: []
      }
      job_runs: {
        Row: { error: string | null; finished_at: string | null; id: string; job: string; started_at: string; stats: Json; status: string }
        Insert: { error?: string | null; finished_at?: string | null; id?: string; job: string; started_at?: string; stats?: Json; status?: string }
        Update: { error?: string | null; finished_at?: string | null; id?: string; job?: string; started_at?: string; stats?: Json; status?: string }
        Relationships: []
      }
      profile_matches: {
        Row: {
          actions: Json; ai_adjust: number | null; ai_review: Json | null; ai_reviewed_at: string | null; company_id: string; eligibility: string | null; first_matched_at: string
          is_current: boolean; last_matched_at: string; opportunity_id: string; reasons: Json; score: number; status: string; tier: string
        }
        Insert: {
          actions?: Json; ai_adjust?: number | null; ai_review?: Json | null; ai_reviewed_at?: string | null; company_id: string; eligibility?: string | null; first_matched_at?: string
          is_current?: boolean; last_matched_at?: string; opportunity_id: string; reasons?: Json; score: number; status?: string; tier: string
        }
        Update: {
          actions?: Json; ai_adjust?: number | null; ai_review?: Json | null; ai_reviewed_at?: string | null; company_id?: string; eligibility?: string | null; first_matched_at?: string
          is_current?: boolean; last_matched_at?: string; opportunity_id?: string; reasons?: Json; score?: number; status?: string; tier?: string
        }
        Relationships: []
      }
      ai_usage_events: {
        Row: { company_id: string | null; created_at: string; feature: string; id: string; units: number; user_id: string | null }
        Insert: { company_id?: string | null; created_at?: string; feature: string; id?: string; units?: number; user_id?: string | null }
        Update: { company_id?: string | null; created_at?: string; feature?: string; id?: string; units?: number; user_id?: string | null }
        Relationships: []
      }
      applicant_profiles: {
        Row: {
          applicant_types: string[]
          award_max: number | null
          award_min: number | null
          capabilities: string[]
          certifications: string[]
          cities_served: string[]
          company_id: string
          counties_served: string[]
          employee_band: string | null
          field_provenance: Json
          focus_areas: string[]
          hq_city: string | null
          hq_county_fips: string | null
          hq_state: string | null
          hq_zip: string | null
          interests: string[]
          naics_codes: string[]
          needs_confirmation: string[]
          ownership: string[]
          planned_services: string | null
          populations_served: string[]
          psc_codes: string[]
          registrations: Json
          revenue_band: string | null
          services_summary: string | null
          states_served: string[]
          updated_at: string
          updated_by: string | null
          year_established: number | null
        }
        Insert: {
          applicant_types?: string[]
          award_max?: number | null
          award_min?: number | null
          capabilities?: string[]
          certifications?: string[]
          cities_served?: string[]
          company_id: string
          counties_served?: string[]
          employee_band?: string | null
          field_provenance?: Json
          focus_areas?: string[]
          hq_city?: string | null
          hq_county_fips?: string | null
          hq_state?: string | null
          hq_zip?: string | null
          interests?: string[]
          naics_codes?: string[]
          needs_confirmation?: string[]
          ownership?: string[]
          planned_services?: string | null
          populations_served?: string[]
          psc_codes?: string[]
          registrations?: Json
          revenue_band?: string | null
          services_summary?: string | null
          states_served?: string[]
          updated_at?: string
          updated_by?: string | null
          year_established?: number | null
        }
        Update: {
          applicant_types?: string[]
          award_max?: number | null
          award_min?: number | null
          capabilities?: string[]
          certifications?: string[]
          cities_served?: string[]
          company_id?: string
          counties_served?: string[]
          employee_band?: string | null
          field_provenance?: Json
          focus_areas?: string[]
          hq_city?: string | null
          hq_county_fips?: string | null
          hq_state?: string | null
          hq_zip?: string | null
          interests?: string[]
          naics_codes?: string[]
          needs_confirmation?: string[]
          ownership?: string[]
          planned_services?: string | null
          populations_served?: string[]
          psc_codes?: string[]
          registrations?: Json
          revenue_band?: string | null
          services_summary?: string | null
          states_served?: string[]
          updated_at?: string
          updated_by?: string | null
          year_established?: number | null
        }
        Relationships: []
      }
      ref_naics: {
        Row: { code: string; level: number; title: string }
        Insert: { code: string; level: number; title: string }
        Update: { code?: string; level?: number; title?: string }
        Relationships: []
      }
      ref_psc: {
        Row: { code: string; obsolete: boolean; title: string }
        Insert: { code: string; obsolete?: boolean; title: string }
        Update: { code?: string; obsolete?: boolean; title?: string }
        Relationships: []
      }
      registration_catalog: {
        Row: { applies_to: string; cost: string; issuer: string; key: string; name: string; notes: string | null; official_url: string; renewal: string | null; typical_time: string }
        Insert: { applies_to: string; cost: string; issuer: string; key: string; name: string; notes?: string | null; official_url: string; renewal?: string | null; typical_time: string }
        Update: { applies_to?: string; cost?: string; issuer?: string; key?: string; name?: string; notes?: string | null; official_url?: string; renewal?: string | null; typical_time?: string }
        Relationships: []
      }
      activity_log: {
        Row: {
          action: string
          actor_id: string | null
          company_id: string
          created_at: string
          entity_id: string | null
          entity_type: string | null
          id: string
          metadata: Json | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          company_id: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          metadata?: Json | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          company_id?: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          metadata?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_log_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          address: string | null
          auto_import_enabled: boolean
          auto_import_min_score: number
          contact_email: string | null
          created_at: string
          ein: string | null
          entity_type: Database["public"]["Enums"]["entity_type"]
          focus_categories: string[] | null
          founder_name: string | null
          funding_needs: string | null
          id: string
          mission: string | null
          name: string
          niche: string | null
          owner_id: string
          phone: string | null
          profile_data: NonNullable<Json>
          programs: string | null
          target_population: string | null
          updated_at: string
          profile_kind: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          auto_import_enabled?: boolean
          auto_import_min_score?: number
          contact_email?: string | null
          created_at?: string
          ein?: string | null
          entity_type?: Database["public"]["Enums"]["entity_type"]
          focus_categories?: string[] | null
          founder_name?: string | null
          funding_needs?: string | null
          id?: string
          mission?: string | null
          name: string
          niche?: string | null
          owner_id: string
          phone?: string | null
          profile_data?: NonNullable<Json>
          programs?: string | null
          target_population?: string | null
          updated_at?: string
          profile_kind?: string
          website?: string | null
        }
        Update: {
          address?: string | null
          auto_import_enabled?: boolean
          auto_import_min_score?: number
          contact_email?: string | null
          created_at?: string
          ein?: string | null
          entity_type?: Database["public"]["Enums"]["entity_type"]
          focus_categories?: string[] | null
          founder_name?: string | null
          funding_needs?: string | null
          id?: string
          mission?: string | null
          name?: string
          niche?: string | null
          owner_id?: string
          phone?: string | null
          profile_data?: NonNullable<Json>
          programs?: string | null
          target_population?: string | null
          updated_at?: string
          profile_kind?: string
          website?: string | null
        }
        Relationships: []
      }
      company_members: {
        Row: {
          company_id: string
          created_at: string
          id: string
          invited_email: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          invited_email?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          invited_email?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_members_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          access_level: Database["public"]["Enums"]["doc_access"]
          category: Database["public"]["Enums"]["doc_category"]
          company_id: string
          created_at: string
          file_name: string
          file_size: number | null
          id: string
          is_locked: boolean
          mime_type: string | null
          notes: string | null
          storage_path: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          access_level?: Database["public"]["Enums"]["doc_access"]
          category?: Database["public"]["Enums"]["doc_category"]
          company_id: string
          created_at?: string
          file_name: string
          file_size?: number | null
          id?: string
          is_locked?: boolean
          mime_type?: string | null
          notes?: string | null
          storage_path: string
          uploaded_by: string
        }
        Update: {
          access_level?: Database["public"]["Enums"]["doc_access"]
          category?: Database["public"]["Enums"]["doc_category"]
          company_id?: string
          created_at?: string
          file_name?: string
          file_size?: number | null
          id?: string
          is_locked?: boolean
          mime_type?: string | null
          notes?: string | null
          storage_path?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      grant_opportunities_raw: {
        Row: {
          agency: string | null
          agency_code: string | null
          archive_date: string | null
          award_ceiling: number | null
          award_floor: number | null
          cfda_numbers: string[]
          close_date: string | null
          content_hash: string | null
          created_at: string
          description: string | null
          details_fetched_at: string | null
          eligibility_categories: string[]
          eligible_applicant_types: string[]
          extracted_at: string | null
          extracted_funder: string | null
          extraction_attempts: number
          extraction_error: string | null
          extraction_status: string
          fetched_at: string
          funding_categories: string[]
          id: string
          opp_status: string | null
          opportunity_id: string
          opportunity_number: string | null
          posted_date: string | null
          raw: NonNullable<Json>
          source: string
          source_url: string | null
          submitted_by_source: string | null
          summary: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          agency?: string | null
          agency_code?: string | null
          archive_date?: string | null
          award_ceiling?: number | null
          award_floor?: number | null
          cfda_numbers?: string[]
          close_date?: string | null
          content_hash?: string | null
          created_at?: string
          description?: string | null
          details_fetched_at?: string | null
          eligibility_categories?: string[]
          eligible_applicant_types?: string[]
          extracted_at?: string | null
          extracted_funder?: string | null
          extraction_attempts?: number
          extraction_error?: string | null
          extraction_status?: string
          fetched_at?: string
          funding_categories?: string[]
          id?: string
          opp_status?: string | null
          opportunity_id: string
          opportunity_number?: string | null
          posted_date?: string | null
          raw?: NonNullable<Json>
          source?: string
          source_url?: string | null
          submitted_by_source?: string | null
          summary?: string | null
          title: string
        }
        Update: {
          agency?: string | null
          agency_code?: string | null
          archive_date?: string | null
          award_ceiling?: number | null
          award_floor?: number | null
          cfda_numbers?: string[]
          close_date?: string | null
          content_hash?: string | null
          created_at?: string
          description?: string | null
          details_fetched_at?: string | null
          eligibility_categories?: string[]
          eligible_applicant_types?: string[]
          extracted_at?: string | null
          extracted_funder?: string | null
          extraction_attempts?: number
          extraction_error?: string | null
          extraction_status?: string
          fetched_at?: string
          funding_categories?: string[]
          id?: string
          opp_status?: string | null
          opportunity_id?: string
          opportunity_number?: string | null
          posted_date?: string | null
          raw?: NonNullable<Json>
          source?: string
          source_url?: string | null
          submitted_by_source?: string | null
          summary?: string | null
          title?: string
        }
        Relationships: []
      }
      grants: {
        Row: {
          application_kind: string
          approval: Json | null
          approved_at: string | null
          approved_by: string | null
          budget: Json
          opportunity_id: string | null
          prepared_at: string | null
          questions: Json
          private_opportunity_id: string | null
          requirements: Json
          submission_plan: Json
          amount: number | null
          application_url: string | null
          assigned_to: string | null
          award_amount: number | null
          company_id: string
          created_at: string
          created_by: string
          deadline: string | null
          decision_notes: string | null
          description: string | null
          draft_content: Json | null
          eligibility: string | null
          fit_explanation: string | null
          fit_label: string | null
          fit_score: number | null
          focus_area: string | null
          follow_up_date: string | null
          funder: string | null
          id: string
          name: string
          notes: string | null
          required_documents: string[] | null
          source: string | null
          source_opportunity_id: string | null
          stage: Database["public"]["Enums"]["grant_stage"]
          submission_date: string | null
          submitted_at: string | null
          submitted_by: string | null
          tags: string[] | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          application_kind?: string
          approval?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          budget?: Json
          opportunity_id?: string | null
          prepared_at?: string | null
          questions?: Json
          private_opportunity_id?: string | null
          requirements?: Json
          submission_plan?: Json
          amount?: number | null
          application_url?: string | null
          assigned_to?: string | null
          award_amount?: number | null
          company_id: string
          created_at?: string
          created_by: string
          deadline?: string | null
          decision_notes?: string | null
          description?: string | null
          draft_content?: Json | null
          eligibility?: string | null
          fit_explanation?: string | null
          fit_label?: string | null
          fit_score?: number | null
          focus_area?: string | null
          follow_up_date?: string | null
          funder?: string | null
          id?: string
          name: string
          notes?: string | null
          required_documents?: string[] | null
          source?: string | null
          source_opportunity_id?: string | null
          stage?: Database["public"]["Enums"]["grant_stage"]
          submission_date?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          tags?: string[] | null
          updated_at?: string
        }
        Update: {
          application_kind?: string
          approval?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          budget?: Json
          opportunity_id?: string | null
          prepared_at?: string | null
          questions?: Json
          private_opportunity_id?: string | null
          requirements?: Json
          submission_plan?: Json
          amount?: number | null
          application_url?: string | null
          assigned_to?: string | null
          award_amount?: number | null
          company_id?: string
          created_at?: string
          created_by?: string
          deadline?: string | null
          decision_notes?: string | null
          description?: string | null
          draft_content?: Json | null
          eligibility?: string | null
          fit_explanation?: string | null
          fit_label?: string | null
          fit_score?: number | null
          focus_area?: string | null
          follow_up_date?: string | null
          funder?: string | null
          id?: string
          name?: string
          notes?: string | null
          required_documents?: string[] | null
          source?: string | null
          source_opportunity_id?: string | null
          stage?: Database["public"]["Enums"]["grant_stage"]
          submission_date?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          tags?: string[] | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "grants_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      private_opportunities: {
        Row: { amount_max: number | null; amount_min: number | null; applicant_types: string[]; application_fee: number | null; application_fee_notes: string | null; application_instructions: string | null; application_url: string | null; archived: boolean; catalog_opportunity_id: string | null; category: string; close_date: string | null; close_time: string | null; close_timezone: string | null; company_id: string; created_at: string; created_by: string | null; dedupe_key: string | null; eligibility_text: string | null; evidence: Json; extraction: Json; field_notes: Json; geo_cities: string[]; geo_county_fips: string[]; geo_scope: string; geo_states: string[]; id: string; inbound_message_id: string | null; is_rolling: boolean; link_checked_at: string | null; link_status: string; matching_details: string | null; matching_required: boolean | null; membership_details: string | null; membership_required: boolean | null; naics_codes: string[]; official_source_url: string | null; opportunity_kind: string | null; opportunity_number: string | null; origin: string; origin_document_id: string | null; origin_url: string | null; ownership_requirements: string[]; provider_name: string | null; provider_type: string; questions_due_date: string | null; registrations_required: string[]; required_documents: string[]; requirements: Json; set_asides: string[]; solicitation_type: string | null; source_text: string | null; submission_email: string | null; submission_method: string | null; summary: string | null; title: string; updated_at: string }
        Insert: { amount_max?: number | null; amount_min?: number | null; applicant_types?: string[]; application_fee?: number | null; application_fee_notes?: string | null; application_instructions?: string | null; application_url?: string | null; archived?: boolean; catalog_opportunity_id?: string | null; category?: string; close_date?: string | null; close_time?: string | null; close_timezone?: string | null; company_id: string; created_at?: string; created_by?: string | null; dedupe_key?: string | null; eligibility_text?: string | null; evidence?: Json; extraction?: Json; field_notes?: Json; geo_cities?: string[]; geo_county_fips?: string[]; geo_scope?: string; geo_states?: string[]; id?: string; inbound_message_id?: string | null; is_rolling?: boolean; link_checked_at?: string | null; link_status?: string; matching_details?: string | null; matching_required?: boolean | null; membership_details?: string | null; membership_required?: boolean | null; naics_codes?: string[]; official_source_url?: string | null; opportunity_number?: string | null; origin: string; origin_document_id?: string | null; origin_url?: string | null; ownership_requirements?: string[]; provider_name?: string | null; provider_type?: string; questions_due_date?: string | null; registrations_required?: string[]; required_documents?: string[]; requirements?: Json; set_asides?: string[]; solicitation_type?: string | null; source_text?: string | null; submission_email?: string | null; submission_method?: string | null; summary?: string | null; title: string; updated_at?: string }
        Update: { amount_max?: number | null; amount_min?: number | null; applicant_types?: string[]; application_fee?: number | null; application_fee_notes?: string | null; application_instructions?: string | null; application_url?: string | null; archived?: boolean; catalog_opportunity_id?: string | null; category?: string; close_date?: string | null; close_time?: string | null; close_timezone?: string | null; company_id?: string; created_at?: string; created_by?: string | null; dedupe_key?: string | null; eligibility_text?: string | null; evidence?: Json; extraction?: Json; field_notes?: Json; geo_cities?: string[]; geo_county_fips?: string[]; geo_scope?: string; geo_states?: string[]; id?: string; inbound_message_id?: string | null; is_rolling?: boolean; link_checked_at?: string | null; link_status?: string; matching_details?: string | null; matching_required?: boolean | null; membership_details?: string | null; membership_required?: boolean | null; naics_codes?: string[]; official_source_url?: string | null; opportunity_number?: string | null; origin?: string; origin_document_id?: string | null; origin_url?: string | null; ownership_requirements?: string[]; provider_name?: string | null; provider_type?: string; questions_due_date?: string | null; registrations_required?: string[]; required_documents?: string[]; requirements?: Json; set_asides?: string[]; solicitation_type?: string | null; source_text?: string | null; submission_email?: string | null; submission_method?: string | null; summary?: string | null; title?: string; updated_at?: string }
        Relationships: []
      }
      intake_addresses: {
        Row: { allowed_senders: string[]; company_id: string; created_at: string; created_by: string | null; enabled: boolean; token: string; updated_at: string }
        Insert: { allowed_senders?: string[]; company_id: string; created_at?: string; created_by?: string | null; enabled?: boolean; token: string; updated_at?: string }
        Update: { allowed_senders?: string[]; company_id?: string; created_at?: string; created_by?: string | null; enabled?: boolean; token?: string; updated_at?: string }
        Relationships: []
      }
      inbound_messages: {
        Row: { attachments: Json; classification: Json; company_id: string | null; created_at: string; from_address: string | null; id: string; private_opportunity_id: string | null; provider: string; provider_message_id: string; received_at: string; status: string; status_detail: string | null; subject: string | null }
        Insert: { attachments?: Json; classification?: Json; company_id?: string | null; created_at?: string; from_address?: string | null; id?: string; private_opportunity_id?: string | null; provider?: string; provider_message_id: string; received_at?: string; status?: string; status_detail?: string | null; subject?: string | null }
        Update: { attachments?: Json; classification?: Json; company_id?: string | null; created_at?: string; from_address?: string | null; id?: string; private_opportunity_id?: string | null; provider?: string; provider_message_id?: string; received_at?: string; status?: string; status_detail?: string | null; subject?: string | null }
        Relationships: []
      }
      source_outreach: {
        Row: { approved_at: string | null; approved_by: string | null; body: string; created_at: string; created_by: string | null; id: string; recipient_hint: string | null; request_kind: string; sent_at: string | null; source_id: string; status: string; status_note: string | null; subject: string; updated_at: string }
        Insert: { approved_at?: string | null; approved_by?: string | null; body: string; created_at?: string; created_by?: string | null; id?: string; recipient_hint?: string | null; request_kind: string; sent_at?: string | null; source_id: string; status?: string; status_note?: string | null; subject: string; updated_at?: string }
        Update: { approved_at?: string | null; approved_by?: string | null; body?: string; created_at?: string; created_by?: string | null; id?: string; recipient_hint?: string | null; request_kind?: string; sent_at?: string | null; source_id?: string; status?: string; status_note?: string | null; subject?: string; updated_at?: string }
        Relationships: []
      }
      billing_audit_log: {
        Row: { action: string; actor: string; at: string; detail: Json; id: number; user_id: string | null }
        Insert: { action: string; actor: string; at?: string; detail?: Json; id?: number; user_id?: string | null }
        Update: { action?: string; actor?: string; at?: string; detail?: Json; id?: number; user_id?: string | null }
        Relationships: []
      }
      billing_customers: {
        Row: { created_at: string; livemode: boolean; stripe_customer_id: string; user_id: string }
        Insert: { created_at?: string; livemode?: boolean; stripe_customer_id: string; user_id: string }
        Update: { created_at?: string; livemode?: boolean; stripe_customer_id?: string; user_id?: string }
        Relationships: []
      }
      billing_subscriptions: {
        Row: { billing_interval: string | null; cancel_at_period_end: boolean; current_period_end: string | null; last_event_at: string; livemode: boolean; plan_tier: string; price_id: string | null; stripe_customer_id: string; stripe_status: string; stripe_subscription_id: string; updated_at: string; user_id: string }
        Insert: { billing_interval?: string | null; cancel_at_period_end?: boolean; current_period_end?: string | null; last_event_at: string; livemode?: boolean; plan_tier: string; price_id?: string | null; stripe_customer_id: string; stripe_status: string; stripe_subscription_id: string; updated_at?: string; user_id: string }
        Update: { billing_interval?: string | null; cancel_at_period_end?: boolean; current_period_end?: string | null; last_event_at?: string; livemode?: boolean; plan_tier?: string; price_id?: string | null; stripe_customer_id?: string; stripe_status?: string; stripe_subscription_id?: string; updated_at?: string; user_id?: string }
        Relationships: []
      }
      entitlement_grants: {
        Row: { expires_at: string | null; granted_at: string; granted_by: string; plan_tier: string; reason: string; user_id: string }
        Insert: { expires_at?: string | null; granted_at?: string; granted_by: string; plan_tier: string; reason: string; user_id: string }
        Update: { expires_at?: string | null; granted_at?: string; granted_by?: string; plan_tier?: string; reason?: string; user_id?: string }
        Relationships: []
      }
      plan_limits: {
        Row: { ai_units_per_org_daily: number | null; max_members_per_org: number | null; max_organizations: number | null; plan_tier: string; storage_mb_per_org: number | null; updated_at: string; updated_by: string | null }
        Insert: { ai_units_per_org_daily?: number | null; max_members_per_org?: number | null; max_organizations?: number | null; plan_tier: string; storage_mb_per_org?: number | null; updated_at?: string; updated_by?: string | null }
        Update: { ai_units_per_org_daily?: number | null; max_members_per_org?: number | null; max_organizations?: number | null; plan_tier?: string; storage_mb_per_org?: number | null; updated_at?: string; updated_by?: string | null }
        Relationships: []
      }
      billing_events: {
        Row: {
          email: string | null
          event_type: string | null
          id: string
          idempotency_key: string
          plan_tier: string | null
          provider: string
          received_at: string
          result: string | null
          subscription_status: string | null
        }
        Insert: {
          email?: string | null
          event_type?: string | null
          id?: string
          idempotency_key: string
          plan_tier?: string | null
          provider: string
          received_at?: string
          result?: string | null
          subscription_status?: string | null
        }
        Update: {
          email?: string | null
          event_type?: string | null
          id?: string
          idempotency_key?: string
          plan_tier?: string | null
          provider?: string
          received_at?: string
          result?: string | null
          subscription_status?: string | null
        }
        Relationships: []
      }
      notification_log: {
        Row: {
          channel: string
          company_id: string | null
          days_out: number
          entity_id: string
          entity_type: string
          error: string | null
          id: string
          recipient_email: string
          sent_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          channel?: string
          company_id?: string | null
          days_out: number
          entity_id: string
          entity_type: string
          error?: string | null
          id?: string
          recipient_email: string
          sent_at?: string
          status?: string
        }
        Update: {
          channel?: string
          company_id?: string | null
          days_out?: number
          entity_id?: string
          entity_type?: string
          error?: string | null
          id?: string
          recipient_email?: string
          sent_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_log_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunity_matches: {
        Row: {
          company_id: string
          created_at: string
          fit_label: string | null
          fit_score: number | null
          grant_id: string | null
          id: string
          match_reason: string | null
          opportunity_row_id: string
          promoted: boolean
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          fit_label?: string | null
          fit_score?: number | null
          grant_id?: string | null
          id?: string
          match_reason?: string | null
          opportunity_row_id: string
          promoted?: boolean
        }
        Update: {
          company_id?: string
          created_at?: string
          fit_label?: string | null
          fit_score?: number | null
          grant_id?: string | null
          id?: string
          match_reason?: string | null
          opportunity_row_id?: string
          promoted?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_matches_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_matches_grant_id_fkey"
            columns: ["grant_id"]
            isOneToOne: false
            referencedRelation: "grants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_matches_opportunity_row_id_fkey"
            columns: ["opportunity_row_id"]
            isOneToOne: false
            referencedRelation: "grant_opportunities_raw"
            referencedColumns: ["id"]
          },
        ]
      }
      pending_subscriptions: {
        Row: {
          created_at: string
          email: string
          plan_tier: string
          subscription_status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          plan_tier?: string
          subscription_status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          plan_tier?: string
          subscription_status?: string
          updated_at?: string
        }
        Relationships: []
      }
      platform_admins: {
        Row: {
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          briefing_email: boolean
          briefing_local_time: string
          briefing_timezone: string
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          plan_tier: string
          subscription_status: string
          subscription_updated_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          briefing_email?: boolean
          briefing_local_time?: string
          briefing_timezone?: string
          created_at?: string
          display_name?: string | null
          email?: string | null
          id: string
          plan_tier?: string
          subscription_status?: string
          subscription_updated_at?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          briefing_email?: boolean
          briefing_local_time?: string
          briefing_timezone?: string
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          plan_tier?: string
          subscription_status?: string
          subscription_updated_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      sync_jobs: {
        Row: {
          items_synced: number
          job_name: string
          last_error: string | null
          last_run_at: string | null
          last_success_at: string | null
          lease_until: string | null
          paused_reason: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          items_synced?: number
          job_name: string
          last_error?: string | null
          last_run_at?: string | null
          last_success_at?: string | null
          lease_until?: string | null
          paused_reason?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          items_synced?: number
          job_name?: string
          last_error?: string | null
          last_run_at?: string | null
          last_success_at?: string | null
          lease_until?: string | null
          paused_reason?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          assigned_to: string | null
          company_id: string
          created_at: string
          created_by: string
          description: string | null
          due_date: string | null
          grant_id: string | null
          id: string
          priority: Database["public"]["Enums"]["task_priority"]
          status: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          company_id: string
          created_at?: string
          created_by: string
          description?: string | null
          due_date?: string | null
          grant_id?: string | null
          id?: string
          priority?: Database["public"]["Enums"]["task_priority"]
          status?: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          company_id?: string
          created_at?: string
          created_by?: string
          description?: string | null
          due_date?: string | null
          grant_id?: string | null
          id?: string
          priority?: Database["public"]["Enums"]["task_priority"]
          status?: Database["public"]["Enums"]["task_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_grant_id_fkey"
            columns: ["grant_id"]
            isOneToOne: false
            referencedRelation: "grants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      assess_eligibility: { Args: { _company_id: string; _opportunity_id: string }; Returns: Json }
      claim_ai_budget: {
        Args: { _company_daily_limit?: number; _company_id: string; _feature: string; _global_daily_limit?: number; _units?: number; _user_id: string }
        Returns: boolean
      }
      add_company_member: {
        Args: {
          _company_id: string
          _email: string
          _role: Database["public"]["Enums"]["app_role"]
        }
        Returns: string
      }
      apply_billing_event: {
        Args: {
          _email: string
          _event_type: string
          _idempotency_key: string
          _plan_tier: string
          _provider: string
          _status: string
        }
        Returns: string
      }
      company_directory: {
        Args: { _company_id: string }
        Returns: {
          display_name: string | null
          email: string | null
          joined_at: string
          member_id: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }[]
      }
      get_funding_opportunity: { Args: { _id: string }; Returns: Json }
      claim_briefing_deliveries: { Args: { _limit?: number }; Returns: Json }
      finish_briefing_delivery: { Args: { _id: string; _status: string; _error?: string; _provider_id?: string }; Returns: undefined }
      job_health: { Args: never; Returns: Json }
      matches_for_ai_review: { Args: { _max_companies?: number; _per_company?: number }; Returns: Json }
      record_ai_review: { Args: { _company_id: string; _opportunity_id: string; _review: Json }; Returns: undefined }
      match_opportunities: { Args: { _company_id: string; _kinds?: string[]; _limit?: number }; Returns: Json }
      my_briefing_schedule: { Args: never; Returns: Json }
      my_billing: { Args: never; Returns: Json }
      coverage_report: { Args: never; Returns: Json }
      set_source_enabled: { Args: { _slug: string; _enabled: boolean }; Returns: Json }
      grant_entitlement: { Args: { _email: string; _plan_tier: string; _reason: string; _expires_at?: string | null }; Returns: string }
      revoke_entitlement: { Args: { _user_id: string }; Returns: undefined }
      admin_entitlements: {
        Args: never
        Returns: { user_id: string; email: string | null; plan_tier: string; reason: string; expires_at: string | null; granted_at: string }[]
      }
      stripe_link_customer: { Args: { _user_id: string; _customer_id: string; _livemode: boolean }; Returns: undefined }
      stripe_log_event: { Args: { _event_id: string; _event_type: string; _customer_id: string; _detail: Json }; Returns: string }
      stripe_apply_subscription: {
        Args: {
          _event_id: string; _event_type: string; _event_created: string; _customer_id: string; _subscription_id: string
          _stripe_status: string; _plan_tier: string; _interval: string; _price_id: string | null; _current_period_end: string | null
          _cancel_at_period_end: boolean; _livemode: boolean; _user_hint: string | null
        }
        Returns: string
      }
      my_access: {
        Args: never
        Returns: {
          active: boolean
          is_platform_admin: boolean
          plan_tier: string
          subscription_status: string
          via: string | null
        }[]
      }
      recommend_classification_codes: { Args: { _description: string; _limit?: number }; Returns: Json }
      refresh_my_matches: { Args: { _company_id: string }; Returns: Json }
      resolve_zip: { Args: { _zip: string }; Returns: Json }
      search_funding_opportunities: {
        Args: {
          _amount_min?: number
          _applicant_types?: string[]
          _categories?: string[]
          _city?: string
          _county_fips?: string
          _deadline_before?: string
          _include_national?: boolean
          _industries?: string[]
          _kinds?: string[]
          _limit?: number
          _naics?: string
          _offset?: number
          _provider_types?: string[]
          _q?: string
          _sort?: string
          _source_categories?: string[]
          _states?: string[]
          _statuses?: string[]
        }
        Returns: Json
      }
      submit_opportunity_lead: {
        Args: { _notes?: string; _title?: string; _url: string }
        Returns: string
      }
      submit_opportunity_report: {
        Args: { _details?: string; _opportunity_id: string; _reason: string }
        Returns: string
      }
      assess_private_opportunity: { Args: { _id: string }; Returns: Json }
      set_intake_address: { Args: { _company_id: string; _enabled?: boolean; _allowed_senders?: string[] }; Returns: Database["public"]["Tables"]["intake_addresses"]["Row"] }
      prepare_application: { Args: { _grant_id: string }; Returns: Database["public"]["Tables"]["grants"]["Row"] }
      approve_application: { Args: { _grant_id: string; _acknowledged?: string[] }; Returns: Database["public"]["Tables"]["grants"]["Row"] }
      revoke_application_approval: { Args: { _grant_id: string }; Returns: undefined }
      draft_source_outreach: { Args: { _slug: string; _kind?: string }; Returns: Database["public"]["Tables"]["source_outreach"]["Row"] }
      set_source_outreach_status: { Args: { _id: string; _status: string; _note?: string }; Returns: Database["public"]["Tables"]["source_outreach"]["Row"] }
      source_registry: { Args: never; Returns: Json }
      verify_cron_secret: { Args: { _secret: string }; Returns: boolean }
    }
    Enums: {
      app_role:
        | "owner"
        | "admin"
        | "grant_manager"
        | "grant_writer"
        | "reviewer"
        | "viewer"
      doc_access:
        | "owner_only"
        | "admin_only"
        | "grant_writer"
        | "team_view"
        | "no_access"
      doc_category:
        | "grant_proposal"
        | "ein"
        | "business_license"
        | "501c3"
        | "financial_statement"
        | "budget"
        | "program_description"
        | "founder_bio"
        | "impact_report"
        | "insurance"
        | "certification"
        | "contract"
        | "other"
      entity_type:
        | "for_profit"
        | "nonprofit"
        | "foundation"
        | "llc"
        | "corporation"
        | "other"
      grant_stage:
        | "new"
        | "reviewing"
        | "preparing_documents"
        | "drafting_application"
        | "ready_for_review"
        | "submitted"
        | "follow_up_needed"
        | "approved"
        | "rejected"
        | "archived"
      task_priority: "low" | "medium" | "high" | "urgent"
      task_status: "todo" | "in_progress" | "done" | "blocked"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: [
        "owner",
        "admin",
        "grant_manager",
        "grant_writer",
        "reviewer",
        "viewer",
      ],
      doc_access: [
        "owner_only",
        "admin_only",
        "grant_writer",
        "team_view",
        "no_access",
      ],
      doc_category: [
        "grant_proposal",
        "ein",
        "business_license",
        "501c3",
        "financial_statement",
        "budget",
        "program_description",
        "founder_bio",
        "impact_report",
        "insurance",
        "certification",
        "contract",
        "other",
      ],
      entity_type: [
        "for_profit",
        "nonprofit",
        "foundation",
        "llc",
        "corporation",
        "other",
      ],
      grant_stage: [
        "new",
        "reviewing",
        "preparing_documents",
        "drafting_application",
        "ready_for_review",
        "submitted",
        "follow_up_needed",
        "approved",
        "rejected",
        "archived",
      ],
      task_priority: ["low", "medium", "high", "urgent"],
      task_status: ["todo", "in_progress", "done", "blocked"],
    },
  },
} as const
