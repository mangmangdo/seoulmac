-- =====================================================================
-- MAC Seoul — 방문 레슨 중심 개편
--   · 기본 상품 = 선생님이 우리 집으로 찾아가는 1:1 방문 레슨
--   · Zoom = 강사별로 매주 정해진 요일·시간에 여는 「보너스 Zoom」 (수강생 무료)
--   · 방문 가능 권역이 맞는 강사만 배정, 이동 버퍼: 방문 레슨 앞뒤 1시간에는
--     같은 단지의 방문 레슨만 이어서 잡힘 (다른 단지·온라인 레슨은 불가)
--   · 가격: 교수진급 방문 레슨 단가, 강사 지급률 70% (디렉터가 바꾸지 않은 경우에만)
-- Supabase SQL Editor 새 창에 이 파일만 붙여넣고 Run. 여러 번 실행해도 안전합니다. (01~12 실행 후)
-- =====================================================================

alter table application add column if not exists lesson_mode text not null default 'online';
alter table application add column if not exists region_id text references region(id) on update cascade;
do $$ begin
  alter table application add constraint application_mode_chk check (lesson_mode in ('online', 'visit', 'hybrid'));
exception when duplicate_object then null; end $$;
update application set lesson_mode = 'hybrid' where offline_per_month > 0 and lesson_mode = 'online';

alter table teacher add column if not exists bonus_codes int[] not null default '{}';
alter table teacher add column if not exists bonus_minutes smallint not null default 30;
do $$ begin
  alter table teacher add constraint teacher_bonus_min_chk check (bonus_minutes between 10 and 90);
exception when duplicate_object then null; end $$;

alter table finance_config add column if not exists online_ratio numeric(3,2) not null default 0.70;
do $$ begin
  alter table finance_config add constraint finance_online_ratio_chk check (online_ratio between 0.30 and 1.00);
exception when duplicate_object then null; end $$;

-- 방문 레슨 단가 (처음 값 그대로일 때만 변경)
update lesson_class c set minutes = v.m, unit_price = v.p, target = v.t
from (values ('kid', 40, 70000, '초등 · 입문~초급'), ('teen', 50, 85000, '중고등 · 취미·예중 준비'),
             ('adult', 50, 90000, '성인 · 입문~중급'), ('adv', 60, 130000, '예고·음대 입시 · 성인 심화')) v(id, m, p, t)
where c.id = v.id and c.unit_price in (40000, 50000, 60000, 80000);
update lesson_class set name = '입시·심화반' where id = 'adv' and name = '성인 심화반';
update finance_config set tutor_rate = 0.70, updated_at = now() where id and tutor_rate = 0.66;

-- ---------- 배정 규칙 ----------
create or replace function _norm(p text) returns text language sql immutable as $$
  select lower(regexp_replace(coalesce(p, ''), '\s', '', 'g'))
$$;

-- 장소 겹침: 방문 레슨이면 앞뒤 1시간 예약은 "같은 단지 방문"만 허용, 온라인이면 앞뒤 1시간에 방문이 없어야 함
create or replace function fn_loc_ok(p_teacher uuid, p_code int, p_mode text, p_complex text)
returns boolean language sql stable as $$
  select not exists (
    select 1 from booking b join application a on a.id = b.application_id
    where b.teacher_id = p_teacher and b.dow = p_code / 100 and abs(b.hour - p_code % 100) = 1
      and case when p_mode = 'visit'
               then not (a.lesson_mode = 'visit' and _norm(a.complex) = _norm(p_complex))
               else a.lesson_mode = 'visit' end)
$$;

create or replace function fn_candidates_v(p_instrument text, p_weekly boolean, p_codes int[], p_mode text,
                                           p_region text, p_complex text, p_teacher uuid)
returns table (teacher_id uuid, name text, points int, students int, rank_no int)
language sql stable as $$
  select c.teacher_id, c.name, c.points, c.students, c.rank_no
  from fn_candidates(p_instrument, p_weekly, p_codes) c
  where (p_teacher is null or c.teacher_id = p_teacher)
    and (p_mode <> 'visit' or exists (select 1 from teacher_region tr where tr.teacher_id = c.teacher_id and tr.region_id = p_region))
    and not exists (select 1 from unnest(coalesce(p_codes, '{}'::int[])) x where not fn_loc_ok(c.teacher_id, x, p_mode, p_complex))
  order by c.points desc, c.students asc, c.teacher_id
