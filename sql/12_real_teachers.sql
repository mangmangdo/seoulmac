-- =====================================================================
-- MAC Seoul — 실제 강사 3명 등록 + 로그인 이메일 연결 (사진 칸은 비워 둠, 나중에 입력 가능)
--   · 강사 프로필(이름·한 줄 소개·상세 이력·사진·악기)은 나중에 언제든 수정 가능:
--       디렉터: 「강사 랭킹」 → 강사 「수정」 / 강사 본인: 로그인 후 「강사 시간표」
--   · 디렉터가 강사 「로그인 이메일」을 넣어 두면, 그 강사가 그 이메일로 처음 로그인할 때
--     이 프로필이 본인 계정에 자동 연결됩니다(새 프로필이 따로 생기지 않음).
-- Supabase SQL Editor 새 창에 이 파일만 붙여넣고 Run. 여러 번 실행해도 안전합니다.
-- (01~06, 08, 10, 11 실행 후)
-- =====================================================================

alter table teacher add column if not exists photo_url text;
alter table teacher add column if not exists email text;
create unique index if not exists teacher_email_uq on teacher (lower(email)) where email is not null;

-- 사진 주소: https://… 또는 사이트 안의 img/… 경로만 허용
create or replace function _clean_photo_url(p text) returns text
language plpgsql immutable as $$
declare v text := nullif(trim(coalesce(p, '')), '');
begin
  if v is null then return null; end if;
  if v !~* '^(https://\S+|img/[a-z0-9._/-]+)$' then raise exception 'INVALID_PHOTO_URL'; end if;
  return v;
end $$;

-- ---------- 실제 강사 3명 ----------
-- 같은 이름이 없으면 새로 등록, 이미 있는데 소개·이력이 비어 있으면 채움(직접 고친 내용은 덮어쓰지 않음)
with v(name, intro, bio, photo) as (values
($t$이선미$t$,
 $t$USC 박사 | 인디애나 음대 석사 | 한양대 겸임교수$t$,
 $t$[현재]
· 한양대학교 겸임교수
· 예원학교, 서울예술고등학교, 한국예술종합학교, 성신여자대학교 출강
· 미국 하이페츠 국제 음악 페스티벌 교수진
· 미국 몬테시토 국제 음악 페스티벌 교수진

[학력]
· University of Southern California 박사
· 인디애나 음대 석사, 연주자과정 수료
· 한국예술종합학교 졸업
· 서울예술고등학교 졸업
· 예원학교 졸업

[주요 활동]
· Primrose International Viola Competition 공식 상임반주자
· 서울국제콩쿨 공식 상임반주자
· 미국 Songfest 참가·연주
· 미국 MQVC and Bassoon Symposium 참가·연주
· 프랑스 L’Académie Internationale d’Été de Lyon 아티스트 참가·연주

[교육 경력]
· 미국 Colburn School 강사 역임$t$,
 null),
($t$김이슬$t$,
 $t$샌프란시스코 음악원 최고연주자과정(AD) | USC 전문연주자과정(G.C) | 한국플루트협회 이사$t$,
 $t$[추천사]
“Flutist Ieseul Kim transforms notes into magic with her golden tone, fiery technique, and passionate expression.”
— Eugene Izotov, Principal Oboe of San Francisco Symphony

청아한 선율과 섬세한 테크닉을 지닌 플루티스트입니다. 국내외 오케스트라 객원 수석과 실내악, 넷플릭스 음원 녹음까지 폭넓게 활동하고 있습니다.

[현재]
· 한국플루트협회 이사
· Mellon Music Festival 아티스트

[학력]
· San Francisco Conservatory of Music 최고연주자과정(AD) 졸업
· University of Southern California 전문연주자과정(G.C) 졸업
· 연세대학교 대학원 수료
· 성신여자대학교 음악대학 수석 입학·졸업
· 예원학교 졸업

[수상]
· USC Thornton School of Music Concerto Competition 2위
· 음악춘추콩쿨 2위
· 유니버셜콩쿨 2위

[오케스트라]
· 김대진 지휘 예술의전당 페스티벌 오케스트라 단원
· 청주시립교향악단 비상임단원 역임
· 수원·원주·성남시립교향악단, 강남심포니오케스트라 객원 주자
· LA Opera, SF Opera, Downey Symphony Orchestra 객원 수석
· Young Musician’s Foundation Debut Orchestra, American Youth Symphony 객원 수석

[연주·음반]
· 2023 금호아트홀 연세 귀국 독주회
· California Davis Mellon Music Festival 아티스트 (모차르트 콰르텟 실내악·현대곡·재즈 시리즈)
· Spoleto Festival USA(Charleston), 한국 국제 윈드 페스티벌, 예원·예고 미주 동문음악회
· 넷플릭스 시리즈 〈The Boyfriend〉, 〈Chef’s Table〉 음원 녹음

[사사·마스터클래스]
· 사사: 고승자, 박지은, 최은정, Jim Walker, Tim Day
· 마스터클래스: 에밀리 베이노, 줄리안 보디몽, 데니스 브리아코프, 마크 스파크스, 지니 벡스트레서, 유진 아이자트토$t$,
 null),
($t$우미영$t$,
 $t$인디애나 대학교 석사·전문연주자과정 | 이화여대 관현악과 수석 졸업 | 인천예고·안양예고 출강$t$,
 $t$[현재]
· 인천예술고등학교, 안양예술고등학교 출강
· 이화 챔버 오케스트라 단원
· 316앙상블, Trio Ato 멤버
· 한국음악나눔재단 소속 아티스트

[학력]
· 미국 인디애나 대학교 석사 및 전문연주자과정 졸업
· 이화여자대학교 음악대학 관현악과 수석 졸업
· 서울예술고등학교 졸업
· 예원학교 졸업

[수상]
· 음악춘추콩쿨 1위
· 스트라드콩쿨 2위
· 성정(난파)콩쿨 은상
· 인천시 유망 청소년 협연 공모 인천시장상(예술상)
· KONAD 콩쿨 실내악 부문 대상
· 오사카 국제 콩쿨 Espoir상

[협연]
· 인천시향, 춘천시향, 이대 오케스트라, 서울필하모닉오케스트라
· 불가리아국립심포니오케스트라
· New York Concerti Sinfonietta, New Philharmonic Orchestra

[주요 연주]
· 조선일보 초청 신인 음악회
· 대구 국제 현대 음악제
· 스위스 대사관 초청 연주$t$,
 null)
), ins as (
  insert into teacher (name, intro, bio, approved, rating, photo_url)
  select v.name, v.intro, v.bio, true, 5.0, v.photo from v
  where not exists (select 1 from teacher t where t.name = v.name)
)
-- 이력은 [학력]·[수상]처럼 대괄호 제목으로 나누고, 항목은 줄마다 · 로 시작 (프로필 화면에서 항목별로 표시)
update teacher t set intro = v.intro, bio = v.bio
from v where t.name = v.name and t.intro = '' and t.bio = '';  -- 디렉터·강사가 고친 내용은 덮어쓰지 않음

