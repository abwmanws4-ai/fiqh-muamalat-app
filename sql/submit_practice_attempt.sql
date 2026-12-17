-- التوقيع المعتمد في القاعدة الحية (5 معاملات) — يمنع تكرار محاولات الاختبار التدريبي عبر p_client_attempt_id
CREATE OR REPLACE FUNCTION public.submit_practice_attempt(
  p_exam_id uuid,
  p_answers jsonb,
  p_violation_count integer DEFAULT 0,
  p_elapsed_seconds integer DEFAULT NULL::integer,
  p_client_attempt_id uuid DEFAULT NULL::uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_exam public.practice_exams; v_attempt uuid; v_total numeric := 0;
  r record; a jsonb; v_opt uuid; v_txt text; v_ok boolean; v_pts numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;

  IF p_client_attempt_id IS NOT NULL THEN
    SELECT id INTO v_attempt
    FROM public.practice_attempts
    WHERE student_id = auth.uid() AND client_attempt_id = p_client_attempt_id
    LIMIT 1;
    IF v_attempt IS NOT NULL THEN RETURN v_attempt; END IF;
  END IF;

  SELECT * INTO v_exam FROM public.practice_exams WHERE id = p_exam_id AND is_published;
  IF v_exam.id IS NULL THEN RAISE EXCEPTION 'exam not found'; END IF;

  IF v_exam.exam_mode = 'makeup' THEN
    IF NOT EXISTS (SELECT 1 FROM public.practice_exam_allowed_students WHERE exam_id = p_exam_id AND student_id = auth.uid()) THEN
      RAISE EXCEPTION 'not_allowed';
    END IF;
    IF EXISTS (SELECT 1 FROM public.practice_attempts WHERE exam_id = p_exam_id AND student_id = auth.uid()) THEN
      RAISE EXCEPTION 'already_submitted';
    END IF;
  END IF;

  BEGIN
    UPDATE public.practice_attempts SET is_current = false
     WHERE exam_id = p_exam_id AND student_id = auth.uid() AND is_current;

    INSERT INTO public.practice_attempts(exam_id, student_id, violation_count, elapsed_seconds, client_attempt_id)
    VALUES (p_exam_id, auth.uid(), GREATEST(0, COALESCE(p_violation_count, 0)), p_elapsed_seconds, p_client_attempt_id)
    RETURNING id INTO v_attempt;
  EXCEPTION WHEN unique_violation THEN
    IF p_client_attempt_id IS NOT NULL THEN
      SELECT id INTO v_attempt
      FROM public.practice_attempts
      WHERE student_id = auth.uid() AND client_attempt_id = p_client_attempt_id
      LIMIT 1;
      IF v_attempt IS NOT NULL THEN RETURN v_attempt; END IF;
    END IF;
    RAISE;
  END;

  FOR r IN
    SELECT q.id AS qid, q.type AS qtype, coalesce(q.score, 1)::numeric AS qscore,
           k.correct_option_id, k.correct_tf, k.model_answer
    FROM public.practice_exam_questions peq
    JOIN public.questions q ON q.id = peq.question_id
    LEFT JOIN public.question_keys k ON k.question_id = q.id
    WHERE peq.exam_id = p_exam_id
  LOOP
    a := NULL;
    SELECT x INTO a FROM jsonb_array_elements(coalesce(p_answers,'[]'::jsonb)) x WHERE (x->>'question_id')::uuid = r.qid LIMIT 1;
    v_opt := nullif(a->>'option_id','')::uuid;
    v_txt := a->>'text_answer';
    IF r.qtype LIKE 'essay%' THEN
      v_ok := NULL;
      v_pts := public.practice_essay_points(public.practice_essay_eval(v_txt, r.model_answer), r.qscore);
    ELSIF r.correct_tf IS NOT NULL THEN
      v_ok := (v_txt IS NOT NULL AND v_txt = r.correct_tf::text);
      v_pts := CASE WHEN v_ok THEN r.qscore ELSE 0 END;
    ELSE
      v_ok := (v_opt IS NOT NULL AND v_opt = r.correct_option_id);
      v_pts := CASE WHEN v_ok THEN r.qscore ELSE 0 END;
    END IF;
    v_total := v_total + v_pts;
    INSERT INTO public.practice_answers(attempt_id, question_id, option_id, text_answer, is_correct, awarded_score)
    VALUES (v_attempt, r.qid, v_opt, v_txt, v_ok, v_pts);
  END LOOP;

  UPDATE public.practice_attempts SET score = round(v_total, 2) WHERE id = v_attempt;
  RETURN v_attempt;
END
$function$;