$$;

create or replace function fn_available_slots_v(p_instrument text, p_weekly boolean, p_selected int[], p_mode text,
                                                p_region text, p_complex text, p_teacher uuid)
returns table (code int, teachers int)
language sql stable as $$
  select (s.dow * 100 + s.hour)::int, count(distinct s.teacher_id)::int
  from teacher_slot s
  join fn_candidates_v(p_instrument, p_weekly, p_selected, p_mode, p_region, p_complex, p_teacher) c on c.teacher_id = s.teacher_id
  where not ((s.dow * 100 + s.hour) = any (coalesce(p_selected, '{}'::int[])))
    and fn_slot_free(s.teacher_id, s.dow, s.hour, p_weekly)
    and fn_loc_ok(s.teacher_id, (s.dow * 100 + s.hour)::int, p_mode, p_complex)
  group by s.dow, s.hour
  order by 1
$$;

-- 수강 신청: lesson_mode 'visit'(기본) | 'online' | (예전 방식) offline_per_month
create or replace function fn_submit_application(p_member text, p jsonb)
returns jsonb language plpgsql as $$
declare
  v_mode  record; v_q record; v_codes int[]; v_t record; v_app uuid; v_amt int;
  v_lm    text := coalesce(nullif(p->>'lesson_mode', ''), case when coalesce((p->>'offline_per_month')::int, 0) > 0 then 'hybrid' else 'online' end);
  v_off   int  := coalesce(nullif(p->>'offline_per_month', '')::int, 0);
  v_venue uuid := nullif(p->>'venue_id', '')::uuid;
  v_reg   text := nullif(p->>'region_id', '');
  v_tch   uuid := nullif(p->>'teacher_id', '')::uuid;
