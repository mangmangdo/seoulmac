-- =====================================================================
-- 동물원 클래식 — 강사 찾기(공개 프로필) + 동물원 음악회(수강생 발표회)
--   Lessonface처럼: 강사 목록 → 강사 프로필 → 「이 강사로 신청」
--   동물원 음악회: 온라인(Zoom)·대면 발표회. 수강생은 연주 신청, 누구나 관람 신청
-- Supabase SQL Editor 새 창에 이 파일만 붙여넣고 Run. 여러 번 실행해도 안전합니다.
-- (01~06, 08, 10 실행 후)
-- =====================================================================

alter table teacher add column if not exists bio text not null default '';

create table if not exists concert (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (length(trim(title)) > 0),
  description   text not null default '',
  kind          text not null check (kind in ('online', 'offline')),
  starts_at     timestamptz not null,
  duration_min  smallint not null default 60 check (duration_min between 10 and 300),
  venue_id      uuid references venue(id),
  zoom_url      text,
  performer_cap smallint not null default 12 check (performer_cap between 1 and 100),
  audience_cap  smallint not null default 50 check (audience_cap between 0 and 1000),
  open          boolean not null default true,
  created_at    timestamptz not null default now()
);
create table if not exists concert_entry (
  id             uuid primary key default gen_random_uuid(),
  concert_id     uuid not null references concert(id) on delete cascade,
  member_id      text not null,
  role           text not null check (role in ('performer', 'audience')),
  name           text not null check (length(trim(name)) > 0),
  instrument     text not null default '',
  piece          text not null default '',
  guests         smallint not null default 1 check (guests between 1 and 10),
  application_id uuid references application(id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (concert_id, member_id, role, name)
);
create index if not exists concert_entry_concert_idx on concert_entry(concert_id);
alter table concert       enable row level security;
alter table concert_entry enable row level security;

-- 예시 음악회 1건 (음악회가 하나도 없을 때만)
insert into concert (title, description, kind, starts_at, duration_min, performer_cap, audience_cap)
select '제1회 동물원 음악회 (예시)',
       '수강생 누구나 한 곡씩 연주하는 온라인 발표회입니다. 가족·이웃은 관람 신청 후 Zoom으로 함께 볼 수 있습니다.',
       'online', (date_trunc('day', (now() + interval '30 days') at time zone 'Asia/Seoul') + interval '10 hours') at time zone 'Asia/Seoul', 90, 12, 50
where not exists (select 1 from concert);

-- 데모 강사(09번)가 있으면 상세 소개 채우기 (가상 인물)
update teacher t set bio = x.bio from (values
  ('d0000000-0000-4000-8000-000000000001'::uuid, '처음 피아노를 만나는 아이들이 "재미있다"는 말부터 하게 만드는 게 제 수업의 목표입니다. 바른 손 모양과 악보 읽기를 놀이처럼 익히고, 예중·예고 입시도 지도합니다. 월 1회 대면 레슨에서는 자세와 터치를 직접 잡아 드립니다.'),
  ('d0000000-0000-4000-8000-000000000002'::uuid, '퇴근 후 한 시간, 좋아하는 곡 한 곡을 끝까지 쳐 보는 경험을 드립니다. 쇼팽 녹턴부터 영화 OST까지 원하는 곡으로 커리큘럼을 짜고, 독일 유학 시절 배운 연습법을 성인 눈높이에 맞춰 전합니다.'),
  ('d0000000-0000-4000-8000-000000000003'::uuid, '초등학생 전문입니다. 바이엘·체르니 진도를 꼼꼼히 관리하고, 매 레슨 후 보호자께 연습 과제를 공유합니다.'),
  ('d0000000-0000-4000-8000-000000000004'::uuid, '바이올린은 첫 3개월의 자세가 평생을 좌우합니다. 대면 레슨에서 활 쓰기와 음정을 바로잡고, Zoom 레슨에서는 연습 영상을 함께 보며 피드백합니다. 비올라도 지도합니다.'),
  ('d0000000-0000-4000-8000-000000000005'::uuid, '늦게 시작한 첼로도 충분히 아름답습니다. 청소년 오케스트라 준비와 성인 취미 레슨을 함께 합니다.'),
  ('d0000000-0000-4000-8000-000000000006'::uuid, '플루트와 클라리넷 입문부터 앙상블까지. 호흡과 소리 만들기를 가장 먼저 다룹니다.')) x(id, bio)
where t.id = x.id and t.bio = '';

-- ---------- 강사 찾기 ----------
create or replace function _teacher_card(p_teacher uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'name', r.name, 'intro', r.intro, 'bio', t.bio, 'rating', r.rating, 'rank', r.rank_no,
    'students', r.students, 'full', r.students >= r.capacity, 'instruments', to_jsonb(r.instruments),
    'regions', (select coalesce(jsonb_agg(g.name order by g.sort), '[]') from teacher_region tr join region g on g.id = tr.region_id
                where tr.teacher_id = r.id and g.active),
    'free_slots', (select count(*) from teacher_slot s where s.teacher_id = r.id and fn_slot_free(s.teacher_id, s.dow, s.hour, true)))
  from v_teacher_ranking r join teacher t on t.id = r.id
  where r.id = p_teacher and r.approved
$$;

create or replace function api_teachers_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(_teacher_card(r.id) order by r.rank_no), '[]')
  from v_teacher_ranking r where r.approved
