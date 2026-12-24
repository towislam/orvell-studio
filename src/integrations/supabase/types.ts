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
  public: {
    Tables: {
      admin_settings: {
        Row: {
          id: boolean
          masv_upload_portal_url: string | null
          new_order_emails_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          masv_upload_portal_url?: string | null
          new_order_emails_enabled?: boolean
          updated_at?: string
        }
        Update: {
          id?: boolean
          masv_upload_portal_url?: string | null
          new_order_emails_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      contact_submissions: {
        Row: {
          archived_at: string | null
          business_name: string
          created_at: string
          email: string
          id: string
          message: string
          name: string
          photo_count: number | null
          read_at: string | null
          service: string
          website: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          business_name: string
          created_at?: string
          email: string
          id?: string
          message: string
          name: string
          photo_count?: number | null
          read_at?: string | null
          service: string
          website?: string
        }
        Update: {
          archived_at?: string | null
          business_name?: string
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          photo_count?: number | null
          read_at?: string | null
          service?: string
          website?: string
        }
        Relationships: []
      }
      delivery_download_links: {
        Row: {
          access_token_hash: string | null
          delivery_id: string
          erased_at: string | null
          first_opened_at: string | null
          last_opened_at: string | null
          link_id: string
          open_count: number
          received_at: string
          url_ciphertext: string | null
          url_fingerprint: string
        }
        ComputedFields: never
        Insert: {
          access_token_hash?: string | null
          delivery_id: string
          erased_at?: string | null
          first_opened_at?: string | null
          last_opened_at?: string | null
          link_id: string
          open_count?: number
          received_at?: string
          url_ciphertext?: string | null
          url_fingerprint: string
        }
        Update: {
          access_token_hash?: string | null
          delivery_id?: string
          erased_at?: string | null
          first_opened_at?: string | null
          last_opened_at?: string | null
          link_id?: string
          open_count?: number
          received_at?: string
          url_ciphertext?: string | null
          url_fingerprint?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_download_links_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: true
            referencedRelation: "order_deliveries"
            referencedColumns: ["id"]
          },
        ]
      }
      download_link_cleanup_runs: {
        Row: {
          batches: number
          erased: number
          last_batch_at: string | null
          protected_seen: number
          run_day: string
          started_at: string
        }
        ComputedFields: never
        Insert: {
          batches?: number
          erased?: number
          last_batch_at?: string | null
          protected_seen?: number
          run_day: string
          started_at?: string
        }
        Update: {
          batches?: number
          erased?: number
          last_batch_at?: string | null
          protected_seen?: number
          run_day?: string
          started_at?: string
        }
        Relationships: []
      }
      download_link_retention_policy: {
        Row: {
          fourteen_day_rule_from: string
          id: boolean
          legacy_days: number
          retention_days: number
        }
        ComputedFields: never
        Insert: {
          fourteen_day_rule_from?: string
          id?: boolean
          legacy_days?: number
          retention_days?: number
        }
        Update: {
          fourteen_day_rule_from?: string
          id?: boolean
          legacy_days?: number
          retention_days?: number
        }
        Relationships: []
      }
      engine_idempotency_keys: {
        Row: {
          created_at: string
          endpoint: string
          http_method: string
          key: string
          order_id: string | null
          request_body_hash: string
          response_body: NonNullable<Json>
          response_status: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          endpoint: string
          http_method: string
          key: string
          order_id?: string | null
          request_body_hash: string
          response_body: NonNullable<Json>
          response_status: number
        }
        Update: {
          created_at?: string
          endpoint?: string
          http_method?: string
          key?: string
          order_id?: string | null
          request_body_hash?: string
          response_body?: NonNullable<Json>
          response_status?: number
        }
        Relationships: [
          {
            foreignKeyName: "engine_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      engine_request_nonces: {
        Row: {
          nonce: string
          seen_at: string
        }
        ComputedFields: never
        Insert: {
          nonce: string
          seen_at?: string
        }
        Update: {
          nonce?: string
          seen_at?: string
        }
        Relationships: []
      }
      enquiry_replies: {
        Row: {
          created_at: string
          enquiry_id: string
          id: string
          message: string
          sent_at: string | null
          sent_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enquiry_id: string
          id: string
          message: string
          sent_at?: string | null
          sent_by: string
        }
        Update: {
          created_at?: string
          enquiry_id?: string
          id?: string
          message?: string
          sent_at?: string | null
          sent_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "enquiry_replies_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "contact_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      order_acceptance_events: {
        Row: {
          accepted_at: string | null
          created_at: string
          customer_id: string
          dps_version: string | null
          id: string
          order_id: string
          order_type: string | null
          outcome: string
          privacy_version: string | null
          reject_reason: string | null
          source: string
          stripe_event_id: string
          terms_version: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          customer_id: string
          dps_version?: string | null
          id?: string
          order_id: string
          order_type?: string | null
          outcome: string
          privacy_version?: string | null
          reject_reason?: string | null
          source: string
          stripe_event_id: string
          terms_version?: string | null
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          customer_id?: string
          dps_version?: string | null
          id?: string
          order_id?: string
          order_type?: string | null
          outcome?: string
          privacy_version?: string | null
          reject_reason?: string | null
          source?: string
          stripe_event_id?: string
          terms_version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_acceptance_events_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "photographers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_acceptance_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_ai_objections: {
        Row: {
          actor_id: string
          id: string
          objected: boolean
          order_id: string
          policy_version: string
          recorded_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          id?: string
          objected: boolean
          order_id: string
          policy_version: string
          recorded_at?: string
          source: string
        }
        Update: {
          actor_id?: string
          id?: string
          objected?: boolean
          order_id?: string
          policy_version?: string
          recorded_at?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_ai_objections_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_deliveries: {
        Row: {
          approval_expires_at: string | null
          approval_kid: string | null
          approval_nonce: string | null
          approval_payload: string | null
          approval_signature: string | null
          approved_at: string | null
          approved_by: string | null
          created_at: string
          delivery_version: string
          dispatched_at: string | null
          download_email_attempts: number
          download_email_failed_at: string | null
          download_email_last_attempt_at: string | null
          download_email_last_error: string | null
          download_email_sent_at: string | null
          download_link_received_at: string | null
          downloaded_at: string | null
          engine_outcomes: NonNullable<Json>
          id: string
          manifest_checksum: string
          masv_download_event: Json | null
          masv_package_id: string | null
          masv_transfer_id: string | null
          order_id: string
          photo_count: number
          qc: Json | null
          recipient_email: string
          rejected_at: string | null
          rejected_by: string | null
          rejection_kid: string | null
          rejection_nonce: string | null
          rejection_payload: string | null
          rejection_reason: string | null
          rejection_signature: string | null
          staged_at: string
          status: string
          superseded_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approval_expires_at?: string | null
          approval_kid?: string | null
          approval_nonce?: string | null
          approval_payload?: string | null
          approval_signature?: string | null
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          delivery_version: string
          dispatched_at?: string | null
          download_email_attempts?: number
          download_email_failed_at?: string | null
          download_email_last_attempt_at?: string | null
          download_email_last_error?: string | null
          download_email_sent_at?: string | null
          download_link_received_at?: string | null
          downloaded_at?: string | null
          engine_outcomes?: NonNullable<Json>
          id?: string
          manifest_checksum: string
          masv_download_event?: Json | null
          masv_package_id?: string | null
          masv_transfer_id?: string | null
          order_id: string
          photo_count: number
          qc?: Json | null
          recipient_email: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_kid?: string | null
          rejection_nonce?: string | null
          rejection_payload?: string | null
          rejection_reason?: string | null
          rejection_signature?: string | null
          staged_at?: string
          status?: string
          superseded_at?: string | null
          updated_at?: string
        }
        Update: {
          approval_expires_at?: string | null
          approval_kid?: string | null
          approval_nonce?: string | null
          approval_payload?: string | null
          approval_signature?: string | null
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          delivery_version?: string
          dispatched_at?: string | null
          download_email_attempts?: number
          download_email_failed_at?: string | null
          download_email_last_attempt_at?: string | null
          download_email_last_error?: string | null
          download_email_sent_at?: string | null
          download_link_received_at?: string | null
          downloaded_at?: string | null
          engine_outcomes?: NonNullable<Json>
          id?: string
          manifest_checksum?: string
          masv_download_event?: Json | null
          masv_package_id?: string | null
          masv_transfer_id?: string | null
          order_id?: string
          photo_count?: number
          qc?: Json | null
          recipient_email?: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_kid?: string | null
          rejection_nonce?: string | null
          rejection_payload?: string | null
          rejection_reason?: string | null
          rejection_signature?: string | null
          staged_at?: string
          status?: string
          superseded_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_internal_notes: {
        Row: {
          author_id: string | null
          created_at: string
          id: string
          note: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          created_at?: string
          id?: string
          note: string
          order_id: string
        }
        Update: {
          author_id?: string | null
          created_at?: string
          id?: string
          note?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_internal_notes_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_retention_events: {
        Row: {
          amount_pence: number | null
          created_at: string
          created_by: string | null
          event_id: string
          full_refund: boolean | null
          id: string
          kind: string
          livemode: boolean | null
          months: number | null
          note: string | null
          occurred_at: string
          order_id: string
          original_expiry_at: string | null
          ref: string
          revised_expiry_at: string | null
          source: string
          status: string | null
        }
        ComputedFields: never
        Insert: {
          amount_pence?: number | null
          created_at?: string
          created_by?: string | null
          event_id: string
          full_refund?: boolean | null
          id?: string
          kind: string
          livemode?: boolean | null
          months?: number | null
          note?: string | null
          occurred_at: string
          order_id: string
          original_expiry_at?: string | null
          ref: string
          revised_expiry_at?: string | null
          source: string
          status?: string | null
        }
        Update: {
          amount_pence?: number | null
          created_at?: string
          created_by?: string | null
          event_id?: string
          full_refund?: boolean | null
          id?: string
          kind?: string
          livemode?: boolean | null
          months?: number | null
          note?: string | null
          occurred_at?: string
          order_id?: string
          original_expiry_at?: string | null
          ref?: string
          revised_expiry_at?: string | null
          source?: string
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_retention_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          acceptance_source: string | null
          admin_email_sent_at: string | null
          amount_pence: number
          confirmation_email_sent_at: string | null
          created_at: string
          currency: string
          delivered_at: string | null
          delivery_link: string | null
          dps_version: string | null
          editing_instructions: string
          editing_style: string | null
          id: string
          masv_upload_link: string | null
          order_reference: string
          order_type: string | null
          package_name: string
          payment_status: Database["public"]["Enums"]["payment_status"]
          photograph_count: number
          photographer_id: string
          portfolio_permission: boolean | null
          portfolio_permission_at: string | null
          portfolio_permission_withdrawn_at: string | null
          portfolio_permission_withdrawn_by: string | null
          privacy_version: string | null
          project_info_submitted_at: string | null
          project_name: string | null
          stripe_payment_reference: string | null
          style_preferences: string
          terms_accepted_at: string | null
          terms_version: string | null
          updated_at: string
          upload_email_sent_at: string | null
          upload_received_at: string | null
          wedding_date: string | null
          workflow_status: Database["public"]["Enums"]["workflow_status"]
        }
        ComputedFields: never
        Insert: {
          acceptance_source?: string | null
          admin_email_sent_at?: string | null
          amount_pence: number
          confirmation_email_sent_at?: string | null
          created_at?: string
          currency?: string
          delivered_at?: string | null
          delivery_link?: string | null
          dps_version?: string | null
          editing_instructions?: string
          editing_style?: string | null
          id?: string
          masv_upload_link?: string | null
          order_reference?: string
          order_type?: string | null
          package_name: string
          payment_status?: Database["public"]["Enums"]["payment_status"]
          photograph_count: number
          photographer_id: string
          portfolio_permission?: boolean | null
          portfolio_permission_at?: string | null
          portfolio_permission_withdrawn_at?: string | null
          portfolio_permission_withdrawn_by?: string | null
          privacy_version?: string | null
          project_info_submitted_at?: string | null
          project_name?: string | null
          stripe_payment_reference?: string | null
          style_preferences?: string
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
          upload_email_sent_at?: string | null
          upload_received_at?: string | null
          wedding_date?: string | null
          workflow_status?: Database["public"]["Enums"]["workflow_status"]
        }
        Update: {
          acceptance_source?: string | null
          admin_email_sent_at?: string | null
          amount_pence?: number
          confirmation_email_sent_at?: string | null
          created_at?: string
          currency?: string
          delivered_at?: string | null
          delivery_link?: string | null
          dps_version?: string | null
          editing_instructions?: string
          editing_style?: string | null
          id?: string
          masv_upload_link?: string | null
          order_reference?: string
          order_type?: string | null
          package_name?: string
          payment_status?: Database["public"]["Enums"]["payment_status"]
          photograph_count?: number
          photographer_id?: string
          portfolio_permission?: boolean | null
          portfolio_permission_at?: string | null
          portfolio_permission_withdrawn_at?: string | null
          portfolio_permission_withdrawn_by?: string | null
          privacy_version?: string | null
          project_info_submitted_at?: string | null
          project_name?: string | null
          stripe_payment_reference?: string | null
          style_preferences?: string
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
          upload_email_sent_at?: string | null
          upload_received_at?: string | null
          wedding_date?: string | null
          workflow_status?: Database["public"]["Enums"]["workflow_status"]
        }
        Relationships: [
          {
            foreignKeyName: "orders_photographer_id_fkey"
            columns: ["photographer_id"]
            isOneToOne: false
            referencedRelation: "photographers"
            referencedColumns: ["id"]
          },
        ]
      }
      photographers: {
        Row: {
          business_name: string
          created_at: string
          email: string
          id: string
          name: string
          phone: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_name: string
          created_at?: string
          email: string
          id?: string
          name: string
          phone?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          business_name?: string
          created_at?: string
          email?: string
          id?: string
          name?: string
          phone?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      stripe_payment_exceptions: {
        Row: {
          amount_pence: number | null
          attempts: number
          created_at: string
          currency: string | null
          event_type: string
          failure_reason: string
          id: string
          last_attempt_at: string
          livemode: boolean
          order_id: string | null
          package_name: string | null
          resolved_at: string | null
          status: string
          stripe_event_id: string
          stripe_session_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_pence?: number | null
          attempts?: number
          created_at?: string
          currency?: string | null
          event_type: string
          failure_reason: string
          id?: string
          last_attempt_at?: string
          livemode: boolean
          order_id?: string | null
          package_name?: string | null
          resolved_at?: string | null
          status?: string
          stripe_event_id: string
          stripe_session_id: string
          updated_at?: string
        }
        Update: {
          amount_pence?: number | null
          attempts?: number
          created_at?: string
          currency?: string | null
          event_type?: string
          failure_reason?: string
          id?: string
          last_attempt_at?: string
          livemode?: boolean
          order_id?: string | null
          package_name?: string | null
          resolved_at?: string | null
          status?: string
          stripe_event_id?: string
          stripe_session_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stripe_payment_exceptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      upload_attempts: {
        Row: {
          failure_reason: string | null
          file_count: number
          id: string
          invitation_id: string
          last_checked_at: string | null
          last_seen_at: string
          masv_package_id: string
          order_id: string
          reported_at: string | null
          started_at: string
          status: string
          total_bytes: number
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          failure_reason?: string | null
          file_count: number
          id?: string
          invitation_id: string
          last_checked_at?: string | null
          last_seen_at?: string
          masv_package_id: string
          order_id: string
          reported_at?: string | null
          started_at?: string
          status?: string
          total_bytes: number
          verified_at?: string | null
        }
        Update: {
          failure_reason?: string | null
          file_count?: number
          id?: string
          invitation_id?: string
          last_checked_at?: string | null
          last_seen_at?: string
          masv_package_id?: string
          order_id?: string
          reported_at?: string | null
          started_at?: string
          status?: string
          total_bytes?: number
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "upload_attempts_invitation_id_fkey"
            columns: ["invitation_id"]
            isOneToOne: false
            referencedRelation: "upload_invitations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "upload_attempts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      upload_invitation_events: {
        Row: {
          created_at: string
          detail: NonNullable<Json>
          event: string
          id: string
          invitation_id: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: NonNullable<Json>
          event: string
          id?: string
          invitation_id: string
          order_id: string
        }
        Update: {
          created_at?: string
          detail?: NonNullable<Json>
          event?: string
          id?: string
          invitation_id?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "upload_invitation_events_invitation_id_fkey"
            columns: ["invitation_id"]
            isOneToOne: false
            referencedRelation: "upload_invitations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "upload_invitation_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      upload_invitations: {
        Row: {
          completed_at: string | null
          completed_attempt_id: string | null
          created_at: string
          email_sent_at: string | null
          expires_at: string
          id: string
          issued_by: string | null
          opened_at: string | null
          order_id: string
          reason: string
          revoked_at: string | null
          status: string
          token_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completed_attempt_id?: string | null
          created_at?: string
          email_sent_at?: string | null
          expires_at: string
          id?: string
          issued_by?: string | null
          opened_at?: string | null
          order_id: string
          reason: string
          revoked_at?: string | null
          status?: string
          token_hash: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          completed_attempt_id?: string | null
          created_at?: string
          email_sent_at?: string | null
          expires_at?: string
          id?: string
          issued_by?: string | null
          opened_at?: string | null
          order_id?: string
          reason?: string
          revoked_at?: string | null
          status?: string
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "upload_invitations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_order_delivery: {
        Args: {
          p_admin_id: string
          p_approved_at: string
          p_delivery_id: string
          p_expires_at: string
          p_kid: string
          p_nonce: string
          p_payload: string
          p_signature: string
        }
        Returns: Json
      }
      create_owner_test_order: {
        Args: {
          p_business_name: string
          p_created_by: string
          p_email: string
          p_name: string
          p_note: string
          p_package_name: string
          p_photograph_count: number
        }
        Returns: string
      }
      create_stripe_order: {
        Args: {
          p_amount_pence: number
          p_business_name: string
          p_email: string
          p_name: string
          p_note: string
          p_package_name: string
          p_payment_reference: string
          p_phone: string
          p_photograph_count: number
          p_session_id: string
        }
        Returns: string
      }
      customer_download_expiry: {
        Args: { p_order_id: string }
        Returns: string
      }
      download_link_base_days: {
        Args: { p_dispatched_at: string }
        Returns: number
      }
      download_link_expiry: {
        Args: { p_dispatched_at: string; p_order_id: string }
        Returns: string
      }
      download_link_protection: {
        Args: { p_delivery_id: string; p_order_id: string }
        Returns: string
      }
      engine_claim_nonce: { Args: { p_nonce: string }; Returns: boolean }
      engine_mark_dispatched: {
        Args: {
          p_delivery_version: string
          p_manifest_checksum: string
          p_masv_package_id: string
          p_masv_transfer_id: string
          p_nonce: string
          p_order_id: string
        }
        Returns: Json
      }
      engine_mark_downloaded: {
        Args: {
          p_delivery_version: string
          p_evidence: Json
          p_masv_package_id: string
          p_order_id: string
        }
        Returns: Json
      }
      engine_order_changes: {
        Args: {
          p_after_changed_at: string
          p_after_order_id: string
          p_limit: number
        }
        Returns: Json
      }
      engine_pending_decisions: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      engine_record_decision_outcome: {
        Args: {
          p_delivery_version: string
          p_nonce: string
          p_order_id: string
          p_outcome: string
          p_reason: string
        }
        Returns: Json
      }
      engine_record_download_link: {
        Args: {
          p_delivery_version: string
          p_link_id: string
          p_masv_package_id: string
          p_order_id: string
          p_url_ciphertext: string
          p_url_fingerprint: string
        }
        Returns: Json
      }
      engine_stage_delivery: {
        Args: {
          p_delivery_version: string
          p_manifest_checksum: string
          p_order_id: string
          p_order_reference: string
          p_photo_count: number
          p_qc: Json
          p_recipient_email: string
        }
        Returns: Json
      }
      erase_expired_download_links: {
        Args: { p_cutoff: string; p_limit: number }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      issue_upload_invitation: {
        Args: {
          p_expires_at: string
          p_issued_by: string
          p_order_id: string
          p_reason: string
          p_token_hash: string
        }
        Returns: string
      }
      link_photographer_account: {
        Args: { p_photographer_id: string }
        Returns: string
      }
      paid_storage_months: { Args: { p_order_id: string }; Returns: number }
      record_admin_retention_event: {
        Args: {
          p_admin_id: string
          p_kind: string
          p_note: string
          p_order_id: string
        }
        Returns: string
      }
      record_ai_objection: {
        Args: {
          p_actor_id: string
          p_objected: boolean
          p_order_id: string
          p_policy_version: string
        }
        Returns: string
      }
      record_download_page_open: {
        Args: { p_at: string; p_delivery_id: string }
        Returns: undefined
      }
      record_storage_extension: {
        Args: {
          p_amount_pence: number
          p_email: string
          p_livemode: boolean
          p_months: number
          p_occurred_at: string
          p_order_reference: string
          p_session_id: string
          p_stripe_event_id: string
        }
        Returns: string
      }
      record_storage_extension_outcome: {
        Args: {
          p_livemode: boolean
          p_occurred_at: string
          p_session_id: string
          p_status: string
          p_stripe_event_id: string
        }
        Returns: string
      }
      record_stripe_order_event: {
        Args: {
          p_full_refund: boolean
          p_kind: string
          p_livemode: boolean
          p_occurred_at: string
          p_payment_reference: string
          p_ref: string
          p_status: string
          p_stripe_event_id: string
        }
        Returns: string
      }
      record_stripe_payment_exception: {
        Args: {
          p_amount_pence: number
          p_currency: string
          p_event_id: string
          p_event_type: string
          p_livemode: boolean
          p_package_name: string
          p_reason: string
          p_session_id: string
        }
        Returns: undefined
      }
      record_terms_acceptance: {
        Args: {
          p_accepted_at: string
          p_dps_version: string
          p_order_id: string
          p_order_type: string
          p_outcome: string
          p_privacy_version: string
          p_reject_reason: string
          p_source: string
          p_stripe_event_id: string
          p_terms_version: string
        }
        Returns: string
      }
      record_upload_confirmation: {
        Args: {
          p_attempt_id: string
          p_completed_at: string
          p_outcome: string
        }
        Returns: string
      }
      reject_order_delivery: {
        Args: {
          p_admin_id: string
          p_delivery_id: string
          p_kid: string
          p_nonce: string
          p_payload: string
          p_reason: string
          p_rejected_at: string
          p_signature: string
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin"
      payment_status: "pending" | "paid" | "failed" | "refunded" | "waived_test"
      workflow_status:
        | "awaiting_file_upload"
        | "files_received"
        | "awaiting_editing"
        | "editing_in_progress"
        | "quality_control"
        | "ready_for_delivery"
        | "delivered"
        | "completed"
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
      app_role: ["admin"],
      payment_status: ["pending", "paid", "failed", "refunded", "waived_test"],
      workflow_status: [
        "awaiting_file_upload",
        "files_received",
        "awaiting_editing",
        "editing_in_progress",
        "quality_control",
        "ready_for_delivery",
        "delivered",
        "completed",
      ],
    },
  },
} as const