begin
  if coalesce(p_member, '') = '' then raise exception 'LOGIN_REQUIRED'; end if;
  if coalesce((p->>'consent')::boolean, false) is not true then raise exception 'CONSENT_REQUIRED'; end if;
  if p->>'class_id' = 'kid' and coalesce((p->>'guardian_consent')::boolean, false) is not true then raise exception 'GUARDIAN_CONSENT_REQUIRED'; end if;
  if p->>'class_id' in ('kid','teen') and coalesce(trim(p->>'guardian_name'), '') = '' then raise exception 'GUARDIAN_NAME_REQUIRED'; end if;
  if coalesce(trim(p->>'student_name'), '') = '' or coalesce(trim(p->>'phone'), '') = '' or coalesce(trim(p->>'complex'), '') = '' then
    raise exception 'REQUIRED_FIELD_MISSING';
  end if;
  if v_lm not in ('visit', 'online', 'hybrid') then raise exception 'INVALID_OFFLINE'; end if;
  select * into v_mode from fn_lesson_mode(p->>'pay_type', p->>'plan_id');

  if v_lm = 'visit' then
    v_off := 0; v_venue := null;
    if v_reg is null or not exists (select 1 from region where id = v_reg and active) then raise exception 'REGION_REQUIRED'; end if;
  elsif v_lm = 'hybrid' then
    v_reg := null;
    if v_off not between 1 and 2 or p->>'pay_type' <> 'plan' or (v_off = 2 and not v_mode.weekly) then raise exception 'INVALID_OFFLINE'; end if;
    if v_venue is null or not exists (select 1 from venue v join region r on r.id = v.region_id where v.id = v_venue and v.active and r.active) then
      raise exception 'VENUE_REQUIRED';
    end if;
  else
    v_off := 0; v_venue := null; v_reg := null;
  end if;

  v_codes := array(select distinct (jsonb_array_elements_text(coalesce(p->'slots', '[]'::jsonb)))::int);
  if coalesce(array_length(v_codes, 1), 0) <> v_mode.n_slots then raise exception 'SLOT_COUNT_MISMATCH'; end if;

  select * into v_q from fn_quote(p->>'class_id', p->>'pay_type', p->>'plan_id', p->>'coupon_id');
  if v_q.amount is null then raise exception 'INVALID_PRODUCT'; end if;
  v_amt := case v_lm
             when 'online' then round(v_q.amount * (select online_ratio from finance_config where id))::int
             when 'hybrid' then v_q.amount + v_off * (select offline_surcharge from finance_config where id)
             else v_q.amount end;

  perform pg_advisory_xact_lock(hashtext('book:' || (p->>'instrument')));
  if v_lm = 'hybrid' then
    select * into v_t from fn_candidates(p->>'instrument', v_mode.weekly, v_codes, v_venue, v_tch) limit 1;
  else
    select * into v_t from fn_candidates_v(p->>'instrument', v_mode.weekly, v_codes, v_lm, v_reg, p->>'complex', v_tch) limit 1;
  end if;
  if v_t.teacher_id is null then
    if v_tch is not null then raise exception 'TEACHER_NOT_AVAILABLE'; end if;
    raise exception 'SLOT_TAKEN';
  end if;

  insert into application (member_id, status, class_id, instrument, level, pay_type, plan_id, coupon_id,
                           monthly_lessons, amount, weekly, teacher_id, trial, student_name, guardian_name, phone, complex, dong, note,
                           consent_at, guardian_consent_at, offline_per_month, venue_id, chosen_teacher, lesson_mode, region_id)
  values (p_member, case when coalesce((p->>'trial')::boolean, true) then 'trial' else 'matched' end,
          p->>'class_id', p->>'instrument', coalesce(p->>'level', ''), p->>'pay_type',
          case when p->>'pay_type' = 'plan' then p->>'plan_id' end, case when p->>'pay_type' = 'coupon' then p->>'coupon_id' end,
          v_q.lessons, v_amt, v_mode.weekly, v_t.teacher_id, coalesce((p->>'trial')::boolean, true),
          trim(p->>'student_name'), coalesce(trim(p->>'guardian_name'), ''), trim(p->>'phone'), trim(p->>'complex'),
          coalesce(trim(p->>'dong'), ''), coalesce(p->>'note', ''), now(),
          case when coalesce((p->>'guardian_consent')::boolean, false) then now() end, v_off, v_venue, v_tch is not null, v_lm, v_reg)
  returning id into v_app;
  perform _book_slots(v_t.teacher_id, v_app, v_codes, v_mode.weekly);

  return jsonb_build_object('application_id', v_app, 'teacher_id', v_t.teacher_id, 'teacher_name', v_t.name, 'teacher_rank', v_t.rank_no,
    'amount', v_amt, 'weekly', v_mode.weekly, 'lesson_mode', v_lm, 'offline_per_month', v_off, 'chosen_teacher', v_tch is not null,
    'region_name', (select name from region where id = v_reg),
    'venue', (select jsonb_build_object('name', v.name, 'address', v.address) from venue v where v.id = v_venue),
    'bonus', (select jsonb_build_object('codes', to_jsonb(t.bonus_codes), 'minutes', t.bonus_minutes) from teacher t where t.id = v_t.teacher_id),
    'status', case when coalesce((p->>'trial')::boolean, true) then 'trial' else 'matched' end);
exception when unique_violation then raise exception 'SLOT_TAKEN';
end $$;

-- 관리자 이동: 방문 레슨은 같은 권역·같은 장소 규칙
create or replace function fn_move_teacher(p_app uuid, p_new_teacher uuid)
returns jsonb language plpgsql as $$
declare v_a application; v_codes int[]; v_ok boolean;
begin
  select * into v_a from application where id = p_app and status <> 'canceled' for update;
  if v_a.id is null then raise exception 'NOT_FOUND'; end if;
  v_codes := array(select distinct (b.dow * 100 + b.hour)::int from booking b where b.application_id = p_app);
  perform pg_advisory_xact_lock(hashtext('book:' || v_a.instrument));
  delete from booking where application_id = p_app;
  if v_a.lesson_mode = 'hybrid' then
    select exists (select 1 from fn_candidates(v_a.instrument, v_a.weekly, v_codes, v_a.venue_id, p_new_teacher)) into v_ok;
  else
    select exists (select 1 from fn_candidates_v(v_a.instrument, v_a.weekly, v_codes, v_a.lesson_mode, v_a.region_id, v_a.complex, p_new_teacher)) into v_ok;
  end if;
  if not v_ok then raise exception 'TEACHER_NOT_AVAILABLE'; end if;
  perform _book_slots(p_new_teacher, p_app, v_codes, v_a.weekly);
  update application set teacher_id = p_new_teacher where id = p_app;
  return jsonb_build_object('teacher_id', p_new_teacher, 'teacher_name', (select name from teacher where id = p_new_teacher));