$$;

create or replace function api_teacher_public(p_teacher uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select _teacher_card(p_teacher) || jsonb_build_object(
    'free',    (select coalesce(jsonb_agg(s.dow * 100 + s.hour order by s.dow, s.hour), '[]') from teacher_slot s
                where s.teacher_id = p_teacher and fn_slot_free(s.teacher_id, s.dow, s.hour, true)),
    'half',    (select coalesce(jsonb_agg(s.dow * 100 + s.hour order by s.dow, s.hour), '[]') from teacher_slot s
                where s.teacher_id = p_teacher and not fn_slot_free(s.teacher_id, s.dow, s.hour, true)
                  and fn_slot_free(s.teacher_id, s.dow, s.hour, false)))
  where _teacher_card(p_teacher) is not null
$$;

-- 강사 상세 소개(bio) 저장: 기존 저장 함수에 bio만 추가
create or replace function api_save_my_teacher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; z text := _clean_zoom_url(p->>'zoom_url');
begin
  r := fn_save_teacher(_require_login(), null, p, false);
  update teacher set zoom_url = z, bio = case when p ? 'bio' then left(coalesce(p->>'bio', ''), 2000) else bio end
  where id = (r->>'teacher_id')::uuid;
  perform _save_teacher_regions((r->>'teacher_id')::uuid, p);
  return r;
end $$;

create or replace function api_admin_save_teacher(p_teacher uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; z text := _clean_zoom_url(p->>'zoom_url');
begin
  perform _require_admin();
  r := fn_save_teacher(null, p_teacher, p, true);
  update teacher set zoom_url = z, bio = case when p ? 'bio' then left(coalesce(p->>'bio', ''), 2000) else bio end
  where id = (r->>'teacher_id')::uuid;
  perform _save_teacher_regions((r->>'teacher_id')::uuid, p);
  return r;
end $$;

create or replace function _teacher_detail(p_teacher uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'name', r.name, 'intro', r.intro, 'bio', t.bio, 'approved', r.approved, 'rank_no', r.rank_no,
    'rating', r.rating, 'students', r.students, 'capacity', r.capacity, 'instruments', to_jsonb(r.instruments),
    'zoom_url', t.zoom_url,
    'regions', (select coalesce(jsonb_agg(tr.region_id), '[]') from teacher_region tr where tr.teacher_id = r.id),
    'open',   (select coalesce(jsonb_agg(s.dow * 100 + s.hour), '[]') from teacher_slot s where s.teacher_id = r.id),
    'booked', (select coalesce(jsonb_agg(jsonb_build_object('code', b.dow * 100 + b.hour, 'week', b.week)), '[]')
               from booking b where b.teacher_id = r.id))
  from v_teacher_ranking r join teacher t on t.id = r.id
  where r.id = p_teacher
$$;

-- ---------- 동물원 음악회 ----------
create or replace function _concert_json(c concert, p_admin boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', c.id, 'title', c.title, 'description', c.description, 'kind', c.kind, 'starts_at', c.starts_at,
    'duration_min', c.duration_min, 'open', c.open, 'performer_cap', c.performer_cap, 'audience_cap', c.audience_cap,
    'venue_id', c.venue_id, 'venue_name', v.name, 'venue_address', v.address,
    'performers', (select count(*) from concert_entry e where e.concert_id = c.id and e.role = 'performer'),
    'audience',   (select coalesce(sum(e.guests), 0) from concert_entry e where e.concert_id = c.id and e.role = 'audience'),
    -- 프로그램(연주 순서): 이름·악기·곡명만 공개
    'program', (select coalesce(jsonb_agg(jsonb_build_object('name', e.name, 'instrument', e.instrument, 'piece', e.piece) order by e.created_at), '[]')
                from concert_entry e where e.concert_id = c.id and e.role = 'performer'),
    'mine', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'role', e.role, 'name', e.name, 'piece', e.piece, 'guests', e.guests)
                                       order by e.created_at), '[]')
             from concert_entry e where e.concert_id = c.id and e.member_id = coalesce(auth.uid()::text, '-')),
    -- Zoom 링크는 신청한 사람과 디렉터에게만
    'zoom_url', case when p_admin or exists (select 1 from concert_entry e where e.concert_id = c.id
                                                     and e.member_id = coalesce(auth.uid()::text, '-')) then c.zoom_url end)
  from (select 1) x left join venue v on v.id = c.venue_id