insert into teacher_instrument (teacher_id, instrument)
select t.id, x.i from (values ('이선미', '피아노'), ('김이슬', '플루트'), ('우미영', '첼로')) x(n, i)
join teacher t on t.name = x.n
where exists (select 1 from instrument where name = x.i)
on conflict do nothing;

-- ---------- 공개 카드·상세에 사진 추가 ----------
create or replace function _teacher_card(p_teacher uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'name', r.name, 'intro', r.intro, 'bio', t.bio, 'photo_url', t.photo_url, 'rating', r.rating, 'rank', r.rank_no,
    'students', r.students, 'full', r.students >= r.capacity, 'instruments', to_jsonb(r.instruments),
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
    'regions', (select coalesce(jsonb_agg(tr.region_id), '[]') from teacher_region tr where tr.teacher_id = r.id),
    'open',   (select coalesce(jsonb_agg(s.dow * 100 + s.hour), '[]') from teacher_slot s where s.teacher_id = r.id),
    'booked', (select coalesce(jsonb_agg(jsonb_build_object('code', b.dow * 100 + b.hour, 'week', b.week)), '[]')
               from booking b where b.teacher_id = r.id))
  from v_teacher_ranking r join teacher t on t.id = r.id
  where r.id = p_teacher
$$;

-- ---------- 로그인 이메일로 프로필 연결 ----------
create or replace function _link_teacher_by_email() returns void
language plpgsql security definer set search_path = public as $$
declare u text := _require_login(); em text;
begin
  if exists (select 1 from teacher where member_id = u) then return; end if;
  select lower(email) into em from auth.users where id = u::uuid;
  if em is null then return; end if;
  update teacher set member_id = u where member_id is null and lower(email) = em;
end $$;

create or replace function api_my_teacher() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _link_teacher_by_email();
  return (select _teacher_detail(t.id) from teacher t where t.member_id = _require_login());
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
  return r;
exception when unique_violation then raise exception 'EMAIL_TAKEN';
end $$;

do $$
begin
  execute 'revoke all on function _clean_photo_url(text), _link_teacher_by_email() from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function _clean_photo_url(text), _link_teacher_by_email(), _teacher_card(uuid), _teacher_detail(uuid) from anon, authenticated';
    execute 'grant execute on function api_my_teacher(), api_save_my_teacher(jsonb), api_admin_save_teacher(uuid, jsonb) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end $$;
