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
        Relationships: [
          {
            foreignKeyName: "absences_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "absences_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "absences_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
      };
      assistant_messages: {
        Row: {
          id: number;
          household_id: string;
          member_id: string | null;
          role: Database["public"]["Enums"]["assistant_role"];
          body: string;
          kind: string;
          payload: Json | null;
          pending_action_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          household_id: string;
          member_id?: string | null;
          role: Database["public"]["Enums"]["assistant_role"];
          body: string;
          kind?: string;
          payload?: Json | null;
          pending_action_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          household_id?: string;
          member_id?: string | null;
          role?: Database["public"]["Enums"]["assistant_role"];
          body?: string;
          kind?: string;
          payload?: Json | null;
          pending_action_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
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
        Relationships: [];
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
        Relationships: [
          {
            foreignKeyName: "bill_shares_bill_id_fkey";
            columns: ["bill_id"];
            isOneToOne: false;
            referencedRelation: "bills";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bill_shares_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "bills_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bills_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bills_paid_by_member_id_fkey";
            columns: ["paid_by_member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [];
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
        Relationships: [
          {
            foreignKeyName: "meal_line_items_meal_id_fkey";
            columns: ["meal_id"];
            isOneToOne: false;
            referencedRelation: "meals";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meal_line_items_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "meal_line_shares_line_item_id_fkey";
            columns: ["line_item_id"];
            isOneToOne: false;
            referencedRelation: "meal_line_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meal_line_shares_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "meals_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meals_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meals_paid_by_member_id_fkey";
            columns: ["paid_by_member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meals_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "members_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "menu_items_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_items_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "menu_prices_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_prices_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "monthly_statements_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "monthly_statements_locked_by_fkey";
            columns: ["locked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "monthly_statements_unlocked_by_fkey";
            columns: ["unlocked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "payments_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_from_member_id_fkey";
            columns: ["from_member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_to_member_id_fkey";
            columns: ["to_member_id"];
            isOneToOne: false;
            referencedRelation: "members";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "pending_actions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pending_actions_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "profiles_id_fkey";
            columns: ["id"];
            isOneToOne: true;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [
          {
            foreignKeyName: "vendors_household_id_fkey";
            columns: ["household_id"];
            isOneToOne: false;
            referencedRelation: "households";
            referencedColumns: ["id"];
          },
        ];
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
        Relationships: [];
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
        Relationships: [];
      };
      v_member_balances: {
        Row: {
          household_id: string | null;
          member_id: string | null;
          total_paid_paise: number | null;
          total_owed_paise: number | null;
          net_paise: number | null;
        };
        Relationships: [];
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
        Relationships: [];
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
        Relationships: [];
      };
      v_member_outstanding: {
        Row: {
          household_id: string | null;
          member_id: string | null;
          kind: string | null;
          counterparty_id: string | null;
          month: string | null;
          amount_paise: number | null;
        };
        Relationships: [];
      };
      v_vendor_month_total: {
        Row: {
          household_id: string | null;
          month: string | null;
          vendor_id: string | null;
          total_paise: number | null;
          order_count: number | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      apply_pending_action: {
        Args: {
        p_action_id: string;
        };
        Returns: string;
      };
      assert_bill_shares_balance: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      assert_line_shares_balance: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      assert_meal_total_balance: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      assert_meal_total_balance_from_meal: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      assert_month_open: {
        Args: {
        p_household_id: string;
        p_on: string;
        };
        Returns: unknown;
      };
      create_bill: {
        Args: {
        p_household_id: string;
        p_payload: Json;
        };
        Returns: string;
      };
      create_household: {
        Args: {
        p_name: string;
        p_display_name: string;
        };
        Returns: Database["public"]["Tables"]["households"]["Row"];
      };
      create_meal: {
        Args: {
        p_household_id: string;
        p_payload: Json;
        };
        Returns: string;
      };
      create_payment: {
        Args: {
        p_household_id: string;
        p_payload: Json;
        };
        Returns: string;
      };
      expire_stale_pending_actions: {
        Args: Record<string, never>;
        Returns: number;
      };
      guard_month_lock: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      handle_new_user: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      is_household_admin: {
        Args: {
        hid: string;
        };
        Returns: boolean;
      };
      is_household_member: {
        Args: {
        hid: string;
        };
        Returns: boolean;
      };
      is_month_locked: {
        Args: {
        p_household_id: string;
        p_on: string;
        };
        Returns: boolean;
      };
      join_household: {
        Args: {
        p_invite_code: string;
        p_display_name: string;
        };
        Returns: Database["public"]["Tables"]["households"]["Row"];
      };
      lock_month: {
        Args: {
        p_household_id: string;
        p_month: string;
        p_snapshot: Json;
        };
        Returns: Database["public"]["Tables"]["monthly_statements"]["Row"];
      };
      month_locked_at: {
        Args: {
        p_household_id: string;
        p_on: string;
        };
        Returns: string;
      };
      price_on: {
        Args: {
        p_menu_item_id: string;
        p_on: string;
        };
        Returns: number;
      };
      replace_meal: {
        Args: {
        p_household_id: string;
        p_meal_id: string;
        p_payload: Json;
        p_reason: string;
        };
        Returns: string;
      };
      unlock_month: {
        Args: {
        p_household_id: string;
        p_month: string;
        p_reason: string;
        };
        Returns: Database["public"]["Tables"]["monthly_statements"]["Row"];
      };
      void_bill: {
        Args: {
        p_bill_id: string;
        p_reason: string;
        };
        Returns: unknown;
      };
      void_meal: {
        Args: {
        p_meal_id: string;
        p_reason: string;
        };
        Returns: unknown;
      };
    };
    CompositeTypes: Record<string, never>;
    Enums: {
      assistant_role: "user" | "assistant";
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