$$;

create or replace function api_concerts() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(_concert_json(c, false) order by c.starts_at), '[]')
  from concert c
  where c.starts_at > now() - interval '1 day'
$$;

-- p: {"concert_id":…, "role":"performer"|"audience", "name":"…", "piece":"…", "guests":1}
-- 연주 신청은 진행 중인 레슨(체험·배정·수강 중)이 있는 수강생만, 이름은 그 신청의 학생 이름이어야 함
create or replace function api_concert_join(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u text := _require_login(); c concert; v_app application; v_role text := coalesce(p->>'role', 'audience');
        v_name text := trim(coalesce(p->>'name', '')); v_id uuid; n int;
begin
  select * into c from concert where id = (p->>'concert_id')::uuid for update;
  if c.id is null then raise exception 'NOT_FOUND'; end if;
  if not c.open or c.starts_at < now() then raise exception 'CONCERT_CLOSED'; end if;
  if v_role not in ('performer', 'audience') then raise exception 'INVALID_ROLE'; end if;
  if v_name = '' then raise exception 'NAME_REQUIRED'; end if;

  if v_role = 'performer' then
    select * into v_app from application
    where member_id = u and status <> 'canceled' and trim(student_name) = v_name
    order by created_at desc limit 1;
    if v_app.id is null then raise exception 'PERFORMER_NEEDS_LESSON'; end if;
    if coalesce(trim(p->>'piece'), '') = '' then raise exception 'PIECE_REQUIRED'; end if;
    select count(*) into n from concert_entry where concert_id = c.id and role = 'performer';
    if n >= c.performer_cap then raise exception 'CONCERT_FULL'; end if;
  else
    select coalesce(sum(guests), 0) into n from concert_entry where concert_id = c.id and role = 'audience';
    if n + greatest(1, coalesce((p->>'guests')::int, 1)) > c.audience_cap then raise exception 'CONCERT_FULL'; end if;
  end if;

  insert into concert_entry (concert_id, member_id, role, name, instrument, piece, guests, application_id)
  values (c.id, u, v_role, v_name, coalesce(v_app.instrument, ''), left(coalesce(trim(p->>'piece'), ''), 200),
          least(10, greatest(1, coalesce((p->>'guests')::int, 1))), v_app.id)
  returning id into v_id;
  return jsonb_build_object('entry_id', v_id);
exception when unique_violation then raise exception 'ALREADY_JOINED';
end $$;

create or replace function api_concert_leave(p_entry uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from concert_entry where id = p_entry and member_id = _require_login();
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;

-- 디렉터
create or replace function api_admin_concerts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_admin();
  return (select coalesce(jsonb_agg(_concert_json(c, true) || jsonb_build_object(
            'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'role', e.role, 'name', e.name, 'instrument', e.instrument,
                         'piece', e.piece, 'guests', e.guests, 'phone', a.phone, 'created_at', e.created_at) order by e.role desc, e.created_at), '[]')
                        from concert_entry e left join application a on a.id = e.application_id where e.concert_id = c.id))
          order by c.starts_at desc), '[]') from concert c);
