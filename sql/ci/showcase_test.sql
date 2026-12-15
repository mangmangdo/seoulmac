-- CI 전용: 강사 찾기·동물원 음악회 테스트. 01~06, 08, 10, 11 적용 후 실행. 끝에서 ROLLBACK.
\set ON_ERROR_STOP 1
begin;
insert into auth.users values
  ('00000000-0000-0000-0000-0000000000a1', 'director@test.kr'),
  ('00000000-0000-0000-0000-0000000000c1', 'parent@test.kr'),
  ('00000000-0000-0000-0000-0000000000c2', 'neighbor@test.kr');
insert into app_admin (user_id, email) values ('00000000-0000-0000-0000-0000000000a1', 'director@test.kr');
delete from concert;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
do $$
declare t uuid; c jsonb;
begin
  t := (api_admin_save_teacher(null, '{"name":"공개강사","intro":"한 줄 소개","bio":"긴 소개","instruments":["피아노"],"slots":[119,120]}')->>'teacher_id')::uuid;
  perform api_admin_update_teacher(t, true, 4.8, 10);
  perform set_config('test.t', t::text, true);
  -- 온라인 음악회: Zoom 링크 검증, 연주 2명·관람 3명 정원
  begin perform api_admin_save_concert(jsonb_build_object('title','x','kind','online','starts_at', now() + interval '7 days','zoom_url','http://bad')); raise exception 'X';
  exception when others then assert sqlerrm = 'INVALID_ZOOM_URL', sqlerrm; end;
  begin perform api_admin_save_concert(jsonb_build_object('title','x','kind','offline','starts_at', now() + interval '7 days')); raise exception 'X';
  exception when others then assert sqlerrm = 'VENUE_REQUIRED', sqlerrm; end;
  c := api_admin_save_concert(jsonb_build_object('title','겨울 음악회','kind','online','starts_at', now() + interval '7 days',
         'zoom_url','https://zoom.us/j/123','performer_cap',2,'audience_cap',3));
  perform set_config('test.c', c->>'id', true);
end $$;
reset role;

-- 비로그인: 강사 목록·프로필·음악회 보기 가능, Zoom 링크는 안 보임, 신청 불가
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$
declare l jsonb; d jsonb; c jsonb;
begin
  select jsonb_agg(x) into l from jsonb_array_elements(api_teachers_public()) x where x->>'name' = '공개강사';
  assert jsonb_array_length(l) = 1 and (l->0->>'free_slots')::int = 2, '공개 목록: ' || coalesce(l::text, 'null');
  d := api_teacher_public(current_setting('test.t')::uuid);
  assert d->>'bio' = '긴 소개' and jsonb_array_length(d->'free') = 2, '공개 프로필';
  c := api_concerts();
  assert jsonb_array_length(c) = 1 and c->0->>'zoom_url' is null, '비로그인 Zoom 숨김';
  begin perform api_concert_join(jsonb_build_object('concert_id', current_setting('test.c'), 'role','audience','name','x')); raise exception 'X';
  exception when insufficient_privilege then null; end;
  begin perform * from concert; raise exception 'X'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 학부모: 레슨 없이 연주 신청 불가 → 신청 후 연주 가능, 관람 신청, 중복 불가, Zoom 보임
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
do $$
declare c text := current_setting('test.c'); x jsonb;
begin
  begin perform api_concert_join(jsonb_build_object('concert_id', c, 'role','performer','name','이하준','piece','엘리제를 위하여')); raise exception 'X';
  exception when others then assert sqlerrm = 'PERFORMER_NEEDS_LESSON', sqlerrm; end;
  perform api_submit_application('{"class_id":"kid","instrument":"피아노","pay_type":"plan","plan_id":"p4","slots":[119],"student_name":"이하준","guardian_name":"이부모","phone":"010-1111-2222","complex":"단지","consent":true,"guardian_consent":true}');
  begin perform api_concert_join(jsonb_build_object('concert_id', c, 'role','performer','name','이하준')); raise exception 'X';
  exception when others then assert sqlerrm = 'PIECE_REQUIRED', sqlerrm; end;
  perform api_concert_join(jsonb_build_object('concert_id', c, 'role','performer','name','이하준','piece','엘리제를 위하여'));
  begin perform api_concert_join(jsonb_build_object('concert_id', c, 'role','performer','name','이하준','piece','x')); raise exception 'X';
  exception when others then assert sqlerrm = 'ALREADY_JOINED', sqlerrm; end;
  perform api_concert_join(jsonb_build_object('concert_id', c, 'role','audience','name','이부모','guests',2));
  x := api_concerts()->0;
  assert x->>'zoom_url' = 'https://zoom.us/j/123', '신청자 Zoom 보임';
  assert (x->>'performers')::int = 1 and (x->>'audience')::int = 2 and jsonb_array_length(x->'mine') = 2, '집계: ' || x::text;
  assert x->'program'->0->>'piece' = '엘리제를 위하여' and x->'program'->0->>'instrument' = '피아노', '프로그램';
end $$;
reset role;

-- 이웃: 관람 정원(3) 초과 불가, 연주는 레슨 없으면 불가, Zoom은 신청 전 숨김
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', true);
do $$
declare c text := current_setting('test.c'); e uuid;
begin
  assert api_concerts()->0->>'zoom_url' is null, '미신청자 Zoom 숨김';
  begin perform api_concert_join(jsonb_build_object('concert_id', c, 'role','audience','name','이웃','guests',2)); raise exception 'X';
  exception when others then assert sqlerrm = 'CONCERT_FULL', sqlerrm; end;
  e := (api_concert_join(jsonb_build_object('concert_id', c, 'role','audience','name','이웃','guests',1))->>'entry_id')::uuid;
  perform api_concert_leave(e);
  assert jsonb_array_length(api_concerts()->0->'mine') = 0, '관람 취소';
  begin perform api_admin_concerts(); raise exception 'X'; exception when others then assert sqlerrm = 'FORBIDDEN', sqlerrm; end;
end $$;
reset role;

-- 디렉터: 신청자 목록(연락처 포함), 마감, 삭제
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
do $$
declare a jsonb; c text := current_setting('test.c');
begin
  a := api_admin_concerts()->0;
  assert jsonb_array_length(a->'entries') = 2 and a->'entries'->0->>'phone' = '010-1111-2222', '관리 목록: ' || a::text;
  perform api_admin_save_concert(jsonb_build_object('id', c, 'title','겨울 음악회','kind','online','starts_at', now() + interval '7 days',
          'zoom_url','https://zoom.us/j/123','open', false));
  perform api_admin_delete_concert(c::uuid);
  assert jsonb_array_length(api_admin_concerts()) = 0, '삭제';
end $$;
reset role;

select '강사 찾기·음악회 테스트 통과' as result;
rollback;