exception when unique_violation then raise exception 'SLOT_TAKEN';
end $$;

create or replace function fn_move_options(p_app uuid)
returns table (teacher_id uuid, name text, students int)
language plpgsql stable as $$
declare v_a application; v_codes int[];
begin
  select * into v_a from application where id = p_app;
  v_codes := array(select distinct (b.dow * 100 + b.hour)::int from booking b where b.application_id = p_app);
  if v_a.lesson_mode = 'hybrid' then
    return query select c.teacher_id, c.name, c.students from fn_candidates(v_a.instrument, v_a.weekly, v_codes, v_a.venue_id, null) c
                 where c.teacher_id is distinct from v_a.teacher_id;
  else
    return query select c.teacher_id, c.name, c.students
                 from fn_candidates_v(v_a.instrument, v_a.weekly, v_codes, v_a.lesson_mode, v_a.region_id, v_a.complex, null) c
                 where c.teacher_id is distinct from v_a.teacher_id;
  end if;
end $$;

-- ---------- 웹 API ----------
create or replace function api_slots_v3(p_instrument text, p_pay_type text, p_plan_id text, p_selected int[] default '{}',
                                        p_mode text default 'visit', p_region text default null, p_complex text default null,
                                        p_teacher uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m record; sel int[] := coalesce(p_selected, '{}');
begin
  select * into m from fn_lesson_mode(p_pay_type, p_plan_id);
  return jsonb_build_object('weekly', m.weekly, 'n_slots', m.n_slots,
    'slots', (select coalesce(jsonb_agg(jsonb_build_object('code', s.code, 'teachers', s.teachers) order by s.code), '[]')
              from fn_available_slots_v(p_instrument, m.weekly, sel, p_mode, p_region, p_complex, p_teacher) s
              where coalesce(array_length(sel, 1), 0) < m.n_slots),
    'best', case when coalesce(array_length(sel, 1), 0) = m.n_slots then
              (select jsonb_build_object('name', c.name, 'rank', c.rank_no)
               from fn_candidates_v(p_instrument, m.weekly, sel, p_mode, p_region, p_complex, p_teacher) c limit 1) end);
end $$;

create or replace function api_teacher_options_v2(p_instrument text, p_pay_type text, p_plan_id text, p_mode text default 'visit',
                                                  p_region text default null, p_complex text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m record;
begin
  select * into m from fn_lesson_mode(p_pay_type, p_plan_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.teacher_id, 'name', c.name, 'rank', c.rank_no, 'rating', r.rating,
            'intro', r.intro, 'instruments', to_jsonb(r.instruments), 'free_slots', x.n,
            'bonus_codes', to_jsonb(t.bonus_codes), 'bonus_minutes', t.bonus_minutes)
            order by c.points desc, c.students, c.teacher_id), '[]')
          from fn_candidates_v(p_instrument, m.weekly, '{}'::int[], p_mode, p_region, p_complex, null) c
          join v_teacher_ranking r on r.id = c.teacher_id join teacher t on t.id = c.teacher_id
          cross join lateral (select count(*)::int n from fn_available_slots_v(p_instrument, m.weekly, '{}'::int[], p_mode, p_region, p_complex, c.teacher_id)) x
          where x.n > 0);
end $$;

create or replace function api_catalog() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'classes',     (select coalesce(jsonb_agg(to_jsonb(c) order by c.sort), '[]') from lesson_class c where c.active),
    'plans',       (select coalesce(jsonb_agg(to_jsonb(p) order by p.sort), '[]') from lesson_plan p where p.active),
    'coupons',     (select coalesce(jsonb_agg(to_jsonb(k) order by k.sort), '[]') from lesson_coupon k where k.active),
    'instruments', (select coalesce(jsonb_agg(i.name order by i.sort), '[]') from instrument i),
    'regions',     (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) order by r.sort, r.name), '[]') from region r where r.active),
    'venues',      (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'region_id', v.region_id, 'name', v.name, 'address', v.address)
                                              order by v.sort, v.name), '[]')
                    from venue v join region r on r.id = v.region_id where v.active and r.active),
    'offline_surcharge', (select offline_surcharge from finance_config where id),
    'online_ratio', (select online_ratio from finance_config where id))
$$;

