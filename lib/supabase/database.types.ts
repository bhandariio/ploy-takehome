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
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      ad_versions: {
        Row: {
          ad_id: string
          background_asset_id: string | null
          copy: NonNullable<Json>
          created_at: string
          error: string | null
          feedback_ids: string[]
          final_asset_id: string | null
          format: string
          height: number
          id: string
          input_asset_ids: string[]
          kit_id: string
          layout: NonNullable<Json>
          memory_ids: string[]
          model: string | null
          origin: string
          parent_version_id: string | null
          prompt: string | null
          status: string
          template_id: string | null
          template_version: number | null
          updated_at: string
          variant: Json | null
          version: number
          width: number
        }
        ComputedFields: never
        Insert: {
          ad_id: string
          background_asset_id?: string | null
          copy?: NonNullable<Json>
          created_at?: string
          error?: string | null
          feedback_ids?: string[]
          final_asset_id?: string | null
          format?: string
          height?: number
          id?: string
          input_asset_ids?: string[]
          kit_id: string
          layout?: NonNullable<Json>
          memory_ids?: string[]
          model?: string | null
          origin: string
          parent_version_id?: string | null
          prompt?: string | null
          status?: string
          template_id?: string | null
          template_version?: number | null
          updated_at?: string
          variant?: Json | null
          version: number
          width?: number
        }
        Update: {
          ad_id?: string
          background_asset_id?: string | null
          copy?: NonNullable<Json>
          created_at?: string
          error?: string | null
          feedback_ids?: string[]
          final_asset_id?: string | null
          format?: string
          height?: number
          id?: string
          input_asset_ids?: string[]
          kit_id?: string
          layout?: NonNullable<Json>
          memory_ids?: string[]
          model?: string | null
          origin?: string
          parent_version_id?: string | null
          prompt?: string | null
          status?: string
          template_id?: string | null
          template_version?: number | null
          updated_at?: string
          variant?: Json | null
          version?: number
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "ad_versions_ad_id_fkey"
            columns: ["ad_id"]
            isOneToOne: false
            referencedRelation: "ads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_versions_ad_id_parent_version_id_fkey"
            columns: ["ad_id", "parent_version_id"]
            isOneToOne: false
            referencedRelation: "ad_versions"
            referencedColumns: ["ad_id", "id"]
          },
          {
            foreignKeyName: "ad_versions_background_asset_id_fkey"
            columns: ["background_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_versions_final_asset_id_fkey"
            columns: ["final_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_versions_kit_id_fkey"
            columns: ["kit_id"]
            isOneToOne: false
            referencedRelation: "brand_kits"
            referencedColumns: ["id"]
          },
        ]
      }
      ads: {
        Row: {
          approved_version_id: string | null
          campaign_id: string
          concept: Json | null
          created_at: string
          id: string
          position: number
          product_id: string
          status: string
          updated_at: string
          variant_external_id: string | null
        }
        ComputedFields: never
        Insert: {
          approved_version_id?: string | null
          campaign_id: string
          concept?: Json | null
          created_at?: string
          id?: string
          position?: number
          product_id: string
          status?: string
          updated_at?: string
          variant_external_id?: string | null
        }
        Update: {
          approved_version_id?: string | null
          campaign_id?: string
          concept?: Json | null
          created_at?: string
          id?: string
          position?: number
          product_id?: string
          status?: string
          updated_at?: string
          variant_external_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ads_approved_version_fk"
            columns: ["id", "approved_version_id"]
            isOneToOne: false
            referencedRelation: "ad_versions"
            referencedColumns: ["ad_id", "id"]
          },
          {
            foreignKeyName: "ads_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ads_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          brand_id: string
          bytes: number | null
          created_at: string
          height: number | null
          id: string
          kind: string
          mime: string
          product_id: string | null
          source_url: string | null
          storage_path: string
          width: number | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          bytes?: number | null
          created_at?: string
          height?: number | null
          id?: string
          kind: string
          mime: string
          product_id?: string | null
          source_url?: string | null
          storage_path: string
          width?: number | null
        }
        Update: {
          brand_id?: string
          bytes?: number | null
          created_at?: string
          height?: number | null
          id?: string
          kind?: string
          mime?: string
          product_id?: string | null
          source_url?: string | null
          storage_path?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "assets_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_kits: {
        Row: {
          audience: string | null
          brand_id: string
          colors: NonNullable<Json>
          created_at: string
          created_by: string
          field_meta: NonNullable<Json>
          fonts: NonNullable<Json>
          id: string
          logo_asset_id: string | null
          research_raw: Json | null
          tone_tags: string[]
          value_prop: string | null
          version: number
          voice: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string | null
          brand_id: string
          colors?: NonNullable<Json>
          created_at?: string
          created_by: string
          field_meta?: NonNullable<Json>
          fonts?: NonNullable<Json>
          id?: string
          logo_asset_id?: string | null
          research_raw?: Json | null
          tone_tags?: string[]
          value_prop?: string | null
          version: number
          voice?: string | null
        }
        Update: {
          audience?: string | null
          brand_id?: string
          colors?: NonNullable<Json>
          created_at?: string
          created_by?: string
          field_meta?: NonNullable<Json>
          fonts?: NonNullable<Json>
          id?: string
          logo_asset_id?: string | null
          research_raw?: Json | null
          tone_tags?: string[]
          value_prop?: string | null
          version?: number
          voice?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brand_kits_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_kits_logo_asset_id_fkey"
            columns: ["logo_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_memory: {
        Row: {
          active: boolean
          brand_id: string
          created_at: string
          id: string
          rule: string
          source_feedback_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          brand_id: string
          created_at?: string
          id?: string
          rule: string
          source_feedback_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          brand_id?: string
          created_at?: string
          id?: string
          rule?: string
          source_feedback_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_memory_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_memory_source_feedback_id_fkey"
            columns: ["source_feedback_id"]
            isOneToOne: false
            referencedRelation: "feedback"
            referencedColumns: ["id"]
          },
        ]
      }
      brands: {
        Row: {
          created_at: string
          current_kit_id: string | null
          domain: string
          id: string
          last_opened_at: string
          name: string | null
          platform: string | null
          status: string
          store_url: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_kit_id?: string | null
          domain: string
          id?: string
          last_opened_at?: string
          name?: string | null
          platform?: string | null
          status?: string
          store_url: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          current_kit_id?: string | null
          domain?: string
          id?: string
          last_opened_at?: string
          name?: string | null
          platform?: string | null
          status?: string
          store_url?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "brands_current_kit_fk"
            columns: ["id", "current_kit_id"]
            isOneToOne: false
            referencedRelation: "brand_kits"
            referencedColumns: ["brand_id", "id"]
          },
          {
            foreignKeyName: "brands_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_products: {
        Row: {
          campaign_id: string
          created_at: string
          position: number
          product_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string
          position?: number
          product_id: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          position?: number
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_products_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          angle: string | null
          brand_id: string
          brief: string | null
          chat_id: string | null
          created_at: string
          id: string
          name: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          angle?: string | null
          brand_id: string
          brief?: string | null
          chat_id?: string | null
          created_at?: string
          id?: string
          name: string
          status?: string
          updated_at?: string
        }
        Update: {
          angle?: string | null
          brand_id?: string
          brief?: string | null
          chat_id?: string | null
          created_at?: string
          id?: string
          name?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaigns_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
        ]
      }
      chats: {
        Row: {
          brand_id: string
          created_at: string
          id: string
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          created_at?: string
          id?: string
          title?: string | null
          updated_at?: string
        }
        Update: {
          brand_id?: string
          created_at?: string
          id?: string
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chats_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          ad_id: string | null
          ad_version_id: string | null
          body: string | null
          brand_id: string
          campaign_id: string | null
          created_at: string
          id: string
          kind: string
          source: string
        }
        ComputedFields: never
        Insert: {
          ad_id?: string | null
          ad_version_id?: string | null
          body?: string | null
          brand_id: string
          campaign_id?: string | null
          created_at?: string
          id?: string
          kind: string
          source: string
        }
        Update: {
          ad_id?: string | null
          ad_version_id?: string | null
          body?: string | null
          brand_id?: string
          campaign_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_ad_id_fkey"
            columns: ["ad_id"]
            isOneToOne: false
            referencedRelation: "ads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_ad_version_id_fkey"
            columns: ["ad_version_id"]
            isOneToOne: false
            referencedRelation: "ad_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          ad_version_id: string | null
          attempt: number
          brand_id: string
          campaign_id: string | null
          cost_usd: number | null
          created_at: string
          error: string | null
          finished_at: string | null
          id: string
          input: Json | null
          kind: string
          model: string | null
          output: Json | null
          started_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          ad_version_id?: string | null
          attempt?: number
          brand_id: string
          campaign_id?: string | null
          cost_usd?: number | null
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          input?: Json | null
          kind: string
          model?: string | null
          output?: Json | null
          started_at?: string | null
          status?: string
        }
        Update: {
          ad_version_id?: string | null
          attempt?: number
          brand_id?: string
          campaign_id?: string | null
          cost_usd?: number | null
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          input?: Json | null
          kind?: string
          model?: string | null
          output?: Json | null
          started_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "jobs_ad_version_id_fkey"
            columns: ["ad_version_id"]
            isOneToOne: false
            referencedRelation: "ad_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          chat_id: string
          created_at: string
          id: string
          metadata: Json | null
          parts: NonNullable<Json>
          role: string
          seq: number
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          created_at?: string
          id: string
          metadata?: Json | null
          parts: NonNullable<Json>
          role: string
          seq?: never
        }
        Update: {
          chat_id?: string
          created_at?: string
          id?: string
          metadata?: Json | null
          parts?: NonNullable<Json>
          role?: string
          seq?: never
        }
        Relationships: [
          {
            foreignKeyName: "messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          archived_at: string | null
          available: boolean
          brand_id: string
          created_at: string
          currency: string | null
          description: string | null
          external_id: string
          handle: string | null
          id: string
          images: NonNullable<Json>
          price_max_cents: number | null
          price_min_cents: number | null
          product_type: string | null
          raw: Json | null
          source: string
          synced_at: string | null
          tags: string[]
          title: string
          updated_at: string
          url: string | null
          variants: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          available?: boolean
          brand_id: string
          created_at?: string
          currency?: string | null
          description?: string | null
          external_id: string
          handle?: string | null
          id?: string
          images?: NonNullable<Json>
          price_max_cents?: number | null
          price_min_cents?: number | null
          product_type?: string | null
          raw?: Json | null
          source: string
          synced_at?: string | null
          tags?: string[]
          title: string
          updated_at?: string
          url?: string | null
          variants?: NonNullable<Json>
        }
        Update: {
          archived_at?: string | null
          available?: boolean
          brand_id?: string
          created_at?: string
          currency?: string | null
          description?: string | null
          external_id?: string
          handle?: string | null
          id?: string
          images?: NonNullable<Json>
          price_max_cents?: number | null
          price_min_cents?: number | null
          product_type?: string | null
          raw?: Json | null
          source?: string
          synced_at?: string | null
          tags?: string[]
          title?: string
          updated_at?: string
          url?: string | null
          variants?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "products_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_ad_version: {
        Args: { p_version_id: string }
        Returns: {
          approved_version_id: string | null
          campaign_id: string
          concept: Json | null
          created_at: string
          id: string
          position: number
          product_id: string
          status: string
          updated_at: string
          variant_external_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "ads"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      assert_known_keys: {
        Args: { allowed: string[]; payload: Json }
        Returns: undefined
      }
      confirm_brand_kit: {
        Args: {
          p_base_kit_id: string
          p_brand_id: string
          p_changes: string[]
          p_kit: Json
        }
        Returns: {
          audience: string | null
          brand_id: string
          colors: NonNullable<Json>
          created_at: string
          created_by: string
          field_meta: NonNullable<Json>
          fonts: NonNullable<Json>
          id: string
          logo_asset_id: string | null
          research_raw: Json | null
          tone_tags: string[]
          value_prop: string | null
          version: number
          voice: string | null
        }
        SetofOptions: {
          from: "*"
          to: "brand_kits"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_ad_version: {
        Args: { p_ad_id: string; p_version: Json }
        Returns: {
          ad_id: string
          background_asset_id: string | null
          copy: NonNullable<Json>
          created_at: string
          error: string | null
          feedback_ids: string[]
          final_asset_id: string | null
          format: string
          height: number
          id: string
          input_asset_ids: string[]
          kit_id: string
          layout: NonNullable<Json>
          memory_ids: string[]
          model: string | null
          origin: string
          parent_version_id: string | null
          prompt: string | null
          status: string
          template_id: string | null
          template_version: number | null
          updated_at: string
          variant: Json | null
          version: number
          width: number
        }
        SetofOptions: {
          from: "*"
          to: "ad_versions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_brand_kit: {
        Args: { p_brand_id: string; p_kit: Json }
        Returns: {
          audience: string | null
          brand_id: string
          colors: NonNullable<Json>
          created_at: string
          created_by: string
          field_meta: NonNullable<Json>
          fonts: NonNullable<Json>
          id: string
          logo_asset_id: string | null
          research_raw: Json | null
          tone_tags: string[]
          value_prop: string | null
          version: number
          voice: string | null
        }
        SetofOptions: {
          from: "*"
          to: "brand_kits"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
