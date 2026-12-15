-- CI 전용: 실제 강사 프로필 수정·로그인 이메일 연결 테스트. 01~06, 08, 10, 11, 12 적용 후 실행. ROLLBACK.
\set ON_ERROR_STOP 1
begin;
insert into auth.users values
  ('00000000-0000-0000-0000-0000000000a1', 'director@test.kr'),
  ('00000000-0000-0000-0000-0000000000b1', 'Sunmi@Test.kr');
insert into app_admin (user_id, email) values ('00000000-0000-0000-0000-0000000000a1', 'director@test.kr');
select set_config('test.t', (select id::text from teacher where name = '이선미'), false);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
do $$
declare t uuid := current_setting('test.t')::uuid; d jsonb;
begin
  d := api_admin_teacher_detail(t);
  assert d->>'bio' like '%Colburn School%' and d->'instruments'->>0 = '피아노', '실제 이력 등록';
  begin perform api_admin_save_teacher(t, jsonb_build_object('name','이선미','instruments', d->'instruments','slots','[]'::jsonb,'email','bad')); raise exception 'X';
  exception when others then assert sqlerrm = 'INVALID_EMAIL', sqlerrm; end;
  begin perform api_admin_save_teacher(t, jsonb_build_object('name','이선미','instruments', d->'instruments','slots','[]'::jsonb,'photo_url','javascript:x')); raise exception 'X';
  exception when others then assert sqlerrm = 'INVALID_PHOTO_URL', sqlerrm; end;
  -- 디렉터가 이력 수정 + 로그인 이메일 지정
  perform api_admin_save_teacher(t, jsonb_build_object('name','이선미','intro','수정된 한 줄','bio','수정된 이력','instruments', d->'instruments',
          'slots','[119,120]'::jsonb,'email','sunmi@test.kr'));
  d := api_admin_teacher_detail(t);
  assert d->>'intro' = '수정된 한 줄' and d->>'bio' = '수정된 이력' and d->>'email' = 'sunmi@test.kr' and jsonb_array_length(d->'open') = 2, '디렉터 수정: ' || d::text;
end $$;
reset role;

-- 강사 본인이 그 이메일로 로그인 → 같은 프로필에 연결, 직접 수정
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
do $$
declare t uuid := current_setting('test.t')::uuid; d jsonb;
begin
  d := api_my_teacher();
  assert (d->>'id')::uuid = t, '이메일로 연결: ' || coalesce(d::text, 'null');
  perform api_save_my_teacher(jsonb_build_object('name','이선미','intro','본인 수정','bio','본인이 쓴 이력','instruments','["피아노"]'::jsonb,'slots','[119,120,121]'::jsonb));
  d := api_my_teacher();
  assert d->>'bio' = '본인이 쓴 이력' and jsonb_array_length(d->'open') = 3, '본인 수정';
  assert (select count(*) from jsonb_array_elements(api_teachers_public()) x where x->>'name' = '이선미') = 1, '프로필 중복 없음';
  assert (select x->>'bio' from jsonb_array_elements(api_teachers_public()) x where x->>'name' = '이선미') = '본인이 쓴 이력', '공개 프로필 반영';
end $$;
reset role;
select '강사 프로필 연결 테스트 통과' as result;
rollback;
