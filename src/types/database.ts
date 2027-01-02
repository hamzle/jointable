
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "activity_categories": {
                  Row: {
                    "allow_free_venue": boolean,"allow_non_partner_venue": boolean,"allowed_venue_types": (string)[],"checkin_method": string,"code": string,"default_duration_min": number,"default_max": number,"default_min": number,"enabled": boolean,"group_code": string,"host_trust_required": boolean,"is_alcohol": boolean,"label_en": string,"label_ko": string,"min_age": number,"non_partner_rules": NonNullable<Json>,"requires_partner_venue": boolean,"requires_ticket": boolean,"rules": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_free_venue"?: boolean,"allow_non_partner_venue"?: boolean,"allowed_venue_types": (string)[],"checkin_method": string,"code": string,"default_duration_min": number,"default_max": number,"default_min": number,"enabled"?: boolean,"group_code": string,"host_trust_required"?: boolean,"is_alcohol"?: boolean,"label_en": string,"label_ko": string,"min_age"?: number,"non_partner_rules"?: NonNullable<Json>,"requires_partner_venue"?: boolean,"requires_ticket"?: boolean,"rules"?: NonNullable<Json>
                  }
                  Update: {
                    "allow_free_venue"?: boolean,"allow_non_partner_venue"?: boolean,"allowed_venue_types"?: (string)[],"checkin_method"?: string,"code"?: string,"default_duration_min"?: number,"default_max"?: number,"default_min"?: number,"enabled"?: boolean,"group_code"?: string,"host_trust_required"?: boolean,"is_alcohol"?: boolean,"label_en"?: string,"label_ko"?: string,"min_age"?: number,"non_partner_rules"?: NonNullable<Json>,"requires_partner_venue"?: boolean,"requires_ticket"?: boolean,"rules"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"admin_audit_log": {
                  Row: {
                    "action": string,"created_at": string,"detail": NonNullable<Json>,"id": number,"operator_id": string,"result": string,"target_id": string | null,"target_type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"created_at"?: string,"detail"?: NonNullable<Json>,"id"?: never,"operator_id": string,"result": string,"target_id"?: string | null,"target_type"?: string | null
                  }
                  Update: {
                    "action"?: string,"created_at"?: string,"detail"?: NonNullable<Json>,"id"?: never,"operator_id"?: string,"result"?: string,"target_id"?: string | null,"target_type"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"areas": {
                  Row: {
                    "code": string,"enabled": boolean,"label_en": string,"label_ko": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"enabled"?: boolean,"label_en": string,"label_ko": string
                  }
                  Update: {
                    "code"?: string,"enabled"?: boolean,"label_en"?: string,"label_ko"?: string
                  }
                  Relationships: [
                    
                  ]
                },"benefit_redemptions": {
                  Row: {
                    "benefit_id": string,"id": string,"issued_at": string,"participant_id": string,"redeemed_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "benefit_id": string,"id"?: string,"issued_at"?: string,"participant_id": string,"redeemed_at"?: string | null
                  }
                  Update: {
                    "benefit_id"?: string,"id"?: string,"issued_at"?: string,"participant_id"?: string,"redeemed_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "benefit_redemptions_benefit_id_fkey"
      columns: ["benefit_id"]
isOneToOne: false
      referencedRelation: "venue_benefits"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "benefit_redemptions_participant_id_fkey"
      columns: ["participant_id"]
isOneToOne: false
      referencedRelation: "participants"
      referencedColumns: ["id"]
    }
                  ]
                },"blocks": {
                  Row: {
                    "blocked_id": string,"blocker_id": string,"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_id": string,"blocker_id": string,"created_at"?: string
                  }
                  Update: {
                    "blocked_id"?: string,"blocker_id"?: string,"created_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "blocks_blocked_id_fkey"
      columns: ["blocked_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "blocks_blocked_id_fkey"
      columns: ["blocked_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blocks_blocker_id_fkey"
      columns: ["blocker_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "blocks_blocker_id_fkey"
      columns: ["blocker_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"cron_monitors": {
                  Row: {
                    "job_name": string,"max_lag": string
                  }
                  ComputedFields: never
                  Insert: {
                    "job_name": string,"max_lag": string
                  }
                  Update: {
                    "job_name"?: string,"max_lag"?: string
                  }
                  Relationships: [
                    
                  ]
                },"hotels": {
                  Row: {
                    "active": boolean,"address": string,"area_code": string,"created_at": string,"id": string,"latitude": number,"longitude": number,"name": string,"qr_code": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"address": string,"area_code": string,"created_at"?: string,"id"?: string,"latitude": number,"longitude": number,"name": string,"qr_code": string
                  }
                  Update: {
                    "active"?: boolean,"address"?: string,"area_code"?: string,"created_at"?: string,"id"?: string,"latitude"?: number,"longitude"?: number,"name"?: string,"qr_code"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hotels_area_code_fkey"
      columns: ["area_code"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["code"]
    }
                  ]
                },"identity_verification_sessions": {
                  Row: {
                    "created_at": string,"id": string,"provider": string,"provider_session_id": string,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"provider": string,"provider_session_id": string,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"provider"?: string,"provider_session_id"?: string,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "identity_verification_sessions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "identity_verification_sessions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"identity_verifications": {
                  Row: {
                    "id": string,"method": string,"provider": string,"user_id": string,"verified_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"method": string,"provider": string,"user_id": string,"verified_at"?: string
                  }
                  Update: {
                    "id"?: string,"method"?: string,"provider"?: string,"user_id"?: string,"verified_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "identity_verifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "identity_verifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "created_at": string,"email_attempts": number,"email_claimed_at": string | null,"email_state": string,"emailed_at": string | null,"id": string,"payload": NonNullable<Json>,"read_at": string | null,"type": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email_attempts"?: number,"email_claimed_at"?: string | null,"email_state"?: string,"emailed_at"?: string | null,"id"?: string,"payload"?: NonNullable<Json>,"read_at"?: string | null,"type": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"email_attempts"?: number,"email_claimed_at"?: string | null,"email_state"?: string,"emailed_at"?: string | null,"id"?: string,"payload"?: NonNullable<Json>,"read_at"?: string | null,"type"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"operators": {
                  Row: {
                    "created_at": string,"granted_by": string | null,"note": string | null,"revoked_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"granted_by"?: string | null,"note"?: string | null,"revoked_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"granted_by"?: string | null,"note"?: string | null,"revoked_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "operators_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "operators_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "operators_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "operators_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"participants": {
                  Row: {
                    "cancelled_at": string | null,"checked_in_at": string | null,"during": unknown,"id": string,"joined_at": string,"late_cancel": boolean,"role": string,"share_social": boolean,"slot_id": string,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"checked_in_at"?: string | null,"during": unknown,"id"?: string,"joined_at"?: string,"late_cancel"?: boolean,"role"?: string,"share_social"?: boolean,"slot_id": string,"status"?: string,"user_id": string
                  }
                  Update: {
                    "cancelled_at"?: string | null,"checked_in_at"?: string | null,"during"?: unknown,"id"?: string,"joined_at"?: string,"late_cancel"?: boolean,"role"?: string,"share_social"?: boolean,"slot_id"?: string,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "participants_slot_id_fkey"
      columns: ["slot_id"]
isOneToOne: false
      referencedRelation: "slots"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "participants_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "participants_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"rate_limits": {
                  Row: {
                    "hits": number,"key": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hits": number,"key": string,"window_start": string
                  }
                  Update: {
                    "hits"?: number,"key"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"reports": {
                  Row: {
                    "created_at": string,"detail": string | null,"handled_at": string | null,"handled_by": string | null,"id": string,"reason": string,"reporter_id": string,"resolution_note": string | null,"slot_id": string | null,"status": string,"target_user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"detail"?: string | null,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"reason": string,"reporter_id": string,"resolution_note"?: string | null,"slot_id"?: string | null,"status"?: string,"target_user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"detail"?: string | null,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"reason"?: string,"reporter_id"?: string,"resolution_note"?: string | null,"slot_id"?: string | null,"status"?: string,"target_user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reports_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "reports_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_reporter_id_fkey"
      columns: ["reporter_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "reports_reporter_id_fkey"
      columns: ["reporter_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_slot_id_fkey"
      columns: ["slot_id"]
isOneToOne: false
      referencedRelation: "slots"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_target_user_id_fkey"
      columns: ["target_user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "reports_target_user_id_fkey"
      columns: ["target_user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"reviews": {
                  Row: {
                    "created_at": string,"id": string,"rating": number,"reviewee_id": string,"reviewer_id": string,"slot_id": string,"tags": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"rating": number,"reviewee_id": string,"reviewer_id": string,"slot_id": string,"tags"?: (string)[]
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"rating"?: number,"reviewee_id"?: string,"reviewer_id"?: string,"slot_id"?: string,"tags"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviews_reviewee_id_fkey"
      columns: ["reviewee_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "reviews_reviewee_id_fkey"
      columns: ["reviewee_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_reviewer_id_fkey"
      columns: ["reviewer_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "reviews_reviewer_id_fkey"
      columns: ["reviewer_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_slot_id_fkey"
      columns: ["slot_id"]
isOneToOne: false
      referencedRelation: "slots"
      referencedColumns: ["id"]
    }
                  ]
                },"slot_cancellations": {
                  Row: {
                    "cancelled_participants": number,"checked_in_kept": number,"created_at": string,"id": number,"note": string,"operator_id": string,"previous_status": string,"reason": string,"report_id": string | null,"slot_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_participants": number,"checked_in_kept": number,"created_at"?: string,"id"?: never,"note": string,"operator_id": string,"previous_status": string,"reason": string,"report_id"?: string | null,"slot_id": string
                  }
                  Update: {
                    "cancelled_participants"?: number,"checked_in_kept"?: number,"created_at"?: string,"id"?: never,"note"?: string,"operator_id"?: string,"previous_status"?: string,"reason"?: string,"report_id"?: string | null,"slot_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "slot_cancellations_report_id_fkey"
      columns: ["report_id"]
isOneToOne: false
      referencedRelation: "reports"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "slot_cancellations_slot_id_fkey"
      columns: ["slot_id"]
isOneToOne: true
      referencedRelation: "slots"
      referencedColumns: ["id"]
    }
                  ]
                },"slot_checkin_codes": {
                  Row: {
                    "code": string,"expires_at": string,"slot_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"expires_at": string,"slot_id": string
                  }
                  Update: {
                    "code"?: string,"expires_at"?: string,"slot_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "slot_checkin_codes_slot_id_fkey"
      columns: ["slot_id"]
isOneToOne: true
      referencedRelation: "slots"
      referencedColumns: ["id"]
    }
                  ]
                },"slots": {
                  Row: {
                    "approval_id": string | null,"cancel_deadline": string,"category_code": string,"checked_in_count": number,"checkin_method": string,"confirm_deadline": string,"cost_note": string | null,"created_at": string,"description": string | null,"details": NonNullable<Json>,"end_time": string,"host_id": string,"id": string,"joined_count": number,"main_language": string | null,"max_participants": number,"meeting_latitude": number | null,"meeting_longitude": number | null,"meeting_point_text": string | null,"min_participants": number,"similar_age_preferred": boolean,"start_time": string,"status": string,"ticket_policy": string,"title": string,"venue_id": string,"venue_source": string,"women_only": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_id"?: string | null,"cancel_deadline": string,"category_code": string,"checked_in_count"?: number,"checkin_method": string,"confirm_deadline": string,"cost_note"?: string | null,"created_at"?: string,"description"?: string | null,"details"?: NonNullable<Json>,"end_time": string,"host_id": string,"id"?: string,"joined_count"?: number,"main_language"?: string | null,"max_participants": number,"meeting_latitude"?: number | null,"meeting_longitude"?: number | null,"meeting_point_text"?: string | null,"min_participants": number,"similar_age_preferred"?: boolean,"start_time": string,"status"?: string,"ticket_policy"?: string,"title": string,"venue_id": string,"venue_source": string,"women_only"?: boolean
                  }
                  Update: {
                    "approval_id"?: string | null,"cancel_deadline"?: string,"category_code"?: string,"checked_in_count"?: number,"checkin_method"?: string,"confirm_deadline"?: string,"cost_note"?: string | null,"created_at"?: string,"description"?: string | null,"details"?: NonNullable<Json>,"end_time"?: string,"host_id"?: string,"id"?: string,"joined_count"?: number,"main_language"?: string | null,"max_participants"?: number,"meeting_latitude"?: number | null,"meeting_longitude"?: number | null,"meeting_point_text"?: string | null,"min_participants"?: number,"similar_age_preferred"?: boolean,"start_time"?: string,"status"?: string,"ticket_policy"?: string,"title"?: string,"venue_id"?: string,"venue_source"?: string,"women_only"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "slots_approval_id_fkey"
      columns: ["approval_id"]
isOneToOne: false
      referencedRelation: "venue_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "slots_category_code_fkey"
      columns: ["category_code"]
isOneToOne: false
      referencedRelation: "activity_categories"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "slots_host_id_fkey"
      columns: ["host_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "slots_host_id_fkey"
      columns: ["host_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "slots_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"social_links": {
                  Row: {
                    "consent_at": string,"created_at": string,"handle": string,"id": string,"platform": string,"user_id": string,"verification": string,"verified_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consent_at"?: string,"created_at"?: string,"handle": string,"id"?: string,"platform": string,"user_id": string,"verification"?: string,"verified_at"?: string | null
                  }
                  Update: {
                    "consent_at"?: string,"created_at"?: string,"handle"?: string,"id"?: string,"platform"?: string,"user_id"?: string,"verification"?: string,"verified_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "social_links_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "social_links_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"social_verification_requests": {
                  Row: {
                    "code": string,"created_at": string,"expires_at": string,"handle": string,"handled_by": string | null,"id": string,"platform": string,"reject_reason": string | null,"resolved_at": string | null,"social_link_id": string,"status": string,"submitted_at": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"expires_at": string,"handle": string,"handled_by"?: string | null,"id"?: string,"platform": string,"reject_reason"?: string | null,"resolved_at"?: string | null,"social_link_id": string,"status"?: string,"submitted_at"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"expires_at"?: string,"handle"?: string,"handled_by"?: string | null,"id"?: string,"platform"?: string,"reject_reason"?: string | null,"resolved_at"?: string | null,"social_link_id"?: string,"status"?: string,"submitted_at"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "social_verification_requests_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "social_verification_requests_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "social_verification_requests_social_link_id_fkey"
      columns: ["social_link_id"]
isOneToOne: false
      referencedRelation: "social_links"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "social_verification_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "social_verification_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"store_hosts": {
                  Row: {
                    "created_at": string,"linked_at": string | null,"partner_venue_id": string | null,"store_url": string,"updated_at": string,"url_kind": string,"user_id": string,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"linked_at"?: string | null,"partner_venue_id"?: string | null,"store_url": string,"updated_at"?: string,"url_kind": string,"user_id": string,"venue_id": string
                  }
                  Update: {
                    "created_at"?: string,"linked_at"?: string | null,"partner_venue_id"?: string | null,"store_url"?: string,"updated_at"?: string,"url_kind"?: string,"user_id"?: string,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_hosts_partner_venue_id_fkey"
      columns: ["partner_venue_id"]
isOneToOne: true
      referencedRelation: "venues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_hosts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "store_hosts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_hosts_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: true
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"user_added_places": {
                  Row: {
                    "address": string,"created_at": string,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"created_at"?: string,"venue_id": string
                  }
                  Update: {
                    "address"?: string,"created_at"?: string,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_added_places_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: true
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"user_suspensions": {
                  Row: {
                    "action": string,"cancelled_tables": number,"created_at": string,"id": number,"left_tables": number,"note": string,"operator_id": string,"report_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"cancelled_tables"?: number,"created_at"?: string,"id"?: never,"left_tables"?: number,"note": string,"operator_id": string,"report_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "action"?: string,"cancelled_tables"?: number,"created_at"?: string,"id"?: never,"left_tables"?: number,"note"?: string,"operator_id"?: string,"report_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_suspensions_report_id_fkey"
      columns: ["report_id"]
isOneToOne: false
      referencedRelation: "reports"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_suspensions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "user_suspensions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"users": {
                  Row: {
                    "adult_confirmed_at": string | null,"age_group": string | null,"avatar_url": string | null,"created_at": string,"current_hotel_id": string | null,"deleted_at": string | null,"display_name": string,"email": string | null,"email_notifications": boolean,"gender": string | null,"id": string,"is_onboarded": boolean,"is_suspended": boolean,"languages": (string)[],"legal_version": string | null,"locale": string | null,"manner_score": number,"nationality": string | null,"privacy_accepted_at": string | null,"terms_accepted_at": string | null,"verified_visits": number
                  }
                  ComputedFields: never
                  Insert: {
                    "adult_confirmed_at"?: string | null,"age_group"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"current_hotel_id"?: string | null,"deleted_at"?: string | null,"display_name"?: string,"email"?: string | null,"email_notifications"?: boolean,"gender"?: string | null,"id": string,"is_onboarded"?: boolean,"is_suspended"?: boolean,"languages"?: (string)[],"legal_version"?: string | null,"locale"?: string | null,"manner_score"?: number,"nationality"?: string | null,"privacy_accepted_at"?: string | null,"terms_accepted_at"?: string | null,"verified_visits"?: number
                  }
                  Update: {
                    "adult_confirmed_at"?: string | null,"age_group"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"current_hotel_id"?: string | null,"deleted_at"?: string | null,"display_name"?: string,"email"?: string | null,"email_notifications"?: boolean,"gender"?: string | null,"id"?: string,"is_onboarded"?: boolean,"is_suspended"?: boolean,"languages"?: (string)[],"legal_version"?: string | null,"locale"?: string | null,"manner_score"?: number,"nationality"?: string | null,"privacy_accepted_at"?: string | null,"terms_accepted_at"?: string | null,"verified_visits"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "users_current_hotel_id_fkey"
      columns: ["current_hotel_id"]
isOneToOne: false
      referencedRelation: "hotels"
      referencedColumns: ["id"]
    }
                  ]
                },"venue_benefits": {
                  Row: {
                    "active": boolean,"benefit_text": NonNullable<Json>,"id": string,"min_checked_in": number,"valid_from": string | null,"valid_to": string | null,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"benefit_text": NonNullable<Json>,"id"?: string,"min_checked_in"?: number,"valid_from"?: string | null,"valid_to"?: string | null,"venue_id": string
                  }
                  Update: {
                    "active"?: boolean,"benefit_text"?: NonNullable<Json>,"id"?: string,"min_checked_in"?: number,"valid_from"?: string | null,"valid_to"?: string | null,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "venue_benefits_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"venue_requests": {
                  Row: {
                    "approved_end": string | null,"approved_party_max": number | null,"approved_start": string | null,"approved_venue_id": string | null,"cancelled_at": string | null,"category_code": string,"created_at": string,"desired_start": string,"handled_by": string | null,"id": string,"note": string | null,"party_size": number,"place_address": string | null,"place_link": string | null,"place_name": string,"reject_reason": string | null,"resolved_at": string | null,"status": string,"updated_at": string,"used_slot_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_end"?: string | null,"approved_party_max"?: number | null,"approved_start"?: string | null,"approved_venue_id"?: string | null,"cancelled_at"?: string | null,"category_code": string,"created_at"?: string,"desired_start": string,"handled_by"?: string | null,"id"?: string,"note"?: string | null,"party_size": number,"place_address"?: string | null,"place_link"?: string | null,"place_name": string,"reject_reason"?: string | null,"resolved_at"?: string | null,"status"?: string,"updated_at"?: string,"used_slot_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "approved_end"?: string | null,"approved_party_max"?: number | null,"approved_start"?: string | null,"approved_venue_id"?: string | null,"cancelled_at"?: string | null,"category_code"?: string,"created_at"?: string,"desired_start"?: string,"handled_by"?: string | null,"id"?: string,"note"?: string | null,"party_size"?: number,"place_address"?: string | null,"place_link"?: string | null,"place_name"?: string,"reject_reason"?: string | null,"resolved_at"?: string | null,"status"?: string,"updated_at"?: string,"used_slot_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "venue_requests_approved_venue_id_fkey"
      columns: ["approved_venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "venue_requests_category_code_fkey"
      columns: ["category_code"]
isOneToOne: false
      referencedRelation: "activity_categories"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "venue_requests_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "venue_requests_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "venue_requests_used_slot_id_fkey"
      columns: ["used_slot_id"]
isOneToOne: true
      referencedRelation: "slots"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "venue_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "venue_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"venue_secrets": {
                  Row: {
                    "qr_secret": string,"staff_pin_hash": string | null,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "qr_secret": string,"staff_pin_hash"?: string | null,"venue_id": string
                  }
                  Update: {
                    "qr_secret"?: string,"staff_pin_hash"?: string | null,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "venue_secrets_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: true
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"venue_walk_times": {
                  Row: {
                    "hotel_id": string,"venue_id": string,"walk_minutes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "hotel_id": string,"venue_id": string,"walk_minutes": number
                  }
                  Update: {
                    "hotel_id"?: string,"venue_id"?: string,"walk_minutes"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "venue_walk_times_hotel_id_fkey"
      columns: ["hotel_id"]
isOneToOne: false
      referencedRelation: "hotels"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "venue_walk_times_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"venues": {
                  Row: {
                    "active": boolean,"address": string,"area_code": string,"created_at": string,"id": string,"is_partner": boolean | null,"latitude": number | null,"longitude": number | null,"max_concurrent_slots": number,"max_party_size": number | null,"name_en": string | null,"name_ko": string,"official_url": string | null,"opening_info": NonNullable<Json>,"owner_user_id": string | null,"source": string,"standing_approval": boolean,"venue_type": string,"verification_status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"address": string,"area_code": string,"created_at"?: string,"id"?: string,"is_partner"?: never,"latitude"?: number | null,"longitude"?: number | null,"max_concurrent_slots"?: number,"max_party_size"?: number | null,"name_en"?: string | null,"name_ko": string,"official_url"?: string | null,"opening_info"?: NonNullable<Json>,"owner_user_id"?: string | null,"source": string,"standing_approval"?: boolean,"venue_type": string,"verification_status"?: string
                  }
                  Update: {
                    "active"?: boolean,"address"?: string,"area_code"?: string,"created_at"?: string,"id"?: string,"is_partner"?: never,"latitude"?: number | null,"longitude"?: number | null,"max_concurrent_slots"?: number,"max_party_size"?: number | null,"name_en"?: string | null,"name_ko"?: string,"official_url"?: string | null,"opening_info"?: NonNullable<Json>,"owner_user_id"?: string | null,"source"?: string,"standing_approval"?: boolean,"venue_type"?: string,"verification_status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "venues_area_code_fkey"
      columns: ["area_code"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "venues_owner_user_id_fkey"
      columns: ["owner_user_id"]
isOneToOne: false
      referencedRelation: "slot_roster"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "venues_owner_user_id_fkey"
      columns: ["owner_user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "slot_roster": {
                  Row: {
                    "age_group": string | null,"first_name": string | null,"gender": string | null,"id_verified": boolean | null,"nationality": string | null,"role": string,"shares_social": boolean,"slot_id": string,"sns_verified": boolean | null,"status": string,"store_partner": boolean | null,"user_id": string,"verified_visits": number
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "participants_slot_id_fkey"
      columns: ["slot_id"]
isOneToOne: false
      referencedRelation: "slots"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accept_legal":
{ Args: { "p_accept_privacy": boolean,"p_accept_terms": boolean }; Returns: Json
                           },
"admin_cancel_slot":
{ Args: { "p_note": string,"p_operator": string,"p_reason": string,"p_report_id"?: string,"p_slot_id": string }; Returns: Json
                           },
"admin_link_store":
{ Args: { "p_operator": string,"p_user_id": string,"p_venue_id": string }; Returns: Json
                           },
"admin_replace_walk_times":
{ Args: { "p_hotel_id": string,"p_operator": string,"p_rows": Json }; Returns: Json
                           },
"admin_resolve_social_verification":
{ Args: { "p_decision": string,"p_operator": string,"p_reject_reason"?: string,"p_request_id": string }; Returns: Json
                           },
"admin_rotate_hotel_code":
{ Args: { "p_hotel_id": string,"p_operator": string }; Returns: Json
                           },
"admin_rotate_venue_qr":
{ Args: { "p_operator": string,"p_venue_id": string }; Returns: Json
                           },
"admin_save_benefit":
{ Args: { "p_active": boolean,"p_benefit_id"?: string,"p_min_checked_in": number,"p_operator": string,"p_text": Json,"p_valid_from"?: string,"p_valid_to"?: string,"p_venue_id": string }; Returns: Json
                           },
"admin_save_curated_venue":
{ Args: { "p_active": boolean,"p_address": string,"p_area_code": string,"p_latitude": number,"p_longitude": number,"p_max_party_size": number,"p_name_en": string,"p_name_ko": string,"p_official_url": string,"p_operator": string,"p_standing_approval": boolean,"p_venue_id"?: string,"p_venue_type": string }; Returns: Json
                           },
"admin_save_hotel":
{ Args: { "p_active": boolean,"p_address": string,"p_area_code": string,"p_hotel_id"?: string,"p_latitude": number,"p_longitude": number,"p_name": string,"p_operator": string }; Returns: Json
                           },
"admin_save_venue":
{ Args: { "p_active": boolean,"p_address": string,"p_area_code": string,"p_latitude": number,"p_longitude": number,"p_max_concurrent_slots": number,"p_name_en": string,"p_name_ko": string,"p_official_url": string,"p_operator": string,"p_venue_id"?: string,"p_venue_type": string }; Returns: Json
                           },
"admin_set_report_status":
{ Args: { "p_expected": string,"p_note"?: string,"p_operator": string,"p_report_id": string,"p_status": string }; Returns: Json
                           },
"admin_set_staff_pin":
{ Args: { "p_operator": string,"p_pin_hash": string,"p_venue_id": string }; Returns: Json
                           },
"admin_set_user_suspension":
{ Args: { "p_note": string,"p_operator": string,"p_report_id"?: string,"p_suspend": boolean,"p_user_id": string }; Returns: Json
                           },
"admin_set_user_suspension_core":
{ Args: { "p_note": string,"p_operator": string,"p_report_id"?: string,"p_suspend": boolean,"p_user_id": string }; Returns: Json
                           },
"admin_unlink_store":
{ Args: { "p_operator": string,"p_user_id": string }; Returns: Json
                           },
"am_i_operator":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"benefit_text_valid":
{ Args: { "p_text": Json }; Returns: boolean
                           },
"can_host":
{ Args: { "p_user": string }; Returns: boolean
                           },
"cancel_venue_request":
{ Args: { "p_request_id": string }; Returns: Json
                           },
"check_in_with_code":
{ Args: { "p_code": string,"p_slot_id": string }; Returns: Json
                           },
"claim_email_notifications":
{ Args: { "p_limit"?: number }; Returns: {
              "out_created_at": string,"out_email": string,"out_id": string,"out_locale": string,"out_payload": Json,"out_type": string,"out_user_id": string
            }[]
                           },
"complete_onboarding":
{ Args: { "p_accept_privacy": boolean,"p_accept_terms": boolean,"p_adult_confirmed": boolean,"p_age_group": string,"p_display_name"?: string,"p_gender": string,"p_languages": (string)[],"p_nationality": string }; Returns: Json
                           },
"create_free_venue_slot":
{ Args: { "p_area_code": string,"p_category": string,"p_description": string,"p_details"?: Json,"p_duration_min": number,"p_main_language": string,"p_max": number,"p_meeting_point_text"?: string,"p_min": number,"p_place_address": string,"p_place_name": string,"p_share_social"?: boolean,"p_similar_age": boolean,"p_start": string,"p_title": string,"p_women_only": boolean }; Returns: Json
                           },
"create_slot":
{ Args: { "p_category": string,"p_description": string,"p_details"?: Json,"p_duration_min": number,"p_main_language": string,"p_max": number,"p_meeting_point_text"?: string,"p_min": number,"p_share_social"?: boolean,"p_similar_age": boolean,"p_start": string,"p_title": string,"p_venue_id": string,"p_women_only": boolean }; Returns: Json
                           },
"create_slot_core":
{ Args: { "p_category": string,"p_description": string,"p_details"?: Json,"p_duration_min": number,"p_main_language": string,"p_max": number,"p_meeting_point_text"?: string,"p_min": number,"p_share_social"?: boolean,"p_similar_age": boolean,"p_start": string,"p_title": string,"p_venue_id": string,"p_women_only": boolean }; Returns: Json
                           },
"cron_health":
{ Args: Record<PropertyKey, never>; Returns: {
              "active": boolean,"healthy": boolean,"job_name": string,"last_run_at": string,"last_status": string,"last_success_at": string
            }[]
                           },
"delete_account":
{ Args: { "p_user": string }; Returns: Json
                           },
"disable_email_notifications":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"email_notification_types":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"finish_email_notification":
{ Args: { "p_id": string,"p_sent": boolean }; Returns: undefined
                           },
"get_slot_host_store":
{ Args: { "p_slot_id": string }; Returns: {
              "out_kind": string,"out_name": string,"out_url": string,"out_user_id": string
            }[]
                           },
"get_slot_place_address":
{ Args: { "p_slot_id": string }; Returns: string
                           },
"get_slot_social_links":
{ Args: { "p_slot_id": string }; Returns: {
              "out_handle": string,"out_platform": string,"out_role": string,"out_user_id": string,"out_verification": string
            }[]
                           },
"hit_rate_limit":
{ Args: { "p_key": string,"p_max": number,"p_window_seconds": number }; Returns: Json
                           },
"is_trust_verified":
{ Args: { "p_user": string }; Returns: boolean
                           },
"issue_checkin_code":
{ Args: { "p_slot_id": string }; Returns: Json
                           },
"join_slot":
{ Args: { "p_share_social"?: boolean,"p_slot_id": string,"p_swap"?: boolean }; Returns: Json
                           },
"join_slot_core":
{ Args: { "p_share_social"?: boolean,"p_slot_id": string,"p_swap"?: boolean }; Returns: Json
                           },
"late_cancel_penalty":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"leave_slot":
{ Args: { "p_slot_id": string }; Returns: Json
                           },
"legal_consent_outdated":
{ Args: { "p_user": string }; Returns: boolean
                           },
"legal_version":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"list_my_blocks":
{ Args: Record<PropertyKey, never>; Returns: {
              "out_blocked_at": string,"out_first_name": string,"out_user_id": string
            }[]
                           },
"list_my_review_targets":
{ Args: Record<PropertyKey, never>; Returns: {
              "out_first_name": string,"out_role": string,"out_slot_id": string,"out_user_id": string
            }[]
                           },
"log_admin_action":
{ Args: { "p_action": string,"p_detail"?: Json,"p_operator": string,"p_result": string,"p_target_id"?: string,"p_target_type"?: string }; Returns: Json
                           },
"manual_verification_platforms":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"mark_social_verified":
{ Args: { "p_method": string,"p_platform": string,"p_user_id": string }; Returns: Json
                           },
"new_hotel_code":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"new_verification_code":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"no_show_penalty":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"normalize_display_name":
{ Args: { "p_name": string }; Returns: string
                           },
"oauth_verification_platforms":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"perform_check_in":
{ Args: { "p_slot_id": string,"p_user_id": string }; Returns: Json
                           },
"promote_next_host":
{ Args: { "p_slot_id": string }; Returns: string
                           },
"record_identity_decision":
{ Args: { "p_provider": string,"p_session_id": string,"p_status": string }; Returns: Json
                           },
"redeem_benefit":
{ Args: { "p_redemption_id": string }; Returns: Json
                           },
"refresh_slot_status":
{ Args: { "p_slot_id": string }; Returns: undefined
                           },
"reminder_lead":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"remove_social_link":
{ Args: { "p_platform": string }; Returns: Json
                           },
"remove_store_host":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"request_email_dispatch":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"request_social_verification":
{ Args: { "p_platform": string }; Returns: Json
                           },
"request_venue_slot":
{ Args: { "p_category": string,"p_desired_start": string,"p_note"?: string,"p_party_size": number,"p_place_address": string,"p_place_link": string,"p_place_name": string }; Returns: Json
                           },
"request_venue_slot_core":
{ Args: { "p_category": string,"p_desired_start": string,"p_note"?: string,"p_party_size": number,"p_place_address": string,"p_place_link": string,"p_place_name": string }; Returns: Json
                           },
"resolve_venue_request":
{ Args: { "p_approved_end"?: string,"p_approved_start"?: string,"p_decision": string,"p_operator": string,"p_party_max"?: number,"p_reject_reason"?: string,"p_request_id": string,"p_venue_id"?: string }; Returns: Json
                           },
"review_manner_delta":
{ Args: { "p_rating": number }; Returns: number
                           },
"review_window":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"save_store_host":
{ Args: { "p_address": string,"p_area_code": string,"p_name": string,"p_store_type": string,"p_url": string }; Returns: Json
                           },
"set_social_sharing":
{ Args: { "p_share": boolean,"p_slot_id": string }; Returns: Json
                           },
"set_venue_request_contacting":
{ Args: { "p_operator": string,"p_request_id": string }; Returns: Json
                           },
"slot_maintenance":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"start_identity_verification":
{ Args: { "p_provider": string,"p_session_id": string,"p_user_id": string }; Returns: Json
                           },
"store_url_kind":
{ Args: { "p_url": string }; Returns: string
                           },
"submit_review":
{ Args: { "p_reviews": Json,"p_slot_id": string }; Returns: Json
                           },
"submit_social_verification":
{ Args: { "p_request_id": string }; Returns: Json
                           },
"upsert_social_link":
{ Args: { "p_consent": boolean,"p_handle": string,"p_platform": string }; Returns: Json
                           },
"verify_social_oauth":
{ Args: { "p_handle": string,"p_platform": string,"p_user_id": string }; Returns: Json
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
