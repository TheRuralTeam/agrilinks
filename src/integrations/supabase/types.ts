export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: '13.0.5';
  };
  public: {
    Tables: {
      admin_finance_viewers: {
        Row: {
          created_at: string;
          granted_by: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          granted_by: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          granted_by?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      admin_permissions: {
        Row: {
          granted_at: string | null;
          granted_by: string | null;
          id: string;
          permission: Database['public']['Enums']['admin_permission'];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          granted_at?: string | null;
          granted_by?: string | null;
          id?: string;
          permission: Database['public']['Enums']['admin_permission'];
          user_id: string;
        };
        Update: {
          granted_at?: string | null;
          granted_by?: string | null;
          id?: string;
          permission?: Database['public']['Enums']['admin_permission'];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'admin_permissions_granted_by_fkey';
            columns: ['granted_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'admin_permissions_granted_by_fkey';
            columns: ['granted_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'admin_permissions_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'admin_permissions_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      agent_approvals: {
        Row: {
          action_type: string;
          created_at: string;
          decided_at: string | null;
          decision_payload: Json | null;
          expires_at: string | null;
          id: string;
          reason: string | null;
          request_payload: NonNullable<Json>;
          requested_by: string | null;
          reviewed_by: string | null;
          status: string;
          task_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          action_type: string;
          created_at?: string;
          decided_at?: string | null;
          decision_payload?: Json | null;
          expires_at?: string | null;
          id?: string;
          reason?: string | null;
          request_payload?: NonNullable<Json>;
          requested_by?: string | null;
          reviewed_by?: string | null;
          status?: string;
          task_id: string;
          updated_at?: string;
        };
        Update: {
          action_type?: string;
          created_at?: string;
          decided_at?: string | null;
          decision_payload?: Json | null;
          expires_at?: string | null;
          id?: string;
          reason?: string | null;
          request_payload?: NonNullable<Json>;
          requested_by?: string | null;
          reviewed_by?: string | null;
          status?: string;
          task_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'agent_approvals_task_id_fkey';
            columns: ['task_id'];
            isOneToOne: false;
            referencedRelation: 'agent_tasks';
            referencedColumns: ['id'];
          },
        ];
      };
      agent_events: {
        Row: {
          actor_id: string | null;
          actor_type: string;
          created_at: string;
          event_type: string;
          id: number;
          payload: NonNullable<Json>;
          task_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          actor_type: string;
          created_at?: string;
          event_type: string;
          id?: never;
          payload?: NonNullable<Json>;
          task_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          actor_type?: string;
          created_at?: string;
          event_type?: string;
          id?: never;
          payload?: NonNullable<Json>;
          task_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'agent_events_task_id_fkey';
            columns: ['task_id'];
            isOneToOne: false;
            referencedRelation: 'agent_tasks';
            referencedColumns: ['id'];
          },
        ];
      };
      agent_referrals: {
        Row: {
          agent_id: string;
          created_at: string | null;
          id: string;
          points: number;
          referred_user_id: string;
        };
        ComputedFields: never;
        Insert: {
          agent_id: string;
          created_at?: string | null;
          id?: string;
          points?: number;
          referred_user_id: string;
        };
        Update: {
          agent_id?: string;
          created_at?: string | null;
          id?: string;
          points?: number;
          referred_user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'agent_referrals_agent_id_fkey';
            columns: ['agent_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agent_referrals_agent_id_fkey';
            columns: ['agent_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agent_referrals_referred_user_id_fkey';
            columns: ['referred_user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agent_referrals_referred_user_id_fkey';
            columns: ['referred_user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_agent_referrals_agent';
            columns: ['agent_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_agent_referrals_agent';
            columns: ['agent_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_agent_referrals_referred_user';
            columns: ['referred_user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_agent_referrals_referred_user';
            columns: ['referred_user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      agent_tasks: {
        Row: {
          assigned_agent: string | null;
          attempt_count: number;
          autonomy_mode: string;
          available_at: string;
          completed_at: string | null;
          created_at: string;
          error_code: string | null;
          id: string;
          idempotency_key: string | null;
          input_payload: NonNullable<Json>;
          locked_at: string | null;
          priority: number;
          requested_by: string | null;
          result_payload: Json | null;
          risk_level: string;
          status: string;
          subject_id: string | null;
          subject_type: string | null;
          task_type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_agent?: string | null;
          attempt_count?: number;
          autonomy_mode?: string;
          available_at?: string;
          completed_at?: string | null;
          created_at?: string;
          error_code?: string | null;
          id?: string;
          idempotency_key?: string | null;
          input_payload?: NonNullable<Json>;
          locked_at?: string | null;
          priority?: number;
          requested_by?: string | null;
          result_payload?: Json | null;
          risk_level?: string;
          status?: string;
          subject_id?: string | null;
          subject_type?: string | null;
          task_type: string;
          updated_at?: string;
        };
        Update: {
          assigned_agent?: string | null;
          attempt_count?: number;
          autonomy_mode?: string;
          available_at?: string;
          completed_at?: string | null;
          created_at?: string;
          error_code?: string | null;
          id?: string;
          idempotency_key?: string | null;
          input_payload?: NonNullable<Json>;
          locked_at?: string | null;
          priority?: number;
          requested_by?: string | null;
          result_payload?: Json | null;
          risk_level?: string;
          status?: string;
          subject_id?: string | null;
          subject_type?: string | null;
          task_type?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      agrilink_ad_events: {
        Row: {
          actor_id: string | null;
          ad_id: string;
          created_at: string;
          event_day: string;
          event_type: string;
          id: string;
          visitor_token: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          ad_id: string;
          created_at?: string;
          event_day?: string;
          event_type: string;
          id?: string;
          visitor_token?: string | null;
        };
        Update: {
          actor_id?: string | null;
          ad_id?: string;
          created_at?: string;
          event_day?: string;
          event_type?: string;
          id?: string;
          visitor_token?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'agrilink_ad_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agrilink_ad_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agrilink_ad_events_ad_id_fkey';
            columns: ['ad_id'];
            isOneToOne: false;
            referencedRelation: 'agrilink_ads';
            referencedColumns: ['id'];
          },
        ];
      };
      agrilink_ad_ratings: {
        Row: {
          ad_id: string;
          created_at: string;
          rating: number;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          ad_id: string;
          created_at?: string;
          rating: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          ad_id?: string;
          created_at?: string;
          rating?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'agrilink_ad_ratings_ad_id_fkey';
            columns: ['ad_id'];
            isOneToOne: false;
            referencedRelation: 'agrilink_ads';
            referencedColumns: ['id'];
          },
        ];
      };
      agrilink_ads: {
        Row: {
          ad_category: string;
          advertiser_name: string | null;
          audience_roles: string[];
          created_at: string;
          created_by: string;
          description: string;
          display_mode: string;
          display_side: string;
          ends_at: string | null;
          id: string;
          image_urls: string[];
          rating_average: number;
          rating_count: number;
          rating_sum: number;
          starts_at: string | null;
          status: string;
          target_url: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          ad_category?: string;
          advertiser_name?: string | null;
          audience_roles?: string[];
          created_at?: string;
          created_by: string;
          description: string;
          display_mode?: string;
          display_side?: string;
          ends_at?: string | null;
          id?: string;
          image_urls: string[];
          rating_average?: number;
          rating_count?: number;
          rating_sum?: number;
          starts_at?: string | null;
          status?: string;
          target_url: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          ad_category?: string;
          advertiser_name?: string | null;
          audience_roles?: string[];
          created_at?: string;
          created_by?: string;
          description?: string;
          display_mode?: string;
          display_side?: string;
          ends_at?: string | null;
          id?: string;
          image_urls?: string[];
          rating_average?: number;
          rating_count?: number;
          rating_sum?: number;
          starts_at?: string | null;
          status?: string;
          target_url?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      api_rate_limits: {
        Row: {
          bucket_key: string;
          request_count: number;
          updated_at: string;
          window_started: string;
        };
        ComputedFields: never;
        Insert: {
          bucket_key: string;
          request_count?: number;
          updated_at?: string;
          window_started?: string;
        };
        Update: {
          bucket_key?: string;
          request_count?: number;
          updated_at?: string;
          window_started?: string;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: {
          action: string;
          details: Json | null;
          event_type: string | null;
          id: string;
          ip_address: string | null;
          log_time: string | null;
          user_email: string | null;
          user_id: string;
          user_type: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          details?: Json | null;
          event_type?: string | null;
          id?: string;
          ip_address?: string | null;
          log_time?: string | null;
          user_email?: string | null;
          user_id: string;
          user_type?: string | null;
        };
        Update: {
          action?: string;
          details?: Json | null;
          event_type?: string | null;
          id?: string;
          ip_address?: string | null;
          log_time?: string | null;
          user_email?: string | null;
          user_id?: string;
          user_type?: string | null;
        };
        Relationships: [];
      };
      authorized_payment_reconciliations: {
        Row: {
          bank_credit_reference: string;
          buyer_id: string;
          buyer_transfer_reference: string;
          credited_amount: number;
          credited_at: string;
          currency: string;
          evidence_reference: string;
          id: string;
          payment_intent_id: string;
          recipient_id: string;
          reconciled_at: string;
          reviewer_id: string;
          reviewer_note: string | null;
        };
        ComputedFields: never;
        Insert: {
          bank_credit_reference: string;
          buyer_id: string;
          buyer_transfer_reference: string;
          credited_amount: number;
          credited_at: string;
          currency: string;
          evidence_reference: string;
          id?: string;
          payment_intent_id: string;
          recipient_id: string;
          reconciled_at?: string;
          reviewer_id: string;
          reviewer_note?: string | null;
        };
        Update: {
          bank_credit_reference?: string;
          buyer_id?: string;
          buyer_transfer_reference?: string;
          credited_amount?: number;
          credited_at?: string;
          currency?: string;
          evidence_reference?: string;
          id?: string;
          payment_intent_id?: string;
          recipient_id?: string;
          reconciled_at?: string;
          reviewer_id?: string;
          reviewer_note?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'authorized_payment_reconciliations_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: true;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'authorized_payment_reconciliations_recipient_id_fkey';
            columns: ['recipient_id'];
            isOneToOne: false;
            referencedRelation: 'payment_authorized_recipients';
            referencedColumns: ['id'];
          },
        ];
      };
      chat_attachment_deletion_queue: {
        Row: {
          attempts: number;
          bucket_id: string;
          completed_at: string | null;
          conversation_id: string;
          created_at: string;
          id: string;
          last_error: string | null;
          locked_at: string | null;
          message_id: string;
          object_paths: string[];
          requested_by: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          bucket_id?: string;
          completed_at?: string | null;
          conversation_id: string;
          created_at?: string;
          id?: string;
          last_error?: string | null;
          locked_at?: string | null;
          message_id: string;
          object_paths?: string[];
          requested_by: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          bucket_id?: string;
          completed_at?: string | null;
          conversation_id?: string;
          created_at?: string;
          id?: string;
          last_error?: string | null;
          locked_at?: string | null;
          message_id?: string;
          object_paths?: string[];
          requested_by?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'chat_attachment_deletion_queue_conversation_id_fkey';
            columns: ['conversation_id'];
            isOneToOne: false;
            referencedRelation: 'conversations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'chat_attachment_deletion_queue_message_id_fkey';
            columns: ['message_id'];
            isOneToOne: true;
            referencedRelation: 'messages';
            referencedColumns: ['id'];
          },
        ];
      };
      chat_encryption_keys: {
        Row: {
          key_version: number;
          public_key: NonNullable<Json>;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          key_version?: number;
          public_key: NonNullable<Json>;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          key_version?: number;
          public_key?: NonNullable<Json>;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      chat_message_hidden: {
        Row: {
          hidden_at: string;
          message_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          hidden_at?: string;
          message_id: string;
          user_id: string;
        };
        Update: {
          hidden_at?: string;
          message_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'chat_message_hidden_message_id_fkey';
            columns: ['message_id'];
            isOneToOne: false;
            referencedRelation: 'messages';
            referencedColumns: ['id'];
          },
        ];
      };
      chat_presence: {
        Row: {
          last_seen_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          last_seen_at?: string;
          user_id: string;
        };
        Update: {
          last_seen_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      comment_likes: {
        Row: {
          comment_id: string;
          created_at: string;
          id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          comment_id: string;
          created_at?: string;
          id?: string;
          user_id: string;
        };
        Update: {
          comment_id?: string;
          created_at?: string;
          id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'comment_likes_comment_id_fkey';
            columns: ['comment_id'];
            isOneToOne: false;
            referencedRelation: 'product_comments';
            referencedColumns: ['id'];
          },
        ];
      };
      comment_replies: {
        Row: {
          comment_id: string;
          created_at: string;
          id: string;
          reply_text: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          comment_id: string;
          created_at?: string;
          id?: string;
          reply_text: string;
          user_id: string;
        };
        Update: {
          comment_id?: string;
          created_at?: string;
          id?: string;
          reply_text?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'comment_replies_comment_id_fkey';
            columns: ['comment_id'];
            isOneToOne: false;
            referencedRelation: 'product_comments';
            referencedColumns: ['id'];
          },
        ];
      };
      commissions: {
        Row: {
          amount: number;
          commission_role: string | null;
          created_at: string;
          gross_amount: number | null;
          id: string;
          net_amount: number | null;
          payment_intent_id: string | null;
          percentage: number;
          pre_order_id: string | null;
          settled_at: string | null;
          settlement_status: string;
          transaction_id: string | null;
          type: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          commission_role?: string | null;
          created_at?: string;
          gross_amount?: number | null;
          id?: string;
          net_amount?: number | null;
          payment_intent_id?: string | null;
          percentage: number;
          pre_order_id?: string | null;
          settled_at?: string | null;
          settlement_status?: string;
          transaction_id?: string | null;
          type: string;
          user_id: string;
        };
        Update: {
          amount?: number;
          commission_role?: string | null;
          created_at?: string;
          gross_amount?: number | null;
          id?: string;
          net_amount?: number | null;
          payment_intent_id?: string | null;
          percentage?: number;
          pre_order_id?: string | null;
          settled_at?: string | null;
          settlement_status?: string;
          transaction_id?: string | null;
          type?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'commissions_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: false;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'commissions_pre_order_id_fkey';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'commissions_transaction_id_fkey';
            columns: ['transaction_id'];
            isOneToOne: false;
            referencedRelation: 'transactions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_commissions_transaction';
            columns: ['transaction_id'];
            isOneToOne: false;
            referencedRelation: 'transactions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_commissions_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_commissions_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      conversations: {
        Row: {
          avatar: string | null;
          created_at: string | null;
          id: string;
          last_message: string | null;
          last_timestamp: string | null;
          participant_id: string | null;
          peer_user_id: string | null;
          title: string;
          unread_count: number | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          avatar?: string | null;
          created_at?: string | null;
          id?: string;
          last_message?: string | null;
          last_timestamp?: string | null;
          participant_id?: string | null;
          peer_user_id?: string | null;
          title: string;
          unread_count?: number | null;
          user_id: string;
        };
        Update: {
          avatar?: string | null;
          created_at?: string | null;
          id?: string;
          last_message?: string | null;
          last_timestamp?: string | null;
          participant_id?: string | null;
          peer_user_id?: string | null;
          title?: string;
          unread_count?: number | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_conversations_participant';
            columns: ['participant_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_conversations_participant';
            columns: ['participant_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_conversations_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_conversations_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      delivery_tracking: {
        Row: {
          assigned_at: string;
          assistant_id: string;
          created_at: string;
          delivered_at: string | null;
          id: string;
          in_transit_at: string | null;
          notes: string | null;
          order_id: string;
          pickup_at: string | null;
          status: string;
          total_duration_minutes: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_at?: string;
          assistant_id: string;
          created_at?: string;
          delivered_at?: string | null;
          id?: string;
          in_transit_at?: string | null;
          notes?: string | null;
          order_id: string;
          pickup_at?: string | null;
          status?: string;
          total_duration_minutes?: number | null;
          updated_at?: string;
        };
        Update: {
          assigned_at?: string;
          assistant_id?: string;
          created_at?: string;
          delivered_at?: string | null;
          id?: string;
          in_transit_at?: string | null;
          notes?: string | null;
          order_id?: string;
          pickup_at?: string | null;
          status?: string;
          total_duration_minutes?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'delivery_tracking_assistant_id_fkey';
            columns: ['assistant_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_tracking_assistant_id_fkey';
            columns: ['assistant_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_tracking_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
        ];
      };
      digital_contracts: {
        Row: {
          admin_notes: string | null;
          agent_id: string | null;
          approved_at: string | null;
          approved_by: string | null;
          buyer_id: string | null;
          conditions: string | null;
          created_at: string;
          currency: string;
          delivery_terms: string | null;
          driver_id: string | null;
          id: string;
          price: number | null;
          product_name: string;
          quantity: number | null;
          requested_by: string;
          source_id: string;
          source_type: string;
          status: string;
          supplier_id: string | null;
          unit: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          admin_notes?: string | null;
          agent_id?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          buyer_id?: string | null;
          conditions?: string | null;
          created_at?: string;
          currency?: string;
          delivery_terms?: string | null;
          driver_id?: string | null;
          id?: string;
          price?: number | null;
          product_name: string;
          quantity?: number | null;
          requested_by: string;
          source_id: string;
          source_type: string;
          status?: string;
          supplier_id?: string | null;
          unit?: string;
          updated_at?: string;
        };
        Update: {
          admin_notes?: string | null;
          agent_id?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          buyer_id?: string | null;
          conditions?: string | null;
          created_at?: string;
          currency?: string;
          delivery_terms?: string | null;
          driver_id?: string | null;
          id?: string;
          price?: number | null;
          product_name?: string;
          quantity?: number | null;
          requested_by?: string;
          source_id?: string;
          source_type?: string;
          status?: string;
          supplier_id?: string | null;
          unit?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'digital_contracts_agent_id_fkey';
            columns: ['agent_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_agent_id_fkey';
            columns: ['agent_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_approved_by_fkey';
            columns: ['approved_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_approved_by_fkey';
            columns: ['approved_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_requested_by_fkey';
            columns: ['requested_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_requested_by_fkey';
            columns: ['requested_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'digital_contracts_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      driver_license_reviews: {
        Row: {
          actor_id: string;
          back_document_path: string | null;
          created_at: string;
          driver_id: string;
          expires_at_snapshot: string;
          front_document_path: string | null;
          id: string;
          license_categories_snapshot: string[];
          license_number_snapshot: string;
          new_status: string;
          notes: string | null;
          previous_status: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          back_document_path?: string | null;
          created_at?: string;
          driver_id: string;
          expires_at_snapshot: string;
          front_document_path?: string | null;
          id?: string;
          license_categories_snapshot: string[];
          license_number_snapshot: string;
          new_status: string;
          notes?: string | null;
          previous_status?: string | null;
        };
        Update: {
          actor_id?: string;
          back_document_path?: string | null;
          created_at?: string;
          driver_id?: string;
          expires_at_snapshot?: string;
          front_document_path?: string | null;
          id?: string;
          license_categories_snapshot?: string[];
          license_number_snapshot?: string;
          new_status?: string;
          notes?: string | null;
          previous_status?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'driver_license_reviews_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'driver_license_reviews_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      driver_licenses: {
        Row: {
          back_document_path: string | null;
          created_at: string;
          driver_id: string;
          expires_at: string;
          front_document_path: string | null;
          issued_at: string;
          issuing_authority: string;
          license_categories: string[];
          license_number: string;
          review_notes: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          submitted_at: string | null;
          updated_at: string;
          verification_status: string;
        };
        ComputedFields: never;
        Insert: {
          back_document_path?: string | null;
          created_at?: string;
          driver_id: string;
          expires_at: string;
          front_document_path?: string | null;
          issued_at: string;
          issuing_authority: string;
          license_categories?: string[];
          license_number: string;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          submitted_at?: string | null;
          updated_at?: string;
          verification_status?: string;
        };
        Update: {
          back_document_path?: string | null;
          created_at?: string;
          driver_id?: string;
          expires_at?: string;
          front_document_path?: string | null;
          issued_at?: string;
          issuing_authority?: string;
          license_categories?: string[];
          license_number?: string;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          submitted_at?: string | null;
          updated_at?: string;
          verification_status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'driver_licenses_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: true;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'driver_licenses_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: true;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      driver_vehicle_reviews: {
        Row: {
          actor_id: string;
          created_at: string;
          id: string;
          new_status: string;
          notes: string | null;
          previous_status: string | null;
          vehicle_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          created_at?: string;
          id?: string;
          new_status: string;
          notes?: string | null;
          previous_status?: string | null;
          vehicle_id: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          id?: string;
          new_status?: string;
          notes?: string | null;
          previous_status?: string | null;
          vehicle_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'driver_vehicle_reviews_vehicle_id_fkey';
            columns: ['vehicle_id'];
            isOneToOne: false;
            referencedRelation: 'driver_vehicles';
            referencedColumns: ['id'];
          },
        ];
      };
      driver_vehicles: {
        Row: {
          body_condition: string;
          brakes_ok: boolean;
          capacity_kg: number;
          color: string;
          condition_notes: string;
          created_at: string;
          driver_id: string;
          id: string;
          inspection_document_path: string | null;
          inspection_valid_until: string | null;
          insurance_document_path: string | null;
          insurance_valid_until: string | null;
          is_active: boolean;
          lights_ok: boolean;
          maintenance_valid_until: string | null;
          make: string;
          manufacture_year: number | null;
          model: string;
          photo_paths: string[];
          plate_number: string;
          registration_document_number: string | null;
          registration_document_path: string | null;
          review_notes: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          tires_ok: boolean;
          updated_at: string;
          vehicle_type: string;
          verification_status: string;
        };
        ComputedFields: never;
        Insert: {
          body_condition: string;
          brakes_ok: boolean;
          capacity_kg: number;
          color: string;
          condition_notes: string;
          created_at?: string;
          driver_id: string;
          id?: string;
          inspection_document_path?: string | null;
          inspection_valid_until?: string | null;
          insurance_document_path?: string | null;
          insurance_valid_until?: string | null;
          is_active?: boolean;
          lights_ok: boolean;
          maintenance_valid_until?: string | null;
          make: string;
          manufacture_year?: number | null;
          model: string;
          photo_paths?: string[];
          plate_number: string;
          registration_document_number?: string | null;
          registration_document_path?: string | null;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          tires_ok: boolean;
          updated_at?: string;
          vehicle_type: string;
          verification_status?: string;
        };
        Update: {
          body_condition?: string;
          brakes_ok?: boolean;
          capacity_kg?: number;
          color?: string;
          condition_notes?: string;
          created_at?: string;
          driver_id?: string;
          id?: string;
          inspection_document_path?: string | null;
          inspection_valid_until?: string | null;
          insurance_document_path?: string | null;
          insurance_valid_until?: string | null;
          is_active?: boolean;
          lights_ok?: boolean;
          maintenance_valid_until?: string | null;
          make?: string;
          manufacture_year?: number | null;
          model?: string;
          photo_paths?: string[];
          plate_number?: string;
          registration_document_number?: string | null;
          registration_document_path?: string | null;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          tires_ok?: boolean;
          updated_at?: string;
          vehicle_type?: string;
          verification_status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'driver_vehicles_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'driver_vehicles_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      email_outbox: {
        Row: {
          attempts: number;
          available_at: string;
          created_at: string;
          dedupe_key: string;
          id: string;
          last_error: string | null;
          locked_at: string | null;
          payload: NonNullable<Json>;
          priority: number;
          provider_id: string | null;
          recipient: string;
          scheduled_at: string;
          sent_at: string | null;
          status: string;
          subject: string;
          template: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          available_at?: string;
          created_at?: string;
          dedupe_key: string;
          id?: string;
          last_error?: string | null;
          locked_at?: string | null;
          payload?: NonNullable<Json>;
          priority?: number;
          provider_id?: string | null;
          recipient: string;
          scheduled_at?: string;
          sent_at?: string | null;
          status?: string;
          subject: string;
          template?: string;
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          available_at?: string;
          created_at?: string;
          dedupe_key?: string;
          id?: string;
          last_error?: string | null;
          locked_at?: string | null;
          payload?: NonNullable<Json>;
          priority?: number;
          provider_id?: string | null;
          recipient?: string;
          scheduled_at?: string;
          sent_at?: string | null;
          status?: string;
          subject?: string;
          template?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      email_verification_codes: {
        Row: {
          code: string;
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          user_id: string;
          verified: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          email: string;
          expires_at: string;
          id?: string;
          user_id: string;
          verified?: boolean | null;
        };
        Update: {
          code?: string;
          created_at?: string;
          email?: string;
          expires_at?: string;
          id?: string;
          user_id?: string;
          verified?: boolean | null;
        };
        Relationships: [];
      };
      fichas_recebimento: {
        Row: {
          created_at: string | null;
          descricao_final: string | null;
          embalagem: string | null;
          id: string;
          locais_entrega: Json | null;
          nome_ficha: string;
          observacoes: string | null;
          produto: string;
          qualidade: string | null;
          telefone: string | null;
          tipo_negocio: string;
          transporte: string | null;
          updated_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          descricao_final?: string | null;
          embalagem?: string | null;
          id?: string;
          locais_entrega?: Json | null;
          nome_ficha: string;
          observacoes?: string | null;
          produto: string;
          qualidade?: string | null;
          telefone?: string | null;
          tipo_negocio: string;
          transporte?: string | null;
          updated_at?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string | null;
          descricao_final?: string | null;
          embalagem?: string | null;
          id?: string;
          locais_entrega?: Json | null;
          nome_ficha?: string;
          observacoes?: string | null;
          produto?: string;
          qualidade?: string | null;
          telefone?: string | null;
          tipo_negocio?: string;
          transporte?: string | null;
          updated_at?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      financial_receipt_archives: {
        Row: {
          created_at: string;
          created_by: string;
          entity_id: string;
          id: string;
          receipt_type: string;
          sha256: string;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          entity_id: string;
          id?: string;
          receipt_type: string;
          sha256: string;
          storage_path: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          entity_id?: string;
          id?: string;
          receipt_type?: string;
          sha256?: string;
          storage_path?: string;
        };
        Relationships: [];
      };
      freight_delivery_evidence: {
        Row: {
          accuracy_m: number | null;
          created_at: string;
          delivered_at: string;
          driver_id: string;
          freight_load_id: string;
          id: string;
          latitude: number;
          longitude: number;
          photo_path: string;
          recipient_name: string;
          signature_path: string;
        };
        ComputedFields: never;
        Insert: {
          accuracy_m?: number | null;
          created_at?: string;
          delivered_at?: string;
          driver_id: string;
          freight_load_id: string;
          id?: string;
          latitude: number;
          longitude: number;
          photo_path: string;
          recipient_name: string;
          signature_path: string;
        };
        Update: {
          accuracy_m?: number | null;
          created_at?: string;
          delivered_at?: string;
          driver_id?: string;
          freight_load_id?: string;
          id?: string;
          latitude?: number;
          longitude?: number;
          photo_path?: string;
          recipient_name?: string;
          signature_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_delivery_evidence_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_delivery_evidence_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_delivery_evidence_freight_load_id_fkey';
            columns: ['freight_load_id'];
            isOneToOne: true;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_handover_evidence: {
        Row: {
          accuracy_m: number | null;
          condition_notes: string | null;
          created_at: string;
          driver_acknowledged_at: string | null;
          driver_id: string;
          freight_load_id: string;
          id: string;
          latitude: number | null;
          longitude: number | null;
          photo_path: string;
          product_quantity_kg: number;
          recipient_name: string;
          supplier_id: string;
          supplier_signature_path: string;
          supplier_submitted_at: string;
          vehicle_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          accuracy_m?: number | null;
          condition_notes?: string | null;
          created_at?: string;
          driver_acknowledged_at?: string | null;
          driver_id: string;
          freight_load_id: string;
          id?: string;
          latitude?: number | null;
          longitude?: number | null;
          photo_path: string;
          product_quantity_kg: number;
          recipient_name: string;
          supplier_id: string;
          supplier_signature_path: string;
          supplier_submitted_at?: string;
          vehicle_id?: string | null;
        };
        Update: {
          accuracy_m?: number | null;
          condition_notes?: string | null;
          created_at?: string;
          driver_acknowledged_at?: string | null;
          driver_id?: string;
          freight_load_id?: string;
          id?: string;
          latitude?: number | null;
          longitude?: number | null;
          photo_path?: string;
          product_quantity_kg?: number;
          recipient_name?: string;
          supplier_id?: string;
          supplier_signature_path?: string;
          supplier_submitted_at?: string;
          vehicle_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_handover_evidence_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_handover_evidence_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_handover_evidence_freight_load_id_fkey';
            columns: ['freight_load_id'];
            isOneToOne: true;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_handover_evidence_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_handover_evidence_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_handover_evidence_vehicle_id_fkey';
            columns: ['vehicle_id'];
            isOneToOne: false;
            referencedRelation: 'driver_vehicles';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_load_events: {
        Row: {
          actor_id: string;
          created_at: string;
          event_type: string;
          freight_load_id: string;
          id: number;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          created_at?: string;
          event_type: string;
          freight_load_id: string;
          id?: never;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          event_type?: string;
          freight_load_id?: string;
          id?: never;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_load_events_freight_load_id_fkey';
            columns: ['freight_load_id'];
            isOneToOne: false;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_load_location_history: {
        Row: {
          accuracy_m: number | null;
          captured_at: string | null;
          client_event_id: string | null;
          client_sample_id: string | null;
          device_id: string | null;
          device_sequence: number | null;
          freight_load_id: string;
          heading_deg: number | null;
          id: string;
          latitude: number;
          longitude: number;
          received_at: string;
          recorded_at: string;
          speed_mps: number | null;
        };
        ComputedFields: never;
        Insert: {
          accuracy_m?: number | null;
          captured_at?: string | null;
          client_event_id?: string | null;
          client_sample_id?: string | null;
          device_id?: string | null;
          device_sequence?: number | null;
          freight_load_id: string;
          heading_deg?: number | null;
          id?: string;
          latitude: number;
          longitude: number;
          received_at?: string;
          recorded_at?: string;
          speed_mps?: number | null;
        };
        Update: {
          accuracy_m?: number | null;
          captured_at?: string | null;
          client_event_id?: string | null;
          client_sample_id?: string | null;
          device_id?: string | null;
          device_sequence?: number | null;
          freight_load_id?: string;
          heading_deg?: number | null;
          id?: string;
          latitude?: number;
          longitude?: number;
          received_at?: string;
          recorded_at?: string;
          speed_mps?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_load_location_history_freight_load_id_fkey';
            columns: ['freight_load_id'];
            isOneToOne: false;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_load_locations: {
        Row: {
          accuracy_m: number | null;
          captured_at: string;
          freight_load_id: string;
          heading_deg: number | null;
          latitude: number;
          longitude: number;
          received_at: string;
          recorded_at: string;
          sampled_at: string;
          speed_mps: number | null;
        };
        ComputedFields: never;
        Insert: {
          accuracy_m?: number | null;
          captured_at?: string;
          freight_load_id: string;
          heading_deg?: number | null;
          latitude: number;
          longitude: number;
          received_at?: string;
          recorded_at?: string;
          sampled_at?: string;
          speed_mps?: number | null;
        };
        Update: {
          accuracy_m?: number | null;
          captured_at?: string;
          freight_load_id?: string;
          heading_deg?: number | null;
          latitude?: number;
          longitude?: number;
          received_at?: string;
          recorded_at?: string;
          sampled_at?: string;
          speed_mps?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_load_locations_freight_load_id_fkey';
            columns: ['freight_load_id'];
            isOneToOne: true;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_load_proposal_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_type: string;
          freight_load_id: string;
          id: string;
          metadata: NonNullable<Json>;
          proposal_id: string;
          revision: number;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_type: string;
          freight_load_id: string;
          id?: string;
          metadata?: NonNullable<Json>;
          proposal_id: string;
          revision: number;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_type?: string;
          freight_load_id?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          proposal_id?: string;
          revision?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_load_proposal_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposal_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposal_events_freight_load_id_fkey';
            columns: ['freight_load_id'];
            isOneToOne: false;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposal_events_proposal_id_fkey';
            columns: ['proposal_id'];
            isOneToOne: false;
            referencedRelation: 'freight_load_proposals';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_load_proposals: {
        Row: {
          buyer_id: string;
          created_at: string;
          currency: string;
          destination_label: string;
          driver_commitment_confirmed_at: string;
          driver_display_name: string;
          driver_id: string;
          freight_load_id: string;
          id: string;
          origin_label: string;
          pre_order_id: string;
          price: number;
          price_method: string;
          product_name: string;
          pickup_window_start: string | null;
          pickup_window_end: string | null;
          resolved_destination_lat: number | null;
          resolved_destination_lng: number | null;
          resolved_origin_lat: number | null;
          resolved_origin_lng: number | null;
          revision: number;
          route_distance_km: number | null;
          route_duration_minutes: number | null;
          selected_at: string | null;
          snapped_destination_lat: number | null;
          snapped_destination_lng: number | null;
          snapped_origin_lat: number | null;
          snapped_origin_lng: number | null;
          status: string;
          supplier_id: string;
          supplier_responded_at: string | null;
          updated_at: string;
          vehicle_display_name: string;
          vehicle_id: string | null;
          weight_kg: number;
        };
        ComputedFields: never;
        Insert: {
          buyer_id: string;
          created_at?: string;
          currency?: string;
          destination_label: string;
          driver_commitment_confirmed_at: string;
          driver_display_name: string;
          driver_id: string;
          freight_load_id: string;
          id?: string;
          origin_label: string;
          pre_order_id: string;
          price: number;
          price_method: string;
          product_name: string;
          pickup_window_start?: string | null;
          pickup_window_end?: string | null;
          resolved_destination_lat?: number | null;
          resolved_destination_lng?: number | null;
          resolved_origin_lat?: number | null;
          resolved_origin_lng?: number | null;
          revision?: number;
          route_distance_km?: number | null;
          route_duration_minutes?: number | null;
          selected_at?: string | null;
          snapped_destination_lat?: number | null;
          snapped_destination_lng?: number | null;
          snapped_origin_lat?: number | null;
          snapped_origin_lng?: number | null;
          status?: string;
          supplier_id: string;
          supplier_responded_at?: string | null;
          updated_at?: string;
          vehicle_display_name: string;
          vehicle_id?: string | null;
          weight_kg: number;
        };
        Update: {
          buyer_id?: string;
          created_at?: string;
          currency?: string;
          destination_label?: string;
          driver_commitment_confirmed_at?: string;
          driver_display_name?: string;
          driver_id?: string;
          freight_load_id?: string;
          id?: string;
          origin_label?: string;
          pre_order_id?: string;
          price?: number;
          price_method?: string;
          product_name?: string;
          pickup_window_start?: string | null;
          pickup_window_end?: string | null;
          resolved_destination_lat?: number | null;
          resolved_destination_lng?: number | null;
          resolved_origin_lat?: number | null;
          resolved_origin_lng?: number | null;
          revision?: number;
          route_distance_km?: number | null;
          route_duration_minutes?: number | null;
          selected_at?: string | null;
          snapped_destination_lat?: number | null;
          snapped_destination_lng?: number | null;
          snapped_origin_lat?: number | null;
          snapped_origin_lng?: number | null;
          status?: string;
          supplier_id?: string;
          supplier_responded_at?: string | null;
          updated_at?: string;
          vehicle_display_name?: string;
          vehicle_id?: string | null;
          weight_kg?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_load_proposals_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposals_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposals_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposals_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposals_freight_load_id_fkey';
            columns: ['freight_load_id'];
            isOneToOne: false;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposals_pre_order_id_fkey';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposals_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposals_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_load_proposals_vehicle_id_fkey';
            columns: ['vehicle_id'];
            isOneToOne: false;
            referencedRelation: 'driver_vehicles';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_loads: {
        Row: {
          accepted_at: string | null;
          buyer_id: string | null;
          buyer_quote_approved: boolean;
          buyer_receipt_confirmed_at: string | null;
          contract_id: string | null;
          created_at: string;
          created_by: string;
          currency: string;
          delivered_at: string | null;
          expected_arrival_at: string | null;
          destination_label: string;
          destination_lat: number | null;
          destination_lng: number | null;
          driver_arrived_at: string | null;
          driver_commitment_confirmed_at: string | null;
          driver_delivery_confirmed_at: string | null;
          driver_id: string | null;
          driver_offered_price: number | null;
          driver_pickup_confirmed_at: string | null;
          driver_price_method: string | null;
          driver_quote_status: string;
          id: string;
          in_transit_at: string | null;
          notes: string | null;
          offered_price: number | null;
          order_id: string | null;
          origin_label: string;
          origin_lat: number | null;
          origin_lng: number | null;
          pickup_date: string | null;
          pickup_window_start: string | null;
          pickup_window_end: string | null;
          schedule_buffer_before_minutes: number;
          schedule_buffer_after_minutes: number;
          schedule_updated_at: string | null;
          schedule_updated_by: string | null;
          pre_order_id: string | null;
          product_id: string | null;
          product_name: string;
          qr_token: string;
          route_distance_km: number | null;
          route_duration_minutes: number | null;
          status: string;
          supplier_handover_confirmed_at: string | null;
          supplier_id: string | null;
          supplier_quote_approved: boolean;
          updated_at: string;
          vehicle_id: string | null;
          weight_kg: number;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          buyer_id?: string | null;
          buyer_quote_approved?: boolean;
          buyer_receipt_confirmed_at?: string | null;
          contract_id?: string | null;
          created_at?: string;
          created_by: string;
          currency?: string;
          delivered_at?: string | null;
          expected_arrival_at?: string | null;
          destination_label: string;
          destination_lat?: number | null;
          destination_lng?: number | null;
          driver_arrived_at?: string | null;
          driver_commitment_confirmed_at?: string | null;
          driver_delivery_confirmed_at?: string | null;
          driver_id?: string | null;
          driver_offered_price?: number | null;
          driver_pickup_confirmed_at?: string | null;
          driver_price_method?: string | null;
          driver_quote_status?: string;
          id?: string;
          in_transit_at?: string | null;
          notes?: string | null;
          offered_price?: number | null;
          order_id?: string | null;
          origin_label: string;
          origin_lat?: number | null;
          origin_lng?: number | null;
          pickup_date?: string | null;
          pickup_window_start?: string | null;
          pickup_window_end?: string | null;
          schedule_buffer_before_minutes?: number;
          schedule_buffer_after_minutes?: number;
          schedule_updated_at?: string | null;
          schedule_updated_by?: string | null;
          pre_order_id?: string | null;
          product_id?: string | null;
          product_name: string;
          qr_token?: string;
          route_distance_km?: number | null;
          route_duration_minutes?: number | null;
          status?: string;
          supplier_handover_confirmed_at?: string | null;
          supplier_id?: string | null;
          supplier_quote_approved?: boolean;
          updated_at?: string;
          vehicle_id?: string | null;
          weight_kg?: number;
        };
        Update: {
          accepted_at?: string | null;
          buyer_id?: string | null;
          buyer_quote_approved?: boolean;
          buyer_receipt_confirmed_at?: string | null;
          contract_id?: string | null;
          created_at?: string;
          created_by?: string;
          currency?: string;
          delivered_at?: string | null;
          destination_label?: string;
          destination_lat?: number | null;
          destination_lng?: number | null;
          driver_arrived_at?: string | null;
          driver_commitment_confirmed_at?: string | null;
          driver_delivery_confirmed_at?: string | null;
          driver_id?: string | null;
          driver_offered_price?: number | null;
          driver_pickup_confirmed_at?: string | null;
          driver_price_method?: string | null;
          driver_quote_status?: string;
          id?: string;
          in_transit_at?: string | null;
          notes?: string | null;
          offered_price?: number | null;
          order_id?: string | null;
          origin_label?: string;
          origin_lat?: number | null;
          origin_lng?: number | null;
          pickup_date?: string | null;
          pickup_window_start?: string | null;
          pickup_window_end?: string | null;
          schedule_buffer_before_minutes?: number;
          schedule_buffer_after_minutes?: number;
          schedule_updated_at?: string | null;
          schedule_updated_by?: string | null;
          pre_order_id?: string | null;
          product_id?: string | null;
          product_name?: string;
          qr_token?: string;
          route_distance_km?: number | null;
          route_duration_minutes?: number | null;
          status?: string;
          supplier_handover_confirmed_at?: string | null;
          supplier_id?: string | null;
          supplier_quote_approved?: boolean;
          updated_at?: string;
          vehicle_id?: string | null;
          weight_kg?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_loads_contract_id_fkey';
            columns: ['contract_id'];
            isOneToOne: false;
            referencedRelation: 'digital_contracts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_loads_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_loads_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_loads_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_loads_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_loads_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_loads_pre_order_id_fkey';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_loads_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_loads_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_loads_vehicle_id_fkey';
            columns: ['vehicle_id'];
            isOneToOne: false;
            referencedRelation: 'driver_vehicles';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_pricing_settings: {
        Row: {
          base_fare_kz: number | null;
          category_multipliers: NonNullable<Json>;
          id: boolean;
          rate_per_100kg_kz: number | null;
          rate_per_km_kz: number | null;
          rate_per_km_per_100kg: number | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          base_fare_kz?: number | null;
          category_multipliers?: NonNullable<Json>;
          id?: boolean;
          rate_per_100kg_kz?: number | null;
          rate_per_km_kz?: number | null;
          rate_per_km_per_100kg?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          base_fare_kz?: number | null;
          category_multipliers?: NonNullable<Json>;
          id?: boolean;
          rate_per_100kg_kz?: number | null;
          rate_per_km_kz?: number | null;
          rate_per_km_per_100kg?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_pricing_settings_updated_by_fkey';
            columns: ['updated_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'freight_pricing_settings_updated_by_fkey';
            columns: ['updated_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_settlements: {
        Row: {
          agrilink_commission: number;
          confirmed_at: string;
          currency: string;
          driver_amount: number;
          driver_id: string;
          freight_load_id: string;
          gross_amount: number;
          id: string;
          paid_at: string | null;
          paid_by: string | null;
          payout_reference: string | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          agrilink_commission: number;
          confirmed_at?: string;
          currency?: string;
          driver_amount: number;
          driver_id: string;
          freight_load_id: string;
          gross_amount: number;
          id?: string;
          paid_at?: string | null;
          paid_by?: string | null;
          payout_reference?: string | null;
          status?: string;
        };
        Update: {
          agrilink_commission?: number;
          confirmed_at?: string;
          currency?: string;
          driver_amount?: number;
          driver_id?: string;
          freight_load_id?: string;
          gross_amount?: number;
          id?: string;
          paid_at?: string | null;
          paid_by?: string | null;
          payout_reference?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_settlements_freight_load_id_fkey';
            columns: ['freight_load_id'];
            isOneToOne: true;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
        ];
      };
      freight_tracking_locations: {
        Row: {
          driver_id: string;
          freight_load_id: string;
          id: number;
          latitude: number;
          longitude: number;
          recorded_at: string;
        };
        ComputedFields: never;
        Insert: {
          driver_id: string;
          freight_load_id: string;
          id?: never;
          latitude: number;
          longitude: number;
          recorded_at?: string;
        };
        Update: {
          driver_id?: string;
          freight_load_id?: string;
          id?: never;
          latitude?: number;
          longitude?: number;
          recorded_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'freight_tracking_locations_freight_load_id_fkey';
            columns: ['freight_load_id'];
            isOneToOne: false;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
        ];
      };
      futures_contracts: {
        Row: {
          admin_notes: string | null;
          agreed_price: number | null;
          buyer_id: string;
          buyer_signature_name: string | null;
          cancelled_at: string | null;
          created_at: string;
          currency: string;
          delivery_date: string;
          delivery_location: string | null;
          description: string | null;
          ficha_id: string | null;
          fulfilled_at: string | null;
          id: string;
          match_notes: string | null;
          municipality_id: string | null;
          packaging: string | null;
          penalty_percentage: number;
          producer_confirmed_at: string | null;
          producer_id: string | null;
          product_id: string | null;
          product_name: string;
          proposed_price: number;
          province_id: string | null;
          quality_specs: string | null;
          quantity: number;
          status: string;
          terms_accepted_at: string | null;
          terms_version: string;
          transport: string | null;
          unit: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          admin_notes?: string | null;
          agreed_price?: number | null;
          buyer_id: string;
          buyer_signature_name?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          currency?: string;
          delivery_date: string;
          delivery_location?: string | null;
          description?: string | null;
          ficha_id?: string | null;
          fulfilled_at?: string | null;
          id?: string;
          match_notes?: string | null;
          municipality_id?: string | null;
          packaging?: string | null;
          penalty_percentage?: number;
          producer_confirmed_at?: string | null;
          producer_id?: string | null;
          product_id?: string | null;
          product_name: string;
          proposed_price: number;
          province_id?: string | null;
          quality_specs?: string | null;
          quantity: number;
          status?: string;
          terms_accepted_at?: string | null;
          terms_version?: string;
          transport?: string | null;
          unit?: string;
          updated_at?: string;
        };
        Update: {
          admin_notes?: string | null;
          agreed_price?: number | null;
          buyer_id?: string;
          buyer_signature_name?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          currency?: string;
          delivery_date?: string;
          delivery_location?: string | null;
          description?: string | null;
          ficha_id?: string | null;
          fulfilled_at?: string | null;
          id?: string;
          match_notes?: string | null;
          municipality_id?: string | null;
          packaging?: string | null;
          penalty_percentage?: number;
          producer_confirmed_at?: string | null;
          producer_id?: string | null;
          product_id?: string | null;
          product_name?: string;
          proposed_price?: number;
          province_id?: string | null;
          quality_specs?: string | null;
          quantity?: number;
          status?: string;
          terms_accepted_at?: string | null;
          terms_version?: string;
          transport?: string | null;
          unit?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'futures_contracts_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'futures_contracts_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'futures_contracts_ficha_id_fkey';
            columns: ['ficha_id'];
            isOneToOne: false;
            referencedRelation: 'fichas_recebimento';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'futures_contracts_producer_id_fkey';
            columns: ['producer_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'futures_contracts_producer_id_fkey';
            columns: ['producer_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'futures_contracts_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'futures_contracts_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
        ];
      };
      green_point_order_items: {
        Row: {
          created_at: string;
          id: string;
          order_id: string;
          product_id: string;
          product_name: string;
          quantity: number;
          subtotal: number;
          unit: string;
          unit_price: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          order_id: string;
          product_id: string;
          product_name: string;
          quantity: number;
          subtotal: number;
          unit: string;
          unit_price: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          order_id?: string;
          product_id?: string;
          product_name?: string;
          quantity?: number;
          subtotal?: number;
          unit?: string;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'green_point_order_items_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'green_point_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'green_point_order_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'green_point_products';
            referencedColumns: ['id'];
          },
        ];
      };
      green_point_orders: {
        Row: {
          buyer_id: string;
          created_at: string;
          id: string;
          payment_method: string;
          pickup_date: string;
          point_id: string;
          status: string;
          total_amount: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          buyer_id: string;
          created_at?: string;
          id?: string;
          payment_method?: string;
          pickup_date: string;
          point_id: string;
          status?: string;
          total_amount: number;
          updated_at?: string;
        };
        Update: {
          buyer_id?: string;
          created_at?: string;
          id?: string;
          payment_method?: string;
          pickup_date?: string;
          point_id?: string;
          status?: string;
          total_amount?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'green_point_orders_point_id_fkey';
            columns: ['point_id'];
            isOneToOne: false;
            referencedRelation: 'green_points';
            referencedColumns: ['id'];
          },
        ];
      };
      green_point_products: {
        Row: {
          description: string | null;
          id: string;
          image_url: string | null;
          is_available: boolean;
          market_price: number;
          point_id: string;
          price: number;
          product_name: string;
          stock_quantity: number;
          unit: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          description?: string | null;
          id?: string;
          image_url?: string | null;
          is_available?: boolean;
          market_price: number;
          point_id: string;
          price: number;
          product_name: string;
          stock_quantity?: number;
          unit?: string;
          updated_at?: string;
        };
        Update: {
          description?: string | null;
          id?: string;
          image_url?: string | null;
          is_available?: boolean;
          market_price?: number;
          point_id?: string;
          price?: number;
          product_name?: string;
          stock_quantity?: number;
          unit?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'green_point_products_point_id_fkey';
            columns: ['point_id'];
            isOneToOne: false;
            referencedRelation: 'green_points';
            referencedColumns: ['id'];
          },
        ];
      };
      green_points: {
        Row: {
          address: string;
          created_at: string;
          id: string;
          is_active: boolean;
          location_lat: number | null;
          location_lng: number | null;
          municipality: string;
          name: string;
          phone: string | null;
          province: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          location_lat?: number | null;
          location_lng?: number | null;
          municipality: string;
          name: string;
          phone?: string | null;
          province: string;
          updated_at?: string;
        };
        Update: {
          address?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          location_lat?: number | null;
          location_lng?: number | null;
          municipality?: string;
          name?: string;
          phone?: string | null;
          province?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      legal_document_acceptances: {
        Row: {
          accepted_at: string;
          content_sha256: string;
          document_key: string;
          document_version_id: string;
          id: string;
          user_id: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string;
          content_sha256: string;
          document_key: string;
          document_version_id: string;
          id?: string;
          user_id: string;
          version: string;
        };
        Update: {
          accepted_at?: string;
          content_sha256?: string;
          document_key?: string;
          document_version_id?: string;
          id?: string;
          user_id?: string;
          version?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'legal_document_acceptances_document_version_id_fkey';
            columns: ['document_version_id'];
            isOneToOne: false;
            referencedRelation: 'legal_document_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      legal_document_versions: {
        Row: {
          body_markdown: string;
          content_sha256: string | null;
          created_at: string;
          document_key: string;
          id: string;
          legal_reviewed_at: string | null;
          legal_reviewed_by: string | null;
          published_at: string | null;
          status: string;
          title: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          body_markdown: string;
          content_sha256?: string | null;
          created_at?: string;
          document_key: string;
          id?: string;
          legal_reviewed_at?: string | null;
          legal_reviewed_by?: string | null;
          published_at?: string | null;
          status?: string;
          title: string;
          version: string;
        };
        Update: {
          body_markdown?: string;
          content_sha256?: string | null;
          created_at?: string;
          document_key?: string;
          id?: string;
          legal_reviewed_at?: string | null;
          legal_reviewed_by?: string | null;
          published_at?: string | null;
          status?: string;
          title?: string;
          version?: string;
        };
        Relationships: [];
      };
      map_geocoding_cache: {
        Row: {
          cached_at: string;
          query_key: string;
          results: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          cached_at?: string;
          query_key: string;
          results: NonNullable<Json>;
        };
        Update: {
          cached_at?: string;
          query_key?: string;
          results?: NonNullable<Json>;
        };
        Relationships: [];
      };
      map_geocoding_state: {
        Row: {
          last_requested_at: string | null;
          singleton: boolean;
        };
        ComputedFields: never;
        Insert: {
          last_requested_at?: string | null;
          singleton?: boolean;
        };
        Update: {
          last_requested_at?: string | null;
          singleton?: boolean;
        };
        Relationships: [];
      };
      market_prices: {
        Row: {
          created_at: string;
          created_by: string | null;
          date: string;
          id: string;
          market_location: string;
          market_type: string;
          price_change_pct: number;
          price_kz: number;
          product: string;
          published: boolean;
          unit: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          date?: string;
          id?: string;
          market_location: string;
          market_type?: string;
          price_change_pct?: number;
          price_kz: number;
          product: string;
          published?: boolean;
          unit?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          date?: string;
          id?: string;
          market_location?: string;
          market_type?: string;
          price_change_pct?: number;
          price_kz?: number;
          product?: string;
          published?: boolean;
          unit?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      marketplace_cart_orders: {
        Row: {
          created_at: string;
          delivery_location: string;
          destination_lat: number | null;
          destination_lng: number | null;
          freight_preference: string;
          id: string;
          idempotency_key: string;
          requested_delivery_date: string;
          status: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          delivery_location: string;
          destination_lat?: number | null;
          destination_lng?: number | null;
          freight_preference?: string;
          id?: string;
          idempotency_key: string;
          requested_delivery_date: string;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          delivery_location?: string;
          destination_lat?: number | null;
          destination_lng?: number | null;
          freight_preference?: string;
          id?: string;
          idempotency_key?: string;
          requested_delivery_date?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      marketplace_payment_terms: {
        Row: {
          configured_at: string;
          configured_by: string;
          freight_commission_rate: number;
          pre_order_id: string;
          supplier_commission_rate: number;
        };
        ComputedFields: never;
        Insert: {
          configured_at?: string;
          configured_by: string;
          freight_commission_rate: number;
          pre_order_id: string;
          supplier_commission_rate?: number;
        };
        Update: {
          configured_at?: string;
          configured_by?: string;
          freight_commission_rate?: number;
          pre_order_id?: string;
          supplier_commission_rate?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'marketplace_payment_terms_pre_order_id_fkey';
            columns: ['pre_order_id'];
            isOneToOne: true;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
        ];
      };
      marketplace_payout_audit: {
        Row: {
          action: string;
          actor_id: string;
          beneficiary_id: string | null;
          created_at: string;
          id: string;
          metadata: NonNullable<Json>;
          payout_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id: string;
          beneficiary_id?: string | null;
          created_at?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          payout_id?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string;
          beneficiary_id?: string | null;
          created_at?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          payout_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'marketplace_payout_audit_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payout_audit_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payout_audit_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: false;
            referencedRelation: 'marketplace_payout_beneficiaries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payout_audit_payout_id_fkey';
            columns: ['payout_id'];
            isOneToOne: false;
            referencedRelation: 'marketplace_payouts';
            referencedColumns: ['id'];
          },
        ];
      };
      marketplace_payout_beneficiaries: {
        Row: {
          account_holder: string;
          channel: string;
          created_at: string;
          currency: string;
          id: string;
          masked_account_label: string;
          provider_beneficiary_ref: string;
          rejection_reason: string | null;
          status: string;
          updated_at: string;
          user_id: string;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_holder: string;
          channel: string;
          created_at?: string;
          currency?: string;
          id?: string;
          masked_account_label: string;
          provider_beneficiary_ref: string;
          rejection_reason?: string | null;
          status?: string;
          updated_at?: string;
          user_id: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          account_holder?: string;
          channel?: string;
          created_at?: string;
          currency?: string;
          id?: string;
          masked_account_label?: string;
          provider_beneficiary_ref?: string;
          rejection_reason?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'marketplace_payout_beneficiaries_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payout_beneficiaries_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payout_beneficiaries_verified_by_fkey';
            columns: ['verified_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payout_beneficiaries_verified_by_fkey';
            columns: ['verified_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      marketplace_payouts: {
        Row: {
          amount: number;
          beneficiary_id: string | null;
          created_at: string;
          currency: string;
          failure_reason: string | null;
          id: string;
          paid_at: string | null;
          paid_by: string | null;
          payment_allocation_id: string;
          payout_reference: string | null;
          payout_type: string;
          proof_url: string | null;
          provider_reference: string | null;
          recipient_user_id: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          beneficiary_id?: string | null;
          created_at?: string;
          currency?: string;
          failure_reason?: string | null;
          id?: string;
          paid_at?: string | null;
          paid_by?: string | null;
          payment_allocation_id: string;
          payout_reference?: string | null;
          payout_type: string;
          proof_url?: string | null;
          provider_reference?: string | null;
          recipient_user_id: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          beneficiary_id?: string | null;
          created_at?: string;
          currency?: string;
          failure_reason?: string | null;
          id?: string;
          paid_at?: string | null;
          paid_by?: string | null;
          payment_allocation_id?: string;
          payout_reference?: string | null;
          payout_type?: string;
          proof_url?: string | null;
          provider_reference?: string | null;
          recipient_user_id?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'marketplace_payouts_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: false;
            referencedRelation: 'marketplace_payout_beneficiaries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payouts_paid_by_fkey';
            columns: ['paid_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payouts_paid_by_fkey';
            columns: ['paid_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payouts_payment_allocation_id_fkey';
            columns: ['payment_allocation_id'];
            isOneToOne: true;
            referencedRelation: 'payment_allocations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payouts_recipient_user_id_fkey';
            columns: ['recipient_user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_payouts_recipient_user_id_fkey';
            columns: ['recipient_user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      marketplace_purchase_reviews: {
        Row: {
          comment: string | null;
          created_at: string;
          driver_id: string | null;
          driver_rating: number | null;
          id: string;
          pre_order_id: string;
          reviewer_id: string;
          supplier_id: string;
          supplier_rating: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          comment?: string | null;
          created_at?: string;
          driver_id?: string | null;
          driver_rating?: number | null;
          id?: string;
          pre_order_id: string;
          reviewer_id: string;
          supplier_id: string;
          supplier_rating: number;
          updated_at?: string;
        };
        Update: {
          comment?: string | null;
          created_at?: string;
          driver_id?: string | null;
          driver_rating?: number | null;
          id?: string;
          pre_order_id?: string;
          reviewer_id?: string;
          supplier_id?: string;
          supplier_rating?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'marketplace_purchase_reviews_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_purchase_reviews_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_purchase_reviews_pre_order_id_fkey';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_purchase_reviews_reviewer_id_fkey';
            columns: ['reviewer_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_purchase_reviews_reviewer_id_fkey';
            columns: ['reviewer_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_purchase_reviews_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'marketplace_purchase_reviews_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      messages: {
        Row: {
          content: string;
          conversation_id: string | null;
          created_at: string | null;
          deleted_by: string | null;
          deleted_for_everyone_at: string | null;
          files: Json | null;
          id: string;
          read: boolean | null;
          receiver_id: string;
          reply_to_message_id: string | null;
          sender_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          content: string;
          conversation_id?: string | null;
          created_at?: string | null;
          deleted_by?: string | null;
          deleted_for_everyone_at?: string | null;
          files?: Json | null;
          id?: string;
          read?: boolean | null;
          receiver_id: string;
          reply_to_message_id?: string | null;
          sender_id?: string | null;
        };
        Update: {
          content?: string;
          conversation_id?: string | null;
          created_at?: string | null;
          deleted_by?: string | null;
          deleted_for_everyone_at?: string | null;
          files?: Json | null;
          id?: string;
          read?: boolean | null;
          receiver_id?: string;
          reply_to_message_id?: string | null;
          sender_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_messages_conversation';
            columns: ['conversation_id'];
            isOneToOne: false;
            referencedRelation: 'conversations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_messages_receiver';
            columns: ['receiver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_messages_receiver';
            columns: ['receiver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_messages_sender';
            columns: ['sender_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_messages_sender';
            columns: ['sender_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_conversation_id_fkey';
            columns: ['conversation_id'];
            isOneToOne: false;
            referencedRelation: 'conversations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_receiver_id_fkey';
            columns: ['receiver_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_receiver_id_fkey';
            columns: ['receiver_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_reply_to_message_id_fkey';
            columns: ['reply_to_message_id'];
            isOneToOne: false;
            referencedRelation: 'messages';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_sender_id_fkey';
            columns: ['sender_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'messages_sender_id_fkey';
            columns: ['sender_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      notification_push_queue: {
        Row: {
          attempts: number;
          created_at: string;
          delivery_started_at: string | null;
          dispatch_token: string;
          dispatched_at: string | null;
          id: string;
          last_error: string | null;
          locked_at: string | null;
          next_attempt_at: string;
          notification_id: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          created_at?: string;
          delivery_started_at?: string | null;
          dispatch_token?: string;
          dispatched_at?: string | null;
          id?: string;
          last_error?: string | null;
          locked_at?: string | null;
          next_attempt_at?: string;
          notification_id: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          delivery_started_at?: string | null;
          dispatch_token?: string;
          dispatched_at?: string | null;
          id?: string;
          last_error?: string | null;
          locked_at?: string | null;
          next_attempt_at?: string;
          notification_id?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notification_push_queue_notification_id_fkey';
            columns: ['notification_id'];
            isOneToOne: true;
            referencedRelation: 'notifications';
            referencedColumns: ['id'];
          },
        ];
      };
      notifications: {
        Row: {
          created_at: string;
          id: string;
          message: string;
          metadata: Json | null;
          read: boolean;
          title: string;
          type: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          message: string;
          metadata?: Json | null;
          read?: boolean;
          title: string;
          type: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          message?: string;
          metadata?: Json | null;
          read?: boolean;
          title?: string;
          type?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_notifications_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_notifications_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      order_transaction_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_type: string;
          freight_load_id: string | null;
          from_status: string | null;
          id: string;
          metadata: NonNullable<Json>;
          order_id: string | null;
          pre_order_id: string | null;
          to_status: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_type: string;
          freight_load_id?: string | null;
          from_status?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          order_id?: string | null;
          pre_order_id?: string | null;
          to_status?: string | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_type?: string;
          freight_load_id?: string | null;
          from_status?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          order_id?: string | null;
          pre_order_id?: string | null;
          to_status?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'order_transaction_events_freight_load_id_restrict_fkey';
            columns: ['freight_load_id'];
            isOneToOne: false;
            referencedRelation: 'freight_loads';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'order_transaction_events_order_id_restrict_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'order_transaction_events_pre_order_id_restrict_fkey';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
        ];
      };
      orders: {
        Row: {
          created_at: string | null;
          delivery_lat: number | null;
          delivery_lng: number | null;
          id: string;
          location: string;
          paid_amount: number;
          paid_at: string | null;
          payment_status: string;
          pre_order_id: string | null;
          product_id: string;
          quantity: number;
          status: string;
          total_price: number;
          transport_fee: number | null;
          updated_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          delivery_lat?: number | null;
          delivery_lng?: number | null;
          id?: string;
          location: string;
          paid_amount?: number;
          paid_at?: string | null;
          payment_status?: string;
          pre_order_id?: string | null;
          product_id: string;
          quantity: number;
          status?: string;
          total_price: number;
          transport_fee?: number | null;
          updated_at?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string | null;
          delivery_lat?: number | null;
          delivery_lng?: number | null;
          id?: string;
          location?: string;
          paid_amount?: number;
          paid_at?: string | null;
          payment_status?: string;
          pre_order_id?: string | null;
          product_id?: string;
          quantity?: number;
          status?: string;
          total_price?: number;
          transport_fee?: number | null;
          updated_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_orders_pre_order';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_orders_product';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_orders_product';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_orders_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_orders_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'orders_pre_order_id_fkey';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'orders_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'orders_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'orders_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'orders_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          beneficiary_id: string | null;
          created_at: string;
          id: string;
          metadata: NonNullable<Json>;
          p2p_order_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          beneficiary_id?: string | null;
          created_at?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          p2p_order_id?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          beneficiary_id?: string | null;
          created_at?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          p2p_order_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_audit_logs_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_audit_logs_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_audit_logs_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiaries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_audit_logs_p2p_order_id_fkey';
            columns: ['p2p_order_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_orders';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_beneficiaries: {
        Row: {
          application_id: string | null;
          approved_at: string | null;
          approved_by: string | null;
          availability_status: string;
          average_completion_seconds: number;
          cancelled_count: number;
          completed_count: number;
          completion_rate: number;
          created_at: string;
          daily_limit: number;
          dispute_count: number;
          id: string;
          monthly_limit: number;
          per_transaction_limit: number;
          simultaneous_limit: number;
          status: string;
          updated_at: string;
          user_id: string;
          verification_level: number;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          application_id?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          availability_status?: string;
          average_completion_seconds?: number;
          cancelled_count?: number;
          completed_count?: number;
          completion_rate?: number;
          created_at?: string;
          daily_limit?: number;
          dispute_count?: number;
          id?: string;
          monthly_limit?: number;
          per_transaction_limit?: number;
          simultaneous_limit?: number;
          status?: string;
          updated_at?: string;
          user_id: string;
          verification_level?: number;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          application_id?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          availability_status?: string;
          average_completion_seconds?: number;
          cancelled_count?: number;
          completed_count?: number;
          completion_rate?: number;
          created_at?: string;
          daily_limit?: number;
          dispute_count?: number;
          id?: string;
          monthly_limit?: number;
          per_transaction_limit?: number;
          simultaneous_limit?: number;
          status?: string;
          updated_at?: string;
          user_id?: string;
          verification_level?: number;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_beneficiaries_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiary_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiaries_approved_by_fkey';
            columns: ['approved_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiaries_approved_by_fkey';
            columns: ['approved_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiaries_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiaries_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiaries_verified_by_fkey';
            columns: ['verified_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiaries_verified_by_fkey';
            columns: ['verified_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_beneficiary_accounts: {
        Row: {
          account_holder: string;
          account_identifier: string;
          active: boolean;
          beneficiary_id: string;
          channel: string;
          created_at: string;
          currency: string;
          id: string;
          instructions: string | null;
          max_amount: number;
          updated_at: string;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_holder: string;
          account_identifier: string;
          active?: boolean;
          beneficiary_id: string;
          channel: string;
          created_at?: string;
          currency?: string;
          id?: string;
          instructions?: string | null;
          max_amount?: number;
          updated_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          account_holder?: string;
          account_identifier?: string;
          active?: boolean;
          beneficiary_id?: string;
          channel?: string;
          created_at?: string;
          currency?: string;
          id?: string;
          instructions?: string | null;
          max_amount?: number;
          updated_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_beneficiary_accounts_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiaries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiary_accounts_verified_by_fkey';
            columns: ['verified_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiary_accounts_verified_by_fkey';
            columns: ['verified_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_beneficiary_applications: {
        Row: {
          created_at: string;
          id: string;
          invited_by: string | null;
          legal_name: string;
          notes: string | null;
          phone: string | null;
          rejection_reason: string | null;
          requested_channels: string[];
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          updated_at: string;
          user_consent_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          invited_by?: string | null;
          legal_name: string;
          notes?: string | null;
          phone?: string | null;
          rejection_reason?: string | null;
          requested_channels?: string[];
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
          user_consent_at?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          invited_by?: string | null;
          legal_name?: string;
          notes?: string | null;
          phone?: string | null;
          rejection_reason?: string | null;
          requested_channels?: string[];
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
          user_consent_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_beneficiary_applications_reviewed_by_fkey';
            columns: ['reviewed_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiary_applications_reviewed_by_fkey';
            columns: ['reviewed_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiary_applications_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiary_applications_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_beneficiary_control_events: {
        Row: {
          action: string;
          actor_id: string;
          application_id: string | null;
          beneficiary_id: string;
          created_at: string;
          id: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id: string;
          application_id?: string | null;
          beneficiary_id: string;
          created_at?: string;
          id?: string;
          reason: string;
        };
        Update: {
          action?: string;
          actor_id?: string;
          application_id?: string | null;
          beneficiary_id?: string;
          created_at?: string;
          id?: string;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_beneficiary_control_events_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiary_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_beneficiary_control_events_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiaries';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_beneficiary_controls: {
        Row: {
          beneficiary_id: string;
          reason: string;
          status: string;
          updated_at: string;
          updated_by: string;
        };
        ComputedFields: never;
        Insert: {
          beneficiary_id: string;
          reason: string;
          status: string;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          beneficiary_id?: string;
          reason?: string;
          status?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_beneficiary_controls_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: true;
            referencedRelation: 'p2p_beneficiaries';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_dispute_evidence: {
        Row: {
          created_at: string;
          dispute_id: string;
          evidence_type: string;
          file_size_bytes: number;
          id: string;
          mime_type: string;
          note: string | null;
          object_path: string;
          p2p_order_id: string;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          dispute_id: string;
          evidence_type: string;
          file_size_bytes: number;
          id?: string;
          mime_type: string;
          note?: string | null;
          object_path: string;
          p2p_order_id: string;
          uploaded_by: string;
        };
        Update: {
          created_at?: string;
          dispute_id?: string;
          evidence_type?: string;
          file_size_bytes?: number;
          id?: string;
          mime_type?: string;
          note?: string | null;
          object_path?: string;
          p2p_order_id?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_dispute_evidence_dispute_id_fkey';
            columns: ['dispute_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_disputes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_dispute_evidence_p2p_order_id_fkey';
            columns: ['p2p_order_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_orders';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_disputes: {
        Row: {
          assigned_at: string | null;
          assigned_by: string | null;
          assigned_to: string | null;
          assignment_note: string | null;
          created_at: string;
          id: string;
          opened_by: string;
          p2p_order_id: string;
          reason: string;
          resolution_note: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_at?: string | null;
          assigned_by?: string | null;
          assigned_to?: string | null;
          assignment_note?: string | null;
          created_at?: string;
          id?: string;
          opened_by: string;
          p2p_order_id: string;
          reason: string;
          resolution_note?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          assigned_at?: string | null;
          assigned_by?: string | null;
          assigned_to?: string | null;
          assignment_note?: string | null;
          created_at?: string;
          id?: string;
          opened_by?: string;
          p2p_order_id?: string;
          reason?: string;
          resolution_note?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_disputes_opened_by_fkey';
            columns: ['opened_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_disputes_opened_by_fkey';
            columns: ['opened_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_disputes_p2p_order_id_fkey';
            columns: ['p2p_order_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_disputes_resolved_by_fkey';
            columns: ['resolved_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_disputes_resolved_by_fkey';
            columns: ['resolved_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_fund_traces: {
        Row: {
          bank_credit_reference: string | null;
          bank_evidence_reference: string | null;
          beneficiary_account_id: string;
          beneficiary_id: string;
          buyer_id: string;
          created_at: string;
          credit_verification_status: string;
          credited_amount: number | null;
          credited_at: string | null;
          destination_account_identifier_snapshot: string;
          destination_account_last4_snapshot: string;
          destination_account_verified_at: string | null;
          destination_currency: string;
          destination_holder_snapshot: string;
          p2p_order_id: string;
          payment_intent_id: string;
          reconciled_at: string | null;
          reconciled_by: string | null;
          source_account_last4: string | null;
          source_bank_name: string | null;
          source_holder_declared: string | null;
          source_transfer_at: string | null;
          source_transfer_reference: string;
          source_verification_status: string;
        };
        ComputedFields: never;
        Insert: {
          bank_credit_reference?: string | null;
          bank_evidence_reference?: string | null;
          beneficiary_account_id: string;
          beneficiary_id: string;
          buyer_id: string;
          created_at?: string;
          credit_verification_status?: string;
          credited_amount?: number | null;
          credited_at?: string | null;
          destination_account_identifier_snapshot: string;
          destination_account_last4_snapshot: string;
          destination_account_verified_at?: string | null;
          destination_currency: string;
          destination_holder_snapshot: string;
          p2p_order_id: string;
          payment_intent_id: string;
          reconciled_at?: string | null;
          reconciled_by?: string | null;
          source_account_last4?: string | null;
          source_bank_name?: string | null;
          source_holder_declared?: string | null;
          source_transfer_at?: string | null;
          source_transfer_reference: string;
          source_verification_status: string;
        };
        Update: {
          bank_credit_reference?: string | null;
          bank_evidence_reference?: string | null;
          beneficiary_account_id?: string;
          beneficiary_id?: string;
          buyer_id?: string;
          created_at?: string;
          credit_verification_status?: string;
          credited_amount?: number | null;
          credited_at?: string | null;
          destination_account_identifier_snapshot?: string;
          destination_account_last4_snapshot?: string;
          destination_account_verified_at?: string | null;
          destination_currency?: string;
          destination_holder_snapshot?: string;
          p2p_order_id?: string;
          payment_intent_id?: string;
          reconciled_at?: string | null;
          reconciled_by?: string | null;
          source_account_last4?: string | null;
          source_bank_name?: string | null;
          source_holder_declared?: string | null;
          source_transfer_at?: string | null;
          source_transfer_reference?: string;
          source_verification_status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_fund_traces_beneficiary_account_id_fkey';
            columns: ['beneficiary_account_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiary_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_fund_traces_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiaries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_fund_traces_p2p_order_id_fkey';
            columns: ['p2p_order_id'];
            isOneToOne: true;
            referencedRelation: 'p2p_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_fund_traces_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: true;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_limits: {
        Row: {
          beneficiary_id: string;
          daily: number;
          id: string;
          monthly: number;
          per_transaction: number;
          simultaneous: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          beneficiary_id: string;
          daily?: number;
          id?: string;
          monthly?: number;
          per_transaction?: number;
          simultaneous?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          beneficiary_id?: string;
          daily?: number;
          id?: string;
          monthly?: number;
          per_transaction?: number;
          simultaneous?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_limits_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: true;
            referencedRelation: 'p2p_beneficiaries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_limits_updated_by_fkey';
            columns: ['updated_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_limits_updated_by_fkey';
            columns: ['updated_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_manual_bank_configuration: {
        Row: {
          compliance_policy_reference: string | null;
          enabled: boolean;
          onboarding_enabled: boolean;
          singleton: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          compliance_policy_reference?: string | null;
          enabled?: boolean;
          onboarding_enabled?: boolean;
          singleton?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          compliance_policy_reference?: string | null;
          enabled?: boolean;
          onboarding_enabled?: boolean;
          singleton?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      p2p_matches: {
        Row: {
          beneficiary_id: string;
          created_at: string;
          id: string;
          offered_at: string;
          p2p_order_id: string;
          responded_at: string | null;
          score: number;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          beneficiary_id: string;
          created_at?: string;
          id?: string;
          offered_at?: string;
          p2p_order_id: string;
          responded_at?: string | null;
          score?: number;
          status?: string;
        };
        Update: {
          beneficiary_id?: string;
          created_at?: string;
          id?: string;
          offered_at?: string;
          p2p_order_id?: string;
          responded_at?: string | null;
          score?: number;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_matches_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiaries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_matches_p2p_order_id_fkey';
            columns: ['p2p_order_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_orders';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_orders: {
        Row: {
          accepted_at: string | null;
          amount: number;
          bank_credit_reference: string | null;
          bank_credited_amount: number | null;
          bank_credited_at: string | null;
          bank_evidence_reference: string | null;
          bank_reconciled_at: string | null;
          bank_reconciled_by: string | null;
          beneficiary_account_id: string | null;
          beneficiary_account_snapshot: Json | null;
          beneficiary_id: string | null;
          beneficiary_note: string | null;
          beneficiary_receipt_confirmed_at: string | null;
          beneficiary_receipt_confirmed_by: string | null;
          buyer_id: string;
          buyer_payment_proof_path: string | null;
          buyer_payment_proof_uploaded_at: string | null;
          cancelled_at: string | null;
          completed_at: string | null;
          created_at: string;
          currency: string;
          destination_match_confirmed_at: string | null;
          destination_match_confirmed_by: string | null;
          expires_at: string;
          id: string;
          payer_note: string | null;
          payment_channel: string;
          payment_intent_id: string | null;
          pre_order_id: string | null;
          status: string;
          submitted_at: string | null;
          transfer_reference: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          amount: number;
          bank_credit_reference?: string | null;
          bank_credited_amount?: number | null;
          bank_credited_at?: string | null;
          bank_evidence_reference?: string | null;
          bank_reconciled_at?: string | null;
          bank_reconciled_by?: string | null;
          beneficiary_account_id?: string | null;
          beneficiary_account_snapshot?: Json | null;
          beneficiary_id?: string | null;
          beneficiary_note?: string | null;
          beneficiary_receipt_confirmed_at?: string | null;
          beneficiary_receipt_confirmed_by?: string | null;
          buyer_id: string;
          buyer_payment_proof_path?: string | null;
          buyer_payment_proof_uploaded_at?: string | null;
          cancelled_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          currency?: string;
          destination_match_confirmed_at?: string | null;
          destination_match_confirmed_by?: string | null;
          expires_at: string;
          id?: string;
          payer_note?: string | null;
          payment_channel: string;
          payment_intent_id?: string | null;
          pre_order_id?: string | null;
          status?: string;
          submitted_at?: string | null;
          transfer_reference?: string | null;
          updated_at?: string;
        };
        Update: {
          accepted_at?: string | null;
          amount?: number;
          bank_credit_reference?: string | null;
          bank_credited_amount?: number | null;
          bank_credited_at?: string | null;
          bank_evidence_reference?: string | null;
          bank_reconciled_at?: string | null;
          bank_reconciled_by?: string | null;
          beneficiary_account_id?: string | null;
          beneficiary_account_snapshot?: Json | null;
          beneficiary_id?: string | null;
          beneficiary_note?: string | null;
          beneficiary_receipt_confirmed_at?: string | null;
          beneficiary_receipt_confirmed_by?: string | null;
          buyer_id?: string;
          buyer_payment_proof_path?: string | null;
          buyer_payment_proof_uploaded_at?: string | null;
          cancelled_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          currency?: string;
          destination_match_confirmed_at?: string | null;
          destination_match_confirmed_by?: string | null;
          expires_at?: string;
          id?: string;
          payer_note?: string | null;
          payment_channel?: string;
          payment_intent_id?: string | null;
          pre_order_id?: string | null;
          status?: string;
          submitted_at?: string | null;
          transfer_reference?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_orders_beneficiary_account_id_fkey';
            columns: ['beneficiary_account_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiary_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_orders_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_beneficiaries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_orders_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_orders_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_orders_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: false;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_orders_pre_order_id_fkey';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_reputation: {
        Row: {
          avg_completion_seconds: number;
          beneficiary_id: string;
          cancelled_count: number;
          completed_count: number;
          dispute_count: number;
          id: string;
          score: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avg_completion_seconds?: number;
          beneficiary_id: string;
          cancelled_count?: number;
          completed_count?: number;
          dispute_count?: number;
          id?: string;
          score?: number;
          updated_at?: string;
        };
        Update: {
          avg_completion_seconds?: number;
          beneficiary_id?: string;
          cancelled_count?: number;
          completed_count?: number;
          dispute_count?: number;
          id?: string;
          score?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_reputation_beneficiary_id_fkey';
            columns: ['beneficiary_id'];
            isOneToOne: true;
            referencedRelation: 'p2p_beneficiaries';
            referencedColumns: ['id'];
          },
        ];
      };
      p2p_transaction_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_type: string;
          from_status: string | null;
          id: string;
          metadata: NonNullable<Json>;
          p2p_order_id: string;
          to_status: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_type: string;
          from_status?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          p2p_order_id: string;
          to_status?: string | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_type?: string;
          from_status?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          p2p_order_id?: string;
          to_status?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'p2p_transaction_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_transaction_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'p2p_transaction_events_p2p_order_id_fkey';
            columns: ['p2p_order_id'];
            isOneToOne: false;
            referencedRelation: 'p2p_orders';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_allocations: {
        Row: {
          allocation_type: string;
          amount: number;
          created_at: string;
          currency: string;
          id: string;
          metadata: NonNullable<Json>;
          order_id: string | null;
          payment_intent_id: string;
          recipient_user_id: string | null;
          released_at: string | null;
          status: string;
          wallet_transaction_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          allocation_type: string;
          amount: number;
          created_at?: string;
          currency?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          order_id?: string | null;
          payment_intent_id: string;
          recipient_user_id?: string | null;
          released_at?: string | null;
          status?: string;
          wallet_transaction_id?: string | null;
        };
        Update: {
          allocation_type?: string;
          amount?: number;
          created_at?: string;
          currency?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          order_id?: string | null;
          payment_intent_id?: string;
          recipient_user_id?: string | null;
          released_at?: string | null;
          status?: string;
          wallet_transaction_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_allocations_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_allocations_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: false;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_allocations_recipient_user_id_fkey';
            columns: ['recipient_user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_allocations_recipient_user_id_fkey';
            columns: ['recipient_user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_allocations_wallet_transaction_id_fkey';
            columns: ['wallet_transaction_id'];
            isOneToOne: false;
            referencedRelation: 'transactions';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_attempts: {
        Row: {
          attempt_number: number;
          completed_at: string | null;
          created_at: string;
          failure_code: string | null;
          failure_message: string | null;
          id: string;
          payment_intent_id: string;
          provider_id: string;
          provider_reference: string | null;
          request_payload: NonNullable<Json>;
          response_payload: NonNullable<Json>;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempt_number: number;
          completed_at?: string | null;
          created_at?: string;
          failure_code?: string | null;
          failure_message?: string | null;
          id?: string;
          payment_intent_id: string;
          provider_id: string;
          provider_reference?: string | null;
          request_payload?: NonNullable<Json>;
          response_payload?: NonNullable<Json>;
          status?: string;
          updated_at?: string;
        };
        Update: {
          attempt_number?: number;
          completed_at?: string | null;
          created_at?: string;
          failure_code?: string | null;
          failure_message?: string | null;
          id?: string;
          payment_intent_id?: string;
          provider_id?: string;
          provider_reference?: string | null;
          request_payload?: NonNullable<Json>;
          response_payload?: NonNullable<Json>;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_attempts_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: false;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_attempts_provider_id_fkey';
            columns: ['provider_id'];
            isOneToOne: false;
            referencedRelation: 'payment_providers';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_authorized_recipients: {
        Row: {
          account_holder: string;
          account_identifier: string;
          activated_by: string | null;
          active: boolean;
          archived_at: string | null;
          bank_name: string | null;
          channel: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          custody_authorization_reference: string | null;
          custody_created_by: string | null;
          custody_model: string;
          custody_owner_legal_name: string | null;
          custody_partner_name: string | null;
          custody_principal_legal_name: string | null;
          custody_review_note: string | null;
          custody_review_reference: string | null;
          custody_review_status: string;
          custody_reviewed_at: string | null;
          custody_reviewed_by: string | null;
          custody_verified_at: string | null;
          custody_verified_by: string | null;
          display_name: string;
          id: string;
          institution_id: string | null;
          instructions: string | null;
          max_amount: number | null;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
          verification_method: string;
          verification_reference: string | null;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_holder: string;
          account_identifier: string;
          activated_by?: string | null;
          active?: boolean;
          archived_at?: string | null;
          bank_name?: string | null;
          channel: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          custody_authorization_reference?: string | null;
          custody_created_by?: string | null;
          custody_model?: string;
          custody_owner_legal_name?: string | null;
          custody_partner_name?: string | null;
          custody_principal_legal_name?: string | null;
          custody_review_note?: string | null;
          custody_review_reference?: string | null;
          custody_review_status?: string;
          custody_reviewed_at?: string | null;
          custody_reviewed_by?: string | null;
          custody_verified_at?: string | null;
          custody_verified_by?: string | null;
          display_name: string;
          id?: string;
          institution_id?: string | null;
          instructions?: string | null;
          max_amount?: number | null;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
          verification_method?: string;
          verification_reference?: string | null;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          account_holder?: string;
          account_identifier?: string;
          activated_by?: string | null;
          active?: boolean;
          archived_at?: string | null;
          bank_name?: string | null;
          channel?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          custody_authorization_reference?: string | null;
          custody_created_by?: string | null;
          custody_model?: string;
          custody_owner_legal_name?: string | null;
          custody_partner_name?: string | null;
          custody_principal_legal_name?: string | null;
          custody_review_note?: string | null;
          custody_review_reference?: string | null;
          custody_review_status?: string;
          custody_reviewed_at?: string | null;
          custody_reviewed_by?: string | null;
          custody_verified_at?: string | null;
          custody_verified_by?: string | null;
          display_name?: string;
          id?: string;
          institution_id?: string | null;
          instructions?: string | null;
          max_amount?: number | null;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
          verification_method?: string;
          verification_reference?: string | null;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_authorized_recipients_institution_id_fkey';
            columns: ['institution_id'];
            isOneToOne: false;
            referencedRelation: 'payment_institutions';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_idempotency_keys: {
        Row: {
          created_at: string;
          expires_at: string;
          idempotency_key: string;
          payment_intent_id: string | null;
          request_hash: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at?: string;
          idempotency_key: string;
          payment_intent_id?: string | null;
          request_hash: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          expires_at?: string;
          idempotency_key?: string;
          payment_intent_id?: string | null;
          request_hash?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_idempotency_keys_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: false;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_idempotency_keys_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_idempotency_keys_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_institutions: {
        Row: {
          active: boolean;
          archived_at: string | null;
          code: string;
          created_at: string;
          id: string;
          institution_type: string;
          name: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          archived_at?: string | null;
          code: string;
          created_at?: string;
          id?: string;
          institution_type: string;
          name: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          archived_at?: string | null;
          code?: string;
          created_at?: string;
          id?: string;
          institution_type?: string;
          name?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      payment_intent_rate_limits: {
        Row: {
          request_count: number;
          updated_at: string;
          user_id: string;
          window_started_at: string;
        };
        ComputedFields: never;
        Insert: {
          request_count: number;
          updated_at?: string;
          user_id: string;
          window_started_at: string;
        };
        Update: {
          request_count?: number;
          updated_at?: string;
          user_id?: string;
          window_started_at?: string;
        };
        Relationships: [];
      };
      payment_intents: {
        Row: {
          amount: number;
          checkout_url: string | null;
          completed_at: string | null;
          created_at: string;
          currency: string;
          description: string | null;
          expires_at: string | null;
          failure_code: string | null;
          failure_message: string | null;
          financial_snapshot: Json | null;
          id: string;
          idempotency_key: string;
          last_status_check_at: string | null;
          order_id: string | null;
          payer_phone: string | null;
          pre_order_id: string | null;
          provider_id: string;
          provider_payload: NonNullable<Json>;
          provider_reference: string | null;
          purpose: string;
          qr_code_payload: string | null;
          refunded_amount: number;
          status: string;
          succeeded_at: string | null;
          updated_at: string;
          user_id: string;
          wallet_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          checkout_url?: string | null;
          completed_at?: string | null;
          created_at?: string;
          currency?: string;
          description?: string | null;
          expires_at?: string | null;
          failure_code?: string | null;
          failure_message?: string | null;
          financial_snapshot?: Json | null;
          id?: string;
          idempotency_key: string;
          last_status_check_at?: string | null;
          order_id?: string | null;
          payer_phone?: string | null;
          pre_order_id?: string | null;
          provider_id: string;
          provider_payload?: NonNullable<Json>;
          provider_reference?: string | null;
          purpose?: string;
          qr_code_payload?: string | null;
          refunded_amount?: number;
          status?: string;
          succeeded_at?: string | null;
          updated_at?: string;
          user_id: string;
          wallet_id?: string | null;
        };
        Update: {
          amount?: number;
          checkout_url?: string | null;
          completed_at?: string | null;
          created_at?: string;
          currency?: string;
          description?: string | null;
          expires_at?: string | null;
          failure_code?: string | null;
          failure_message?: string | null;
          financial_snapshot?: Json | null;
          id?: string;
          idempotency_key?: string;
          last_status_check_at?: string | null;
          order_id?: string | null;
          payer_phone?: string | null;
          pre_order_id?: string | null;
          provider_id?: string;
          provider_payload?: NonNullable<Json>;
          provider_reference?: string | null;
          purpose?: string;
          qr_code_payload?: string | null;
          refunded_amount?: number;
          status?: string;
          succeeded_at?: string | null;
          updated_at?: string;
          user_id?: string;
          wallet_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_intents_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_intents_pre_order_id_fkey';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_intents_provider_id_fkey';
            columns: ['provider_id'];
            isOneToOne: false;
            referencedRelation: 'payment_providers';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_intents_wallet_id_fkey';
            columns: ['wallet_id'];
            isOneToOne: false;
            referencedRelation: 'wallets';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_providers: {
        Row: {
          created_at: string;
          display_name: string;
          enabled: boolean;
          id: string;
          test_mode: boolean;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name: string;
          enabled?: boolean;
          id: string;
          test_mode?: boolean;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          display_name?: string;
          enabled?: boolean;
          id?: string;
          test_mode?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      payment_recipient_workflow_settings: {
        Row: {
          auto_check_duplicate_identifiers: boolean;
          auto_normalize_identifiers: boolean;
          require_independent_creator_verifier_activator: boolean;
          require_verification_reference: boolean;
          required_distinct_actors: number;
          singleton: boolean;
          updated_at: string;
          updated_by: string | null;
          verification_method: string;
        };
        ComputedFields: never;
        Insert: {
          auto_check_duplicate_identifiers?: boolean;
          auto_normalize_identifiers?: boolean;
          require_independent_creator_verifier_activator?: boolean;
          require_verification_reference?: boolean;
          required_distinct_actors?: number;
          singleton?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          verification_method?: string;
        };
        Update: {
          auto_check_duplicate_identifiers?: boolean;
          auto_normalize_identifiers?: boolean;
          require_independent_creator_verifier_activator?: boolean;
          require_verification_reference?: boolean;
          required_distinct_actors?: number;
          singleton?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          verification_method?: string;
        };
        Relationships: [];
      };
      payment_refunds: {
        Row: {
          amount: number;
          completed_at: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          failure_code: string | null;
          failure_message: string | null;
          id: string;
          idempotency_key: string;
          metadata: NonNullable<Json>;
          order_id: string | null;
          payment_intent_id: string;
          provider_id: string;
          provider_reference: string | null;
          reason: string | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          completed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          failure_code?: string | null;
          failure_message?: string | null;
          id?: string;
          idempotency_key?: string;
          metadata?: NonNullable<Json>;
          order_id?: string | null;
          payment_intent_id: string;
          provider_id: string;
          provider_reference?: string | null;
          reason?: string | null;
          status?: string;
        };
        Update: {
          amount?: number;
          completed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          failure_code?: string | null;
          failure_message?: string | null;
          id?: string;
          idempotency_key?: string;
          metadata?: NonNullable<Json>;
          order_id?: string | null;
          payment_intent_id?: string;
          provider_id?: string;
          provider_reference?: string | null;
          reason?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_refunds_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_refunds_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_refunds_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_refunds_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: false;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_refunds_provider_id_fkey';
            columns: ['provider_id'];
            isOneToOne: false;
            referencedRelation: 'payment_providers';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_webhook_events: {
        Row: {
          body_sha256: string;
          error_code: string | null;
          event_type: string;
          headers: NonNullable<Json>;
          id: string;
          outcome: string;
          payment_intent_id: string | null;
          processed_at: string | null;
          provider_event_id: string;
          provider_id: string;
          raw_body: string | null;
          received_at: string;
          received_ip: unknown;
          signature_valid: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          body_sha256: string;
          error_code?: string | null;
          event_type: string;
          headers?: NonNullable<Json>;
          id?: string;
          outcome?: string;
          payment_intent_id?: string | null;
          processed_at?: string | null;
          provider_event_id: string;
          provider_id: string;
          raw_body?: string | null;
          received_at?: string;
          received_ip?: unknown;
          signature_valid?: boolean | null;
        };
        Update: {
          body_sha256?: string;
          error_code?: string | null;
          event_type?: string;
          headers?: NonNullable<Json>;
          id?: string;
          outcome?: string;
          payment_intent_id?: string | null;
          processed_at?: string | null;
          provider_event_id?: string;
          provider_id?: string;
          raw_body?: string | null;
          received_at?: string;
          received_ip?: unknown;
          signature_valid?: boolean | null;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_webhook_events_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: false;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
        ];
      };
      pre_orders: {
        Row: {
          cart_order_id: string | null;
          created_at: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          deleted_until: string | null;
          deletion_reason: string | null;
          destination_lat: number | null;
          destination_lng: number | null;
          id: string;
          idempotency_key: string | null;
          location: string;
          payment_status: string;
          product_id: string;
          product_unit_snapshot: string | null;
          quantity: number;
          requested_delivery_date: string | null;
          reservation_expires_at: string | null;
          status: string;
          stock_fully_requested: boolean;
          stock_reserved: boolean;
          total_price: number;
          unit_price: number | null;
          updated_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          cart_order_id?: string | null;
          created_at?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          deleted_until?: string | null;
          deletion_reason?: string | null;
          destination_lat?: number | null;
          destination_lng?: number | null;
          id?: string;
          idempotency_key?: string | null;
          location: string;
          payment_status?: string;
          product_id: string;
          product_unit_snapshot?: string | null;
          quantity: number;
          requested_delivery_date?: string | null;
          reservation_expires_at?: string | null;
          status?: string;
          stock_fully_requested?: boolean;
          stock_reserved?: boolean;
          total_price: number;
          unit_price?: number | null;
          updated_at?: string | null;
          user_id: string;
        };
        Update: {
          cart_order_id?: string | null;
          created_at?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          deleted_until?: string | null;
          deletion_reason?: string | null;
          destination_lat?: number | null;
          destination_lng?: number | null;
          id?: string;
          idempotency_key?: string | null;
          location?: string;
          payment_status?: string;
          product_id?: string;
          product_unit_snapshot?: string | null;
          quantity?: number;
          requested_delivery_date?: string | null;
          reservation_expires_at?: string | null;
          status?: string;
          stock_fully_requested?: boolean;
          stock_reserved?: boolean;
          total_price?: number;
          unit_price?: number | null;
          updated_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_pre_orders_product';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_pre_orders_product';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_pre_orders_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_pre_orders_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pre_orders_cart_order_id_fkey';
            columns: ['cart_order_id'];
            isOneToOne: false;
            referencedRelation: 'marketplace_cart_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pre_orders_deleted_by_fkey';
            columns: ['deleted_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pre_orders_deleted_by_fkey';
            columns: ['deleted_by'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pre_orders_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pre_orders_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pre_orders_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pre_orders_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      product_admin_edit_audit: {
        Row: {
          admin_user_id: string;
          after_values: NonNullable<Json>;
          before_values: NonNullable<Json>;
          created_at: string;
          id: string;
          product_id: string;
        };
        ComputedFields: never;
        Insert: {
          admin_user_id: string;
          after_values: NonNullable<Json>;
          before_values: NonNullable<Json>;
          created_at?: string;
          id?: string;
          product_id: string;
        };
        Update: {
          admin_user_id?: string;
          after_values?: NonNullable<Json>;
          before_values?: NonNullable<Json>;
          created_at?: string;
          id?: string;
          product_id?: string;
        };
        Relationships: [];
      };
      product_comments: {
        Row: {
          comment_text: string;
          created_at: string;
          id: string;
          product_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          comment_text: string;
          created_at?: string;
          id?: string;
          product_id: string;
          user_id: string;
        };
        Update: {
          comment_text?: string;
          created_at?: string;
          id?: string;
          product_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_product_comments_product';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_product_comments_product';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_product_comments_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_product_comments_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_comments_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_comments_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
        ];
      };
      product_likes: {
        Row: {
          created_at: string;
          id: string;
          product_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          product_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          product_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_product_likes_product';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_product_likes_product';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_product_likes_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_product_likes_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_likes_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_likes_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
        ];
      };
      product_share_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_day: string;
          event_type: string;
          id: string;
          pre_order_id: string | null;
          product_id: string;
          visitor_token: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_day?: string;
          event_type: string;
          id?: string;
          pre_order_id?: string | null;
          product_id: string;
          visitor_token?: string | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_day?: string;
          event_type?: string;
          id?: string;
          pre_order_id?: string | null;
          product_id?: string;
          visitor_token?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'product_share_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_share_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_share_events_pre_order_id_fkey';
            columns: ['pre_order_id'];
            isOneToOne: false;
            referencedRelation: 'pre_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_share_events_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_share_events_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products_public';
            referencedColumns: ['id'];
          },
        ];
      };
      product_verifications: {
        Row: {
          ai_analysis: Json | null;
          buyer_id: string;
          created_at: string;
          ficha_id: string;
          id: string;
          issues: string[] | null;
          match_score: number;
          producer_id: string;
          product_id: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          ai_analysis?: Json | null;
          buyer_id: string;
          created_at?: string;
          ficha_id: string;
          id?: string;
          issues?: string[] | null;
          match_score?: number;
          producer_id: string;
          product_id: string;
          status?: string;
        };
        Update: {
          ai_analysis?: Json | null;
          buyer_id?: string;
          created_at?: string;
          ficha_id?: string;
          id?: string;
          issues?: string[] | null;
          match_score?: number;
          producer_id?: string;
          product_id?: string;
          status?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          category: string | null;
          contact: string;
          created_at: string | null;
          description: string | null;
          farmer_name: string;
          harvest_date: string | null;
          id: string;
          is_processed: boolean;
          likes_count: number;
          location_lat: number | null;
          location_lng: number | null;
          logistics_access: string;
          min_order_quantity: number;
          municipality_id: string;
          package_weight_kg: number | null;
          packaging_type: string | null;
          photos: string[] | null;
          price: number;
          product_condition: string | null;
          product_type: string;
          product_variety: string | null;
          province_id: string;
          quantity: number;
          reserved_quantity: number;
          sale_unit: string;
          status: string;
          unit: string;
          updated_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          category?: string | null;
          contact: string;
          created_at?: string | null;
          description?: string | null;
          farmer_name: string;
          harvest_date?: string | null;
          id?: string;
          is_processed?: boolean;
          likes_count?: number;
          location_lat?: number | null;
          location_lng?: number | null;
          logistics_access: string;
          min_order_quantity?: number;
          municipality_id: string;
          package_weight_kg?: number | null;
          packaging_type?: string | null;
          photos?: string[] | null;
          price: number;
          product_condition?: string | null;
          product_type: string;
          product_variety?: string | null;
          province_id: string;
          quantity: number;
          reserved_quantity?: number;
          sale_unit?: string;
          status?: string;
          unit?: string;
          updated_at?: string | null;
          user_id: string;
        };
        Update: {
          category?: string | null;
          contact?: string;
          created_at?: string | null;
          description?: string | null;
          farmer_name?: string;
          harvest_date?: string | null;
          id?: string;
          is_processed?: boolean;
          likes_count?: number;
          location_lat?: number | null;
          location_lng?: number | null;
          logistics_access?: string;
          min_order_quantity?: number;
          municipality_id?: string;
          package_weight_kg?: number | null;
          packaging_type?: string | null;
          photos?: string[] | null;
          price?: number;
          product_condition?: string | null;
          product_type?: string;
          product_variety?: string | null;
          province_id?: string;
          quantity?: number;
          reserved_quantity?: number;
          sale_unit?: string;
          status?: string;
          unit?: string;
          updated_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_products_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_products_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'products_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'products_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      proforma_invoices: {
        Row: {
          created_at: string;
          currency: string;
          customer_email: string | null;
          customer_name: string;
          customer_phone: string | null;
          customer_tax_id: string | null;
          delivery_location: string | null;
          expected_delivery_date: string | null;
          freight_amount: number;
          grand_total: number;
          id: string;
          invoice_number: string;
          issue_date: string;
          issuer_id: string;
          items: NonNullable<Json>;
          notes: string | null;
          payment_terms: string | null;
          products_subtotal: number;
          sourcing_reference: string | null;
          status: string;
          updated_at: string;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          currency?: string;
          customer_email?: string | null;
          customer_name: string;
          customer_phone?: string | null;
          customer_tax_id?: string | null;
          delivery_location?: string | null;
          expected_delivery_date?: string | null;
          freight_amount?: number;
          grand_total: number;
          id?: string;
          invoice_number: string;
          issue_date?: string;
          issuer_id: string;
          items: NonNullable<Json>;
          notes?: string | null;
          payment_terms?: string | null;
          products_subtotal: number;
          sourcing_reference?: string | null;
          status?: string;
          updated_at?: string;
          valid_until?: string | null;
        };
        Update: {
          created_at?: string;
          currency?: string;
          customer_email?: string | null;
          customer_name?: string;
          customer_phone?: string | null;
          customer_tax_id?: string | null;
          delivery_location?: string | null;
          expected_delivery_date?: string | null;
          freight_amount?: number;
          grand_total?: number;
          id?: string;
          invoice_number?: string;
          issue_date?: string;
          issuer_id?: string;
          items?: NonNullable<Json>;
          notes?: string | null;
          payment_terms?: string | null;
          products_subtotal?: number;
          sourcing_reference?: string | null;
          status?: string;
          updated_at?: string;
          valid_until?: string | null;
        };
        Relationships: [];
      };
      public_user_profiles: {
        Row: {
          avatar_url: string | null;
          full_name: string | null;
          id: string;
          user_type: Database['public']['Enums']['user_type_enum'] | null;
          verified: boolean;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          full_name?: string | null;
          id: string;
          user_type?: Database['public']['Enums']['user_type_enum'] | null;
          verified?: boolean;
        };
        Update: {
          avatar_url?: string | null;
          full_name?: string | null;
          id?: string;
          user_type?: Database['public']['Enums']['user_type_enum'] | null;
          verified?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'public_user_profiles_id_fkey';
            columns: ['id'];
            isOneToOne: true;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'public_user_profiles_id_fkey';
            columns: ['id'];
            isOneToOne: true;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          auth_key: string;
          created_at: string | null;
          endpoint: string;
          id: string;
          p256dh_key: string;
          updated_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          auth_key: string;
          created_at?: string | null;
          endpoint: string;
          id?: string;
          p256dh_key: string;
          updated_at?: string | null;
          user_id: string;
        };
        Update: {
          auth_key?: string;
          created_at?: string | null;
          endpoint?: string;
          id?: string;
          p256dh_key?: string;
          updated_at?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      sourcing_activity_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          entity_id: string;
          entity_type: string;
          event_type: string;
          id: string;
          new_values: NonNullable<Json>;
          old_values: Json | null;
          sourcing_request_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          entity_id: string;
          entity_type: string;
          event_type: string;
          id?: string;
          new_values: NonNullable<Json>;
          old_values?: Json | null;
          sourcing_request_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          entity_id?: string;
          entity_type?: string;
          event_type?: string;
          id?: string;
          new_values?: NonNullable<Json>;
          old_values?: Json | null;
          sourcing_request_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'sourcing_activity_events_sourcing_request_id_fkey';
            columns: ['sourcing_request_id'];
            isOneToOne: false;
            referencedRelation: 'sourcing_requests';
            referencedColumns: ['id'];
          },
        ];
      };
      sourcing_purchases: {
        Row: {
          created_at: string;
          currency: string;
          delivered_at: string | null;
          id: string;
          notes: string | null;
          ordered_at: string;
          ordered_by: string;
          quantity: number;
          quote_id: string;
          sourcing_request_id: string;
          status: string;
          supplier_id: string;
          unit: string;
          unit_price: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          currency: string;
          delivered_at?: string | null;
          id?: string;
          notes?: string | null;
          ordered_at?: string;
          ordered_by?: string;
          quantity: number;
          quote_id: string;
          sourcing_request_id: string;
          status?: string;
          supplier_id: string;
          unit: string;
          unit_price: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          currency?: string;
          delivered_at?: string | null;
          id?: string;
          notes?: string | null;
          ordered_at?: string;
          ordered_by?: string;
          quantity?: number;
          quote_id?: string;
          sourcing_request_id?: string;
          status?: string;
          supplier_id?: string;
          unit?: string;
          unit_price?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'sourcing_purchases_quote_id_fkey';
            columns: ['quote_id'];
            isOneToOne: true;
            referencedRelation: 'sourcing_supplier_quotes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sourcing_purchases_sourcing_request_id_fkey';
            columns: ['sourcing_request_id'];
            isOneToOne: false;
            referencedRelation: 'sourcing_requests';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sourcing_purchases_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'sourcing_supplier_leads';
            referencedColumns: ['id'];
          },
        ];
      };
      sourcing_quote_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_type: string;
          id: string;
          new_values: NonNullable<Json>;
          old_values: Json | null;
          quote_id: string;
          sourcing_request_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_type: string;
          id?: string;
          new_values: NonNullable<Json>;
          old_values?: Json | null;
          quote_id: string;
          sourcing_request_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_type?: string;
          id?: string;
          new_values?: NonNullable<Json>;
          old_values?: Json | null;
          quote_id?: string;
          sourcing_request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'sourcing_quote_events_quote_id_fkey';
            columns: ['quote_id'];
            isOneToOne: false;
            referencedRelation: 'sourcing_supplier_quotes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sourcing_quote_events_sourcing_request_id_fkey';
            columns: ['sourcing_request_id'];
            isOneToOne: false;
            referencedRelation: 'sourcing_requests';
            referencedColumns: ['id'];
          },
        ];
      };
      sourcing_requests: {
        Row: {
          admin_notes: string | null;
          created_at: string;
          delivery_date: string;
          delivery_location: string | null;
          delivery_municipality_id: string | null;
          delivery_province_id: string | null;
          description: string | null;
          id: string;
          product_name: string;
          quality_specification: string | null;
          quantity: number;
          status: string;
          unit: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          admin_notes?: string | null;
          created_at?: string;
          delivery_date: string;
          delivery_location?: string | null;
          delivery_municipality_id?: string | null;
          delivery_province_id?: string | null;
          description?: string | null;
          id?: string;
          product_name: string;
          quality_specification?: string | null;
          quantity: number;
          status?: string;
          unit?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          admin_notes?: string | null;
          created_at?: string;
          delivery_date?: string;
          delivery_location?: string | null;
          delivery_municipality_id?: string | null;
          delivery_province_id?: string | null;
          description?: string | null;
          id?: string;
          product_name?: string;
          quality_specification?: string | null;
          quantity?: number;
          status?: string;
          unit?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'sourcing_requests_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sourcing_requests_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      sourcing_supplier_leads: {
        Row: {
          company_name: string;
          contact_name: string | null;
          created_at: string;
          created_by: string;
          id: string;
          locality: string | null;
          municipality_id: string | null;
          phone: string;
          product_name: string;
          province_id: string | null;
          source: string;
          updated_at: string;
          verification_notes: string | null;
          verification_status: string;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_name: string;
          contact_name?: string | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          locality?: string | null;
          municipality_id?: string | null;
          phone: string;
          product_name: string;
          province_id?: string | null;
          source?: string;
          updated_at?: string;
          verification_notes?: string | null;
          verification_status?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          company_name?: string;
          contact_name?: string | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          locality?: string | null;
          municipality_id?: string | null;
          phone?: string;
          product_name?: string;
          province_id?: string | null;
          source?: string;
          updated_at?: string;
          verification_notes?: string | null;
          verification_status?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [];
      };
      sourcing_supplier_quotes: {
        Row: {
          availability_status: string;
          available_quantity: number;
          confirmation_method: string | null;
          confirmation_status: string;
          confirmed_at: string | null;
          confirmed_by: string | null;
          created_at: string;
          created_by: string;
          currency: string;
          expected_delivery_date: string | null;
          id: string;
          notes: string | null;
          quality_notes: string | null;
          sourcing_request_id: string;
          supplier_id: string;
          unit: string;
          unit_price: number | null;
          updated_at: string;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          availability_status?: string;
          available_quantity: number;
          confirmation_method?: string | null;
          confirmation_status?: string;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          created_by?: string;
          currency?: string;
          expected_delivery_date?: string | null;
          id?: string;
          notes?: string | null;
          quality_notes?: string | null;
          sourcing_request_id: string;
          supplier_id: string;
          unit: string;
          unit_price?: number | null;
          updated_at?: string;
          valid_until?: string | null;
        };
        Update: {
          availability_status?: string;
          available_quantity?: number;
          confirmation_method?: string | null;
          confirmation_status?: string;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          created_by?: string;
          currency?: string;
          expected_delivery_date?: string | null;
          id?: string;
          notes?: string | null;
          quality_notes?: string | null;
          sourcing_request_id?: string;
          supplier_id?: string;
          unit?: string;
          unit_price?: number | null;
          updated_at?: string;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'sourcing_supplier_quotes_sourcing_request_id_fkey';
            columns: ['sourcing_request_id'];
            isOneToOne: false;
            referencedRelation: 'sourcing_requests';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sourcing_supplier_quotes_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'sourcing_supplier_leads';
            referencedColumns: ['id'];
          },
        ];
      };
      support_messages: {
        Row: {
          created_at: string | null;
          email: string;
          id: string;
          message: string;
          name: string;
          phone: string | null;
          status: string | null;
          updated_at: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          email: string;
          id?: string;
          message: string;
          name: string;
          phone?: string | null;
          status?: string | null;
          updated_at?: string | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string | null;
          email?: string;
          id?: string;
          message?: string;
          name?: string;
          phone?: string | null;
          status?: string | null;
          updated_at?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_support_messages_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_support_messages_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      transactions: {
        Row: {
          amount: number;
          completed_at: string | null;
          created_at: string;
          description: string | null;
          id: string;
          metadata: Json | null;
          operation_id: string | null;
          payment_intent_id: string | null;
          reference_id: string | null;
          related_user_id: string | null;
          status: Database['public']['Enums']['transaction_status'];
          type: Database['public']['Enums']['transaction_type'];
          wallet_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          completed_at?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          metadata?: Json | null;
          operation_id?: string | null;
          payment_intent_id?: string | null;
          reference_id?: string | null;
          related_user_id?: string | null;
          status?: Database['public']['Enums']['transaction_status'];
          type: Database['public']['Enums']['transaction_type'];
          wallet_id: string;
        };
        Update: {
          amount?: number;
          completed_at?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          metadata?: Json | null;
          operation_id?: string | null;
          payment_intent_id?: string | null;
          reference_id?: string | null;
          related_user_id?: string | null;
          status?: Database['public']['Enums']['transaction_status'];
          type?: Database['public']['Enums']['transaction_type'];
          wallet_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_transactions_related_user';
            columns: ['related_user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_transactions_related_user';
            columns: ['related_user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_transactions_wallet';
            columns: ['wallet_id'];
            isOneToOne: false;
            referencedRelation: 'wallets';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'transactions_payment_intent_id_fkey';
            columns: ['payment_intent_id'];
            isOneToOne: false;
            referencedRelation: 'payment_intents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'transactions_wallet_id_fkey';
            columns: ['wallet_id'];
            isOneToOne: false;
            referencedRelation: 'wallets';
            referencedColumns: ['id'];
          },
        ];
      };
      user_connections: {
        Row: {
          connected_user_id: string;
          created_at: string;
          viewer_id: string;
        };
        ComputedFields: never;
        Insert: {
          connected_user_id: string;
          created_at?: string;
          viewer_id: string;
        };
        Update: {
          connected_user_id?: string;
          created_at?: string;
          viewer_id?: string;
        };
        Relationships: [];
      };
      user_delivery_preferences: {
        Row: {
          delivery_location: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          delivery_location: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          delivery_location?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          id: string;
          role: Database['public']['Enums']['app_role'];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          role: Database['public']['Enums']['app_role'];
          user_id: string;
        };
        Update: {
          id?: string;
          role?: Database['public']['Enums']['app_role'];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_user_roles_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_user_roles_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      users: {
        Row: {
          agent_code: string | null;
          auth_provider: string | null;
          avatar_url: string | null;
          cover_url: string | null;
          created_at: string | null;
          email: string | null;
          email_provider: string | null;
          email_verified: boolean | null;
          full_name: string;
          id: string;
          identity_document: string | null;
          is_root_admin: boolean | null;
          is_super_root: boolean | null;
          load_capacity_kg: number | null;
          municipality_id: string | null;
          phone: string | null;
          phone_verified: boolean | null;
          province_id: string | null;
          referred_by_agent_id: string | null;
          updated_at: string | null;
          user_type: Database['public']['Enums']['user_type_enum'] | null;
          verified: boolean;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          agent_code?: string | null;
          auth_provider?: string | null;
          avatar_url?: string | null;
          cover_url?: string | null;
          created_at?: string | null;
          email?: string | null;
          email_provider?: string | null;
          email_verified?: boolean | null;
          full_name: string;
          id: string;
          identity_document?: string | null;
          is_root_admin?: boolean | null;
          is_super_root?: boolean | null;
          load_capacity_kg?: number | null;
          municipality_id?: string | null;
          phone?: string | null;
          phone_verified?: boolean | null;
          province_id?: string | null;
          referred_by_agent_id?: string | null;
          updated_at?: string | null;
          user_type?: Database['public']['Enums']['user_type_enum'] | null;
          verified?: boolean;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          agent_code?: string | null;
          auth_provider?: string | null;
          avatar_url?: string | null;
          cover_url?: string | null;
          created_at?: string | null;
          email?: string | null;
          email_provider?: string | null;
          email_verified?: boolean | null;
          full_name?: string;
          id?: string;
          identity_document?: string | null;
          is_root_admin?: boolean | null;
          is_super_root?: boolean | null;
          load_capacity_kg?: number | null;
          municipality_id?: string | null;
          phone?: string | null;
          phone_verified?: boolean | null;
          province_id?: string | null;
          referred_by_agent_id?: string | null;
          updated_at?: string | null;
          user_type?: Database['public']['Enums']['user_type_enum'] | null;
          verified?: boolean;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'users_referred_by_agent_id_fkey';
            columns: ['referred_by_agent_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'users_referred_by_agent_id_fkey';
            columns: ['referred_by_agent_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      wallets: {
        Row: {
          available_balance: number;
          blocked_balance: number;
          created_at: string;
          id: string;
          total_earned: number;
          total_spent: number;
          total_withdrawn: number;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          available_balance?: number;
          blocked_balance?: number;
          created_at?: string;
          id?: string;
          total_earned?: number;
          total_spent?: number;
          total_withdrawn?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          available_balance?: number;
          blocked_balance?: number;
          created_at?: string;
          id?: string;
          total_earned?: number;
          total_spent?: number;
          total_withdrawn?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_wallets_user';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_wallets_user';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      work_sessions: {
        Row: {
          created_at: string;
          duration_minutes: number | null;
          ended_at: string | null;
          id: string;
          is_active: boolean;
          started_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          duration_minutes?: number | null;
          ended_at?: string | null;
          id?: string;
          is_active?: boolean;
          started_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          duration_minutes?: number | null;
          ended_at?: string | null;
          id?: string;
          is_active?: boolean;
          started_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'work_sessions_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'work_sessions_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      products_public: {
        Row: {
          created_at: string | null;
          description: string | null;
          farmer_name: string | null;
          harvest_date: string | null;
          id: string | null;
          min_order_quantity: number | null;
          municipality_id: string | null;
          photos: string[] | null;
          price: number | null;
          product_type: string | null;
          province_id: string | null;
          quantity: number | null;
          sale_unit: string | null;
          status: string | null;
          updated_at: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          description?: string | null;
          farmer_name?: string | null;
          harvest_date?: string | null;
          id?: string | null;
          min_order_quantity?: number | null;
          municipality_id?: string | null;
          photos?: string[] | null;
          price?: number | null;
          product_type?: string | null;
          province_id?: string | null;
          quantity?: number | null;
          sale_unit?: string | null;
          status?: string | null;
          updated_at?: string | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          farmer_name?: string | null;
          harvest_date?: string | null;
          id?: string | null;
          min_order_quantity?: number | null;
          municipality_id?: string | null;
          photos?: string[] | null;
          price?: number | null;
          product_type?: string | null;
          province_id?: string | null;
          quantity?: number | null;
          sale_unit?: string | null;
          status?: string | null;
          updated_at?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'fk_products_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fk_products_user';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'products_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'products_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users_public';
            referencedColumns: ['id'];
          },
        ];
      };
      driver_freight_loads: {
        Row: {
          accepted_at: string | null;
          buyer_receipt_confirmed_at: string | null;
          currency: string;
          destination_label: string;
          destination_lat: number | null;
          destination_lng: number | null;
          driver_delivery_confirmed_at: string | null;
          driver_id: string | null;
          driver_pickup_confirmed_at: string | null;
          expected_arrival_at: string | null;
          id: string;
          offered_price: number | null;
          origin_label: string;
          origin_lat: number | null;
          origin_lng: number | null;
          pickup_date: string | null;
          pickup_window_end: string | null;
          pickup_window_start: string | null;
          product_name: string;
          route_distance_km: number | null;
          route_duration_minutes: number | null;
          status: string;
          supplier_handover_confirmed_at: string | null;
          weight_kg: number;
        };
        Relationships: [];
      };
      users_public: {
        Row: {
          agent_code: string | null;
          avatar_url: string | null;
          created_at: string | null;
          full_name: string | null;
          id: string | null;
          municipality_id: string | null;
          province_id: string | null;
          user_type: Database['public']['Enums']['user_type_enum'] | null;
        };
        ComputedFields: never;
        Insert: {
          agent_code?: string | null;
          avatar_url?: string | null;
          created_at?: string | null;
          full_name?: string | null;
          id?: string | null;
          municipality_id?: string | null;
          province_id?: string | null;
          user_type?: Database['public']['Enums']['user_type_enum'] | null;
        };
        Update: {
          agent_code?: string | null;
          avatar_url?: string | null;
          created_at?: string | null;
          full_name?: string | null;
          id?: string | null;
          municipality_id?: string | null;
          province_id?: string | null;
          user_type?: Database['public']['Enums']['user_type_enum'] | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      accept_freight_load: {
        Args: {
          p_driver_commitment_confirmed: boolean;
          p_freight_load_id: string;
          p_vehicle_id: string;
        };
        Returns: string;
      };
      accept_legal_document: {
        Args: {
          p_content_sha256: string;
          p_document_key: string;
          p_version: string;
        };
        Returns: string;
      };
      accept_p2p_match: { Args: { p_match_id: string }; Returns: string };
      accept_sourcing_supplier_quote: {
        Args: { p_quote_id: string };
        Returns: string;
      };
      admin_accept_pre_order_with_freight: {
        Args: { p_freight_price: number; p_order_id: string };
        Returns: {
          id: string;
          status: string;
          updated_at: string;
        }[];
      };
      admin_add_p2p_beneficiary_account: {
        Args: {
          p_account_holder: string;
          p_account_identifier: string;
          p_beneficiary_id: string;
          p_channel: string;
          p_instructions?: string;
          p_max_amount?: number;
        };
        Returns: string;
      };
      admin_approve_product: {
        Args: { p_product_id: string };
        Returns: boolean;
      };
      admin_archive_payment_institution: {
        Args: { p_institution_id: string };
        Returns: boolean;
      };
      admin_archive_payment_recipient: {
        Args: { p_recipient_id: string };
        Returns: boolean;
      };
      admin_bulk_delete_fichas_recebimento: {
        Args: { p_ficha_ids: string[] };
        Returns: number;
      };
      admin_bulk_delete_products: {
        Args: { p_product_ids: string[] };
        Returns: number;
      };
      admin_bulk_delete_users: {
        Args: { p_user_ids: string[] };
        Returns: number;
      };
      admin_complete_p2p_order: {
        Args: { p_note?: string; p_p2p_order_id: string };
        Returns: string;
      };
      admin_configure_p2p_manual_bank: {
        Args: { p_compliance_policy_reference: string; p_enabled: boolean };
        Returns: boolean;
      };
      admin_configure_payment_recipient_custody: {
        Args: {
          p_authorization_reference: string;
          p_custody_model: string;
          p_owner_legal_name: string;
          p_partner_name: string;
          p_recipient_id: string;
        };
        Returns: undefined;
      };
      admin_confirm_authorized_recipient_payment: {
        Args: {
          p_bank_credit_reference: string;
          p_credited_amount: number;
          p_credited_at: string;
          p_currency: string;
          p_evidence_reference: string;
          p_intent_id: string;
          p_recipient_id: string;
          p_reviewer_note?: string;
        };
        Returns: boolean;
      };
      admin_create_p2p_beneficiary_application: {
        Args: { p_user_id: string };
        Returns: string;
      };
      admin_create_payment_institution: {
        Args: {
          p_code: string;
          p_institution_type: string;
          p_name: string;
          p_sort_order?: number;
        };
        Returns: string;
      };
      admin_create_payment_recipient: {
        Args: {
          p_account_holder: string;
          p_account_identifier: string;
          p_bank_name?: string;
          p_channel: string;
          p_display_name: string;
          p_instructions?: string;
          p_max_amount?: number;
          p_sort_order?: number;
        };
        Returns: string;
      };
      admin_delete_ficha_recebimento: {
        Args: { p_ficha_id: string };
        Returns: boolean;
      };
      admin_delete_product: { Args: { p_product_id: string }; Returns: boolean };
      admin_delete_user: { Args: { p_user_id: string }; Returns: boolean };
      admin_demote_root_admin: { Args: { p_user_id: string }; Returns: boolean };
      admin_get_payment_recipient_workflow_settings: {
        Args: Record<PropertyKey, never>;
        Returns: {
          auto_check_duplicate_identifiers: boolean;
          auto_normalize_identifiers: boolean;
          require_independent_creator_verifier_activator: boolean;
          require_verification_reference: boolean;
          required_distinct_actors: number;
          updated_at: string;
          updated_by: string;
          verification_method: string;
        }[];
      };
      admin_list_identity_verification_cases: {
        Args: { p_status?: string };
        Returns: {
          bank_account_match: boolean;
          case_id: string;
          created_at: string;
          document_type: string;
          email: string;
          face_match: boolean;
          full_name: string;
          identity_match: boolean;
          issuing_country: string;
          liveness_passed: boolean;
          provider_case_reference: string;
          provider_completed_at: string;
          provider_key: string;
          provider_result_code: string;
          reviewed_at: string;
          reviewed_by: string;
          risk_level: string;
          status: string;
          user_id: string;
        }[];
      };
      admin_list_marketplace_commission_candidates: {
        Args: Record<PropertyKey, never>;
        Returns: {
          configured_at: string;
          driver_id: string;
          freight_commission_rate: number;
          freight_total: number;
          pre_order_id: string;
          product_total: number;
        }[];
      };
      admin_list_marketplace_payout_beneficiaries: {
        Args: { p_status?: string };
        Returns: {
          account_holder: string;
          account_identifier: string;
          account_identifier_type: string;
          bank_branch: string;
          bank_name: string;
          beneficiary_id: string;
          bic_swift: string;
          created_at: string;
          full_name: string;
          masked_account_label: string;
          profile_verified: boolean;
          rejection_reason: string;
          status: string;
          user_id: string;
          user_type: string;
        }[];
      };
      admin_list_p2p_beneficiaries: {
        Args: Record<PropertyKey, never>;
        Returns: {
          active_bank_accounts: number;
          application_created_at: string;
          application_id: string;
          application_status: string;
          beneficiary_id: string;
          beneficiary_status: string;
          control_reason: string;
          control_status: string;
          legal_name: string;
          notes: string;
          phone: string;
          rejection_reason: string;
          requested_channels: string[];
          user_id: string;
          verification_level: number;
        }[];
      };
      admin_list_p2p_beneficiary_control_events: {
        Args: { p_beneficiary_id: string };
        Returns: {
          action: string;
          actor_id: string;
          created_at: string;
          id: string;
          reason: string;
        }[];
      };
      admin_list_p2p_manual_bank_status: {
        Args: Record<PropertyKey, never>;
        Returns: {
          compliance_policy_reference: string;
          enabled: boolean;
        }[];
      };
      admin_list_p2p_orders_ready_for_reconciliation: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_holder: string;
          account_identifier: string;
          amount: number;
          beneficiary_confirmed_at: string;
          beneficiary_id: string;
          beneficiary_note: string;
          buyer_id: string;
          currency: string;
          p2p_order_id: string;
          pre_order_id: string;
          proof_path: string;
          proof_uploaded_at: string;
          source_account_last4: string;
          source_bank_name: string;
          source_holder_declared: string;
          source_transfer_at: string;
          submitted_at: string;
          transfer_reference: string;
        }[];
      };
      admin_list_p2p_support_agents: {
        Args: Record<PropertyKey, never>;
        Returns: {
          agent_id: string;
          full_name: string;
        }[];
      };
      admin_list_payment_institutions: {
        Args: Record<PropertyKey, never>;
        Returns: {
          active: boolean;
          archived_at: string;
          code: string;
          id: string;
          institution_type: string;
          name: string;
          sort_order: number;
        }[];
      };
      admin_list_payment_recipient_audit: {
        Args: { p_limit?: number; p_recipient_id?: string };
        Returns: {
          action: string;
          actor_id: string;
          actor_name: string;
          details: Json;
          event_type: string;
          id: string;
          occurred_at: string;
        }[];
      };
      admin_list_payment_recipient_custody: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_holder: string;
          active: boolean;
          bank_name: string;
          channel: string;
          custody_authorization_reference: string;
          custody_created_by: string;
          custody_model: string;
          custody_owner_legal_name: string;
          custody_partner_name: string;
          custody_principal_legal_name: string;
          custody_review_note: string;
          custody_review_reference: string;
          custody_review_status: string;
          custody_reviewed_at: string;
          custody_reviewed_by: string;
          custody_verified_at: string;
          custody_verified_by: string;
          display_name: string;
          recipient_id: string;
          verified_at: string;
        }[];
      };
      admin_list_payment_recipient_custody_events: {
        Args: { p_recipient_id: string };
        Returns: {
          actor_user_id: string;
          created_at: string;
          decision_note: string;
          event_id: string;
          event_type: string;
          evidence_reference: string;
          evidence_storage_path: string;
          new_status: string;
          previous_status: string;
        }[];
      };
      admin_list_payment_recipients: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_holder: string;
          account_identifier: string;
          active: boolean;
          archived_at: string;
          bank_name: string;
          channel: string;
          created_at: string;
          currency: string;
          display_name: string;
          id: string;
          instructions: string;
          max_amount: number;
          sort_order: number;
          updated_at: string;
          verified_at: string;
          verified_by: string;
        }[];
      };
      admin_record_authorized_recipient_payment_not_received: {
        Args: { p_intent_id: string; p_reviewer_note: string };
        Returns: boolean;
      };
      admin_list_pending_manual_payment_reconciliations: {
        Args: Record<PropertyKey, never>;
        Returns: {
          amount: number;
          buyer_id: string;
          buyer_transfer_reference: string;
          currency: string;
          financial_snapshot: Json;
          payment_intent_id: string;
          pre_order_id: string;
          submitted_at: string;
        }[];
      };
      admin_list_pending_p2p_bank_accounts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_holder: string;
          account_id: string;
          account_identifier: string;
          beneficiary_id: string;
          currency: string;
          legal_name: string;
          max_amount: number;
          submitted_at: string;
          user_id: string;
        }[];
      };
      admin_promote_root_admin: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      admin_promote_subadmin: {
        Args: {
          p_permissions: Database['public']['Enums']['admin_permission'][];
          p_user_id: string;
        };
        Returns: boolean;
      };
      admin_promote_super_root: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      admin_reconcile_complete_p2p_order: {
        Args: {
          p_bank_credit_reference: string;
          p_credited_amount: number;
          p_credited_at: string;
          p_evidence_reference: string;
          p_p2p_order_id: string;
          p_reviewer_note?: string;
        };
        Returns: string;
      };
      admin_reconcile_disputed_p2p_order: {
        Args: {
          p_bank_credit_reference: string;
          p_credited_amount: number;
          p_credited_at: string;
          p_evidence_reference: string;
          p_p2p_order_id: string;
          p_reviewer_note?: string;
        };
        Returns: string;
      };
      admin_register_marketplace_payout_beneficiary: {
        Args: {
          p_account_holder: string;
          p_channel: string;
          p_masked_account_label: string;
          p_provider_beneficiary_ref: string;
          p_user_id: string;
        };
        Returns: string;
      };
      admin_reject_product: {
        Args: { p_product_id: string; p_reason?: string };
        Returns: boolean;
      };
      admin_release_marketplace_allocations_after_delivery: {
        Args: { p_freight_load_id: string };
        Returns: number;
      };
      admin_remove_pre_order: {
        Args: { p_order_id: string; p_reason?: string };
        Returns: {
          deleted_at: string;
          deleted_until: string;
          id: string;
        }[];
      };
      admin_restore_pre_order: {
        Args: { p_order_id: string };
        Returns: {
          deleted_at: string;
          deleted_until: string;
          id: string;
          status: string;
        }[];
      };
      admin_review_driver_license: {
        Args: { p_driver_id: string; p_notes?: string; p_status: string };
        Returns: string;
      };
      admin_review_marketplace_payout_beneficiary: {
        Args: {
          p_beneficiary_id: string;
          p_decision: string;
          p_reason?: string;
        };
        Returns: undefined;
      };
      admin_review_p2p_beneficiary_application: {
        Args: {
          p_application_id: string;
          p_daily?: number;
          p_decision: string;
          p_monthly?: number;
          p_per_transaction?: number;
          p_reason?: string;
          p_simultaneous?: number;
        };
        Returns: string;
      };
      admin_review_p2p_beneficiary_application_with_level: {
        Args: {
          p_application_id: string;
          p_decision: string;
          p_evidence_reference?: string;
          p_reason?: string;
          p_verification_level?: number;
        };
        Returns: string;
      };
      admin_review_payment_recipient_custody: {
        Args: {
          p_decision: string;
          p_decision_note: string;
          p_evidence_reference: string;
          p_evidence_storage_path?: string;
          p_recipient_id: string;
        };
        Returns: {
          review_status: string;
          reviewed_at: string;
        }[];
      };
      admin_revoke_subadmin: { Args: { p_user_id: string }; Returns: boolean };
      admin_send_notification: {
        Args: {
          p_message: string;
          p_metadata?: Json;
          p_title: string;
          p_type: string;
          p_user_id: string;
        };
        Returns: string;
      };
      admin_set_marketplace_freight_commission_rate: {
        Args: { p_pre_order_id: string; p_rate: number };
        Returns: boolean;
      };
      admin_set_p2p_beneficiary_control: {
        Args: { p_action: string; p_beneficiary_id: string; p_reason: string };
        Returns: boolean;
      };
      admin_set_p2p_verification_level: {
        Args: {
          p_beneficiary_id: string;
          p_evidence_reference: string;
          p_verification_level: number;
        };
        Returns: boolean;
      };
      admin_set_payment_recipient_active: {
        Args: { p_active: boolean; p_recipient_id: string };
        Returns: boolean;
      };
      admin_set_product_status: {
        Args: { p_product_id: string; p_status: string };
        Returns: boolean;
      };
      admin_set_user_type: {
        Args: {
          p_user_id: string;
          p_user_type: Database['public']['Enums']['user_type_enum'];
        };
        Returns: {
          agent_code: string;
          full_name: string;
          id: string;
          updated_at: string;
          user_type: Database['public']['Enums']['user_type_enum'];
        }[];
      };
      admin_transition_marketplace_payout: {
        Args: {
          p_action: string;
          p_failure_reason?: string;
          p_payout_id: string;
          p_payout_reference?: string;
          p_proof_url?: string;
        };
        Returns: undefined;
      };
      admin_update_payment_institution: {
        Args: {
          p_code: string;
          p_institution_id: string;
          p_institution_type: string;
          p_name: string;
          p_sort_order?: number;
        };
        Returns: boolean;
      };
      admin_update_payment_recipient: {
        Args: {
          p_account_holder: string;
          p_account_identifier: string;
          p_bank_name?: string;
          p_channel: string;
          p_display_name: string;
          p_instructions?: string;
          p_max_amount?: number;
          p_recipient_id: string;
          p_sort_order?: number;
        };
        Returns: boolean;
      };
      admin_update_payment_recipient_workflow_settings: {
        Args: {
          p_auto_check_duplicate_identifiers: boolean;
          p_auto_normalize_identifiers: boolean;
          p_require_verification_reference: boolean;
        };
        Returns: boolean;
      };
      admin_update_pre_order_status: {
        Args: { p_order_id: string; p_status: string };
        Returns: {
          id: string;
          status: string;
          updated_at: string;
        }[];
      };
      admin_update_product: {
        Args: {
          p_description: string;
          p_harvest_date: string;
          p_logistics_access: string;
          p_min_order_quantity: number;
          p_municipality_id: string;
          p_package_weight_kg: number | null;
          p_packaging_type: string;
          p_price: number;
          p_product_condition: string;
          p_product_id: string;
          p_product_type: string;
          p_product_variety: string;
          p_province_id: string;
          p_quantity: number;
          p_sale_unit: string;
        };
        Returns: boolean;
      };
      admin_update_sourcing_request_status: {
        Args: { p_admin_notes?: string; p_request_id: string; p_status: string };
        Returns: undefined;
      };
      admin_update_subadmin_permissions: {
        Args: {
          p_permissions: Database['public']['Enums']['admin_permission'][];
          p_user_id: string;
        };
        Returns: boolean;
      };
      admin_verify_p2p_bank_account: {
        Args: {
          p_account_id: string;
          p_evidence_reference: string;
          p_reviewer_note?: string;
        };
        Returns: boolean;
      };
      admin_verify_payment_recipient:
        | { Args: { p_recipient_id: string }; Returns: boolean }
        | {
            Args: { p_recipient_id: string; p_verification_reference: string };
            Returns: boolean;
          };
      advance_freight_load: {
        Args: { p_freight_load_id: string };
        Returns: string;
      };
      advance_freight_load_status: {
        Args: { p_freight_load_id: string; p_status: string };
        Returns: {
          delivered_at: string;
          driver_id: string;
          id: string;
          in_transit_at: string;
          status: string;
        }[];
      };
      apply_wallet_payment_webhook: {
        Args: {
          p_amount: number;
          p_body_sha256: string;
          p_currency: string;
          p_event_type: string;
          p_provider_event_id: string;
          p_provider_id: string;
          p_provider_reference: string;
          p_provider_status: string;
        };
        Returns: string;
      };
      archive_financial_receipt: {
        Args: {
          p_entity_id: string;
          p_receipt_type: string;
          p_sha256: string;
          p_storage_path: string;
        };
        Returns: string;
      };
      assert_payment_admin: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      assign_p2p_dispute_support: {
        Args: {
          p_agent_id: string;
          p_assignment_note: string;
          p_dispute_id: string;
        };
        Returns: string;
      };
      begin_notification_push_delivery: {
        Args: { p_dispatch_token: string; p_id: string };
        Returns: boolean;
      };
      block_funds: {
        Args: {
          p_amount: number;
          p_description?: string;
          p_reference_id: string;
          p_user_id: string;
        };
        Returns: string;
      };
      can_access_financial_receipt: {
        Args: { p_entity_id: string; p_receipt_type: string; p_user_id: string };
        Returns: boolean;
      };
      can_view_agri_finance: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      cancel_pre_order: {
        Args: { p_order_id: string };
        Returns: {
          id: string;
          status: string;
          updated_at: string;
        }[];
      };
      claim_agent_task: {
        Args: { p_lease_seconds?: number; p_worker_id: string };
        Returns: {
          assigned_agent: string | null;
          attempt_count: number;
          autonomy_mode: string;
          available_at: string;
          completed_at: string | null;
          created_at: string;
          error_code: string | null;
          id: string;
          idempotency_key: string | null;
          input_payload: NonNullable<Json>;
          locked_at: string | null;
          priority: number;
          requested_by: string | null;
          result_payload: Json | null;
          risk_level: string;
          status: string;
          subject_id: string | null;
          subject_type: string | null;
          task_type: string;
          updated_at: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'agent_tasks';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      claim_chat_attachment_deletions_for_participant: {
        Args: Record<PropertyKey, never>;
        Returns: {
          bucket_id: string;
          object_paths: string[];
          queue_id: string;
        }[];
      };
      claim_chat_attachment_deletions_service: {
        Args: Record<PropertyKey, never>;
        Returns: {
          bucket_id: string;
          object_paths: string[];
          queue_id: string;
        }[];
      };
      claim_email_outbox: {
        Args: { p_limit?: number };
        Returns: {
          attempts: number;
          available_at: string;
          created_at: string;
          dedupe_key: string;
          id: string;
          last_error: string | null;
          locked_at: string | null;
          payload: NonNullable<Json>;
          priority: number;
          provider_id: string | null;
          recipient: string;
          scheduled_at: string;
          sent_at: string | null;
          status: string;
          subject: string;
          template: string;
          updated_at: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'email_outbox';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      claim_map_geocoding_request: {
        Args: { p_query_key: string };
        Returns: {
          cached_results: Json;
          request_allowed: boolean;
        }[];
      };
      claim_notification_push_queue: {
        Args: { p_limit?: number };
        Returns: {
          attempts: number;
          created_at: string;
          delivery_started_at: string | null;
          dispatch_token: string;
          dispatched_at: string | null;
          id: string;
          last_error: string | null;
          locked_at: string | null;
          next_attempt_at: string;
          notification_id: string;
          status: string;
          updated_at: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'notification_push_queue';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      classify_email_provider: { Args: { p_email: string }; Returns: string };
      cleanup_unverified_users: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      complete_chat_attachment_deletion_for_participant: {
        Args: { p_queue_id: string };
        Returns: boolean;
      };
      complete_chat_attachment_deletion_service: {
        Args: { p_queue_id: string };
        Returns: boolean;
      };
      complete_email_outbox: {
        Args: { p_id: string; p_provider_id: string };
        Returns: undefined;
      };
      complete_notification_push_queue: {
        Args: { p_id: string };
        Returns: undefined;
      };
      complete_user_profile: {
        Args: {
          p_full_name: string;
          p_identity_document: string;
          p_load_capacity_kg?: number;
          p_municipality_id: string;
          p_phone: string;
          p_province_id: string;
          p_user_type: Database['public']['Enums']['user_type_enum'];
        };
        Returns: boolean;
      };
      confirm_freight_handover: {
        Args: { p_freight_load_id: string };
        Returns: undefined;
      };
      confirm_freight_receipt: {
        Args: { p_freight_load_id: string };
        Returns: undefined;
      };
      confirm_p2p_destination_match: {
        Args: { p_p2p_order_id: string };
        Returns: boolean;
      };
      confirm_p2p_payment_received: {
        Args: { p_note?: string; p_p2p_order_id: string };
        Returns: string;
      };
      confirm_supplier_handover: {
        Args: { p_freight_load_id: string };
        Returns: string;
      };
      confirm_supplier_handover_receipt: {
        Args: { p_freight_load_id: string };
        Returns: string;
      };
      consume_api_rate_limit: {
        Args: {
          p_bucket_key: string;
          p_max_requests: number;
          p_window_seconds: number;
        };
        Returns: boolean;
      };
      consume_payment_intent_rate_limit: {
        Args: {
          p_max_requests: number;
          p_user_id: string;
          p_window_seconds: number;
        };
        Returns: boolean;
      };
      create_admin_notifications: {
        Args: {
          p_message: string;
          p_metadata?: Json;
          p_title: string;
          p_type: string;
        };
        Returns: undefined;
      };
      create_authorized_recipient_payment_intent: {
        Args: {
          p_idempotency_key: string;
          p_pre_order_id: string;
          p_recipient_id: string;
        };
        Returns: {
          account_holder: string;
          account_identifier: string;
          amount: number;
          bank_name: string;
          channel: string;
          currency: string;
          instructions: string;
          intent_id: string;
          pre_order_id: string;
          recipient_id: string;
          recipient_name: string;
          status: string;
        }[];
      };
      create_freight_settlement_if_ready: {
        Args: { p_freight_load_id: string };
        Returns: undefined;
      };
      create_green_point_order: {
        Args: {
          p_pickup_date: string;
          p_point_id: string;
          p_product_id: string;
          p_quantity: number;
        };
        Returns: {
          buyer_id: string;
          created_at: string;
          id: string;
          payment_method: string;
          pickup_date: string;
          point_id: string;
          status: string;
          total_amount: number;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'green_point_orders';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_marketplace_cart_order:
        | {
            Args: {
              p_delivery_lat?: number;
              p_delivery_lng?: number;
              p_delivery_location: string;
              p_idempotency_key?: string;
              p_items: Json;
              p_requested_delivery_date: string;
            };
            Returns: Json;
          }
        | {
            Args: {
              p_delivery_lat: number;
              p_delivery_lng: number;
              p_delivery_location: string;
              p_freight_preference: string;
              p_idempotency_key: string;
              p_items: Json;
              p_requested_delivery_date: string;
            };
            Returns: Json;
          };
      create_marketplace_pre_order: {
        Args: {
          p_delivery_lat?: number;
          p_delivery_lng?: number;
          p_idempotency_key?: string;
          p_location: string;
          p_product_id: string;
          p_quantity: number;
        };
        Returns: {
          id: string;
          product_id: string;
          quantity: number;
          reservation_expires_at: string;
          status: string;
          total_price: number;
          unit_price: number;
        }[];
      };
      create_notification: {
        Args: {
          p_message: string;
          p_metadata?: Json;
          p_title: string;
          p_type: string;
          p_user_id: string;
        };
        Returns: string;
      };
      create_p2p_order: {
        Args: { p_payment_channel: string; p_pre_order_id: string };
        Returns: string;
      };
      create_sourcing_supplier_lead: {
        Args: {
          p_company_name: string;
          p_contact_name: string;
          p_locality?: string;
          p_municipality_id?: string;
          p_phone: string;
          p_product_name: string;
          p_province_id?: string;
          p_source?: string;
        };
        Returns: string;
      };
      create_sourcing_supplier_quote: {
        Args: {
          p_available_quantity: number;
          p_currency?: string;
          p_expected_delivery_date?: string;
          p_notes?: string;
          p_quality_notes?: string;
          p_sourcing_request_id: string;
          p_supplier_id: string;
          p_unit: string;
          p_unit_price: number;
          p_valid_until?: string;
        };
        Returns: string;
      };
      delete_chat_message_for_everyone: {
        Args: { p_message_id: string };
        Returns: string;
      };
      dispatch_notification_push_queue: {
        Args: { p_limit?: number };
        Returns: number;
      };
      expire_marketplace_reservations: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      expire_p2p_orders: { Args: Record<PropertyKey, never>; Returns: number };
      fail_chat_attachment_deletion_for_participant: {
        Args: { p_error: string; p_queue_id: string };
        Returns: boolean;
      };
      fail_chat_attachment_deletion_service: {
        Args: { p_error: string; p_queue_id: string };
        Returns: boolean;
      };
      fail_email_outbox: {
        Args: { p_error: string; p_id: string; p_retry?: boolean };
        Returns: undefined;
      };
      fail_notification_push_queue: {
        Args: { p_error: string; p_id: string; p_retry?: boolean };
        Returns: undefined;
      };
      finish_agent_task: {
        Args: {
          p_error_code?: string;
          p_event_payload?: Json;
          p_event_type?: string;
          p_result_payload?: Json;
          p_retry_seconds?: number;
          p_status: string;
          p_task_id: string;
          p_worker_id: string;
        };
        Returns: {
          assigned_agent: string | null;
          attempt_count: number;
          autonomy_mode: string;
          available_at: string;
          completed_at: string | null;
          created_at: string;
          error_code: string | null;
          id: string;
          idempotency_key: string | null;
          input_payload: NonNullable<Json>;
          locked_at: string | null;
          priority: number;
          requested_by: string | null;
          result_payload: Json | null;
          risk_level: string;
          status: string;
          subject_id: string | null;
          subject_type: string | null;
          task_type: string;
          updated_at: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'agent_tasks';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      firewall_consume: {
        Args: {
          p_bucket_key: string;
          p_max_requests: number;
          p_window_seconds: number;
        };
        Returns: boolean;
      };
      firewall_is_blocked: {
        Args: { p_identifier: string; p_identifier_type: string };
        Returns: boolean;
      };
      firewall_record_event: {
        Args: {
          p_action: string;
          p_identifier: string;
          p_identifier_type: string;
          p_metadata: Json;
          p_method: string;
          p_reason: string;
          p_risk_score: number;
          p_route: string;
          p_status_code: number;
          p_user_agent: string;
          p_user_id: string;
        };
        Returns: undefined;
      };
      generate_agent_code: { Args: Record<PropertyKey, never>; Returns: string };
      generate_email_otp: {
        Args: { p_email: string; p_user_id: string };
        Returns: string;
      };
      get_admin_finance_access: {
        Args: Record<PropertyKey, never>;
        Returns: {
          can_manage_viewers: boolean;
          can_view: boolean;
        }[];
      };
      get_admin_finance_user_names: {
        Args: { p_user_ids: string[] };
        Returns: {
          full_name: string;
          user_id: string;
        }[];
      };
      get_admin_operational_metrics: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_last_30_days: number;
          metric_group: string;
          status: string;
          total_count: number;
        }[];
      };
      get_admin_user_metrics: {
        Args: Record<PropertyKey, never>;
        Returns: {
          registered_last_30_days: number;
          user_count: number;
          user_type: string;
          verified_count: number;
        }[];
      };
      get_agent_id_by_code: { Args: { p_code: string }; Returns: string };
      get_agent_referral_stats: {
        Args: { agent_user_id: string };
        Returns: {
          recent_referrals: Json;
          total_points: number;
          total_referrals: number;
        }[];
      };
      get_agrilink_ad_analytics: {
        Args: { p_ad_id: string };
        Returns: {
          click_through_rate: number;
          clicks: number;
          impressions: number;
          unique_visitors: number;
        }[];
      };
      get_chat_cleanup_cron_secret_service: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      get_chat_last_seen: { Args: { p_user_id: string }; Returns: string };
      get_confirmed_authorized_payment_receipt: {
        Args: { p_pre_order_id: string };
        Returns: Json;
      };
      get_current_legal_documents: {
        Args: Record<PropertyKey, never>;
        Returns: {
          body_markdown: string;
          content_sha256: string;
          document_key: string;
          published_at: string;
          title: string;
          version: string;
        }[];
      };
      get_freight_delivery_evidence: {
        Args: { p_freight_load_id: string };
        Returns: Json;
      };
      get_freight_load_qr_details: {
        Args: { p_qr_token: string };
        Returns: {
          buyer_name: string;
          buyer_phone: string;
          currency: string;
          destination_label: string;
          display_id: string;
          driver_name: string;
          driver_phone: string;
          id: string;
          notes: string;
          offered_price: number;
          order_display_id: string;
          order_status: string;
          origin_label: string;
          payment_status: string;
          pickup_date: string;
          pre_order_id: string;
          product_name: string;
          qr_token: string;
          route_distance_km: number;
          route_duration_minutes: number;
          status: string;
          weight_kg: number;
        }[];
      };
      get_freight_load_qr_details_by_id: {
        Args: { p_freight_load_id: string };
        Returns: {
          buyer_name: string;
          buyer_phone: string;
          currency: string;
          destination_label: string;
          display_id: string;
          driver_name: string;
          driver_phone: string;
          id: string;
          notes: string;
          offered_price: number;
          order_display_id: string;
          order_status: string;
          origin_label: string;
          payment_status: string;
          pickup_date: string;
          pre_order_id: string;
          product_name: string;
          route_distance_km: number;
          route_duration_minutes: number;
          status: string;
          weight_kg: number;
        }[];
      };
      get_freight_pricing_settings: {
        Args: Record<PropertyKey, never>;
        Returns: {
          base_fare_kz: number;
          category_multipliers: Json;
          rate_per_100kg_kz: number;
          rate_per_km_kz: number;
          rate_per_km_per_100kg: number;
          updated_at: string;
        }[];
      };
      get_marketplace_checkout_summary: {
        Args: { p_pre_order_id: string };
        Returns: {
          currency: string;
          freight_total: number;
          payment_ready: boolean;
          pre_order_id: string;
          product_total: number;
          reason: string;
          total: number;
        }[];
      };
      get_marketplace_payment_recipients: {
        Args: { p_pre_order_id: string };
        Returns: {
          account_holder: string;
          account_identifier: string;
          channel: string;
          currency: string;
          display_name: string;
          id: string;
          instructions: string;
        }[];
      };
      get_marketplace_payout_receipt: {
        Args: { p_payout_id: string };
        Returns: Json;
      };
      get_marketplace_reputation: {
        Args: { p_user_id: string };
        Returns: {
          driver_average: number;
          driver_review_count: number;
          supplier_average: number;
          supplier_review_count: number;
        }[];
      };
      get_marketplace_transaction_history: {
        Args: { p_pre_order_id: string };
        Returns: {
          actor_id: string;
          actor_role: string;
          created_at: string;
          event_id: string;
          event_type: string;
          from_status: string;
          metadata: Json;
          to_status: string;
        }[];
      };
      get_marketplace_transaction_receipt: {
        Args: { p_pre_order_id: string };
        Returns: Json;
      };
      get_marketplace_transaction_receipt_internal: {
        Args: { p_pre_order_id: string };
        Returns: Json;
      };
      get_my_confirmed_authorized_payment_receipt_ids: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      get_my_freight_proposals_with_schedule: {
        Args: Record<PropertyKey, never>;
        Returns: {
          buyer_id: string;
          created_at: string;
          currency: string;
          destination_label: string;
          driver_commitment_confirmed_at: string;
          driver_display_name: string;
          driver_id: string;
          freight_load_id: string;
          id: string;
          origin_label: string;
          pickup_window_start: string | null;
          pickup_window_end: string | null;
          pre_order_id: string;
          price: number;
          price_method: string;
          product_name: string;
          resolved_destination_lat: number | null;
          resolved_destination_lng: number | null;
          resolved_origin_lat: number | null;
          resolved_origin_lng: number | null;
          revision: number;
          route_distance_km: number | null;
          route_duration_minutes: number | null;
          selected_at: string | null;
          snapped_destination_lat: number | null;
          snapped_destination_lng: number | null;
          snapped_origin_lat: number | null;
          snapped_origin_lng: number | null;
          status: string;
          supplier_id: string;
          supplier_responded_at: string | null;
          updated_at: string;
          vehicle_display_name: string;
          vehicle_id: string | null;
          weight_kg: number;
        }[];
      };
      get_driver_freight_schedule: {
        Args: { p_from?: string; p_to?: string };
        Returns: {
          id: string;
          driver_id: string;
          vehicle_id: string | null;
          product_name: string;
          origin_label: string;
          destination_label: string;
          weight_kg: number;
          status: string;
          pickup_date: string | null;
          pickup_window_start: string | null;
          pickup_window_end: string | null;
          expected_arrival_at: string | null;
          route_duration_minutes: number | null;
          schedule_buffer_before_minutes: number;
          schedule_buffer_after_minutes: number;
        }[];
      };
      update_driver_freight_schedule: {
        Args: {
          p_freight_load_id: string;
          p_pickup_window_start: string;
          p_pickup_window_end: string;
        };
        Returns: {
          freight_load_id: string;
          pickup_window_start: string;
          pickup_window_end: string;
          expected_arrival_at: string;
        }[];
      };
      process_freight_schedule_reminders: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      get_my_freight_proposals: {
        Args: Record<PropertyKey, never>;
        Returns: {
          buyer_id: string;
          created_at: string;
          currency: string;
          destination_label: string;
          driver_commitment_confirmed_at: string;
          driver_display_name: string;
          driver_id: string;
          freight_load_id: string;
          id: string;
          origin_label: string;
          pre_order_id: string;
          price: number;
          price_method: string;
          product_name: string;
          resolved_destination_lat: number;
          resolved_destination_lng: number;
          resolved_origin_lat: number;
          resolved_origin_lng: number;
          revision: number;
          route_distance_km: number;
          route_duration_minutes: number;
          selected_at: string;
          snapped_destination_lat: number;
          snapped_destination_lng: number;
          snapped_origin_lat: number;
          snapped_origin_lng: number;
          status: string;
          supplier_id: string;
          supplier_responded_at: string;
          updated_at: string;
          vehicle_display_name: string;
          vehicle_id: string;
          weight_kg: number;
        }[];
      };
      get_my_identity_verification_status: {
        Args: Record<PropertyKey, never>;
        Returns: {
          bank_account_match: boolean;
          document_type: string;
          face_match: boolean;
          identity_match: boolean;
          issuing_country: string;
          liveness_passed: boolean;
          provider_completed_at: string;
          risk_level: string;
          status: string;
          updated_at: string;
        }[];
      };
      get_my_marketplace_payout_beneficiary_status: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_holder: string;
          created_at: string;
          id: string;
          masked_account_label: string;
          rejection_reason: string;
          status: string;
          verified_at: string;
        }[];
      };
      get_my_marketplace_payout_beneficiary_status_v2: {
        Args: Record<PropertyKey, never>;
        Returns: {
          account_holder: string;
          account_identifier_type: string;
          bank_name: string;
          created_at: string;
          id: string;
          masked_account_label: string;
          rejection_reason: string;
          status: string;
          verified_at: string;
        }[];
      };
      get_my_p2p_operations: {
        Args: Record<PropertyKey, never>;
        Returns: {
          actor_role: string;
          amount: number;
          beneficiary_account_id: string;
          beneficiary_id: string;
          beneficiary_receipt_confirmed_at: string;
          beneficiary_receipt_confirmed_by: string;
          buyer_id: string;
          buyer_payment_proof_path: string;
          buyer_payment_proof_uploaded_at: string;
          created_at: string;
          currency: string;
          expires_at: string;
          id: string;
          payment_channel: string;
          pre_order_id: string;
          status: string;
          transfer_reference: string;
        }[];
      };
      get_my_p2p_operations_page: {
        Args: {
          p_before_created_at?: string;
          p_before_id?: string;
          p_limit?: number;
        };
        Returns: {
          actor_role: string;
          amount: number;
          beneficiary_account_id: string;
          beneficiary_id: string;
          buyer_id: string;
          created_at: string;
          currency: string;
          expires_at: string;
          id: string;
          payment_channel: string;
          pre_order_id: string;
          status: string;
          transfer_reference: string;
        }[];
      };
      get_my_payment_reconciliation_receipts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          bank_credit_reference: string;
          credited_amount: number;
          currency: string;
          payment_intent_id: string;
          reconciled_at: string;
          reconciliation_id: string;
        }[];
      };
      get_my_unread_message_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          conversation_id: string;
          unread_count: number;
        }[];
      };
      get_or_create_conversation: {
        Args: { p_other_user_id: string; p_user_id: string };
        Returns: string;
      };
      get_order_buyer_contact: {
        Args: { p_pre_order_id: string };
        Returns: {
          email: string;
          full_name: string;
          phone: string;
        }[];
      };
      get_p2p_fund_trace: {
        Args: { p_p2p_order_id: string };
        Returns: {
          bank_credit_reference: string;
          bank_evidence_reference: string;
          beneficiary_account_id: string;
          beneficiary_id: string;
          buyer_id: string;
          credit_verification_status: string;
          credited_amount: number;
          credited_at: string;
          destination_account_identifier: string;
          destination_account_last4: string;
          destination_account_verified_at: string;
          destination_currency: string;
          destination_holder: string;
          p2p_order_id: string;
          payment_intent_id: string;
          reconciled_at: string;
          reconciled_by: string;
          source_account_last4: string;
          source_bank_name: string;
          source_holder_declared: string;
          source_transfer_at: string;
          source_transfer_reference: string;
          source_verification_status: string;
        }[];
      };
      get_p2p_order_payment_instructions: {
        Args: { p_p2p_order_id: string };
        Returns: {
          account_holder: string;
          account_identifier: string;
          beneficiary_id: string;
          beneficiary_legal_name: string;
          channel: string;
          currency: string;
          id: string;
          instructions: string;
        }[];
      };
      get_p2p_support_case_queue: {
        Args: Record<PropertyKey, never>;
        Returns: {
          amount: number;
          assigned_at: string;
          assigned_to: string;
          assignment_note: string;
          beneficiary_id: string;
          buyer_id: string;
          created_at: string;
          currency: string;
          dispute_id: string;
          dispute_status: string;
          opened_by: string;
          order_status: string;
          p2p_order_id: string;
          payment_channel: string;
          reason: string;
          updated_at: string;
        }[];
      };
      get_p2p_support_case_queue_v2: {
        Args: Record<PropertyKey, never>;
        Returns: {
          amount: number;
          assigned_at: string;
          assigned_to: string;
          assignment_note: string;
          bank_credit_reference: string;
          bank_credited_amount: number;
          bank_credited_at: string;
          bank_evidence_reference: string;
          bank_reconciled_at: string;
          beneficiary_id: string;
          buyer_id: string;
          created_at: string;
          currency: string;
          dispute_id: string;
          dispute_status: string;
          opened_by: string;
          order_status: string;
          p2p_order_id: string;
          payment_channel: string;
          reason: string;
          updated_at: string;
        }[];
      };
      get_p2p_transaction_history: {
        Args: { p_p2p_order_id: string };
        Returns: {
          actor_id: string;
          actor_role: string;
          created_at: string;
          event_id: string;
          event_type: string;
          from_status: string;
          metadata: Json;
          to_status: string;
        }[];
      };
      get_p2p_transaction_receipt: {
        Args: { p_p2p_order_id: string };
        Returns: Json;
      };
      get_p2p_transaction_receipt_v2: {
        Args: { p_p2p_order_id: string };
        Returns: Json;
      };
      get_payment_reconciliation_receipt: {
        Args: { p_payment_intent_id: string };
        Returns: Json;
      };
      get_product_contact: {
        Args: { p_product_id: string };
        Returns: {
          contact: string;
          farmer_name: string;
        }[];
      };
      get_product_share_analytics: {
        Args: { p_product_id: string };
        Returns: {
          clicks: number;
          conversions: number;
          unique_visitors: number;
          visits: number;
        }[];
      };
      get_public_user_profile: {
        Args: { p_user_id: string };
        Returns: {
          avatar_url: string;
          created_at: string;
          full_name: string;
          id: string;
          municipality_id: string;
          province_id: string;
          user_type: Database['public']['Enums']['user_type_enum'];
        }[];
      };
      get_top_agents_by_referrals: {
        Args: { limit_count?: number };
        Returns: {
          agent_avatar: string;
          agent_id: string;
          agent_name: string;
          total_points: number;
          total_referrals: number;
        }[];
      };
      get_user_connection_count: {
        Args: { p_user_id: string };
        Returns: number;
      };
      get_work_session_stats: {
        Args: { p_end_date?: string; p_start_date?: string; p_user_id: string };
        Returns: {
          avg_session_minutes: number;
          total_minutes: number;
          total_sessions: number;
        }[];
      };
      has_admin_permission: {
        Args: {
          _permission: Database['public']['Enums']['admin_permission'];
          _user_id: string;
        };
        Returns: boolean;
      };
      has_role: {
        Args: {
          _role: Database['public']['Enums']['app_role'];
          _user_id: string;
        };
        Returns: boolean;
      };
      hide_chat_message_for_me: {
        Args: { p_message_id: string };
        Returns: boolean;
      };
      is_agri_finance_owner: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_agrilink_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_p2p_beneficiary_onboarding_enabled: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_p2p_manual_bank_enabled: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_root_admin: { Args: { _user_id: string }; Returns: boolean };
      is_super_root: { Args: { _user_id: string }; Returns: boolean };
      is_support_agent: { Args: { _user_id: string }; Returns: boolean };
      is_valid_email_outbox_worker_secret: {
        Args: { p_candidate: string };
        Returns: boolean;
      };
      list_admin_finance_candidates: {
        Args: Record<PropertyKey, never>;
        Returns: {
          email: string;
          full_name: string;
          is_viewer: boolean;
          user_id: string;
          user_type: string;
        }[];
      };
      list_admin_finance_viewers: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          email: string;
          full_name: string;
          user_id: string;
        }[];
      };
      open_p2p_dispute: {
        Args: { p_p2p_order_id: string; p_reason: string };
        Returns: string;
      };
      p2p_actor_can_view_order: {
        Args: { p_order_id: string; p_user_id: string };
        Returns: boolean;
      };
      payment_institution_type_for_channel: {
        Args: { p_channel: string };
        Returns: string;
      };
      payment_status_transition_allowed: {
        Args: { new_status: string; old_status: string };
        Returns: boolean;
      };
      process_deposit: {
        Args: { p_amount: number; p_description?: string; p_user_id: string };
        Returns: string;
      };
      process_internal_transfer:
        | {
            Args: {
              p_amount: number;
              p_description?: string;
              p_from_user_id: string;
              p_to_user_id: string;
            };
            Returns: string;
          }
        | {
            Args: {
              p_amount: number;
              p_description: string;
              p_from_user_id: string;
              p_operation_id: string;
              p_to_user_id: string;
            };
            Returns: string;
          };
      purge_expired_pre_order_trash: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      rate_agrilink_ad: {
        Args: { p_ad_id: string; p_rating: number };
        Returns: {
          rating_average: number;
          rating_count: number;
        }[];
      };
      record_agrilink_ad_event: {
        Args: {
          p_ad_id: string;
          p_event_type: string;
          p_visitor_token?: string;
        };
        Returns: boolean;
      };
      record_freight_load_location: {
        Args: {
          p_accuracy_m: number | null;
          p_freight_load_id: string;
          p_heading_deg: number | null;
          p_latitude: number;
          p_longitude: number;
          p_record_history: boolean;
          p_speed_mps: number | null;
        };
        Returns: string;
      };
      record_freight_load_location_batch: {
        Args: {
          p_device_id: string;
          p_freight_load_id: string;
          p_samples: Json;
        };
        Returns: number;
      };
      record_freight_load_location_sample: {
        Args: {
          p_accuracy_m: number | null;
          p_freight_load_id: string;
          p_heading_deg: number | null;
          p_latitude: number;
          p_longitude: number;
          p_sample_id: string;
          p_sampled_at: string;
          p_speed_mps: number | null;
        };
        Returns: string;
      };
      record_identity_provider_result: {
        Args: {
          p_bank_account_match: boolean;
          p_document_type: string;
          p_face_match: boolean;
          p_identity_match: boolean;
          p_issuing_country: string;
          p_liveness_passed: boolean;
          p_provider_case_reference: string;
          p_provider_completed_at: string;
          p_provider_key: string;
          p_provider_result_code: string;
          p_risk_level: string;
          p_user_id: string;
        };
        Returns: string;
      };
      record_order_transaction_event: {
        Args: {
          p_actor_id?: string;
          p_event_type: string;
          p_freight_load_id?: string;
          p_from_status?: string;
          p_metadata?: Json;
          p_order_id?: string;
          p_pre_order_id?: string;
          p_to_status?: string;
        };
        Returns: string;
      };
      record_product_share_event: {
        Args: {
          p_event_type: string;
          p_pre_order_id?: string;
          p_product_id: string;
          p_visitor_token?: string;
        };
        Returns: boolean;
      };
      register_push_subscription: {
        Args: { p_auth_key: string; p_endpoint: string; p_p256dh_key: string };
        Returns: boolean;
      };
      release_blocked_funds: {
        Args: {
          p_commission_percentage?: number;
          p_seller_user_id: string;
          p_transaction_id: string;
        };
        Returns: boolean;
      };
      release_marketplace_reservation: {
        Args: { p_expired?: boolean; p_order_id: string };
        Returns: undefined;
      };
      request_email_confirmation: {
        Args: { user_email: string };
        Returns: Json;
      };
      resolve_p2p_dispute: {
        Args: {
          p_dispute_id: string;
          p_refund_reference?: string;
          p_resolution: string;
          p_resolution_note?: string;
        };
        Returns: string;
      };
      respond_to_freight_proposal: {
        Args: { p_approved: boolean; p_proposal_id: string };
        Returns: {
          driver_id: string;
          freight_load_id: string;
          id: string;
          status: string;
        }[];
      };
      respond_to_pre_order: {
        Args: { p_order_id: string; p_status: string };
        Returns: {
          id: string;
          status: string;
          updated_at: string;
        }[];
      };
      review_driver_vehicle: {
        Args: { p_notes?: string; p_status: string; p_vehicle_id: string };
        Returns: string;
      };
      select_freight_proposal: {
        Args: { p_proposal_id: string };
        Returns: {
          freight_load_id: string;
          id: string;
          status: string;
        }[];
      };
      send_message:
        | {
            Args: {
              p_content: string;
              p_files?: Json;
              p_receiver: string;
              p_sender: string;
            };
            Returns: string;
          }
        | {
            Args: {
              p_content: string;
              p_conversation: string;
              p_receiver: string;
              p_sender: string;
            };
            Returns: undefined;
          };
      set_admin_finance_viewer: {
        Args: { p_enabled: boolean; p_user_id: string };
        Returns: boolean;
      };
      set_freight_load_route_coordinates: {
        Args: {
          p_destination_lat: number;
          p_destination_lng: number;
          p_freight_load_id: string;
          p_origin_lat: number;
          p_origin_lng: number;
        };
        Returns: string;
      };
      set_freight_load_route_details: {
        Args: {
          p_destination_label: string;
          p_destination_lat: number;
          p_destination_lng: number;
          p_freight_load_id: string;
          p_origin_lat: number;
          p_origin_lng: number;
        };
        Returns: string;
      };
      set_freight_pricing_model: {
        Args: {
          p_base_fare_kz: number;
          p_category_multipliers: Json;
          p_rate_per_100kg_kz: number;
          p_rate_per_km_kz: number;
        };
        Returns: {
          base_fare_kz: number;
          category_multipliers: Json;
          rate_per_100kg_kz: number;
          rate_per_km_kz: number;
          updated_at: string;
        }[];
      };
      set_freight_pricing_rate: {
        Args: { p_rate: number };
        Returns: {
          rate_per_km_per_100kg: number;
          updated_at: string;
        }[];
      };
      set_my_identity_document: {
        Args: { p_identity_document: string };
        Returns: {
          agent_code: string | null;
          auth_provider: string | null;
          avatar_url: string | null;
          cover_url: string | null;
          created_at: string | null;
          email: string | null;
          email_provider: string | null;
          email_verified: boolean | null;
          full_name: string;
          id: string;
          identity_document: string | null;
          is_root_admin: boolean | null;
          is_super_root: boolean | null;
          load_capacity_kg: number | null;
          municipality_id: string | null;
          phone: string | null;
          phone_verified: boolean | null;
          province_id: string | null;
          referred_by_agent_id: string | null;
          updated_at: string | null;
          user_type: Database['public']['Enums']['user_type_enum'] | null;
          verified: boolean;
          verified_at: string | null;
          verified_by: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'users';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_p2p_beneficiary_availability: {
        Args: { p_status: string };
        Returns: boolean;
      };
      set_sourcing_supplier_verification: {
        Args: {
          p_status: string;
          p_supplier_id: string;
          p_verification_notes: string;
        };
        Returns: undefined;
      };
      submit_agent_task: {
        Args: {
          p_autonomy_mode: string;
          p_idempotency_key: string;
          p_input_payload: Json;
          p_requested_by: string;
          p_risk_level: string;
          p_task_type: string;
        };
        Returns: {
          assigned_agent: string | null;
          attempt_count: number;
          autonomy_mode: string;
          available_at: string;
          completed_at: string | null;
          created_at: string;
          error_code: string | null;
          id: string;
          idempotency_key: string | null;
          input_payload: NonNullable<Json>;
          locked_at: string | null;
          priority: number;
          requested_by: string | null;
          result_payload: Json | null;
          risk_level: string;
          status: string;
          subject_id: string | null;
          subject_type: string | null;
          task_type: string;
          updated_at: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'agent_tasks';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      submit_authorized_recipient_payment_proof: {
        Args: {
          p_intent_id: string;
          p_note?: string;
          p_transfer_reference: string;
        };
        Returns: boolean;
      };
      submit_freight_delivery_evidence: {
        Args: {
          p_accuracy_m?: number;
          p_freight_load_id: string;
          p_latitude: number;
          p_longitude: number;
          p_photo_path: string;
          p_recipient_name: string;
          p_signature_path: string;
        };
        Returns: string;
      };
      submit_freight_quote: {
        Args: {
          p_driver_commitment_confirmed: boolean;
          p_freight_load_id: string;
          p_manual_price: number;
          p_price_method: string;
          p_resolved_destination_lat: number;
          p_resolved_destination_lng: number;
          p_resolved_origin_lat: number;
          p_resolved_origin_lng: number;
          p_route_distance_km: number;
          p_route_duration_minutes: number;
          p_snapped_destination_lat: number;
          p_snapped_destination_lng: number;
          p_snapped_origin_lat: number;
          p_snapped_origin_lng: number;
          p_pickup_window_start: string;
          p_pickup_window_end: string;
          p_vehicle_id: string;
        };
        Returns: {
          driver_id: string;
          driver_offered_price: number;
          freight_load_id: string;
          id: string;
          revision: number;
          status: string;
        }[];
      };
      submit_marketplace_purchase_review: {
        Args: {
          p_comment?: string;
          p_driver_rating?: number;
          p_pre_order_id: string;
          p_supplier_rating: number;
        };
        Returns: string;
      };
      submit_my_marketplace_payout_bank_details: {
        Args: {
          p_account_holder: string;
          p_account_identifier: string;
          p_account_identifier_type: string;
          p_bank_branch?: string;
          p_bank_name: string;
          p_bic_swift?: string;
        };
        Returns: string;
      };
      submit_p2p_beneficiary_application: {
        Args: {
          p_legal_name: string;
          p_notes?: string;
          p_phone: string;
          p_requested_channels: string[];
        };
        Returns: string;
      };
      submit_p2p_beneficiary_bank_account: {
        Args: {
          p_account_holder: string;
          p_account_identifier: string;
          p_instructions?: string;
          p_max_amount?: number;
        };
        Returns: string;
      };
      submit_p2p_dispute_evidence: {
        Args: {
          p_dispute_id: string;
          p_evidence_type: string;
          p_file_size_bytes: number;
          p_mime_type: string;
          p_note?: string;
          p_object_path: string;
        };
        Returns: string;
      };
      submit_p2p_payment_proof: {
        Args: {
          p_note?: string;
          p_p2p_order_id: string;
          p_transfer_reference: string;
        };
        Returns: string;
      };
      submit_p2p_payment_trace: {
        Args: {
          p_note?: string;
          p_p2p_order_id: string;
          p_source_account_last4: string;
          p_source_bank_name: string;
          p_source_holder_declared: string;
          p_source_transfer_at: string;
          p_transfer_reference: string;
        };
        Returns: string;
      };
      submit_p2p_payment_trace_with_proof: {
        Args: {
          p_note?: string;
          p_p2p_order_id: string;
          p_proof_path: string;
          p_source_account_last4: string;
          p_source_bank_name: string;
          p_source_holder_declared: string;
          p_source_transfer_at: string;
          p_transfer_reference: string;
        };
        Returns: string;
      };
      submit_public_contact: {
        Args: {
          p_email: string;
          p_message: string;
          p_name: string;
          p_phone: string;
        };
        Returns: string;
      };
      submit_supplier_handover_evidence: {
        Args: {
          p_accuracy_m?: number;
          p_condition_notes: string;
          p_freight_load_id: string;
          p_latitude?: number;
          p_longitude?: number;
          p_photo_path: string;
          p_product_quantity_kg: number;
          p_recipient_name: string;
          p_supplier_signature_path: string;
        };
        Returns: string;
      };
      sync_user_email_verified: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      touch_chat_presence: { Args: Record<PropertyKey, never>; Returns: string };
      update_freight_tracking_location: {
        Args: {
          p_freight_load_id: string;
          p_latitude: number;
          p_longitude: number;
        };
        Returns: string;
      };
      update_green_point_order_status: {
        Args: { p_order_id: string; p_status: string };
        Returns: {
          buyer_id: string;
          created_at: string;
          id: string;
          payment_method: string;
          pickup_date: string;
          point_id: string;
          status: string;
          total_amount: number;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'green_point_orders';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_sourcing_purchase_status: {
        Args: { p_notes?: string; p_purchase_id: string; p_status: string };
        Returns: undefined;
      };
      update_sourcing_request_status: {
        Args: { p_request_id: string; p_status: string };
        Returns: undefined;
      };
      update_sourcing_supplier_quote_review: {
        Args: {
          p_action: string;
          p_confirmation_method?: string;
          p_evidence?: string;
          p_quote_id: string;
        };
        Returns: undefined;
      };
      user_has_retained_marketplace_history: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      validate_agent_code: { Args: { p_code: string }; Returns: boolean };
      verify_agent_worker_secret: {
        Args: { p_secret: string };
        Returns: boolean;
      };
      verify_authorized_recipient_payment: {
        Args: { p_intent_id: string };
        Returns: boolean;
      };
      verify_email_otp: {
        Args: { p_code: string; p_email: string };
        Returns: boolean;
      };
    };
    Enums: {
      admin_permission:
        | 'manage_users'
        | 'manage_products'
        | 'manage_orders'
        | 'manage_support'
        | 'manage_sourcing'
        | 'view_analytics'
        | 'manage_admins'
        | 'manage_payments';
      app_role: 'admin' | 'moderator' | 'user' | 'support_agent';
      transaction_status: 'pending' | 'blocked' | 'completed' | 'cancelled' | 'disputed';
      transaction_type:
        | 'purchase_payment'
        | 'freight_payment'
        | 'sale_receipt'
        | 'internal_transfer'
        | 'bank_withdrawal'
        | 'deposit'
        | 'commission'
        | 'refund';
      user_type_enum: 'agente' | 'agricultor' | 'comprador' | 'motorista';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      admin_permission: [
        'manage_users',
        'manage_products',
        'manage_orders',
        'manage_support',
        'manage_sourcing',
        'view_analytics',
        'manage_admins',
        'manage_payments',
      ],
      app_role: ['admin', 'moderator', 'user', 'support_agent'],
      transaction_status: ['pending', 'blocked', 'completed', 'cancelled', 'disputed'],
      transaction_type: [
        'purchase_payment',
        'freight_payment',
        'sale_receipt',
        'internal_transfer',
        'bank_withdrawal',
        'deposit',
        'commission',
        'refund',
      ],
      user_type_enum: ['agente', 'agricultor', 'comprador', 'motorista'],
    },
  },
} as const;
