/**
 * Generated from supabase/migrations. Do not edit by hand.
 *
 * Regenerate with:
 *   npm run db:types:local   (no Docker -- applies the migrations to PGlite)
 *   npm run db:types         (the canonical Supabase generator, once linked)
 *
 * Note on money: every `*_paise` column is a Postgres `bigint` and appears
 * here as `number`, because that is what PostgREST puts on the wire. It is
 * converted to the branded `Paise` type at the data-access boundary
 * (`lib/supabase/rows.ts`) and must never be used in arithmetic before then.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      absences: {
        Row: {
          id: string;
          household_id: string;
          member_id: string;
          start_date: string;
          end_date: string;
          note: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          household_id: string;
          member_id: string;
          start_date: string;
          end_date: string;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          household_id?: string;
          member_id?: string;
          start_date?: string;
          end_date?: string;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
      };
      audit_log: {
        Row: {
          id: number;
          household_id: string;
          actor_profile_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          before: Json | null;
          after: Json | null;
          source: Database["public"]["Enums"]["audit_source"];
          created_at: string;
        };
        Insert: {
          id?: number;
          household_id: string;
          actor_profile_id?: string | null;
          action: string;
          entity_type: string;
          entity_id?: string | null;
          before?: Json | null;
          after?: Json | null;
          source?: Database["public"]["Enums"]["audit_source"];
          created_at?: string;
        };
        Update: {
          id?: number;
          household_id?: string;
          actor_profile_id?: string | null;
          action?: string;
          entity_type?: string;
          entity_id?: string | null;
          before?: Json | null;
          after?: Json | null;
          source?: Database["public"]["Enums"]["audit_source"];
          created_at?: string;
        };
      };
      bill_shares: {
        Row: {
          id: string;
          bill_id: string;
          member_id: string;
          weight: number;
          amount_paise: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          bill_id: string;
          member_id: string;
          weight: number;
          amount_paise: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          bill_id?: string;
          member_id?: string;
          weight?: number;
          amount_paise?: number;
          created_at?: string;
        };
      };
      bills: {
        Row: {
          id: string;
          household_id: string;
          category: Database["public"]["Enums"]["bill_category"];
          label: string;
          period_start: string;
          period_end: string;
          total_paise: number;
          paid_by_member_id: string | null;
          split_rule: Database["public"]["Enums"]["split_rule"];
          status: Database["public"]["Enums"]["entry_status"];
          note: string | null;
          void_reason: string | null;
          created_by: string | null;
          created_at: string;
          raw_input: string | null;
        };
        Insert: {
          id?: string;
          household_id: string;
          category: Database["public"]["Enums"]["bill_category"];
          label: string;
          period_start: string;
          period_end: string;
          total_paise: number;
          paid_by_member_id?: string | null;
          split_rule: Database["public"]["Enums"]["split_rule"];
          status?: Database["public"]["Enums"]["entry_status"];
          note?: string | null;
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          raw_input?: string | null;
        };
        Update: {
          id?: string;
          household_id?: string;
          category?: Database["public"]["Enums"]["bill_category"];
          label?: string;
          period_start?: string;
          period_end?: string;
          total_paise?: number;
          paid_by_member_id?: string | null;
          split_rule?: Database["public"]["Enums"]["split_rule"];
          status?: Database["public"]["Enums"]["entry_status"];
          note?: string | null;
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          raw_input?: string | null;
        };
      };
      households: {
        Row: {
          id: string;
          name: string;
          timezone: string;
          currency: string;
          invite_code: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          timezone?: string;
          currency?: string;
          invite_code?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          timezone?: string;
          currency?: string;
          invite_code?: string;
          created_at?: string;
        };
      };
      meal_line_items: {
        Row: {
          id: string;
          meal_id: string;
          menu_item_id: string | null;
          description: string;
          quantity: number;
          unit_price_paise: number;
          line_total_paise: number;
          position: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          meal_id: string;
          menu_item_id?: string | null;
          description: string;
          quantity: number;
          unit_price_paise: number;
          line_total_paise: number;
          position?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          meal_id?: string;
          menu_item_id?: string | null;
          description?: string;
          quantity?: number;
          unit_price_paise?: number;
          line_total_paise?: number;
          position?: number;
          created_at?: string;
        };
      };
      meal_line_shares: {
        Row: {
          id: string;
          line_item_id: string;
          member_id: string;
          quantity: number;
          amount_paise: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          line_item_id: string;
          member_id: string;
          quantity: number;
          amount_paise: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          line_item_id?: string;
          member_id?: string;
          quantity?: number;
          amount_paise?: number;
          created_at?: string;
        };
      };
      meals: {
        Row: {
          id: string;
          household_id: string;
          meal_date: string;
          meal_type: Database["public"]["Enums"]["meal_type"];
          source: Database["public"]["Enums"]["meal_source"];
          vendor_id: string | null;
          total_paise: number;
          paid_by_member_id: string | null;
          note: string | null;
          status: Database["public"]["Enums"]["entry_status"];
          void_reason: string | null;
          created_by: string | null;
          created_at: string;
          raw_input: string | null;
        };
        Insert: {
          id?: string;
          household_id: string;
          meal_date: string;
          meal_type: Database["public"]["Enums"]["meal_type"];
          source: Database["public"]["Enums"]["meal_source"];
          vendor_id?: string | null;
          total_paise?: number;
          paid_by_member_id?: string | null;
          note?: string | null;
          status?: Database["public"]["Enums"]["entry_status"];
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          raw_input?: string | null;
        };
        Update: {
          id?: string;
          household_id?: string;
          meal_date?: string;
          meal_type?: Database["public"]["Enums"]["meal_type"];
          source?: Database["public"]["Enums"]["meal_source"];
          vendor_id?: string | null;
          total_paise?: number;
          paid_by_member_id?: string | null;
          note?: string | null;
          status?: Database["public"]["Enums"]["entry_status"];
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          raw_input?: string | null;
        };
      };
      members: {
        Row: {
          id: string;
          household_id: string;
          profile_id: string | null;
          display_name: string;
          is_resident: boolean;
          role: Database["public"]["Enums"]["member_role"];
          joined_on: string;
          left_on: string | null;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          household_id: string;
          profile_id?: string | null;
          display_name: string;
          is_resident?: boolean;
          role?: Database["public"]["Enums"]["member_role"];
          joined_on: string;
          left_on?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          household_id?: string;
          profile_id?: string | null;
          display_name?: string;
          is_resident?: boolean;
          role?: Database["public"]["Enums"]["member_role"];
          joined_on?: string;
          left_on?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
      };
      menu_items: {
        Row: {
          id: string;
          household_id: string;
          vendor_id: string | null;
          name: string;
          unit_label: string;
          allows_fractional: boolean;
          aliases: string[];
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          household_id: string;
          vendor_id?: string | null;
          name: string;
          unit_label?: string;
          allows_fractional?: boolean;
          aliases?: string[];
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          household_id?: string;
          vendor_id?: string | null;
          name?: string;
          unit_label?: string;
          allows_fractional?: boolean;
          aliases?: string[];
          is_active?: boolean;
          created_at?: string;
        };
      };
      menu_prices: {
        Row: {
          id: string;
          menu_item_id: string;
          unit_price_paise: number;
          effective_from: string;
          effective_to: string | null;
          note: string | null;
          created_by: string | null;
          created_at: string;
          validity: string | null;
        };
        Insert: {
          id?: string;
          menu_item_id: string;
          unit_price_paise: number;
          effective_from: string;
          effective_to?: string | null;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
          validity?: string | null;
        };
        Update: {
          id?: string;
          menu_item_id?: string;
          unit_price_paise?: number;
          effective_from?: string;
          effective_to?: string | null;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
          validity?: string | null;
        };
      };
      monthly_statements: {
        Row: {
          id: string;
          household_id: string;
          month: string;
          snapshot: Json;
          locked_at: string | null;
          locked_by: string | null;
          unlocked_at: string | null;
          unlocked_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          household_id: string;
          month: string;
          snapshot: Json;
          locked_at?: string | null;
          locked_by?: string | null;
          unlocked_at?: string | null;
          unlocked_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          household_id?: string;
          month?: string;
          snapshot?: Json;
          locked_at?: string | null;
          locked_by?: string | null;
          unlocked_at?: string | null;
          unlocked_by?: string | null;
          created_at?: string;
        };
      };
      payments: {
        Row: {
          id: string;
          household_id: string;
          from_member_id: string;
          to_member_id: string;
          amount_paise: number;
          paid_on: string;
          method: Database["public"]["Enums"]["payment_method"];
          note: string | null;
          status: Database["public"]["Enums"]["entry_status"];
          void_reason: string | null;
          created_by: string | null;
          created_at: string;
          raw_input: string | null;
        };
        Insert: {
          id?: string;
          household_id: string;
          from_member_id: string;
          to_member_id: string;
          amount_paise: number;
          paid_on: string;
          method?: Database["public"]["Enums"]["payment_method"];
          note?: string | null;
          status?: Database["public"]["Enums"]["entry_status"];
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          raw_input?: string | null;
        };
        Update: {
          id?: string;
          household_id?: string;
          from_member_id?: string;
          to_member_id?: string;
          amount_paise?: number;
          paid_on?: string;
          method?: Database["public"]["Enums"]["payment_method"];
          note?: string | null;
          status?: Database["public"]["Enums"]["entry_status"];
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          raw_input?: string | null;
        };
      };
      pending_actions: {
        Row: {
          id: string;
          household_id: string;
          created_by: string | null;
          raw_input: string;
          tool_name: string;
          parsed_payload: Json;
          preview: Json;
          warnings: Json;
          status: Database["public"]["Enums"]["pending_action_status"];
          applied_entity_type: string | null;
          applied_entity_id: string | null;
          idempotency_key: string;
          created_at: string;
          expires_at: string;
        };
        Insert: {
          id?: string;
          household_id: string;
          created_by?: string | null;
          raw_input: string;
          tool_name: string;
          parsed_payload: Json;
          preview?: Json;
          warnings?: Json;
          status?: Database["public"]["Enums"]["pending_action_status"];
          applied_entity_type?: string | null;
          applied_entity_id?: string | null;
          idempotency_key: string;
          created_at?: string;
          expires_at?: string;
        };
        Update: {
          id?: string;
          household_id?: string;
          created_by?: string | null;
          raw_input?: string;
          tool_name?: string;
          parsed_payload?: Json;
          preview?: Json;
          warnings?: Json;
          status?: Database["public"]["Enums"]["pending_action_status"];
          applied_entity_type?: string | null;
          applied_entity_id?: string | null;
          idempotency_key?: string;
          created_at?: string;
          expires_at?: string;
        };
      };
      profiles: {
        Row: {
          id: string;
          email: string | null;
          display_name: string | null;
          avatar_url: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          email?: string | null;
          display_name?: string | null;
          avatar_url?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          email?: string | null;
          display_name?: string | null;
          avatar_url?: string | null;
          created_at?: string;
        };
      };
      vendors: {
        Row: {
          id: string;
          household_id: string;
          name: string;
          phone: string | null;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          household_id: string;
          name: string;
          phone?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          household_id?: string;
          name?: string;
          phone?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
      };
    };
    Views: {
      v_item_history: {
        Row: {
          household_id: string | null;
          menu_item_id: string | null;
          description: string | null;
          meal_date: string | null;
          quantity: number | null;
          unit_price_paise: number | null;
          line_total_paise: number | null;
        };
      };
      v_meal_shares: {
        Row: {
          meal_id: string | null;
          household_id: string | null;
          meal_date: string | null;
          meal_type: Database["public"]["Enums"]["meal_type"] | null;
          source: Database["public"]["Enums"]["meal_source"] | null;
          vendor_id: string | null;
          member_id: string | null;
          amount_paise: number | null;
          quantity: number | null;
        };
      };
      v_member_balances: {
        Row: {
          household_id: string | null;
          member_id: string | null;
          total_paid_paise: number | null;
          total_owed_paise: number | null;
          net_paise: number | null;
        };
      };
      v_member_ledger: {
        Row: {
          household_id: string | null;
          member_id: string | null;
          kind: string | null;
          paid_paise: number | null;
          owed_paise: number | null;
          on_date: string | null;
        };
      };
      v_member_month_food: {
        Row: {
          household_id: string | null;
          month: string | null;
          member_id: string | null;
          vendor_id: string | null;
          source: Database["public"]["Enums"]["meal_source"] | null;
          amount_paise: number | null;
          meal_count: number | null;
        };
      };
      v_vendor_month_total: {
        Row: {
          household_id: string | null;
          month: string | null;
          vendor_id: string | null;
          total_paise: number | null;
          order_count: number | null;
        };
      };
    };
    Enums: {
      audit_source: "ui" | "ai" | "system";
      bill_category: "rent" | "electricity" | "gas_cylinder" | "wifi" | "water" | "grocery" | "other";
      entry_status: "pending" | "confirmed" | "void";
      meal_source: "vendor" | "home_cooked";
      meal_type: "lunch" | "dinner" | "other";
      member_role: "admin" | "member";
      payment_method: "upi" | "cash" | "other";
      pending_action_status: "pending" | "applied" | "rejected" | "expired";
      split_rule: "equal" | "by_present_days" | "custom";
    };
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];

export type TablesUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];

export type Views<T extends keyof Database["public"]["Views"]> =
  Database["public"]["Views"][T]["Row"];

export type Enums<T extends keyof Database["public"]["Enums"]> =
  Database["public"]["Enums"][T];