end $$;

-- p: {"id":null|uuid, "title", "description", "kind", "starts_at"(ISO), "duration_min", "venue_id", "zoom_url", "performer_cap", "audience_cap", "open"}
create or replace function api_admin_save_concert(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id', '')::uuid; v_kind text := coalesce(p->>'kind', 'online');
        v_venue uuid := nullif(p->>'venue_id', '')::uuid; z text;
begin
  perform _require_admin();
  if coalesce(trim(p->>'title'), '') = '' then raise exception 'NAME_REQUIRED'; end if;
  if v_kind = 'offline' and v_venue is null then raise exception 'VENUE_REQUIRED'; end if;
  if v_kind = 'online' then v_venue := null; end if;
  z := case when v_kind = 'online' then _clean_zoom_url(p->>'zoom_url') end;
  if v_id is null then
    insert into concert (title, description, kind, starts_at, duration_min, venue_id, zoom_url, performer_cap, audience_cap, open)
    values (trim(p->>'title'), coalesce(p->>'description', ''), v_kind, (p->>'starts_at')::timestamptz,
            coalesce((p->>'duration_min')::int, 60), v_venue, z, coalesce((p->>'performer_cap')::int, 12),
            coalesce((p->>'audience_cap')::int, 50), coalesce((p->>'open')::boolean, true))
    returning id into v_id;
  else
    update concert set title = trim(p->>'title'), description = coalesce(p->>'description', ''), kind = v_kind,
      starts_at = (p->>'starts_at')::timestamptz, duration_min = coalesce((p->>'duration_min')::int, duration_min),
      venue_id = v_venue, zoom_url = z, performer_cap = coalesce((p->>'performer_cap')::int, performer_cap),
      audience_cap = coalesce((p->>'audience_cap')::int, audience_cap), open = coalesce((p->>'open')::boolean, open)
    where id = v_id;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;
  return jsonb_build_object('id', v_id);
end $$;

create or replace function api_admin_delete_concert(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_admin();
  delete from concert where id = p_id;
end $$;

-- ---------- 권한 ----------
do $$
begin
  execute 'revoke all on function _teacher_card(uuid), _concert_json(concert, boolean), api_teachers_public(), api_teacher_public(uuid),
           api_concerts(), api_concert_join(jsonb), api_concert_leave(uuid), api_admin_concerts(), api_admin_save_concert(jsonb),
           api_admin_delete_concert(uuid) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on concert, concert_entry from anon, authenticated';
    execute 'revoke all on function _teacher_card(uuid), _concert_json(concert, boolean), _teacher_detail(uuid) from anon, authenticated';
    execute 'grant execute on function api_teachers_public(), api_teacher_public(uuid), api_concerts() to anon, authenticated';
    execute 'grant execute on function api_concert_join(jsonb), api_concert_leave(uuid), api_admin_concerts(), api_admin_save_concert(jsonb),
             api_admin_delete_concert(uuid), api_save_my_teacher(jsonb), api_admin_save_teacher(uuid, jsonb) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on all functions in schema public to service_role';
    execute 'grant select on concert, concert_entry to service_role';
  end if;
end $$;