create or replace function api_my_applications() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'status', a.status, 'created_at', a.created_at, 'class_name', a.class_name, 'minutes', a.minutes,
           'instrument', a.instrument, 'level', a.level, 'pay_name', a.pay_name, 'amount', a.amount, 'weekly', a.weekly,
           'teacher_name', a.teacher_name, 'slot_label', a.slot_label, 'student_name', a.student_name, 'trial', a.trial,
           'slot_codes', to_jsonb(a.slot_codes), 'zoom_url', case when a.status <> 'canceled' then t.zoom_url end,
           'offline_per_month', ap.offline_per_month, 'chosen_teacher', ap.chosen_teacher, 'lesson_mode', ap.lesson_mode,
           'complex', ap.complex, 'dong', ap.dong, 'venue_name', v.name, 'venue_address', v.address,
           'region_name', coalesce(rg2.name, rg.name),
           'bonus_codes', case when a.status <> 'canceled' then to_jsonb(t.bonus_codes) end, 'bonus_minutes', t.bonus_minutes)
         order by a.created_at desc), '[]')
  from v_application_admin a
  join application ap on ap.id = a.id
  left join teacher t on t.id = a.teacher_id
  left join venue v   on v.id = ap.venue_id
  left join region rg on rg.id = v.region_id
  left join region rg2 on rg2.id = ap.region_id
  where a.member_id = _require_login()
$$;

create or replace function api_admin_applications(p_status text default 'all') returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_admin();
  return (select coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object('offline_per_month', ap.offline_per_month,
            'chosen_teacher', ap.chosen_teacher, 'lesson_mode', ap.lesson_mode, 'venue_name', v.name,
            'region_name', coalesce(rg2.name, rg.name)) order by a.created_at desc), '[]')
          from v_application_admin a join application ap on ap.id = a.id
          left join venue v on v.id = ap.venue_id left join region rg on rg.id = v.region_id left join region rg2 on rg2.id = ap.region_id
          where p_status = 'all' or a.status = p_status);
end $$;

