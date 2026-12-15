-- CI 전용: 방문 레슨(권역·단지 이동 버퍼)·보너스 Zoom 테스트. 01~13 적용 후 실행. ROLLBACK.
\set ON_ERROR_STOP 1
begin;
delete from booking; delete from application; delete from teacher;
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1', 'director@test.kr'), ('00000000-0000-0000-0000-0000000000c1', 'parent@test.kr');
insert into app_admin (user_id, email) values ('00000000-0000-0000-0000-0000000000a1', 'director@test.kr');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
do $$
declare e text; w text; t1 uuid; t2 uuid; pl jsonb;
begin
  pl := api_admin_places();
  select x->>'id' into e from jsonb_array_elements(pl->'regions') x where x->>'name' like '서울 동부%';
  select x->>'id' into w from jsonb_array_elements(pl->'regions') x where x->>'name' like '서울 서부%';
  t1 := (api_admin_save_teacher(null, jsonb_build_object('name','동부강사','instruments','["피아노"]'::jsonb,'slots','[119,120,121]'::jsonb,
          'regions', jsonb_build_array(e), 'bonus_codes','[321]'::jsonb, 'bonus_minutes', 30, 'zoom_url','https://zoom.us/j/1'))->>'teacher_id')::uuid;
  t2 := (api_admin_save_teacher(null, jsonb_build_object('name','서부강사','instruments','["피아노"]'::jsonb,'slots','[119,120,121]'::jsonb,
          'regions', jsonb_build_array(w)))->>'teacher_id')::uuid;
  perform api_admin_update_teacher(t1, true, 5.0, 10); perform api_admin_update_teacher(t2, true, 4.0, 10);
  assert (api_admin_teacher_detail(t1)->'bonus_codes'->>0)::int = 321, '보너스 저장';
  begin perform api_admin_save_teacher(t2, jsonb_build_object('name','서부강사','instruments','["피아노"]'::jsonb,'slots','[119,120,121]'::jsonb,'bonus_codes','[110,111,112,113]'::jsonb)); raise exception 'X';
  exception when others then assert sqlerrm = 'BONUS_TOO_MANY', sqlerrm; end;
  perform set_config('test.e', e, true); perform set_config('test.w', w, true);
  perform set_config('test.t1', t1::text, true); perform set_config('test.t2', t2::text, true);
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
do $$
declare e text := current_setting('test.e'); w text := current_setting('test.w');
  t1 uuid := current_setting('test.t1')::uuid; t2 uuid := current_setting('test.t2')::uuid; r jsonb; s jsonb; o jsonb;
  base jsonb := '{"class_id":"adult","instrument":"피아노","pay_type":"plan","plan_id":"p4","student_name":"학생","phone":"010-1111-2222","consent":true,"lesson_mode":"visit"}';
begin
  assert (api_catalog()->>'online_ratio')::numeric = 0.70, 'online_ratio';
  -- 권역 없으면 불가
  begin perform api_submit_application(base || '{"slots":[119],"complex":"푸르지오"}'); raise exception 'X';
  exception when others then assert sqlerrm = 'REGION_REQUIRED', sqlerrm; end;
  -- 동부 권역: 동부강사만
  o := api_teacher_options_v2('피아노','plan','p4','visit', e, '푸르지오');
  assert jsonb_array_length(o) = 1 and o->0->>'name' = '동부강사' and (o->0->'bonus_codes'->>0)::int = 321, '권역 강사: ' || o::text;
  r := api_submit_application(base || jsonb_build_object('slots','[119]'::jsonb,'complex','푸르지오','region_id', e));
  assert (r->>'teacher_id')::uuid = t1 and (r->>'amount')::int = 342000 and r->>'lesson_mode' = 'visit', '방문 신청: ' || r::text;
  -- 같은 단지(공백 차이 무시)는 120 이어서 가능, 다른 단지는 120 불가
  s := api_slots_v3('피아노','plan','p4','{}','visit', e, ' 푸르 지오 ', t1);
  assert exists (select 1 from jsonb_array_elements(s->'slots') x where (x->>'code')::int = 120), '같은 단지 연속';
  s := api_slots_v3('피아노','plan','p4','{}','visit', e, '래미안', t1);
  assert not exists (select 1 from jsonb_array_elements(s->'slots') x where (x->>'code')::int = 120)
     and exists (select 1 from jsonb_array_elements(s->'slots') x where (x->>'code')::int = 121), '다른 단지 버퍼: ' || s::text;
  begin perform api_submit_application(base || jsonb_build_object('slots','[120]'::jsonb,'complex','래미안','region_id', e)); raise exception 'X';
  exception when others then assert sqlerrm = 'SLOT_TAKEN', sqlerrm; end;
  -- 온라인 레슨: 앞뒤 1시간에 방문이 있으면 불가, 가격은 70%
  begin perform api_submit_application(base || jsonb_build_object('lesson_mode','online','slots','[120]'::jsonb,'complex','x','teacher_id', t1)); raise exception 'X';
  exception when others then assert sqlerrm = 'TEACHER_NOT_AVAILABLE', sqlerrm; end;
  r := api_submit_application(base || jsonb_build_object('lesson_mode','online','slots','[121]'::jsonb,'complex','x','teacher_id', t2));
  assert (r->>'amount')::int = 239400, '온라인 70%: ' || r::text;
  r := api_my_applications();
  assert exists (select 1 from jsonb_array_elements(r) x where x->>'lesson_mode' = 'visit' and x->>'region_name' like '서울 동부%'
                 and (x->'bonus_codes'->>0)::int = 321 and x->>'complex' = '푸르지오'), '내 신청 방문·보너스';
end $$;
reset role;

-- 디렉터: 방문 신청은 같은 권역 강사로만 이동
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
do $$
declare a jsonb; app uuid;
begin
  a := api_admin_applications('all');
  select (x->>'id')::uuid into app from jsonb_array_elements(a) x where x->>'lesson_mode' = 'visit';
  assert jsonb_array_length(api_admin_move_options(app)) = 0, '권역 다른 강사로 이동 불가';
  perform api_admin_save_finance('{"online_ratio":0.6}');
  assert (api_catalog()->>'online_ratio')::numeric = 0.6, 'online_ratio 저장';
end $$;
reset role;
select '방문 레슨 테스트 통과' as result;
rollback;
