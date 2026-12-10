CREATE TABLE IF NOT EXISTS public."activities" (
  "id" uuid DEFAULT gen_random_uuid(),
  "week_id" uuid,
  "title" text,
  "kind" text DEFAULT 'self_test'::text,
  "release" text DEFAULT 'immediate'::text,
  "open" boolean DEFAULT false,
  "created_at" timestamp with time zone DEFAULT now(),
  "published_at" timestamp with time zone,
  "randomize_questions" boolean DEFAULT false,
  "questions_to_pull" integer DEFAULT 30,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."activities_backup_20261126" (
  "id" uuid,
  "week_id" uuid,
  "title" text,
  "kind" text,
  "release" text,
  "open" boolean,
  "created_at" timestamp with time zone,
  "published_at" timestamp with time zone,
  "randomize_questions" boolean,
  "questions_to_pull" integer
);

CREATE TABLE IF NOT EXISTS public."activity_questions" (
  "activity_id" uuid,
  "question_id" uuid,
  "position" integer,
  PRIMARY KEY ("activity_id", "question_id")
);

CREATE TABLE IF NOT EXISTS public."announcement_comments" (
  "id" uuid DEFAULT gen_random_uuid(),
  "announcement_id" uuid,
  "user_id" uuid,
  "body" text,
  "is_deleted" boolean DEFAULT false,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."announcement_reactions" (
  "id" uuid DEFAULT gen_random_uuid(),
  "announcement_id" uuid,
  "student_id" uuid,
  "emoji" text,
  "created_at" timestamp with time zone DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."announcement_reads" (
  "announcement_id" uuid,
  "student_id" uuid,
  "read_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("announcement_id", "student_id")
);

CREATE TABLE IF NOT EXISTS public."announcements" (
  "id" uuid DEFAULT gen_random_uuid(),
  "sender_id" uuid,
  "title" text,
  "body" text,
  "created_at" timestamp with time zone DEFAULT now(),
  "is_deleted" boolean DEFAULT false,
  "allow_comments" boolean DEFAULT true,
  "show_commenter_names" boolean DEFAULT true,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."answers" (
  "id" uuid DEFAULT gen_random_uuid(),
  "attempt_id" uuid,
  "question_id" uuid,
  "option_id" uuid,
  "text_answer" text,
  "is_correct" boolean,
  "awarded_score" numeric,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."assignment_files" (
  "id" uuid DEFAULT gen_random_uuid(),
  "submission_id" uuid,
  "file_path" text,
  "file_name" text,
  "file_size" integer,
  "uploaded_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."assignment_retake_requests" (
  "id" uuid DEFAULT gen_random_uuid(),
  "submission_id" uuid,
  "student_id" uuid,
  "reason" text,
  "status" text DEFAULT 'pending'::text,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."assignment_submissions" (
  "id" uuid DEFAULT gen_random_uuid(),
  "assignment_id" uuid,
  "student_id" uuid,
  "status" text DEFAULT 'draft'::text,
  "score" numeric,
  "teacher_note" text,
  "student_note" text,
  "submitted_at" timestamp with time zone,
  "graded_at" timestamp with time zone,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."assignments" (
  "id" uuid DEFAULT gen_random_uuid(),
  "title" text,
  "description" text,
  "deadline" timestamp with time zone,
  "max_score" numeric DEFAULT 20,
  "published" boolean DEFAULT false,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."attempt_questions" (
  "attempt_id" uuid,
  "question_id" uuid,
  "position" integer,
  PRIMARY KEY ("attempt_id", "question_id")
);

CREATE TABLE IF NOT EXISTS public."attempts" (
  "id" uuid DEFAULT gen_random_uuid(),
  "activity_id" uuid,
  "student_id" uuid,
  "submitted_at" timestamp with time zone DEFAULT now(),
  "auto_score" numeric DEFAULT 0,
  "manual_score" numeric,
  "status" text DEFAULT 'submitted'::text,
  "exported_at" timestamp with time zone,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."attendance" (
  "id" uuid DEFAULT gen_random_uuid(),
  "student_id" uuid,
  "week_id" uuid,
  "status" text,
  "note" text,
  "marked_at" timestamp with time zone DEFAULT now(),
  "marked_by" uuid,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."c1_backup_20261127" (
  "captured_at" timestamp with time zone DEFAULT now(),
  "object_type" text,
  "object_name" text,
  "definition" text
);

CREATE TABLE IF NOT EXISTS public."final_grades" (
  "id" uuid DEFAULT gen_random_uuid(),
  "student_id" uuid,
  "assignments_10" numeric DEFAULT 0,
  "attendance_10" numeric DEFAULT 0,
  "final_60" numeric,
  "updated_at" timestamp with time zone DEFAULT now(),
  "midterm_raw_60" numeric,
  "total_100" numeric,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."fn_backup_20261126" (
  "proname" text,
  "def" text
);

CREATE TABLE IF NOT EXISTS public."fn_backup_approve_weekly_report_20261126" (
  "backed_up_at" timestamp with time zone DEFAULT now(),
  "fn_def" text
);

CREATE TABLE IF NOT EXISTS public."fn_backup_approve_weekly_report_v2_20261127" (
  "proname" text,
  "args" text,
  "definition" text,
  "backed_up_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."fn_backup_approve_weekly_report_v3_20261127" (
  "proname" text,
  "definition" text,
  "backed_up_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."fn_backup_trg_messages_guard_update_20261128" (
  "proname" name,
  "def" text,
  "backed_up_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."lessons" (
  "id" uuid DEFAULT gen_random_uuid(),
  "week_id" uuid,
  "title" text,
  "body" text,
  "position" integer DEFAULT 0,
  "published" boolean DEFAULT false,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."lessons_backup_20261126" (
  "id" uuid,
  "week_id" uuid,
  "title" text,
  "body" text,
  "position" integer,
  "published" boolean,
  "created_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."materials" (
  "id" uuid DEFAULT gen_random_uuid(),
  "week_id" uuid,
  "lesson_id" uuid,
  "title" text,
  "kind" text,
  "view_path" text,
  "download_path" text,
  "url" text,
  "position" integer DEFAULT 0,
  "published" boolean DEFAULT false,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."message_blocks" (
  "student_id" uuid,
  "blocked_at" timestamp with time zone DEFAULT now(),
  "blocked_by" uuid,
  PRIMARY KEY ("student_id")
);

CREATE TABLE IF NOT EXISTS public."message_reactions" (
  "id" uuid DEFAULT gen_random_uuid(),
  "message_id" uuid,
  "user_id" uuid,
  "emoji" text,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."message_reads" (
  "message_id" uuid,
  "student_id" uuid DEFAULT auth.uid(),
  "read_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("message_id", "student_id")
);

CREATE TABLE IF NOT EXISTS public."messages" (
  "id" uuid DEFAULT gen_random_uuid(),
  "sender_id" uuid,
  "recipient_id" uuid,
  "body" text,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now(),
  "is_deleted" boolean DEFAULT false,
  "receiver_id" uuid,
  "parent_id" uuid,
  "attachment_path" text,
  "subject" text,
  "edited_at" timestamp with time zone,
  "allow_replies" boolean DEFAULT true,
  "allow_reactions" boolean DEFAULT true,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."post_comments" (
  "id" uuid DEFAULT gen_random_uuid(),
  "post_id" uuid,
  "author_id" uuid,
  "text" text,
  "hidden" boolean DEFAULT false,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."post_likes" (
  "post_id" uuid,
  "student_id" uuid,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("post_id", "student_id")
);

CREATE TABLE IF NOT EXISTS public."posts" (
  "id" uuid DEFAULT gen_random_uuid(),
  "author_id" uuid,
  "kind" text,
  "title" text,
  "body" text,
  "attachment_path" text,
  "external_url" text,
  "pinned" boolean DEFAULT false,
  "hidden" boolean DEFAULT false,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone,
  "allow_comments" boolean DEFAULT true,
  "show_names" boolean DEFAULT false,
  "linked_type" text,
  "linked_id" uuid,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."practice_answers" (
  "id" uuid DEFAULT gen_random_uuid(),
  "attempt_id" uuid,
  "question_id" uuid,
  "option_id" uuid,
  "text_answer" text,
  "is_correct" boolean,
  "awarded_score" numeric DEFAULT 0,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."practice_attempts" (
  "id" uuid DEFAULT gen_random_uuid(),
  "exam_id" uuid,
  "student_id" uuid,
  "score" numeric DEFAULT 0,
  "is_current" boolean DEFAULT true,
  "created_at" timestamp with time zone DEFAULT now(),
  "violation_count" integer DEFAULT 0,
  "elapsed_seconds" integer,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."practice_backup_20261128" (
  "kind" text,
  "name" name,
  "def" text,
  "backed_up_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."practice_exam_allowed_students" (
  "exam_id" uuid,
  "student_id" uuid,
  "granted_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("exam_id", "student_id")
);

CREATE TABLE IF NOT EXISTS public."practice_exam_questions" (
  "exam_id" uuid,
  "question_id" uuid,
  "sort_order" integer DEFAULT 0,
  PRIMARY KEY ("exam_id", "question_id")
);

CREATE TABLE IF NOT EXISTS public."practice_exams" (
  "id" uuid DEFAULT gen_random_uuid(),
  "title" text,
  "description" text,
  "max_score" numeric DEFAULT 20,
  "is_published" boolean DEFAULT true,
  "created_at" timestamp with time zone DEFAULT now(),
  "exam_mode" text DEFAULT 'practice'::text,
  "duration_minutes" integer DEFAULT 90,
  "max_violations" integer DEFAULT 3,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."practice_question_notes" (
  "question_id" uuid,
  "note" text,
  PRIMARY KEY ("question_id")
);

CREATE TABLE IF NOT EXISTS public."profiles" (
  "id" uuid,
  "full_name" text,
  "student_no" text,
  "role" text,
  "active" boolean DEFAULT true,
  "created_at" timestamp with time zone DEFAULT now(),
  "must_change_password" boolean DEFAULT false,
  "university_no" text,
  "is_test_account" boolean DEFAULT false,
  "is_test" boolean DEFAULT false,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."profiles_public" (
  "id" uuid,
  "full_name" text,
  "role" text
);

CREATE TABLE IF NOT EXISTS public."question_keys" (
  "question_id" uuid,
  "correct_option_id" uuid,
  "correct_tf" boolean,
  "model_answer" text,
  "grading_criteria" text,
  "internal_note" text,
  PRIMARY KEY ("question_id")
);

CREATE TABLE IF NOT EXISTS public."question_options" (
  "id" uuid DEFAULT gen_random_uuid(),
  "question_id" uuid,
  "label" text,
  "text" text,
  "position" integer,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."questions" (
  "id" uuid DEFAULT gen_random_uuid(),
  "topic_id" uuid,
  "type" text,
  "text" text,
  "score" numeric,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."retake_requests" (
  "id" uuid DEFAULT gen_random_uuid(),
  "attempt_id" uuid,
  "activity_id" uuid,
  "student_id" uuid,
  "reason" text,
  "status" text DEFAULT 'pending'::text,
  "created_at" timestamp with time zone DEFAULT now(),
  "reviewed_at" timestamp with time zone,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."rls_policies_backup_20261127" (
  "schemaname" name,
  "tablename" name,
  "policyname" name,
  "permissive" text,
  "roles" _name,
  "cmd" text,
  "qual" text,
  "with_check" text,
  "backed_up_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."rls_policies_backup_20261127_v2" (
  "schemaname" name,
  "tablename" name,
  "policyname" name,
  "permissive" text,
  "roles" _name,
  "cmd" text,
  "qual" text,
  "with_check" text,
  "backed_up_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."rls_policies_backup_20261127_v3" (
  "schemaname" name,
  "tablename" name,
  "policyname" name,
  "permissive" text,
  "roles" _name,
  "cmd" text,
  "qual" text,
  "with_check" text,
  "backed_up_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."storage_policies_backup_20261127" (
  "schemaname" name,
  "tablename" name,
  "policyname" name,
  "permissive" text,
  "roles" _name,
  "cmd" text,
  "qual" text,
  "with_check" text
);

CREATE TABLE IF NOT EXISTS public."topics" (
  "id" uuid DEFAULT gen_random_uuid(),
  "name" text,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."weekly_reports" (
  "id" uuid DEFAULT gen_random_uuid(),
  "student_id" uuid,
  "from_week_number" integer,
  "to_week_number" integer,
  "type" text,
  "snapshot" jsonb,
  "teacher_note" text,
  "report_number" text,
  "approved_at" timestamp with time zone DEFAULT now(),
  "approved_by" uuid,
  "status" text DEFAULT 'active'::text,
  "revoked_at" timestamp with time zone,
  "revoked_reason" text,
  "seen_at" timestamp with time zone,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."weekly_reports_backup_20261127" (
  "id" uuid,
  "student_id" uuid,
  "from_week_number" integer,
  "to_week_number" integer,
  "type" text,
  "snapshot" jsonb,
  "teacher_note" text,
  "report_number" text,
  "approved_at" timestamp with time zone,
  "approved_by" uuid,
  "status" text,
  "revoked_at" timestamp with time zone,
  "revoked_reason" text,
  "seen_at" timestamp with time zone,
  "backed_up_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."weekly_reports_constraints_backup_20261128" (
  "conname" name,
  "def" text,
  "backed_up_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public."weeks" (
  "id" uuid DEFAULT gen_random_uuid(),
  "number" integer,
  "title" text,
  "summary" text,
  "published" boolean DEFAULT false,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."weeks_backup_20261126" (
  "id" uuid,
  "number" integer,
  "title" text,
  "summary" text,
  "published" boolean,
  "created_at" timestamp with time zone
);