create or replace function api_admin_save_finance(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_admin();
  update finance_config set
    fixed_cost        = coalesce((p->>'fixed_cost')::int, fixed_cost),
    tutor_rate        = coalesce((p->>'tutor_rate')::numeric, tutor_rate),
    pg_rate           = coalesce((p->>'pg_rate')::numeric, pg_rate),
    aptner_share      = coalesce((p->>'aptner_share')::numeric, aptner_share),
    default_capacity  = coalesce((p->>'default_capacity')::int, default_capacity),
    offline_surcharge = coalesce((p->>'offline_surcharge')::int, offline_surcharge),
    online_ratio      = coalesce((p->>'online_ratio')::numeric, online_ratio),
    updated_at        = now()
  where id;
end $$;

-- 강사 카드·상세에 보너스 Zoom 시간
create or replace function _teacher_card(p_teacher uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'name', r.name, 'intro', r.intro, 'bio', t.bio, 'photo_url', t.photo_url, 'rating', r.rating, 'rank', r.rank_no,
    'students', r.students, 'full', r.students >= r.capacity, 'instruments', to_jsonb(r.instruments),
    'bonus_codes', to_jsonb(t.bonus_codes), 'bonus_minutes', t.bonus_minutes,
    'regions', (select coalesce(jsonb_agg(g.name order by g.sort), '[]') from teacher_region tr join region g on g.id = tr.region_id
                where tr.teacher_id = r.id and g.active),
    'free_slots', (select count(*) from teacher_slot s where s.teacher_id = r.id and fn_slot_free(s.teacher_id, s.dow, s.hour, true)))
  from v_teacher_ranking r join teacher t on t.id = r.id
  where r.id = p_teacher and r.approved
$$;

create or replace function _teacher_detail(p_teacher uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'name', r.name, 'intro', r.intro, 'bio', t.bio, 'photo_url', t.photo_url, 'email', t.email,
    'approved', r.approved, 'rank_no', r.rank_no, 'rating', r.rating, 'students', r.students, 'capacity', r.capacity,
    'instruments', to_jsonb(r.instruments), 'zoom_url', t.zoom_url,
    'bonus_codes', to_jsonb(t.bonus_codes), 'bonus_minutes', t.bonus_minutes,
    'regions', (select coalesce(jsonb_agg(tr.region_id), '[]') from teacher_region tr where tr.teacher_id = r.id),
    'open',   (select coalesce(jsonb_agg(s.dow * 100 + s.hour), '[]') from teacher_slot s where s.teacher_id = r.id),
    'booked', (select coalesce(jsonb_agg(jsonb_build_object('code', b.dow * 100 + b.hour, 'week', b.week)), '[]')
               from booking b where b.teacher_id = r.id))
  from v_teacher_ranking r join teacher t on t.id = r.id
  where r.id = p_teacher
$$;

-- 보너스 Zoom 시간 저장 (요일*100+시각, 최대 3개)
create or replace function _save_bonus(p_teacher uuid, p jsonb) returns void
language plpgsql as $$
declare v int[];
begin
  if not (p ? 'bonus_codes') then return; end if;
  v := array(select distinct x::int from jsonb_array_elements_text(coalesce(p->'bonus_codes', '[]'::jsonb)) x
             where x ~ '^\d{1,3}$' and x::int / 100 between 0 and 6 and x::int % 100 between 6 and 23 order by 1);
  if coalesce(array_length(v, 1), 0) > 3 then raise exception 'BONUS_TOO_MANY'; end if;
  update teacher set bonus_codes = v,
    bonus_minutes = coalesce(least(90, greatest(10, nullif(p->>'bonus_minutes', '')::int)), bonus_minutes)
  where id = p_teacher;
end $$;

create or replace function api_save_my_teacher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; z text := _clean_zoom_url(p->>'zoom_url'); ph text := _clean_photo_url(p->>'photo_url');
begin
  perform _link_teacher_by_email();
  r := fn_save_teacher(_require_login(), null, p, false);
  update teacher set zoom_url = z,
    bio = case when p ? 'bio' then left(coalesce(p->>'bio', ''), 4000) else bio end,
    photo_url = case when p ? 'photo_url' then ph else photo_url end
  where id = (r->>'teacher_id')::uuid;
  perform _save_teacher_regions((r->>'teacher_id')::uuid, p);
  perform _save_bonus((r->>'teacher_id')::uuid, p);
  return r;
end $$;

create or replace function api_admin_save_teacher(p_teacher uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; z text := _clean_zoom_url(p->>'zoom_url'); ph text := _clean_photo_url(p->>'photo_url');
        em text := nullif(lower(trim(coalesce(p->>'email', ''))), '');
begin
  perform _require_admin();
  if em is not null and em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'INVALID_EMAIL'; end if;
  r := fn_save_teacher(null, p_teacher, p, true);
  update teacher set zoom_url = z,
    bio = case when p ? 'bio' then left(coalesce(p->>'bio', ''), 4000) else bio end,
    photo_url = case when p ? 'photo_url' then ph else photo_url end,
    email = case when p ? 'email' then em else email end
  where id = (r->>'teacher_id')::uuid;
  perform _save_teacher_regions((r->>'teacher_id')::uuid, p);
  perform _save_bonus((r->>'teacher_id')::uuid, p);
  return r;
exception when unique_violation then raise exception 'EMAIL_TAKEN';
end $$;

-- ---------- 권한 ----------
do $$
begin
  execute 'revoke all on function _norm(text), fn_loc_ok(uuid, int, text, text), fn_candidates_v(text, boolean, int[], text, text, text, uuid),
           fn_available_slots_v(text, boolean, int[], text, text, text, uuid), _save_bonus(uuid, jsonb),
           api_slots_v3(text, text, text, int[], text, text, text, uuid), api_teacher_options_v2(text, text, text, text, text, text) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function _norm(text), fn_loc_ok(uuid, int, text, text), fn_candidates_v(text, boolean, int[], text, text, text, uuid),
             fn_available_slots_v(text, boolean, int[], text, text, text, uuid), _save_bonus(uuid, jsonb), fn_submit_application(text, jsonb),
             fn_move_teacher(uuid, uuid), fn_move_options(uuid), _teacher_card(uuid), _teacher_detail(uuid) from anon, authenticated';
    execute 'grant execute on function api_catalog(), api_slots_v3(text, text, text, int[], text, text, text, uuid),
             api_teacher_options_v2(text, text, text, text, text, text) to anon, authenticated';
    execute 'grant execute on function api_my_applications(), api_admin_applications(text), api_admin_save_finance(jsonb),
             api_save_my_teacher(jsonb), api_admin_save_teacher(uuid, jsonb) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end $$;
