/* Musical Arts Center — GitHub Pages + Supabase
   모든 데이터 처리는 Supabase의 api_* 함수가 담당합니다(sql/06_web_api.sql). */
(() => {
"use strict";
const CFG = window.APP_CONFIG || {};
const URL_ = String(CFG.SUPABASE_URL || "").replace(/\/+$/, "");
const KEY = String(CFG.SUPABASE_KEY || "");
const CONFIGURED = /^https:\/\/.+/.test(URL_) && !URL_.includes("YOUR-PROJECT") && KEY && !KEY.includes("YOUR_KEY");

const DAYS = ["월", "화", "수", "목", "금", "토", "일"];
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
const LEVELS = ["처음 배워요", "1년 미만", "1~3년", "3년 이상"];
const STATUS = { trial: { l: "체험레슨 예정", t: "warn" }, matched: { l: "강사 배정 완료", t: "ac" }, active: { l: "수강 중", t: "ok" }, canceled: { l: "취소됨", t: "mu" } };
const MSG = {
  SLOT_TAKEN: "방금 다른 신청이 그 시간을 예약했습니다. 다른 시간을 골라 주세요.",
  SLOT_COUNT_MISMATCH: "선택한 플랜에 맞게 레슨 시간을 골라 주세요.",
  CONSENT_REQUIRED: "개인정보 수집·이용에 동의해야 신청할 수 있습니다.",
  GUARDIAN_CONSENT_REQUIRED: "만 14세 미만은 법정대리인 동의가 필요합니다.",
  GUARDIAN_NAME_REQUIRED: "아동·청소년반은 보호자 이름이 필요합니다.",
  REQUIRED_FIELD_MISSING: "수강생 이름, 연락처, 단지명을 모두 입력해 주세요.",
  INVALID_PRODUCT: "반 또는 결제 방식을 다시 선택해 주세요.",
  INVALID_PHONE: "연락처를 010-1234-5678 형식으로 입력해 주세요.",
  LOGIN_REQUIRED: "로그인이 필요합니다.",
  NOT_FOUND: "해당 내용을 찾지 못했습니다.",
  TEACHER_NOT_AVAILABLE: "그 강사는 같은 시간에 비어 있지 않습니다.",
  NAME_REQUIRED: "이름을 입력해 주세요.",
  INVALID_STATUS: "바꿀 수 없는 상태입니다.",
  FORBIDDEN: "관리자만 할 수 있습니다.",
  VENUE_REQUIRED: "대면 레슨 장소를 골라 주세요.",
  INVALID_OFFLINE: "대면 레슨은 월정액에서만 고를 수 있고, 격주반은 월 1회까지입니다.",
  REGION_REQUIRED: "장소의 권역을 골라 주세요.",
  PERFORMER_NEEDS_LESSON: "연주 신청은 레슨을 받고 있는 수강생만 할 수 있습니다. 내 레슨에 등록된 학생 이름을 골라 주세요.",
  PIECE_REQUIRED: "연주할 곡명을 입력해 주세요.",
  CONCERT_FULL: "정원이 찼습니다.",
  CONCERT_CLOSED: "신청이 마감된 음악회입니다.",
  INVALID_PHOTO_URL: "사진 주소는 https://로 시작하는 이미지 주소여야 합니다.",
  INVALID_EMAIL: "이메일 형식을 확인해 주세요.",
  EMAIL_TAKEN: "다른 강사에게 이미 연결된 이메일입니다.",
  ALREADY_JOINED: "이미 신청했습니다.",
  INVALID_ZOOM_URL: "Zoom 링크는 https://로 시작하는 zoom.us 주소여야 합니다. Zoom 앱의 ‘초대 링크 복사’로 붙여넣어 주세요.",
};

/* ---------------- 유틸 ---------------- */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const won = (n) => Math.round(Number(n) || 0).toLocaleString("ko-KR") + "원";
const man = (n) => Math.round((Number(n) || 0) / 10000).toLocaleString("ko-KR") + "만원";
const pct = (n) => Math.round((Number(n) || 0) * 1000) / 10 + "%";
const slotLabel = (c) => `${DAYS[Math.floor(c / 100)]} ${c % 100}:00`;
const fmtD = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
let toastT;
function toast(m) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3200); }
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const msgOf = (e) => MSG[e && e.code] || (e && e.code && /^[A-Z_]+$/.test(e.code) ? e.code : "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");

/* ---------------- 로그인 (Supabase Auth, 이메일 링크) ---------------- */
let session = store.get("mcl.session");
function jwtPayload(t) { try { return JSON.parse(decodeURIComponent(escape(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))))); } catch { return {}; } }
function setSession(s) {
  if (s && s.access_token) {
    const p = jwtPayload(s.access_token);
    session = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Number(s.expires_at) || p.exp, email: p.email || (s.user && s.user.email) || "" };
  } else session = null;
  store.set("mcl.session", session);
}
function authHeaders(withUser = true) {
  const h = { apikey: KEY, "Content-Type": "application/json" };
  if (withUser && session && session.access_token) h.Authorization = `Bearer ${session.access_token}`;
  else if (!KEY.startsWith("sb_")) h.Authorization = `Bearer ${KEY}`;   // 예전 anon 키(JWT)일 때만
  return h;
}
async function refreshIfNeeded() {
  if (!session || !session.refresh_token) return;
  if (session.expires_at && session.expires_at - Date.now() / 1000 > 60) return;
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=refresh_token`, { method: "POST", headers: authHeaders(false), body: JSON.stringify({ refresh_token: session.refresh_token }) });
  if (r.ok) setSession(await r.json()); else setSession(null);
}
function captureRedirect() {
  const h = location.hash.slice(1);
  if (!h.includes("access_token=") && !h.includes("error=")) return false;
  const q = new URLSearchParams(h);
  if (q.get("access_token")) { setSession({ access_token: q.get("access_token"), refresh_token: q.get("refresh_token"), expires_at: q.get("expires_at") }); toast("로그인되었습니다"); }
  else toast("로그인 링크가 만료되었거나 이미 사용되었습니다. 다시 요청해 주세요.");
  const back = store.get("mcl.after") || "apply";
  store.set("mcl.after", null);
  history.replaceState(null, "", location.pathname + location.search + "#" + back);
  return true;
}
async function sendLink(email) {
  const redirect = location.origin + location.pathname;
  const r = await fetch(`${URL_}/auth/v1/otp?redirect_to=${encodeURIComponent(redirect)}`, { method: "POST", headers: authHeaders(false), body: JSON.stringify({ email, create_user: true }) });
  if (!r.ok) { const b = await r.json().catch(() => ({})); throw { code: "AUTH", detail: b.msg || b.error_description || b.message || r.status }; }
}
async function verifyCode(email, token) {
  const r = await fetch(`${URL_}/auth/v1/verify`, { method: "POST", headers: authHeaders(false), body: JSON.stringify({ type: "email", email, token }) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || !b.access_token) throw { code: "AUTH", detail: b.msg || b.error_description || "코드가 맞지 않습니다" };
  setSession(b);
}
async function logout() {
  try { await fetch(`${URL_}/auth/v1/logout`, { method: "POST", headers: authHeaders(true) }); } catch {}
  setSession(null); me = { logged_in: false, is_admin: false, is_teacher: false }; location.hash = "apply"; render();
}

/* ---------------- API ---------------- */
async function rpc(fn, args = {}) {
  await refreshIfNeeded();
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", headers: authHeaders(true), body: JSON.stringify(args) });
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!r.ok) {
    if (r.status === 401 && session) { setSession(null); throw { code: "LOGIN_REQUIRED" }; }
    throw { code: (body && body.message) || `HTTP_${r.status}` };
  }
  return body;
}

/* ---------------- 상태 ---------------- */
let me = { logged_in: false, is_admin: false, is_teacher: false };
let catalog = null;
let slotInfo = { weekly: true, n_slots: 1, slots: [], best: null };
let lastDone = null, myApps = null, adminApps = null, filter = "all", q = "";
let schedT = "", teachersCache = [];
const form = Object.assign({ classId: "", instrument: "", level: LEVELS[0], payType: "plan", planId: "p4", couponId: "c4", slots: [],
  studentName: "", guardianName: "", phone: "", complex: "", dong: "", note: "", trial: true, consent: false, gConsent: false,
  offline: 0, regionId: "", venueId: "", teacherId: "", mode: "visit", wish: [], askT: "", askSlots: [] }, store.get("mcl.draft") || {});
form.offline = 0; form.mode = "visit";
{ // 새로고침하면 손님이 바꾼 반이 덮이지 않게, 주소의 ?c=는 한 번 읽고 지운다
  const u = new URL(location.href), c = u.searchParams.get("c");
  if (c) { form.classId = c; u.searchParams.delete("c"); history.replaceState(null, "", u); }
}
const tEdit = { id: null, admin: false, name: "", intro: "", bio: "", photo_url: "", email: "", zoom_url: "", instruments: [], regions: [], open: [], booked: [], bonus: [], bonus_minutes: 30 };
let teacherOpts = null;
/* 할인율은 아직 확정 전 → 손님 화면에는 할인율도, 할인된 금액도 보이지 않게 정가(회당 단가 × 횟수)로만 계산한다.
   확정되면 true로 바꾸면 서버에 저장된 할인율이 다시 표시된다. 관리자 「레슨비·손익」 탭은 그대로 저장값을 보여 준다. */
const DISCOUNT_CONFIRMED = false;
const disc = (x) => (DISCOUNT_CONFIRMED ? Number(x.discount) || 0 : 0);
const biweekly = () => form.payType === "plan" && plan(form.planId).monthly_count <= 2;
const venueOf = (id) => (catalog?.venues || []).find((v) => v.id === id);
const regionOf = (id) => (catalog?.regions || []).find((r) => r.id === id);
const venueArg = () => (form.offline > 0 && form.venueId ? form.venueId : null);
const needVenue = () => form.offline > 0 && !venueOf(form.venueId);
const modeLabel = (n, vname, a) => a && a.lesson_mode === "visit" ? `방문 레슨${a.region_name ? " · " + a.region_name : ""}` : n > 0 ? `온라인 + 월 ${n}회 대면${vname ? " · " + vname : ""}` : "온라인 (Zoom)";
const needVisit = () => !srv13 ? false : form.mode === "visit" && (!regionOf(form.regionId) || !form.complex.trim());
const bonusText = (codes, min) => (codes || []).length ? (codes || []).map((c) => `${DAYS[Math.floor(c / 100)]} ${c % 100}:00`).join(", ") + ` (${min || 30}분)` : "";
let srv13 = true;
function fixMode() {
  if (form.payType !== "plan") form.offline = 0;
  if (biweekly() && form.offline > 1) form.offline = 1;
  if (form.offline > 0) { const v = venueOf(form.venueId); if (!v) form.venueId = ""; if (v) form.regionId = v.region_id; if (!regionOf(form.regionId)) form.regionId = catalog?.regions?.[0]?.id || ""; }
}
const minor = (id) => id === "kid" || id === "teen";
/* 반은 미리 골라 두지 않는다: 예전에는 성인반이 골라져 있어, 자녀 수업을 찾는 학부모도 그대로 지나치면 성인반으로 신청됐다.
   소개 페이지 수업료 표에서 ?c=kid 처럼 넘어오면 그 반을 골라 둔다. 고르기 전에는 cls()가 첫 반의 금액에 "아직 못 정함"이라는 이름을 붙여 돌려준다 */
const chosen = () => catalog.classes.some((c) => c.id === form.classId);
const payFor = () => (chosen() ? `${cls(form.classId).name} 기준` : `${catalog.classes[0].name} 기준 · 반을 고르면 금액이 바뀝니다`);
const cls = (id) => catalog.classes.find((c) => c.id === id) || { ...catalog.classes[0], name: "아직 못 정함" };
const plan = (id) => catalog.plans.find((p) => p.id === id) || catalog.plans[0];
const cpn = (id) => catalog.coupons.find((c) => c.id === id) || catalog.coupons[0];
function quote() {
  const c = cls(form.classId);
  const ratio = form.mode === "online" ? Number(catalog.online_ratio) || 1 : 1;
  if (form.payType === "plan") {
    const p = plan(form.planId), sur = form.offline * (Number(catalog.offline_surcharge) || 0), a = c.unit_price * p.monthly_count * (1 - disc(p)) * ratio + sur;
    return { a, per: a / p.monthly_count, title: `${p.name} · 월 ${p.monthly_count}회`, disc: disc(p), lbl: "월 결제액", sur };
  }
  const k = cpn(form.couponId), a = c.unit_price * k.lesson_count * (1 - disc(k)) * ratio;
  return { a, per: a / k.lesson_count, title: `${k.name} · 유효 ${k.valid_days}일`, disc: disc(k), lbl: "쿠폰 결제액" };
}

/* ---------------- 라우팅 ---------------- */
const V = { apply: "수강 신청", teachers: "강사 찾기", concerts: "정기 연주회", my: "내 레슨", teacher: "강사 시간표", login: "로그인", ops: "운영 현황", schedule: "전체 시간표", manage: "신청 관리", ranking: "강사 랭킹", concertadm: "음악회 관리", pricing: "레슨비·손익" };
const ADM = ["ops", "schedule", "manage", "ranking", "concertadm", "pricing"];
const cur = () => { const h = location.hash.slice(1); if (/^t\/[0-9a-f-]{36}$/.test(h)) return "tprofile"; if (!V[h]) return "apply"; if (ADM.includes(h) && !me.is_admin) return "apply"; return h; };
function chrome() {
  const v = cur() === "tprofile" ? "teachers" : cur(), a = (k) => `<a href="#${k}" ${v === k ? 'aria-current="page"' : ""} ${ADM.includes(k) ? 'class="adm"' : ""}>${V[k]}</a>`;
  $("#tabs").innerHTML = ["apply", "teachers", "concerts", "my", "teacher"].map(a).join("") + (me.is_admin ? "<i></i>" + ADM.map(a).join("") : "");
  $("#acct").innerHTML = session ? `<span>${esc(session.email)}</span><button class="btn g sm" id="out" type="button">로그아웃</button>` : `<a class="btn g sm" href="#login">로그인</a>`;
  const o = $("#out"); if (o) o.onclick = logout;
}
function render() {
  chrome();
  if (!CONFIGURED) { $("#app").innerHTML = `<div class="banner bad"><b>설정이 필요합니다.</b> config.js 파일에 Supabase 주소와 공개 키(sb_publishable_…)를 넣어 주세요. README의 3단계를 참고하세요.</div>`; return; }
  const v = cur();
  ({ apply: () => (lastDone ? vDone() : vApply()), teachers: vTeachers, tprofile: vTProfile, concerts: vConcerts, my: vMy, teacher: vTeacher, login: vLogin,
     ops: vOps, schedule: vSched, manage: vManage, ranking: vRank, concertadm: vConcertAdm, pricing: vPricing })[v]();
}
addEventListener("hashchange", () => { if (location.hash.includes("access_token=")) return; lastDone = null; render(); scrollTo(0, 0); });
const needLogin = (back, why) => { store.set("mcl.after", back); $("#app").innerHTML = `<section class="hero"><small>로그인 필요</small><h1>${esc(why)}</h1><p>이메일로 받은 링크를 누르면 바로 로그인됩니다. 비밀번호는 없습니다.</p></section>${loginBox()}`; bindLogin(); };

/* ---------------- 로그인 화면 ---------------- */
function loginBox() {
  return `<form class="panel narrow" id="lf" novalidate>
    <label class="field" id="x-email"><span>이메일</span><input type="email" id="email" autocomplete="email" placeholder="name@example.com" value="${esc(store.get("mcl.email") || "")}"><span class="err" id="e-email"></span></label>
    <button class="btn p" type="submit" id="sendBtn">로그인 링크 받기</button>
    <div id="codeBox" hidden class="stack">
      <p class="note">메일함에서 링크를 누르세요. 메일에 6자리 코드가 있으면 아래에 입력해도 됩니다.</p>
      <label class="field"><span>인증 코드 (선택)</span><input type="text" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="123456"></label>
      <button class="btn g" type="button" id="codeBtn">코드로 로그인</button>
    </div>
  </form>`;
}
function bindLogin() {
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const em = $("#email").value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { $("#e-email").textContent = "이메일 주소를 확인해 주세요."; return; }
    $("#e-email").textContent = ""; store.set("mcl.email", em);
    if (!store.get("mcl.after")) store.set("mcl.after", "apply");
    const b = $("#sendBtn"); b.disabled = true; b.textContent = "보내는 중…";
    try { await sendLink(em); b.textContent = "링크를 보냈습니다 · 다시 보내기"; $("#codeBox").hidden = false; toast(`${em}로 로그인 링크를 보냈습니다`); }
    catch (err) { b.textContent = "로그인 링크 받기"; $("#e-email").textContent = `보내지 못했습니다: ${err.detail || ""}`; }
    b.disabled = false;
  };
  $("#codeBtn").onclick = async () => {
    try { await verifyCode($("#email").value.trim(), $("#code").value.trim()); await loadMe(); const back = store.get("mcl.after") || "apply"; store.set("mcl.after", null); toast("로그인되었습니다"); location.hash = back; render(); }
    catch (err) { toast(err.detail || "코드가 맞지 않습니다"); }
  };
}
function vLogin() {
  if (session) { location.hash = "apply"; return; }
  $("#app").innerHTML = `<section class="hero"><small>로그인</small><h1>이메일로 로그인</h1><p>수강 신청, 내 레슨 확인, 강사 시간표 등록에 필요합니다. 처음이면 자동으로 가입됩니다.</p></section>${loginBox()}`;
  bindLogin();
}

/* ---------------- 시간표 그리드 ---------------- */
function grid(cellFn, id) {
  let h = `<div class="gwrap"><div class="grid" id="${id}"><div class="hd"></div>${DAYS.map((d) => `<div class="hd">${d}</div>`).join("")}`;
  for (const hr of HOURS) { h += `<div class="hr num">${hr}:00</div>`; for (let d = 0; d < 7; d++) h += cellFn(d * 100 + hr); }
  return h + "</div></div>";
}

/* ---------------- 수강 신청 ---------------- */
function vApply() {
  if (!catalog) { $("#app").innerHTML = `<p class="note">불러오는 중…</p>`; return; }
  if (!catalog.instruments.includes(form.instrument)) form.instrument = catalog.instruments.find(staffed) || catalog.instruments[0];
  srv13 = catalog.online_ratio != null; noSlot = false;
  const anyOpen = catalog.instruments.some(bookableNow);
  const c = cls(form.classId);
  $("#app").innerHTML = `
  <section class="hero"><small>아파트너 입주민 전용</small><h1>음대 교수진이 우리 집으로 찾아갑니다</h1>
   <p>예원·예고·해외 음대 출신 선생님의 1:1 방문 레슨입니다. 수강생은 매주 정해진 시간에 열리는 선생님의 <b>보너스 Zoom</b>에도 무료로 들어올 수 있어요. ${anyOpen ? "선생님을 직접 고르거나, 시간만 고르면 자동 배정됩니다." : "악기와 희망 시간을 보내 주시면 선생님 일정을 확인해 답장드립니다."}</p></section>
  <form class="apply${form.trial ? " is-trial" : ""}" id="f" novalidate>
  <div class="steps">
   <section class="step"><div class="sh"><span class="n"></span><h2>반 선택</h2><small>정규 수업 회당 단가</small></div>
    <div class="opts">${catalog.classes.map((k) => `<label class="opt"><input type="radio" name="classId" value="${esc(k.id)}" ${form.classId === k.id ? "checked" : ""}><b>${esc(k.name)}</b><span>${esc(k.target)}</span><em class="num">${k.minutes}분 · ${won(k.unit_price)}</em></label>`).join("")}</div></section>
   <section class="step"><div class="sh"><span class="n"></span><h2>악기와 수준</h2></div><div class="stack">
    ${instChips()}
    <label class="field"><span>현재 수준</span><select id="level">${LEVELS.map((l) => `<option ${form.level === l ? "selected" : ""}>${l}</option>`).join("")}</select></label></div></section>
   <section class="step appstep"><div class="sh"><span class="n"></span><h2>시작 방법</h2></div>
    <div class="opts"><label class="opt"><input type="radio" name="start" value="trial" ${form.trial ? "checked" : ""}><b>체험 수업부터</b><span>1회 받아 보고 정규 등록을 결정합니다</span></label><label class="opt"><input type="radio" name="start" value="regular" ${form.trial ? "" : "checked"}><b>바로 정규 등록</b><span>수업 방식을 지금 고릅니다</span></label></div>
    <p class="note trialonly" style="margin-top:12px">체험비는 실비이며 배정 후 안내드립니다. 정규 등록하면 수업료에서 차감합니다.</p>
    <details class="pay" id="payBox" ${form.trial ? "" : "open"}><summary><span class="trialonly">희망하는 정규 수업 방식 (지금 정하지 않아도 됩니다)</span><span class="regonly">정규 수업 방식</span></summary>
    <p class="note" id="payFor">${esc(payFor())}</p>
    <div class="seg"><label><input type="radio" name="payType" value="plan" ${form.payType === "plan" ? "checked" : ""}>월정액</label><label><input type="radio" name="payType" value="coupon" ${form.payType === "coupon" ? "checked" : ""}>쿠폰(회차권)</label></div>
    <div id="payOpts"></div></details></section>
   <section class="step appstep"><div class="sh"><span class="n"></span><h2>방문 지역</h2><small id="modeHint">선생님이 댁으로 방문합니다</small></div>
    <div id="modeBox"></div></section>
   <section class="step appstep"><div class="sh"><span class="n"></span><h2>강사 선택</h2><small>직접 고르거나 자동 배정</small></div>
    <div id="teacherBox"><p class="note">강사 목록을 불러오는 중…</p></div></section>
   <section class="step"><div class="sh"><span class="n"></span><h2 id="slotT">레슨 시간 선택</h2><small id="slotHint"></small></div>
    <div id="slotGrid"><p class="note">빈 시간을 불러오는 중…</p></div>
    <div class="legend"><span><i style="background:color-mix(in srgb,var(--ac) 16%,transparent)"></i>예약 가능 (숫자 = 가능 강사 수)</span><span><i style="background:var(--ac)"></i>선택함</span></div></section>
   <section class="step sureonly"><div class="sh"><span class="n"></span><h2>신청자 정보</h2></div><div class="stack">
    <div class="g2"><label class="field" id="x-studentName"><span>수강생 이름</span><input type="text" id="studentName" autocomplete="off" placeholder="예: 김하준" value="${esc(form.studentName)}"><span class="err" id="e-studentName"></span></label>
     <label class="field" id="x-guardianName" ${minor(form.classId) ? "" : "hidden"}><span>보호자 이름</span><input type="text" id="guardianName" autocomplete="off" placeholder="예: 김민정" value="${esc(form.guardianName)}"><span class="err" id="e-guardianName"></span></label></div>
    <div class="g2"><label class="field" id="x-phone"><span>연락처</span><input type="tel" id="phone" inputmode="tel" autocomplete="tel" placeholder="010-0000-0000" value="${esc(form.phone)}"><span class="err" id="e-phone"></span></label>
     </div>
    <label class="field"><span>강사에게 전할 말 (선택)</span><textarea id="note" placeholder="예: 체르니 30 진도 중이에요.">${esc(form.note)}</textarea></label>
    <div class="consent"><b>개인정보 수집·이용 안내</b><br>수집 항목: 수강생·보호자 이름, 연락처, 단지·동, 레슨 시간, 로그인 이메일 / 목적: 강사 배정 및 레슨 안내 / 보관: 수강 종료 후 1년 (운영 방침에 맞게 확정 필요)</div>
    <label class="check" id="x-consent"><input type="checkbox" id="consent" ${form.consent ? "checked" : ""}><span>개인정보 수집·이용에 동의합니다. (필수)</span></label><span class="err" id="e-consent"></span>
    <label class="check" id="x-gConsent" ${form.classId === "kid" ? "" : "hidden"}><input type="checkbox" id="gConsent" ${form.gConsent ? "checked" : ""}><span>만 14세 미만 수강생의 법정대리인으로서 동의합니다. (필수)</span></label><span class="err" id="e-gConsent"></span>
   </div></section>
  </div>
  <aside class="sum" aria-label="신청 요약"><h3>신청 요약</h3><dl id="sumRows"></dl><div id="assign"></div>
   <div class="total"><div class="s" id="sumL"></div><div class="a num" id="sumA"></div><div class="s num" id="sumS"></div></div>
   <button class="btn p" type="submit" id="go">${goLabel()}</button>
   <p class="note" id="todo" role="status"></p>
   <p class="note">신청 단계에서는 비용이 청구되지 않습니다.${session ? "" : " 마지막에 이메일로 한 번 로그인합니다(비밀번호 없음). 입력한 내용은 그대로 남습니다."}</p></aside>
  </form>
  <div class="mbar" id="mbar"><span id="mbarT"></span><button class="btn p" type="button" id="mbarB"></button></div>`;
  fixMode(); payOpts(); modeOpts(); summary(); bindApply(); loadTeachers();
}
const goLabel = () => (session ? "" : "로그인하고 ") + (form.trial ? "체험 수업 신청하기" : session ? "신청하고 시간 확정하기" : "신청하기");
const seen = new Set(), barWatch = new IntersectionObserver((L) => { L.forEach((x) => (x.isIntersecting ? seen.add(x.target) : seen.delete(x.target))); $("#mbar")?.classList.toggle("off", [...seen].some((t) => t.isConnected)); });
let picked = false; // 반·악기는 기본값이 있어서, 손님이 한 번 보고 지나갔는지만 기억한다
/* 아직 채우지 않은 단계: [하단 버튼 이름, 이동할 곳]. 앞에서부터 하나씩 안내한다 */
function todo() {
  const T = [], full = form.slots.length === slotInfo.n_slots && slotInfo.best;
  if (!chosen()) T.push(["반 선택", "[name=classId]"]);
  if (!picked) T.push(["악기와 수준", "#level"]);
  if (!askOnly() && (needVisit() || needVenue() || !form.complex.trim())) T.push(["방문 지역", "#modeBox"]);
  if (noSlot) return [...T, ["희망 시간 문의", "#ask"]]; // 이름·연락처·동의는 앱으로 신청할 때만 받는다
  if (!full) T.push(["레슨 시간", "#slotGrid"]);
  if (!form.studentName.trim() || !form.phone.trim() || (minor(form.classId) && !form.guardianName.trim())) T.push(["신청자 정보", "#x-studentName"]);
  if (!form.consent || (form.classId === "kid" && !form.gConsent)) T.push(["동의", "#x-consent"]);
  return T;
}
function drawTodo() {
  if (!$("#todo")) return;
  const T = todo();
  $("#todo").textContent = T.length ? `남은 단계: ${T.map((t) => t[0]).join(" → ")}` : "";
  $("#mbarT").innerHTML = `<b>${form.trial || askOnly() ? "체험 수업 신청" : "정규 등록"}</b>${T.length ? `남은 단계 ${T.length}개` : "입력을 모두 마쳤습니다"}`;
  $("#mbarB").textContent = T.length ? `다음: ${T[0][0]}` : session ? "신청하기" : "로그인하고 신청";
  $("#mbarB").onclick = () => {
    if (!T.length) return $("#f").requestSubmit();
    const el = $(T[0][1]); (T[0][0] === "동의" ? el : el?.closest(".step"))?.scrollIntoView({ block: T[0][0] === "동의" ? "center" : "start", behavior: "smooth" });
    if (!picked && T[0][1] === "#level") { picked = true; drawTodo(); }
  };
}
function modeOpts() {
  if (srv13) {
    const R = catalog.regions || [];
    $("#modeBox").innerHTML = `<div class="stack">${R.length ? `<div class="field"><span>권역</span><div class="chips">${R.map((r) => `<label class="chip"><input type="radio" name="regionId" value="${esc(r.id)}" ${form.regionId === r.id ? "checked" : ""}>${esc(r.name)}</label>`).join("")}</div></div>` : `<p class="note">아직 방문 가능한 권역이 없습니다. 운영팀에 문의해 주세요.</p>`}
      <div class="g2"><label class="field" id="x-complex"><span>단지명</span><input type="text" id="complex" placeholder="예: ○○아파트" value="${esc(form.complex)}"><span class="err" id="e-complex"></span></label>
       <label class="field"><span>동·호</span><input type="text" id="dong" placeholder="예: 103동 1201호" value="${esc(form.dong)}"></label></div>
      <p class="note">같은 단지 수강생은 선생님이 연달아 방문할 수 있어 시간 선택이 넓어집니다.</p></div>`;
    return;
  }
  const sur = Number(catalog.offline_surcharge) || 0, R = catalog.regions || [];
  $("#modeHint").textContent = sur ? `대면 1회당 +${won(sur)}` : "";
  if (form.payType !== "plan") { $("#modeBox").innerHTML = `<p class="note">쿠폰(회차권)은 온라인 레슨만 가능합니다.</p><div class="g2" style="margin-top:14px"><label class="field" id="x-complex"><span>단지명</span><input type="text" id="complex" placeholder="예: ○○아파트" value="${esc(form.complex)}"><span class="err" id="e-complex"></span></label><label class="field"><span>동</span><input type="text" id="dong" value="${esc(form.dong)}"></label></div>`; return; }
  const o = (n, b, t) => `<label class="opt"><input type="radio" name="offline" value="${n}" ${form.offline === n ? "checked" : ""} ${n === 2 && biweekly() ? "disabled" : ""}><b>${b}</b><span>${t}</span>${n && sur ? `<em class="num">+${won(sur * n)}/월</em>` : ""}</label>`;
  let h = `<div class="opts">${o(0, "온라인만", "매 레슨 Zoom")}${o(1, "월 1회 대면", "매월 첫째 주 레슨은 직접 만나서")}${o(2, "월 2회 대면", biweekly() ? "격주반은 월 1회까지" : "첫째·셋째 주 레슨은 직접 만나서")}</div>`;
  if (form.offline > 0) {
    if (!R.length) h += `<p class="note" style="margin-top:12px">아직 등록된 대면 장소가 없습니다. 운영팀에 문의해 주세요.</p>`;
    else {
      const V = (catalog.venues || []).filter((v) => v.region_id === form.regionId);
      h += `<div class="stack" style="margin-top:14px"><div class="field"><span>권역</span><div class="chips">${R.map((r) => `<label class="chip"><input type="radio" name="regionId" value="${esc(r.id)}" ${form.regionId === r.id ? "checked" : ""}>${esc(r.name)}</label>`).join("")}</div></div>
       <div class="field" id="x-venue"><span>대면 레슨 장소</span>${V.length ? `<div class="opts">${V.map((v) => `<label class="opt"><input type="radio" name="venueId" value="${esc(v.id)}" ${form.venueId === v.id ? "checked" : ""}><b>${esc(v.name)}</b><span>${esc(v.address)}</span></label>`).join("")}</div>` : `<p class="note">이 권역에는 아직 장소가 없습니다.</p>`}</div></div>`;
    }
  }
  h += `<div class="g2" style="margin-top:14px"><label class="field" id="x-complex"><span>단지명</span><input type="text" id="complex" placeholder="예: ○○아파트" value="${esc(form.complex)}"><span class="err" id="e-complex"></span></label>
    <label class="field"><span>동</span><input type="text" id="dong" placeholder="예: 103동" value="${esc(form.dong)}"></label></div>`;
  $("#modeBox").innerHTML = h;
}
let tReq = 0, legacy = false;
const missingFn = (e) => /Could not find the function|function .* does not exist|HTTP_404/.test(String(e && e.code));
async function loadTeachers() {
  const my = ++tReq, box = $("#teacherBox");
  const ask = askOnly();
  $("#f").classList.toggle("ask-only", ask); $("#slotT").textContent = ask ? "희망 시간 보내기" : "레슨 시간 선택";
  if (ask) $("#modeBox").innerHTML = ""; else if (!$("#modeBox").innerHTML) modeOpts(); // 단지명 칸은 한 곳에만 둔다
  if (ask) { // 진행 중이던 시간 조회 결과가 뒤늦게 덮어쓰지 않게 slotReq도 올린다
    slotReq++; teacherOpts = []; form.teacherId = ""; form.slots = [];
    slotInfo = { ...slotInfo, slots: [], best: null }; drawSlots(); return;
  }
  if (srv13 && !legacy) {
    if (needVisit()) { teacherOpts = []; box.innerHTML = `<p class="note">권역과 단지명을 입력하면 방문 가능한 선생님이 표시됩니다.</p>`; form.slots = []; return loadSlots(); }
    try {
      const r = await rpc("api_teacher_options_v2", { p_instrument: form.instrument, p_pay_type: form.payType, p_plan_id: form.payType === "plan" ? form.planId : null, p_mode: form.mode, p_region: form.regionId || null, p_complex: form.complex.trim() || null });
      if (my !== tReq || !$("#teacherBox")) return;
      teacherOpts = r;
      if (form.teacherId && !r.some((t) => t.id === form.teacherId)) { form.teacherId = ""; form.slots = []; }
      drawTeachers(); return loadSlots();
    } catch (e) { if (missingFn(e)) { srv13 = false; modeOpts(); } else { teacherOpts = []; box.innerHTML = `<div class="gempty"><b>강사 목록을 불러오지 못했습니다</b><span>${esc(msgOf(e))}</span></div>`; return; } }
  }
  if (needVenue()) { teacherOpts = []; box.innerHTML = `<p class="note">대면 레슨 장소를 고르면 그 권역을 맡는 강사가 표시됩니다.</p>`; form.slots = []; return loadSlots(); }
  try {
    const r = await rpc("api_teacher_options", { p_instrument: form.instrument, p_pay_type: form.payType, p_plan_id: form.payType === "plan" ? form.planId : null, p_venue: venueArg() });
    if (my !== tReq || !$("#teacherBox")) return;
    teacherOpts = r;
    if (form.teacherId && !r.some((t) => t.id === form.teacherId)) { form.teacherId = ""; form.slots = []; }
    drawTeachers();
  } catch (e) {
    teacherOpts = [];
    if ($("#teacherBox")) $("#teacherBox").innerHTML = missingFn(e) ? `<p class="note">강사 직접 선택과 대면 레슨은 서버 업데이트(sql/10_hybrid.sql) 후 열립니다. 지금은 자동 배정으로 신청됩니다.</p>`
      : `<div class="gempty"><b>강사 목록을 불러오지 못했습니다</b><span>${esc(msgOf(e))}</span></div>`;
    if (missingFn(e)) { legacy = true; form.offline = 0; form.teacherId = ""; modeOpts(); summary(); }
  }
  loadSlots();
}
function drawTeachers() {
  const T = teacherOpts || [];
  const card = (id, b, sub, extra = "") => `<label class="opt"><input type="radio" name="teacherId" value="${esc(id)}" ${form.teacherId === id ? "checked" : ""}><b>${b}</b><span>${sub}</span>${extra}</label>`;
  $("#teacherBox").innerHTML = `<div class="opts">${T.length ? card("", "자동 배정 (추천)", "고른 시간에 비어 있는 강사 중 랭킹 1위") : ""}${T.map((t) => card(t.id, `${esc(t.name)} <span class="note">★${Number(t.rating).toFixed(1)}</span>`, esc(t.intro || (t.instruments || []).join(", ")) + (bonusText(t.bonus_codes) ? `<br><span class="note">보너스 Zoom ${esc(bonusText(t.bonus_codes, t.bonus_minutes))}</span>` : ""), `<em class="num">빈 시간 ${t.free_slots}칸</em>`)).join("")}</div>
   ${T.length ? "" : `<p class="note" style="margin-top:8px">${esc(form.instrument)} 선생님 중 ${srv13 ? "이 권역에 방문 가능하고 " : ""}지금 빈 시간이 있는 분이 없습니다. 아래에서 희망 시간을 보내 주시면 확인해 드립니다.</p>`}`;
}
function payOpts() {
  const c = cls(form.classId);
  $("#payOpts").innerHTML = `<div class="opts">` + (form.payType === "plan"
    ? catalog.plans.map((p) => `<label class="opt"><input type="radio" name="planId" value="${esc(p.id)}" ${form.planId === p.id ? "checked" : ""}><span class="tempo">${esc(p.tempo || "")}</span><b>${esc(p.name)}</b><span>월 ${p.monthly_count}회${disc(p) ? ` · ${pct(disc(p))} 할인` : ""}</span><em class="num">월 ${won(c.unit_price * p.monthly_count * (1 - disc(p)))}</em></label>`).join("")
    : catalog.coupons.map((k) => `<label class="opt"><input type="radio" name="couponId" value="${esc(k.id)}" ${form.couponId === k.id ? "checked" : ""}><b>${esc(k.name)}</b><span>유효 ${k.valid_days}일${disc(k) ? ` · ${pct(disc(k))} 할인` : ""}</span><em class="num">${won(c.unit_price * k.lesson_count * (1 - disc(k)))}</em></label>`).join("")) + `</div>`;
}
/* 앱에서 신청을 끝낼 수 있는 악기인지: 선생님이 있고, 방문 권역과 빈 시간이 모두 등록돼 있어야 한다.
   끝낼 수 없는 악기는 권역·단지·이름을 다 적게 한 뒤 막지 않고, 악기를 고르자마자 희망 시간 문의로 보낸다.
   관리자 화면에서 권역과 시간표를 등록하면 원래 신청 단계가 저절로 다시 열린다. roster를 못 불러오면(null) 원래 단계를 쓴다 */
let roster = null;
const teachersOf = (i) => (roster || []).filter((t) => (t.instruments || []).includes(i));
const staffed = (i) => !roster || teachersOf(i).length > 0;
const bookableNow = (i) => !roster || teachersOf(i).some((t) => !t.full && t.free_slots > 0 && (t.regions || []).length);
const askOnly = () => srv13 && !bookableNow(form.instrument);
function instChips() {
  const chip = (i) => `<label class="chip"><input type="radio" name="instrument" value="${esc(i)}" ${form.instrument === i ? "checked" : ""}>${esc(i)}</label>`;
  const on = catalog.instruments.filter(staffed), off = catalog.instruments.filter((i) => !staffed(i));
  return `<div class="chips">${on.map(chip).join("")}</div>${off.length ? `<div class="field"><span>아직 선생님이 없는 악기 (문의만 받습니다)</span><div class="chips later">${off.map(chip).join("")}</div></div>` : ""}`;
}
let slotReq = 0;
let noSlot = false; // 고른 악기·지역에 열린 시간이 하나도 없는 상태
const setNoSlot = (v) => { noSlot = v; $("#f")?.classList.toggle("no-slot", v); };
const IG = "https://www.instagram.com/seoul.mac/", WISH = ["평일 낮", "평일 저녁", "주말"];
/* 문의로 신청받는 동안에도 손님이 고른 선생님과 그 선생님이 올려 둔 빈 시간을 문의 글에 그대로 옮긴다.
   askT = 프로필에서 고른 선생님. 고르지 않았어도 그 악기 선생님이 한 명뿐이면 그 선생님의 시간을 보여 준다 */
const openTimes = {}; // 선생님 id → 매주 빈 시간 코드. api_teacher_public에서 한 번만 읽는다
const askTeacher = () => { const L = askOnly() ? teachersOf(form.instrument) : []; return L.find((t) => t.id === form.askT) || (L.length === 1 ? L[0] : null); };
async function loadOpenTimes() {
  const t = askTeacher();
  if (!t || !t.free_slots || t.full || openTimes[t.id]) return;
  try { openTimes[t.id] = ((await rpc("api_teacher_public", { p_teacher: t.id }))?.free || []).slice().sort((a, b) => a - b); } catch { return; } // 못 읽으면 요일대만 고르게 둔다
  const box = $("#askTimes"); if (box && askTeacher()?.id === t.id) { box.innerHTML = timesHTML(); summary(); }
}
function timesHTML() {
  const t = askTeacher(), F = (t && openTimes[t.id]) || [];
  form.askSlots = t && !openTimes[t.id] ? form.askSlots : form.askSlots.filter((k) => F.includes(k)); // 그사이 찬 시간은 뺀다
  return F.length ? `<div class="field"><span>${esc(t.name)} 선생님의 빈 시간</span><div class="chips" role="group" aria-label="${esc(t.name)} 선생님의 빈 시간">${F.map((k) => `<label class="chip"><input type="checkbox" name="askSlot" value="${k}" ${form.askSlots.includes(k) ? "checked" : ""}>${slotLabel(k)}</label>`).join("")}</div></div>` : "";
}
/* 이름·연락처·동호수는 넣지 않는다(답장은 인스타그램 메시지로 받으므로 필요 없음) */
const askText = () => [`[MAC Seoul ${form.trial || askOnly() ? "체험 수업" : "정규 수업"} 문의]`, `반: ${cls(form.classId).name}`, `악기: ${form.instrument} · ${form.level}`,
  ...(askTeacher() && (form.askT || form.askSlots.length) ? [`희망 선생님: ${askTeacher().name}`] : []),
  `지역: ${[askOnly() ? "" : regionOf(form.regionId)?.name.replace(/\s*\(예시\)/, ""), form.complex.trim()].filter(Boolean).join(" · ") || "미정"}`, `희망 시간: ${[...(askOnly() ? form.askSlots.map(slotLabel) : []), ...form.wish].join(", ") || "상의"}`].join("\n");
function askHTML() {
  const ask = askOnly(), has = staffed(form.instrument);
  const title = !ask ? `${form.teacherId ? "선택한 선생님은" : `이 지역의 ${esc(form.instrument)} 수업은`} 지금 앱에 열린 시간이 없습니다`
    : has ? `${esc(form.instrument)} 체험 수업은 메시지로 신청받습니다` : `${esc(form.instrument)} 선생님은 아직 없습니다`;
  return `<div class="ask" id="ask"><b>${title}</b>
    <p>${ask && !has ? "아래 내용을 인스타그램 메시지로 보내 주시면, 수업이 가능한지 확인해 답장드립니다." : "희망 시간을 골라 아래 내용을 인스타그램 메시지로 보내 주시면, 가능한 선생님과 시간을 확인해 답장드립니다."}</p>
    ${ask ? `<label class="field"><span>사는 곳 (선택)</span><input type="text" id="complex" placeholder="예: ○○동 ○○아파트" value="${esc(form.complex)}"></label>` : ""}
    ${ask ? `<div id="askTimes">${timesHTML()}</div>` : ""}
    <div class="field"><span>${ask && askTeacher()?.free_slots ? "다른 시간도 괜찮다면" : "희망 시간"}</span><div class="chips" role="group" aria-label="희망 시간">${WISH.map((w) => `<label class="chip"><input type="checkbox" name="wish" value="${w}" ${form.wish.includes(w) ? "checked" : ""}>${w}</label>`).join("")}</div></div>
    <pre id="askTxt">${esc(askText())}</pre>
    <a class="btn p" id="askGo" href="${IG}" target="_blank" rel="noopener">내용 복사하고 인스타그램 열기</a>
    <p class="note" id="askMsg" role="status">열린 화면에서 ‘메시지’를 누르고 붙여 넣으면 됩니다. 이름·연락처·동호수는 넣지 않았습니다.</p>
    ${ask && has ? `<p class="note">체험비는 실비이며, 정규 등록하면 수업료에서 차감합니다. <a href="#${teachersOf(form.instrument).length === 1 ? "t/" + esc(teachersOf(form.instrument)[0].id) : "teachers"}">${esc(form.instrument)} 선생님 프로필 보기</a></p>` : ""}</div>`;
}
function bindAsk() {
  $("#askGo").onclick = () => {
    const fail = () => { if ($("#askMsg")) $("#askMsg").textContent = "복사하지 못했습니다. 위 내용을 길게 눌러 복사해 주세요."; };
    if (!navigator.clipboard) return fail();
    navigator.clipboard.writeText(askText()).then(() => { if ($("#askMsg")) $("#askMsg").textContent = "복사했습니다. 인스타그램 @seoul.mac의 ‘메시지’에 붙여 넣어 주세요."; }, fail);
  };
  barWatch.observe($("#askGo"));
  if (askOnly()) loadOpenTimes();
}
async function loadSlots() {
  const my = ++slotReq;
  try {
    if (needVisit() || needVenue()) setNoSlot(false);
    if (needVisit()) { if ($("#slotGrid")) { $("#slotGrid").innerHTML = `<div class="gempty"><b>권역과 단지명을 먼저 입력해 주세요</b><span>방문 동선에 맞는 시간만 보여 드립니다.</span></div>`; slotInfo = { ...slotInfo, slots: [], best: null }; summary(); } return; }
    if (needVenue()) { if ($("#slotGrid")) { $("#slotGrid").innerHTML = `<div class="gempty"><b>대면 레슨 장소를 먼저 골라 주세요</b><span>장소에 따라 갈 수 있는 강사와 시간이 달라집니다.</span></div>`; slotInfo = { ...slotInfo, slots: [], best: null }; summary(); } return; }
    const base = { p_instrument: form.instrument, p_pay_type: form.payType, p_plan_id: form.payType === "plan" ? form.planId : null, p_selected: form.slots };
    let r;
    try { r = legacy ? await rpc("api_available_slots", base) : srv13 ? await rpc("api_slots_v3", { ...base, p_mode: form.mode, p_region: form.regionId || null, p_complex: form.complex.trim() || null, p_teacher: form.teacherId || null })
      : await rpc("api_available_slots_v2", { ...base, p_venue: venueArg(), p_teacher: form.teacherId || null }); }
    catch (e) { if (!legacy && missingFn(e)) { legacy = true; r = await rpc("api_available_slots", base); } else throw e; }
    if (my !== slotReq || !$("#slotGrid")) return;
    slotInfo = r;
    if (form.slots.length > r.n_slots || (form.slots.length === r.n_slots && !r.best)) { form.slots = []; return loadSlots(); }
    drawSlots();
  } catch (e) { setNoSlot(false); if ($("#slotGrid")) $("#slotGrid").innerHTML = `<div class="gempty"><b>빈 시간을 불러오지 못했습니다</b><span>${esc(msgOf(e))}</span></div>`; }
}
function drawSlots() {
  const s = slotInfo, box = $("#slotGrid"), avail = new Map(s.slots.map((x) => [x.code, x.teachers]));
  $("#slotHint").textContent = `${s.weekly ? "매주" : "격주"} ${s.n_slots}칸 · ${form.slots.length}/${s.n_slots}`;
  setNoSlot(!form.slots.length && !avail.size);
  if (noSlot) { $("#slotHint").textContent = ""; box.innerHTML = askHTML(); bindAsk(); summary(); return; }
  box.innerHTML = grid((k) => {
    if (form.slots.includes(k)) return `<button type="button" class="cell sel" data-k="${k}" aria-pressed="true" aria-label="${slotLabel(k)} 선택됨 (다시 누르면 해제)">선택</button>`;
    const n = avail.get(k);
    return n ? `<button type="button" class="cell av ${n > 2 ? "hot" : ""}" data-k="${k}" aria-label="${slotLabel(k)} 강사 ${n}명 가능">${n}</button>` : `<div class="cell"></div>`;
  }, "sg");
  box.querySelectorAll("button.cell").forEach((b) => (b.onclick = () => { const k = +b.dataset.k; form.slots = form.slots.includes(k) ? form.slots.filter((x) => x !== k) : [...form.slots, k]; saveDraft(); loadSlots(); }));
  summary();
}
function summary() {
  if (!$("#sumRows")) return;
  const c = cls(form.classId), qq = quote(), s = slotInfo;
  const tSel = (teacherOpts || []).find((t) => t.id === form.teacherId), vSel = venueOf(form.venueId);
  $("#sumRows").innerHTML = [["반", chosen() ? `${c.name} · ${c.minutes}분` : "미선택"], ["악기", `${form.instrument} · ${form.level}`], form.trial ? ["시작 방법", "체험 수업 1회 먼저"] : ["결제", qq.title],
    ["수업 방식", srv13 ? `방문 레슨${regionOf(form.regionId) ? " · " + regionOf(form.regionId).name : ""}${form.complex.trim() ? " · " + form.complex.trim() : ""}` : modeLabel(form.offline, vSel?.name)],
    ["강사", tSel ? `${tSel.name} (직접 선택)` : "자동 배정"], ...(srv13 ? [["보너스", tSel && bonusText(tSel.bonus_codes) ? `Zoom ${bonusText(tSel.bonus_codes, tSel.bonus_minutes)}` : "선생님 보너스 Zoom 무료 참여"]] : []),
    ["레슨 시간", form.slots.length ? form.slots.map(slotLabel).join(", ") + (s.weekly ? " (매주)" : " (격주)") : "미선택"]].map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join("");
  const full = form.slots.length === s.n_slots && s.best;
  $("#assign").innerHTML = full ? `<div class="assign"><span class="note">${tSel ? "선택한 강사" : "자동 배정 예정 강사"}</span><b>${esc(s.best.name)}</b><span class="note">랭킹 ${esc(s.best.rank)}위</span></div>` : "";
  $("#sumL").textContent = form.trial ? "체험비" : qq.lbl; $("#sumA").textContent = form.trial ? "실비" : won(qq.a);
  $("#sumS").textContent = form.trial ? "금액은 배정 후 안내 · 정규 등록 시 수업료에서 차감" : `회당 ${won(qq.per)}${qq.disc ? ` · ${pct(qq.disc)} 할인` : ""}${qq.sur ? ` · 대면 추가 ${won(qq.sur)}` : ""}`;
  $("#go").disabled = !chosen() || !full || needVenue() || needVisit();
  if ($("#askTxt")) $("#askTxt").textContent = askText();
  drawTodo();
}
function saveDraft() { const { consent, gConsent, ...rest } = form; store.set("mcl.draft", rest); }
function bindApply() {
  const f = $("#f");
  f.addEventListener("change", (e) => {
    const t = e.target; if (t.name !== "classId") picked = true; // 반만 골랐으면 악기 단계는 아직 안 본 것
    if (t.name === "classId") { form.classId = t.value; $("#x-guardianName").hidden = !minor(form.classId); $("#x-gConsent").hidden = form.classId !== "kid"; $("#payFor").textContent = payFor(); payOpts(); }
    else if (t.name === "instrument") { form.instrument = t.value; form.slots = []; form.askT = ""; form.askSlots = []; loadTeachers(); }
    else if (t.id === "level") form.level = t.value;
    else if (t.name === "wish") form.wish = WISH.filter((w) => (w === t.value ? t.checked : form.wish.includes(w)));
    else if (t.name === "askSlot") form.askSlots = t.checked ? [...form.askSlots, +t.value].sort((a, b) => a - b) : form.askSlots.filter((k) => k !== +t.value);
    else if (t.name === "payType") { form.payType = t.value; form.slots = []; fixMode(); payOpts(); modeOpts(); loadTeachers(); }
    else if (t.name === "planId") { form.planId = t.value; form.slots = []; fixMode(); modeOpts(); loadTeachers(); }
    else if (t.name === "offline") { form.offline = +t.value; form.slots = []; fixMode(); modeOpts(); loadTeachers(); }
    else if (t.name === "regionId" && srv13) { form.regionId = t.value; form.slots = []; loadTeachers(); }
    else if (t.id === "complex" && askOnly()) form.complex = t.value; // 문의 글만 바꾼다(다시 그리면 누르려던 버튼이 사라짐)
    else if (t.id === "complex" && srv13) { form.slots = []; loadTeachers(); }
    else if (t.name === "regionId") { form.regionId = t.value; form.venueId = ""; const V = (catalog.venues || []).filter((v) => v.region_id === t.value); if (V.length === 1) form.venueId = V[0].id; form.slots = []; modeOpts(); loadTeachers(); }
    else if (t.name === "venueId") { form.venueId = t.value; form.slots = []; loadTeachers(); }
    else if (t.name === "teacherId") { form.teacherId = t.value; form.slots = []; loadSlots(); }
    else if (t.name === "couponId") form.couponId = t.value;
    else if (t.name === "start") { form.trial = t.value === "trial"; f.classList.toggle("is-trial", form.trial); $("#payBox").open = !form.trial; $("#go").textContent = goLabel(); }
    else if (["consent", "gConsent"].includes(t.id)) form[t.id] = t.checked;
    saveDraft(); summary();
  });
  f.addEventListener("input", (e) => { const t = e.target; if (["studentName", "guardianName", "phone", "complex", "dong", "note"].includes(t.id)) { form[t.id] = t.value; setE(t.id, ""); saveDraft(); drawTodo(); if ($("#askTxt")) $("#askTxt").textContent = askText(); } });
  f.addEventListener("submit", submit);
  // 진짜 신청 버튼이 화면에 보이면 하단 바는 숨긴다(버튼 두 개가 겹쳐 보이지 않게)
  barWatch.disconnect(); seen.clear(); barWatch.observe($("#go")); if ($("#askGo")) barWatch.observe($("#askGo"));
}
function setE(k, m) { const e = $("#e-" + k); if (e) e.textContent = m; const x = $("#x-" + k); if (x) x.classList.toggle("bad", !!m); }
async function submit(e) {
  e.preventDefault();
  const er = {};
  if (!form.studentName.trim()) er.studentName = "수강생 이름을 입력해 주세요.";
  if (minor(form.classId) && !form.guardianName.trim()) er.guardianName = "아동·청소년반은 보호자 이름이 필요합니다.";
  if (!/^0\d{1,2}-?\d{3,4}-?\d{4}$/.test(form.phone.replace(/\s/g, ""))) er.phone = "010-1234-5678 형식으로 입력해 주세요.";
  if (!form.complex.trim()) er.complex = "단지명을 입력해 주세요.";
  if (!form.consent) er.consent = "개인정보 수집·이용에 동의해야 신청할 수 있습니다.";
  if (needVisit()) { toast("방문 지역(권역)과 단지명을 입력해 주세요"); $("#modeBox")?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
  if (needVenue()) { toast(MSG.VENUE_REQUIRED); $("#modeBox")?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
  if (form.classId === "kid" && !form.gConsent) er.gConsent = "만 14세 미만은 법정대리인 동의가 필요합니다.";
  ["studentName", "guardianName", "phone", "complex", "consent", "gConsent"].forEach((k) => setE(k, er[k] || ""));
  const first = Object.keys(er)[0];
  if (first) { $("#x-" + first)?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
  if (!session) { saveDraft(); needLogin("apply", "신청하려면 로그인이 필요합니다"); return; }
  const btn = $("#go"); btn.disabled = true; btn.textContent = "시간 확정 중…";
  try {
    const r = await rpc("api_submit_application", { p: {
      class_id: form.classId, instrument: form.instrument, level: form.level, pay_type: form.payType,
      plan_id: form.payType === "plan" ? form.planId : null, coupon_id: form.payType === "coupon" ? form.couponId : null,
      slots: form.slots, trial: form.trial, student_name: form.studentName.trim(), guardian_name: form.guardianName.trim(),
      phone: form.phone.trim(), complex: form.complex.trim(), dong: form.dong.trim(), note: form.note, consent: form.consent, guardian_consent: form.gConsent,
      offline_per_month: form.offline, venue_id: venueArg(), teacher_id: form.teacherId || null,
      ...(srv13 ? { lesson_mode: form.mode, region_id: form.regionId || null } : {}) } });
    lastDone = { ...r, studentName: form.studentName.trim(), instrument: form.instrument, className: cls(form.classId).name, slots: form.slots.slice(), title: form.trial ? "체험 수업 1회" : quote().title, listAmount: quote().a };
    Object.assign(form, { slots: [], studentName: "", guardianName: "", note: "", consent: false, gConsent: false }); saveDraft(); myApps = null;
    render(); scrollTo(0, 0);
  } catch (err) {
    btn.disabled = false; btn.textContent = goLabel();
    toast(msgOf(err));
    if (err.code === "SLOT_TAKEN" || err.code === "TEACHER_NOT_AVAILABLE") { form.slots = []; loadTeachers(); }
    if (err.code === "LOGIN_REQUIRED") needLogin("apply", "로그인이 만료되었습니다");
  }
}
function vDone() {
  const a = lastDone, st = STATUS[a.status] || STATUS.matched;
  $("#app").innerHTML = `<section class="panel" style="max-width:640px"><span class="pill t-${st.t}" style="align-self:flex-start">${st.l}</span>
  <h2>${esc(a.studentName)} 님, ${esc(a.teacher_name)} 강사로 배정되었습니다</h2>
  <p>${esc(a.instrument)} · ${esc(a.className)} · ${a.slots.map(slotLabel).join(", ")} ${a.weekly ? "매주" : "격주"}</p>
  <p class="num"><b>${esc(a.title)} — ${a.status === "trial" ? "실비(금액은 따로 안내드립니다)" : won(DISCOUNT_CONFIRMED ? a.amount : a.listAmount)}</b></p>
  ${a.lesson_mode === "visit" ? `<p>방문 레슨: 선생님이 <b>${esc(form.complex)} ${esc(form.dong)}</b>으로 찾아갑니다.${bonusText(a.bonus?.codes) ? ` 매주 <b>${esc(bonusText(a.bonus.codes, a.bonus.minutes))}</b>에는 선생님의 보너스 Zoom에 무료로 들어올 수 있어요.` : ""}</p>` : ""}
  ${a.offline_per_month ? `<p>대면 레슨: 매월 ${a.offline_per_month === 2 ? "첫째·셋째" : "첫째"} 주 레슨은 <b>${esc(a.venue?.name || "")}</b>에서 직접 만납니다. <span class="note">${esc(a.venue?.address || "")}</span></p>` : ""}
  <p class="note">${a.status === "trial" ? "첫 레슨은 체험레슨으로 진행됩니다. 체험비(실비)는 정규 등록 시 차감됩니다. " : ""}${a.lesson_mode === "visit" ? "보너스 Zoom은 시작 10분 전부터 ‘내 레슨’에서 입장 버튼이 열립니다." : "온라인 레슨은 시작 10분 전부터 ‘내 레슨’에서 「레슨 입장」 버튼으로 Zoom에 들어갈 수 있습니다."}</p>
  <div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn p" href="#my">내 레슨 보기</a><button class="btn g" id="again" type="button">다른 수강생 신청</button></div></section>`;
  $("#again").onclick = () => { lastDone = null; render(); };
}

/* ---------------- 내 레슨 ---------------- */
/* 다음 레슨 시각 계산 (요일·시간 코드 → 이번 주/다음 주 실제 시각, 브라우저 현지 시간) */
function nextLesson(codes, minutes) {
  const now = new Date(), dur = (Number(minutes) || 50) * 60000, pre = 10 * 60000;
  let best = null;
  for (const c of codes || []) {
    const jsDow = (Math.floor(c / 100) + 1) % 7, hr = c % 100;
    const s = new Date(now); s.setHours(hr, 0, 0, 0); s.setDate(s.getDate() + ((jsDow - now.getDay() + 7) % 7));
    if (s.getTime() + dur + pre < now.getTime()) s.setDate(s.getDate() + 7);
    if (!best || s < best) best = s;
  }
  if (!best) return null;
  const t = best.getTime();
  return { start: best, open: now.getTime() >= t - pre && now.getTime() <= t + dur + pre };
}
const fmtNext = (d) => `${d.getMonth() + 1}/${d.getDate()}(${["일", "월", "화", "수", "목", "금", "토"][d.getDay()]}) ${d.getHours()}:00`;
/* 대면 회차: 월 1회 = 그 달 첫째 주(1~7일) 레슨, 월 2회 = 첫째·셋째 주(15~21일) 레슨 */
const isOffline = (d, n) => { const x = d.getDate(); return (n >= 1 && x <= 7) || (n >= 2 && x >= 15 && x <= 21); };
function bonusBox(a) {
  if (a.status === "canceled" || !(a.bonus_codes || []).length) return "";
  const n = nextLesson(a.bonus_codes, a.bonus_minutes || 30); if (!n) return "";
  const when = `보너스 Zoom ${fmtNext(n.start)} (${a.bonus_minutes || 30}분)`;
  if (!a.zoom_url) return `<p class="note">${esc(when)} · 선생님이 Zoom 링크를 등록하면 입장 버튼이 열립니다.</p>`;
  return n.open ? `<div class="ch"><a class="btn p" href="${esc(a.zoom_url)}" target="_blank" rel="noopener">보너스 Zoom 입장</a><span class="note">${esc(when)} · 지금 입장할 수 있습니다</span></div>`
    : `<div class="ch"><span class="pill t-ac">보너스</span><span class="note">${esc(when)} · 시작 10분 전부터 입장 버튼이 열립니다</span></div>`;
}
function enterBox(a) {
  if (a.status === "canceled") return "";
  const n = nextLesson(a.slot_codes, a.minutes);
  if (!n) return "";
  if (a.lesson_mode === "visit") return `<div class="assign"><span class="note">다음 레슨 ${esc(fmtNext(n.start))} · 방문 레슨</span><b>${esc(`${a.complex || ""} ${a.dong || ""}`.trim() || "우리 집")}</b><span class="note">선생님이 방문합니다</span></div>${bonusBox(a)}`;
  if (a.offline_per_month && isOffline(n.start, a.offline_per_month)) {
    const map = `https://map.naver.com/p/search/${encodeURIComponent(a.venue_address && !/입력해 주세요/.test(a.venue_address) ? a.venue_address : a.venue_name || "")}`;
    return `<div class="assign" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span><span class="note">다음 레슨 ${esc(fmtNext(n.start))} · 대면 레슨</span><b>${esc(a.venue_name || "")}</b><span class="note">${esc(a.venue_address || "")}</span></span><a class="btn g sm" href="${esc(map)}" target="_blank" rel="noopener">길찾기</a></div>`;
  }
  const when = `다음 레슨 ${fmtNext(n.start)}${a.weekly ? "" : " · 격주 수업은 강사가 안내한 주에 입장"}`;
  if (!a.zoom_url) return `<p class="note">${esc(when)} · 강사가 Zoom 링크를 등록하면 입장 버튼이 열립니다.</p>`;
  if (n.open) return `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><a class="btn p" href="${esc(a.zoom_url)}" target="_blank" rel="noopener">레슨 입장 (Zoom)</a><span class="note">${esc(when)} · 지금 입장할 수 있습니다</span></div>`;
  return `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn g" type="button" disabled>레슨 입장</button><span class="note">${esc(when)} · 시작 10분 전부터 열립니다</span></div>`;
}
let myTimer = null;
function drawMy() {
  if (!$("#myList") || !myApps) return;
  $("#myList").innerHTML = myApps.length ? `<div class="list">${myApps.map((a) => { const st = STATUS[a.status] || STATUS.matched; return `<article class="card"><div class="ch"><h3>${esc(a.student_name)}</h3><span class="pill t-${st.t}">${st.l}</span><span class="m num">${fmtD(a.created_at)} 신청</span></div>
    <dl class="facts">${[["반", `${a.class_name} · ${a.minutes}분`], ["악기", `${a.instrument} · ${a.level}`], ["결제", a.status === "trial" ? "체험 수업 · 실비" : DISCOUNT_CONFIRMED ? `${a.pay_name} · ${won(a.amount)}` : `${a.pay_name} · 금액은 따로 안내드립니다`], ["레슨 시간", `${a.slot_label || "해제됨"} (${a.weekly ? "매주" : "격주"})`], ["수업 방식", modeLabel(a.offline_per_month, a.venue_name, a)], ["담당 강사", (a.teacher_name || "미배정") + (a.chosen_teacher ? " (직접 선택)" : "")]].map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${esc(v)}</dd></div>`).join("")}</dl>
    ${enterBox(a)}
    ${a.status !== "canceled" ? `<div><button class="btn x sm" type="button" data-cancel="${esc(a.id)}">신청 취소</button></div>` : ""}</article>`; }).join("")}</div>`
    : `<div class="empty"><b>아직 신청 내역이 없습니다</b><span>레슨 시간을 고르고 신청하면 이곳에서 배정 강사와 진행 상황을 볼 수 있습니다.</span><a class="btn p" href="#apply">수강 신청하기</a></div>`;
  document.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = async () => {
    if (b.dataset.arm !== "1") { b.dataset.arm = "1"; b.textContent = "한 번 더 누르면 취소됩니다"; return; }
    b.disabled = true;
    try { await rpc("api_cancel_my_application", { p_app: b.dataset.cancel }); toast("신청을 취소하고 시간을 반환했습니다"); vMy(); } catch (e) { b.disabled = false; toast(msgOf(e)); }
  }));
}
async function vMy() {
  if (!session) return needLogin("my", "내 레슨을 보려면 로그인이 필요합니다");
  $("#app").innerHTML = `<section class="hero"><small>진행 상황</small><h1>내 레슨</h1><p>다음 방문 레슨 일정과 선생님의 보너스 Zoom 시간이 표시됩니다. 보너스 Zoom은 시작 10분 전부터 입장 버튼이 열립니다. 취소하면 예약한 시간이 바로 다른 수강생에게 열립니다.</p></section><div id="myList"><p class="note">불러오는 중…</p></div>`;
  try { myApps = await rpc("api_my_applications"); } catch (e) { $("#myList").innerHTML = `<div class="banner bad">${esc(msgOf(e))}</div>`; return; }
  if (cur() !== "my") return;
  drawMy();
  clearInterval(myTimer);
  myTimer = setInterval(() => { if (cur() === "my") drawMy(); else clearInterval(myTimer); }, 60000);
}
/* ---------------- 강사 시간표 ---------------- */
function loadTEdit(d, admin) { Object.assign(tEdit, { id: d ? d.id : null, admin, name: d?.name || "", intro: d?.intro || "", bio: d?.bio || "", photo_url: d?.photo_url || "", email: d?.email || "", zoom_url: d?.zoom_url || "", instruments: [...(d?.instruments || [])], regions: [...(d?.regions || [])], open: [...(d?.open || [])], booked: [...(d?.booked || [])], bonus: [...(d?.bonus_codes || [])], bonus_minutes: d?.bonus_minutes || 30 }); }
const bookedWeeks = (k) => tEdit.booked.filter((b) => b.code === k).map((b) => b.week);
async function vTeacher() {
  if (!session) return needLogin("teacher", "강사 시간표를 등록하려면 로그인이 필요합니다");
  $("#app").innerHTML = `<p class="note">불러오는 중…</p>`;
  let d; try { d = await rpc("api_my_teacher"); } catch (e) { $("#app").innerHTML = `<div class="banner bad">${esc(msgOf(e))}</div>`; return; }
  if (cur() !== "teacher") return;
  loadTEdit(d, false);
  $("#app").innerHTML = `<section class="hero"><small>강사용</small><h1>내 레슨 가능 시간</h1>
   <p>기존 개인 일정·다른 레슨을 뺀 <b>레슨 가능한 시간</b>만 칸을 눌러(드래그 가능) 초록색으로 칠해 주세요. 수강생은 이 시간 안에서만, 서로 겹치지 않게 자동 배정됩니다.</p>
   ${d ? `<p><span class="pill ${d.approved ? "t-ok" : "t-warn"}">${d.approved ? `승인됨 · 랭킹 ${d.rank_no}위 · 담당 ${d.students}/${d.capacity}명` : "디렉터 승인 대기"}</span></p>` : `<p class="note">처음 등록하면 디렉터 승인 후 배정이 시작됩니다.</p>`}</section>${editorHTML()}`;
  bindEditor(async (p) => rpc("api_save_my_teacher", { p }), () => vTeacher());
}
function editorHTML() {
  const inst = catalog ? catalog.instruments : [];
  return `<div class="two"><div class="panel">
   <label class="field" id="x-tname"><span>이름</span><input type="text" id="tname" value="${esc(tEdit.name)}" placeholder="강사 이름"><span class="err" id="e-tname"></span></label>
   <div class="field" id="x-tinst"><span>가르치는 악기</span><div class="chips">${inst.map((i) => `<label class="chip"><input type="checkbox" name="ti" value="${esc(i)}" ${tEdit.instruments.includes(i) ? "checked" : ""}>${esc(i)}</label>`).join("")}</div><span class="err" id="e-tinst"></span></div>
   <div class="field"><span>방문 가능 권역</span>${(catalog?.regions || []).length ? `<div class="chips">${catalog.regions.map((r) => `<label class="chip"><input type="checkbox" name="tr" value="${esc(r.id)}" ${tEdit.regions.includes(r.id) ? "checked" : ""}>${esc(r.name)}</label>`).join("")}</div>` : `<p class="note">등록된 권역이 없습니다.</p>`}<span class="note">고른 권역의 수강생 집으로 방문합니다. 같은 단지 수강생은 연달아 배정될 수 있습니다.</span></div>
   <div class="field"><span>보너스 Zoom 시간 (매주, 최대 3개 · 수강생 무료)</span><div class="ch" id="bonusBox">${[0, 1, 2].map((i) => { const c = tEdit.bonus[i]; return `<select data-bd="${i}" aria-label="보너스 ${i + 1} 요일"><option value="">요일</option>${DAYS.map((d, k) => `<option value="${k}" ${c != null && Math.floor(c / 100) === k ? "selected" : ""}>${d}</option>`).join("")}</select><select data-bh="${i}" aria-label="보너스 ${i + 1} 시각"><option value="">시각</option>${Array.from({ length: 18 }, (_, k) => k + 6).map((h) => `<option value="${h}" ${c != null && c % 100 === h ? "selected" : ""}>${h}:00</option>`).join("")}</select>`; }).join('<span class="note">·</span>')}
     <select id="bonusMin" aria-label="보너스 길이">${[20, 30, 45, 60].map((m) => `<option ${tEdit.bonus_minutes === m ? "selected" : ""} value="${m}">${m}분</option>`).join("")}</select></div>
     <span class="note">예: 목 21:00 — 그 시간에 「내 Zoom 레슨 링크」로 수강생 누구나 들어와 질문하거나 연습을 점검받습니다.</span></div>
   <label class="field"><span>대표 경력 (| 로 구분, 앞의 3개가 강사 카드에 표시)</span><input type="text" id="tintro" value="${esc(tEdit.intro)}" placeholder="예: ○○음대 석사 | ○○대학교 출강 | ○○콩쿨 1위"></label>
   <div class="ch">${ava(tEdit.name || "?", false, tEdit.photo_url)}<label class="field" style="flex:1"><span>프로필 사진 주소 (선택)</span><input type="text" id="tphoto" value="${esc(tEdit.photo_url)}" placeholder="https://… (지금은 비워 두세요)"><span class="err" id="e-tphoto"></span></label></div>
   ${tEdit.admin ? `<label class="field"><span>강사 로그인 이메일 (선택)</span><input type="email" id="temail" value="${esc(tEdit.email)}" placeholder="강사가 로그인할 이메일"><span class="note">이 이메일로 강사가 처음 로그인하면 이 프로필이 강사 계정에 연결되어, 강사가 직접 이력·시간표를 고칠 수 있습니다.</span></label>` : ""}
   <label class="field"><span>상세 이력 (강사 찾기 프로필에 표시) <span class="note">— [학력], [수상], [현재]처럼 대괄호로 제목을 달고, 항목은 줄마다 · 로 시작하면 항목별로 정리되어 보입니다. 첫 줄에 [추천사]를 넣으면 인용문으로 표시됩니다.</span></span><textarea id="tbio" rows="8" maxlength="4000" placeholder="[현재]&#10;· ○○대학교 출강&#10;&#10;[학력]&#10;· ○○음대 석사&#10;· ○○대학교 졸업&#10;&#10;[수상]&#10;· ○○콩쿨 1위">${esc(tEdit.bio)}</textarea></label>
   <label class="field" id="x-tzoom"><span>내 Zoom 레슨 링크</span><input type="url" id="tzoom" inputmode="url" value="${esc(tEdit.zoom_url)}" placeholder="https://us06web.zoom.us/j/1234567890?pwd=…"><span class="note">Zoom 앱 → 회의 → 개인 회의 ID(PMI) → ‘초대 링크 복사’. 수강생의 「레슨 입장」 버튼에 이 링크가 연결됩니다.</span><span class="err" id="e-tzoom"></span></label>
   <p class="note">주간 가능 시간 <b class="num" id="tcount">${tEdit.open.length}</b>칸 · 예약된 칸은 닫을 수 없습니다.</p>
   <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn p" type="button" id="tsave">시간표 저장</button><button class="btn g sm" type="button" id="tclear">비예약 칸 모두 지우기</button></div>
  </div><div><div id="tg"></div>
  <div class="legend"><span><i style="background:color-mix(in srgb,var(--ok) 22%,transparent)"></i>레슨 가능</span><span><i style="background:var(--ink)"></i>매주 예약</span><span><i style="background:linear-gradient(135deg,var(--ink) 50%,color-mix(in srgb,var(--ok) 22%,transparent) 50%)"></i>격주 한쪽 예약</span></div></div></div>`;
}
function paintGrid() {
  $("#tg").innerHTML = grid((k) => {
    const w = bookedWeeks(k);
    if (w.length >= 2) return `<div class="cell bk" title="${slotLabel(k)} 매주 예약">예약</div>`;
    if (w.length === 1) return `<div class="cell half" title="${slotLabel(k)} 격주 예약">${w[0]}주</div>`;
    const on = tEdit.open.includes(k);
    return `<button type="button" class="cell paint ${on ? "open" : ""}" data-k="${k}" aria-pressed="${on}" aria-label="${slotLabel(k)}">${on ? "가능" : ""}</button>`;
  }, "pg");
  const g = $("#pg"); let mode = null;
  const set = (b, on) => { const k = +b.dataset.k; tEdit.open = on ? [...new Set([...tEdit.open, k])] : tEdit.open.filter((x) => x !== k); b.classList.toggle("open", on); b.setAttribute("aria-pressed", on); b.textContent = on ? "가능" : ""; $("#tcount").textContent = tEdit.open.length; };
  g.addEventListener("pointerdown", (e) => { const b = e.target.closest("button.paint"); if (!b) return; e.preventDefault(); mode = !tEdit.open.includes(+b.dataset.k); set(b, mode); addEventListener("pointerup", () => (mode = null), { once: true }); });
  g.addEventListener("pointermove", (e) => { if (mode === null) return; const b = document.elementFromPoint(e.clientX, e.clientY)?.closest("button.paint"); if (b && g.contains(b)) set(b, mode); });
  g.addEventListener("keydown", (e) => { const b = e.target.closest("button.paint"); if (b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); set(b, !tEdit.open.includes(+b.dataset.k)); } });
}
function bindEditor(save, after) {
  paintGrid();
  $("#tname").oninput = (e) => { tEdit.name = e.target.value; setE("tname", ""); };
  $("#tintro").oninput = (e) => (tEdit.intro = e.target.value);
  $("#tbio").oninput = (e) => (tEdit.bio = e.target.value);
  $("#tphoto").oninput = (e) => (tEdit.photo_url = e.target.value.trim());
  if ($("#temail")) $("#temail").oninput = (e) => (tEdit.email = e.target.value.trim());
  $("#tzoom").oninput = (e) => { tEdit.zoom_url = e.target.value; setE("tzoom", ""); };
  document.querySelectorAll("input[name=ti]").forEach((i) => (i.onchange = () => { tEdit.instruments = [...document.querySelectorAll("input[name=ti]:checked")].map((x) => x.value); setE("tinst", ""); }));
  document.querySelectorAll("input[name=tr]").forEach((i) => (i.onchange = () => { tEdit.regions = [...document.querySelectorAll("input[name=tr]:checked")].map((x) => x.value); }));
  const readBonus = () => { tEdit.bonus = [0, 1, 2].map((i) => { const d = $(`[data-bd="${i}"]`).value, h = $(`[data-bh="${i}"]`).value; return d !== "" && h !== "" ? +d * 100 + +h : null; }).filter((x) => x != null); tEdit.bonus_minutes = +$("#bonusMin").value; };
  document.querySelectorAll("#bonusBox select").forEach((x) => (x.onchange = readBonus));
  $("#tclear").onclick = () => { tEdit.open = tEdit.open.filter((k) => bookedWeeks(k).length); paintGrid(); $("#tcount").textContent = tEdit.open.length; };
  $("#tsave").onclick = async () => {
    let bad = 0;
    if (!tEdit.name.trim()) { setE("tname", "이름을 입력해 주세요."); bad = 1; }
    if (!tEdit.instruments.length) { setE("tinst", "악기를 하나 이상 골라 주세요."); bad = 1; }
    const z = tEdit.zoom_url.trim();
    if (z && !/^https:\/\/([a-z0-9-]+\.)*zoom\.(us|com)\/\S+$/i.test(z)) { setE("tzoom", MSG.INVALID_ZOOM_URL); bad = 1; }
    if (bad) return;
    const b = $("#tsave"); b.disabled = true;
    try {
      const r = await save({ name: tEdit.name.trim(), intro: tEdit.intro.trim(), bio: tEdit.bio.trim(), photo_url: tEdit.photo_url || null, ...(tEdit.admin ? { email: tEdit.email || null } : {}), zoom_url: z, instruments: tEdit.instruments, regions: tEdit.regions, slots: tEdit.open, bonus_codes: tEdit.bonus, bonus_minutes: tEdit.bonus_minutes });
      const kept = (r && r.kept_booked_slots) || [];
      toast(kept.length ? `저장했습니다. 예약된 ${kept.map(slotLabel).join(", ")}은 유지됩니다.` : "시간표를 저장했습니다");
      after(r);
    } catch (e) { b.disabled = false; toast(msgOf(e)); }
  };
}

/* ---------------- 관리: 운영 현황 ---------------- */
async function vOps() {
  $("#app").innerHTML = `<p class="note">불러오는 중…</p>`;
  let d, T;
  try { [d, T] = await Promise.all([rpc("api_admin_kpi"), rpc("api_admin_teachers")]); } catch (e) { $("#app").innerHTML = `<div class="banner bad">${esc(msgOf(e))}</div>`; return; }
  if (cur() !== "ops") return;
  const k = d.kpi, f = d.finance, prog = k.bep_students ? Math.min(1, k.active_students / k.bep_students) : 0;
  const A = T.filter((t) => t.approved);
  $("#app").innerHTML = `<section class="hero"><small>디렉터 전용</small><h1>${k.active_students >= k.bep_students && k.bep_students ? "손익분기를 넘었습니다" : `손익분기까지 수강생 ${Math.max(0, k.bep_students - k.active_students)}명 남음`}</h1>
  <p>수강 중 학생의 실제 결제액과 ‘레슨비·손익’ 탭의 가정으로 계산합니다. 엑셀 손익 모델과 같은 산식입니다.</p></section>
  <div class="kpis">
   <div class="kpi lead"><span>월 영업이익 (수강 중 기준)</span><b class="num">${man(k.operating_profit)}</b><small>기여이익 ${man(k.contribution)} − 고정비 ${man(f.fixed_cost)}</small></div>
   <div class="kpi"><span>수강 중</span><b class="num">${k.active_students}명</b><small>월 결제 ${man(k.active_revenue)}</small></div>
   <div class="kpi"><span>체험·배정 대기</span><b class="num">${k.pipeline_students}명</b><small>전환 시 월 ${man(k.pipeline_revenue)}</small></div>
   <div class="kpi"><span>주간 레슨 수</span><b class="num">${k.weekly_lessons}회</b><small>격주는 0.5회로 계산</small></div>
   <div class="kpi"><span>강사 가동률</span><b class="num">${pct(k.utilization)}</b><small>승인 강사 ${A.length}명의 열린 시간 대비</small></div>
  </div>
  <section class="bep"><h2>손익분기 진행률</h2>
   <div class="bar" role="img" aria-label="손익분기 ${Math.round(prog * 100)}% 달성"><i style="width:${prog * 100}%"></i></div>
   <div class="barlbl num"><span>수강 중 ${k.active_students}명</span><span>손익분기 ${k.bep_students}명 (1인당 월 기여이익 ${won(k.contribution_per_student)})</span></div>
   <p class="note">손익분기 = 월 고정비 ÷ (평균 결제액 × (1 − 강사 지급률 − 결제수수료) × (1 − 아파트너 배분)). 신청이 없을 때 평균 결제액은 엑셀 기본값 215,063원.</p></section>
  <div class="sec"><h2>강사별 가동 현황</h2><a class="btn g sm" href="#ranking">랭킹·관리</a></div>
  ${A.length ? `<div class="scroll"><table class="stack-t"><thead><tr><th>강사</th><th class="r">열린 칸(주)</th><th class="r">주간 레슨</th><th class="r">가동률</th><th class="r">담당</th></tr></thead><tbody>
   ${A.map((t) => `<tr><td>${esc(t.name)}</td><td class="r num">${t.open_slots}</td><td class="r num">${t.booked_halfslots / 2}</td><td class="r num">${pct(t.open_slots ? t.booked_halfslots / (t.open_slots * 2) : 0)}</td><td class="r num">${t.students}/${t.capacity}</td></tr>`).join("")}</tbody></table></div>`
   : `<div class="empty"><b>승인된 강사가 없습니다</b><span>강사에게 ‘강사 시간표’ 탭에서 등록하도록 안내하거나, ‘강사 랭킹’에서 직접 추가하세요.</span></div>`}`;
}

/* ---------------- 관리: 전체 시간표 ---------------- */
async function vSched() {
  $("#app").innerHTML = `<p class="note">불러오는 중…</p>`;
  try { teachersCache = await rpc("api_admin_teachers"); } catch (e) { $("#app").innerHTML = `<div class="banner bad">${esc(msgOf(e))}</div>`; return; }
  const T = [...teachersCache].sort((a, b) => a.name.localeCompare(b.name, "ko"));
  if (!T.find((t) => t.id === schedT)) schedT = (T.find((t) => t.students > 0) || T[0])?.id || "";
  let rows = [];
  if (schedT) { try { rows = await rpc("api_admin_schedule", { p_teacher: schedT }); } catch {} }
  if (cur() !== "schedule") return;
  const open = new Set(rows.map((r) => r.code)), bk = {};
  rows.filter((r) => r.week).forEach((r) => { (bk[r.code] = bk[r.code] || []).push(r); });
  $("#app").innerHTML = `<section class="hero"><small>디렉터 전용</small><h1>전체 시간표</h1><p>강사별 주간 시간표입니다. 칸에 수강생 이름과 격주 구분(A/B주)이 표시됩니다.</p></section>
  ${T.length ? `<div class="toolbar"><label class="field grow"><span>강사</span><select id="st">${T.map((t) => `<option value="${esc(t.id)}" ${t.id === schedT ? "selected" : ""}>${esc(t.name)} · ${esc((t.instruments || []).join(", "))}${t.approved ? "" : " (승인 대기)"}</option>`).join("")}</select></label></div>
  ${grid((k) => {
    const b = bk[k] || [];
    if (b.length === 2 && b[0].application_id === b[1].application_id) return `<div class="cell bk">${esc(b[0].student_name)}</div>`;
    if (b.length) return `<div class="cell half">${b.map((x) => `${x.week} ${esc(x.student_name)}`).join("<br>")}</div>`;
    return open.has(k) ? `<div class="cell open"></div>` : `<div class="cell"></div>`;
  }, "ssg")}
  <div class="legend"><span><i style="background:color-mix(in srgb,var(--ok) 22%,transparent)"></i>비어 있음</span><span><i style="background:var(--ink)"></i>매주 레슨</span><span><i style="background:linear-gradient(135deg,var(--ink) 50%,color-mix(in srgb,var(--ok) 22%,transparent) 50%)"></i>격주 레슨</span></div>`
  : `<div class="empty"><b>등록된 강사가 없습니다</b></div>`}`;
  const st = $("#st"); if (st) st.onchange = () => { schedT = st.value; vSched(); };
}

/* ---------------- 관리: 신청 ---------------- */
async function vManage(reload = true) {
  if (reload || !adminApps) {
    $("#app").innerHTML = `<p class="note">불러오는 중…</p>`;
    try { adminApps = await rpc("api_admin_applications", { p_status: "all" }); } catch (e) { $("#app").innerHTML = `<div class="banner bad">${esc(msgOf(e))}</div>`; return; }
    if (cur() !== "manage") return;
  }
  const A = adminApps, c = (s) => A.filter((a) => a.status === s).length;
  const sh = A.filter((a) => (filter === "all" || a.status === filter) && (!q || [a.student_name, a.complex, a.instrument, a.phone, a.teacher_name].join(" ").includes(q)));
  $("#app").innerHTML = `<section class="hero"><small>디렉터 전용</small><h1>신청 관리</h1><p>신청은 접수 즉시 강사·시간이 자동 확정됩니다. 여기서는 상태를 넘기고, 필요하면 같은 시간에 비어 있는 다른 강사로 옮깁니다. 대면 레슨 신청은 같은 권역 강사로만 옮길 수 있습니다.</p></section>
  <div class="toolbar">${[["all", `전체 ${A.length}`], ...Object.entries(STATUS).map(([k, v]) => [k, `${v.l} ${c(k)}`])].map(([k, l]) => `<button class="fc" type="button" data-f="${k}" aria-pressed="${filter === k}">${l}</button>`).join("")}
   <input class="grow" type="text" id="q" placeholder="이름·단지·악기·강사 검색" value="${esc(q)}" aria-label="검색"><button class="btn g sm" id="csv" type="button" ${A.length ? "" : "disabled"}>CSV 다운로드</button></div>
  ${!A.length ? `<div class="empty"><b>아직 들어온 신청이 없습니다</b><span>입주민이 ‘수강 신청’에서 시간을 고르면 이곳에 표시됩니다.</span></div>`
   : !sh.length ? `<div class="empty"><b>조건에 맞는 신청이 없습니다</b></div>`
   : `<div class="list">${sh.map((a) => { const st = STATUS[a.status] || STATUS.matched; return `<article class="card" data-id="${esc(a.id)}"><div class="ch"><h3>${esc(a.student_name)}${a.guardian_name ? ` <span class="note">보호자 ${esc(a.guardian_name)}</span>` : ""}</h3><span class="pill t-${st.t}">${st.l}</span><span class="m num">${fmtD(a.created_at)}</span></div>
    <dl class="facts">${[["반·악기", `${a.class_name} · ${a.instrument} · ${a.level}`], ["결제", `${a.pay_name} · ${won(a.amount)}`], ["레슨 시간", `${a.slot_label || "해제됨"} (${a.weekly ? "매주" : "격주"})`], ["수업 방식", modeLabel(a.offline_per_month, a.venue_name, a)], ["담당 강사", (a.teacher_name || "미배정") + (a.chosen_teacher ? " (수강생 선택)" : "")], ["연락처", a.phone], ["단지·동", `${a.complex} ${a.dong || ""}`]].map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${esc(v)}</dd></div>`).join("")}</dl>
    ${a.note ? `<p class="note">수강생 메모: ${esc(a.note)}</p>` : ""}
    ${a.status === "canceled" ? "" : `<div class="ctrl">
     <label class="field"><span>상태</span><select data-k="status">${["trial", "matched", "active"].map((s) => `<option value="${s}" ${a.status === s ? "selected" : ""}>${STATUS[s].l}</option>`).join("")}</select></label>
     <label class="field" style="flex-basis:260px"><span>운영 메모</span><input type="text" data-k="memo" value="${esc(a.admin_memo || "")}" placeholder="예: 체험 후 주 2회 희망"></label>
     <button class="btn g sm" type="button" data-save>상태·메모 저장</button>
     <button class="btn g sm" type="button" data-move>다른 강사로 이동</button>
     <button class="btn x sm" type="button" data-cancel>취소·시간 해제</button>
     <label class="field" data-movebox hidden><span>같은 시간 가능 강사</span><select data-k="move"></select></label></div>`}</article>`; }).join("")}</div>`}`;
  document.querySelectorAll(".fc").forEach((b) => (b.onclick = () => { filter = b.dataset.f; vManage(false); }));
  const qi = $("#q"); qi.oninput = () => { q = qi.value.trim(); const p = qi.selectionStart; vManage(false); const n = $("#q"); n.focus(); n.setSelectionRange(p, p); };
  const cv = $("#csv"); if (cv) cv.onclick = csv;
  document.querySelectorAll(".card[data-id]").forEach((cd) => {
    const id = cd.dataset.id;
    cd.querySelector("[data-save]")?.addEventListener("click", async () => {
      try { await rpc("api_admin_set_status", { p_app: id, p_status: cd.querySelector("[data-k=status]").value, p_memo: cd.querySelector("[data-k=memo]").value }); toast("저장했습니다"); vManage(); } catch (e) { toast(msgOf(e)); }
    });
    cd.querySelector("[data-move]")?.addEventListener("click", async () => {
      try {
        const o = await rpc("api_admin_move_options", { p_app: id });
        if (!o.length) return toast("같은 시간(대면이면 같은 권역)에 비어 있는 다른 강사가 없습니다");
        const box = cd.querySelector("[data-movebox]"), sel = box.querySelector("select");
        sel.innerHTML = `<option value="">강사 선택</option>` + o.map((t) => `<option value="${esc(t.teacher_id)}">${esc(t.name)} (담당 ${t.students}명)</option>`).join("");
        box.hidden = false;
        sel.onchange = async () => { if (!sel.value) return; try { const r = await rpc("api_admin_move", { p_app: id, p_teacher: sel.value }); toast(`${r.teacher_name} 강사로 옮겼습니다`); vManage(); } catch (e) { toast(msgOf(e)); } };
      } catch (e) { toast(msgOf(e)); }
    });
    const cx = cd.querySelector("[data-cancel]");
    if (cx) cx.onclick = async () => {
      if (cx.dataset.arm !== "1") { cx.dataset.arm = "1"; cx.textContent = "한 번 더 누르면 해제"; return; }
      try { await rpc("api_admin_cancel", { p_app: id }); toast("취소하고 시간을 해제했습니다"); vManage(); } catch (e) { toast(msgOf(e)); }
    };
  });
}
function csv() {
  const C = [["신청일", (a) => a.created_at], ["상태", (a) => (STATUS[a.status] || {}).l], ["수강생", (a) => a.student_name], ["보호자", (a) => a.guardian_name], ["연락처", (a) => a.phone], ["단지", (a) => a.complex], ["동", (a) => a.dong],
    ["반", (a) => a.class_name], ["악기", (a) => a.instrument], ["결제", (a) => a.pay_name], ["금액", (a) => a.amount], ["레슨시간", (a) => a.slot_label], ["주기", (a) => (a.weekly ? "매주" : "격주")], ["수업 방식", (a) => modeLabel(a.offline_per_month, a.venue_name, a)], ["권역", (a) => a.region_name || ""], ["대면 장소", (a) => a.venue_name || ""], ["강사", (a) => a.teacher_name], ["강사 선택", (a) => (a.chosen_teacher ? "수강생 선택" : "자동")], ["운영메모", (a) => a.admin_memo]];
  const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [C.map((c) => c[0]).join(",")].concat(adminApps.map((a) => C.map((c) => cell(c[1](a))).join(",")));
  const blob = new Blob(["﻿" + rows.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `레슨신청_${new Date().toLocaleDateString("sv")}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------------- 관리: 강사 랭킹 ---------------- */
async function vRank(editId) {
  if (editId !== undefined) {
    let d = null;
    if (editId) { try { d = await rpc("api_admin_teacher_detail", { p_teacher: editId }); } catch (e) { return toast(msgOf(e)); } }
    loadTEdit(d, true);
    $("#app").innerHTML = `<section class="hero"><small>디렉터 전용</small><h1>${d ? `${esc(d.name)} 프로필·시간표 수정` : "강사 직접 추가"}</h1><p>이력·사진·시간표를 디렉터가 대신 입력하고 언제든 고칠 수 있습니다. 「강사 로그인 이메일」을 넣어 두면 강사가 로그인해 직접 고칠 수도 있습니다. 직접 추가한 강사는 자동 승인됩니다.</p><p><button class="btn g sm" id="back" type="button">← 랭킹으로</button></p></section>${editorHTML()}`;
    $("#back").onclick = () => vRank();
    bindEditor(async (p) => rpc("api_admin_save_teacher", { p_teacher: editId || null, p }), () => vRank());
    return;
  }
  $("#app").innerHTML = `<p class="note">불러오는 중…</p>`;
  let T; try { T = await rpc("api_admin_teachers"); } catch (e) { $("#app").innerHTML = `<div class="banner bad">${esc(msgOf(e))}</div>`; return; }
  if (cur() !== "ranking") return;
  const R = T.filter((t) => t.approved), P = T.filter((t) => !t.approved);
  $("#app").innerHTML = `<section class="hero"><small>디렉터 전용</small><h1>강사 랭킹</h1><p>포인트 = 평점 × 20 + 담당 수강생 × 5. 신청이 들어오면 그 시간에 비어 있고 정원이 남은 강사 중 포인트가 높은 순서로 자동 배정됩니다.</p>
  <p><button class="btn p sm" id="addT" type="button">강사 직접 추가</button></p></section>
  ${R.length ? `<div class="scroll"><table class="stack-t"><thead><tr><th>순위</th><th>강사</th><th>악기</th><th class="r">평점(1–5)</th><th class="r">정원</th><th class="r">담당</th><th class="r">포인트</th><th></th></tr></thead><tbody>
   ${R.map((t) => `<tr data-t="${esc(t.id)}"><td data-l="순위"><span class="rank">${t.rank_no}</span></td><td data-l="강사"><b>${esc(t.name)}</b><br><span class="note">${esc(t.intro || "")}</span></td><td data-l="악기">${esc((t.instruments || []).join(", "))}</td>
    <td class="r" data-l="평점"><input type="number" min="1" max="5" step="0.1" value="${t.rating}" data-k="rating" aria-label="평점" style="width:84px"></td>
    <td class="r" data-l="정원"><input type="number" min="1" max="100" step="1" value="${t.capacity}" data-k="capacity" aria-label="정원" style="width:76px"></td>
    <td class="r num" data-l="담당">${t.students}</td><td class="r num" data-l="포인트"><b>${t.points}</b></td>
    <td data-l=""><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn g sm" data-edit type="button">프로필·시간표 수정</button><button class="btn x sm" data-off type="button">승인 해제</button></div></td></tr>`).join("")}</tbody></table></div>`
   : `<div class="empty"><b>승인된 강사가 없습니다</b><span>아래 승인 대기 강사를 승인하거나 직접 추가하세요.</span></div>`}
  <div class="sec"><h2>승인 대기 ${P.length}명</h2><span class="note">강사가 ‘강사 시간표’ 탭에서 저장하면 여기에 나타납니다</span></div>
  ${P.length ? `<div class="list">${P.map((t) => `<article class="card" data-t="${esc(t.id)}"><div class="ch"><h3>${esc(t.name)}</h3><span class="pill t-warn">승인 대기</span><span class="m">주 ${t.open_slots}칸 가능</span></div>
   <p class="note">${esc((t.instruments || []).join(", "))}${t.intro ? " · " + esc(t.intro) : ""}</p><div style="display:flex;gap:8px"><button class="btn p sm" data-on type="button">승인</button><button class="btn g sm" data-edit type="button">프로필 보기·수정</button></div></article>`).join("")}</div>` : `<p class="note">대기 중인 강사가 없습니다.</p>`}`;
  $("#addT").onclick = () => vRank(null);
  document.querySelectorAll("[data-t]").forEach((r) => {
    const id = r.dataset.t, up = async (m, msg) => { try { await rpc("api_admin_update_teacher", { p_teacher: id, p_approved: m.approved ?? null, p_rating: m.rating ?? null, p_capacity: m.capacity ?? null }); toast(msg); vRank(); } catch (e) { toast(msgOf(e)); } };
    r.querySelectorAll("input[data-k]").forEach((i) => (i.onchange = () => up({ [i.dataset.k]: Math.max(1, Number(i.value) || 1) }, "저장했습니다")));
    r.querySelector("[data-edit]")?.addEventListener("click", () => vRank(id));
    r.querySelector("[data-off]")?.addEventListener("click", () => up({ approved: false }, "승인을 해제했습니다. 기존 예약은 유지됩니다"));
    r.querySelector("[data-on]")?.addEventListener("click", () => up({ approved: true }, "승인했습니다"));
  });
}

/* ---------------- 관리: 레슨비·손익 ---------------- */
async function vPricing() {
  $("#app").innerHTML = `<p class="note">불러오는 중…</p>`;
  let k; try { [catalog, k] = await Promise.all([rpc("api_catalog"), rpc("api_admin_kpi")]); } catch (e) { $("#app").innerHTML = `<div class="banner bad">${esc(msgOf(e))}</div>`; return; }
  if (cur() !== "pricing") return;
  const P = JSON.parse(JSON.stringify(catalog)), F = { ...k.finance };
  const inp = (g, i, key, v, t, ex = "") => `<input type="${t}" data-g="${g}" data-i="${i}" data-k="${key}" value="${esc(v)}" ${ex} aria-label="${key}">`;
  $("#app").innerHTML = `<section class="hero"><small>디렉터 전용</small><h1>레슨비·손익 설정</h1><p>저장하면 신청 화면 가격과 운영 현황의 손익 계산이 즉시 바뀝니다. 이미 접수된 신청 금액은 바뀌지 않습니다.</p></section>
  <div class="sec"><h2>반별 단가</h2></div><div class="scroll"><table><thead><tr><th>반</th><th>대상</th><th class="r">시간(분)</th><th class="r">회당 단가(원)</th></tr></thead><tbody>
  ${P.classes.map((c, i) => `<tr><td>${inp("classes", i, "name", c.name, "text")}</td><td>${inp("classes", i, "target", c.target, "text")}</td><td class="r">${inp("classes", i, "minutes", c.minutes, "number", 'min="10" step="5" style="width:90px"')}</td><td class="r">${inp("classes", i, "unit_price", c.unit_price, "number", 'min="0" step="1000" style="width:130px"')}</td></tr>`).join("")}</tbody></table></div>
  <div class="sec"><h2>월 레슨 횟수 플랜</h2><span class="note">월 2회 = 격주 1칸 · 월 4회 = 매주 1칸 · 월 8회 = 매주 2칸</span></div><div class="scroll"><table><thead><tr><th>플랜</th><th>표기</th><th class="r">월 횟수</th><th class="r">할인율(%)</th></tr></thead><tbody>
  ${P.plans.map((p, i) => `<tr><td>${inp("plans", i, "name", p.name, "text")}</td><td>${inp("plans", i, "tempo", p.tempo || "", "text")}</td><td class="r">${inp("plans", i, "monthly_count", p.monthly_count, "number", 'min="2" max="20" step="2" style="width:80px"')}</td><td class="r">${inp("plans", i, "discount", Math.round(p.discount * 1000) / 10, "number", 'data-pct min="0" max="50" step="0.5" style="width:80px"')}</td></tr>`).join("")}</tbody></table></div>
  <div class="sec"><h2>쿠폰(회차권)</h2><span class="note">쿠폰 수강생도 매주 1칸을 고정 배정합니다</span></div><div class="scroll"><table><thead><tr><th>쿠폰</th><th class="r">횟수</th><th class="r">할인율(%)</th><th class="r">유효기간(일)</th></tr></thead><tbody>
  ${P.coupons.map((c, i) => `<tr><td>${inp("coupons", i, "name", c.name, "text")}</td><td class="r">${inp("coupons", i, "lesson_count", c.lesson_count, "number", 'min="1" step="1" style="width:80px"')}</td><td class="r">${inp("coupons", i, "discount", Math.round(c.discount * 1000) / 10, "number", 'data-pct min="0" max="50" step="0.5" style="width:80px"')}</td><td class="r">${inp("coupons", i, "valid_days", c.valid_days, "number", 'min="7" step="1" style="width:90px"')}</td></tr>`).join("")}</tbody></table></div>
  <div class="sec"><h2>손익 가정</h2><span class="note">엑셀 ‘가정’ 시트와 같은 항목</span></div>
  <div class="g2" style="max-width:860px">
   <label class="field"><span>월 고정비 (원)</span><input type="number" id="f-fixed_cost" min="0" step="10000" value="${F.fixed_cost}"></label>
   <label class="field"><span>강사 지급률 (%)</span><input type="number" id="f-tutor_rate" min="0" max="95" step="0.5" value="${Math.round(F.tutor_rate * 1000) / 10}"></label>
   <label class="field"><span>결제수수료 (%)</span><input type="number" id="f-pg_rate" min="0" max="20" step="0.1" value="${Math.round(F.pg_rate * 1000) / 10}"></label>
   <label class="field"><span>아파트너 배분 (%)</span><input type="number" id="f-aptner_share" min="0" max="80" step="1" value="${Math.round(F.aptner_share * 1000) / 10}"></label>
   <label class="field"><span>강사 기본 정원 (명)</span><input type="number" id="f-default_capacity" min="1" max="100" step="1" value="${F.default_capacity}"></label>
   <label class="field"><span>온라인 전용 레슨 가격 비율 (%)</span><input type="number" id="f-online_ratio" min="30" max="100" step="5" value="${Math.round((F.online_ratio ?? 0.7) * 100)}"></label></div>
  <p class="note" style="margin-top:10px">고정비 프리셋: <button class="btn g sm" type="button" data-fx="4000000">대표 인건비 300만 + 마케팅 100만</button> <button class="btn g sm" type="button" data-fx="4450000">매니저 1명 (445만)</button></p>
  <div style="display:flex;gap:10px;margin-top:20px;flex-wrap:wrap"><button class="btn p" id="ps" type="button">설정 저장</button><button class="btn g" id="pr" type="button">되돌리기</button></div>
  <div class="sec"><h2>권역·대면 장소</h2><span class="note">수강생은 권역과 장소를 고르고, 그 권역을 맡는 강사만 배정됩니다. 지우는 대신 ‘사용’을 끄세요.</span></div>
  <div id="places"><p class="note">불러오는 중…</p></div>`;
  loadPlaces();
  document.querySelectorAll("input[data-g]").forEach((i) => (i.oninput = () => {
    const o = P[i.dataset.g][+i.dataset.i], key = i.dataset.k;
    if (i.type === "number") { let v = parseFloat(i.value); if (!isFinite(v) || v < 0) v = 0; o[key] = i.hasAttribute("data-pct") ? Math.min(v, 89) / 100 : v; } else o[key] = i.value;
  }));
  document.querySelectorAll("[data-fx]").forEach((b) => (b.onclick = () => { $("#f-fixed_cost").value = b.dataset.fx; toast("저장해야 반영됩니다"); }));
  $("#pr").onclick = vPricing;
  $("#ps").onclick = async () => {
    const num = (id) => parseFloat($("#f-" + id).value);
    try {
      await rpc("api_admin_save_pricing", { p: { classes: P.classes, plans: P.plans, coupons: P.coupons } });
      await rpc("api_admin_save_finance", { p: { fixed_cost: Math.round(num("fixed_cost")), tutor_rate: num("tutor_rate") / 100, pg_rate: num("pg_rate") / 100, aptner_share: num("aptner_share") / 100, default_capacity: Math.round(num("default_capacity")), online_ratio: num("online_ratio") / 100 } });
      catalog = await rpc("api_catalog"); toast("설정을 저장했습니다");
    } catch (e) { toast(msgOf(e) + " (입력값 범위를 확인해 주세요)"); }
  };
}

/* ---------------- 강사 찾기 (Lessonface식 공개 프로필) ---------------- */
const tf = { inst: "", region: "" };
const hue = (t) => [...String(t)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const ava = (name, big, photo) => photo && /^(https:\/\/|img\/)/.test(photo) ? `<img class="ava${big ? " big" : ""}" src="${esc(photo)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:this.className,textContent:'${esc(String(name).slice(0, 1))}'}))">`
  : `<span class="ava${big ? " big" : ""}" style="--h:${hue(name)}" aria-hidden="true">${esc(String(name).replace(/\s*\(데모\)/, "").slice(0, 1))}</span>`;
/* 평점은 수강생 후기가 아니라 관리자가 넣는 배정용 숫자이고, 랭킹도 그 숫자로 계산한다.
   실제 후기를 받기 전까지 손님 화면(강사 찾기·프로필)에는 평점·랭킹·수강생 수를 보이지 않는다. 후기 평점이 생기면 true로 바꾼다. */
const RATING_FROM_REVIEWS = false;
const rated = (t) => RATING_FROM_REVIEWS ? `${stars(t.rating)}<span class="note">랭킹 ${t.rank}위 · 수강생 ${t.students}명</span>` : "";
const stars = (r) => `<span class="star num">★ ${Number(r).toFixed(1)}</span>`;
/* 이력 형식: [학력]·[수상]처럼 대괄호 제목으로 구분, 항목은 줄마다 · 로 시작. [추천사]는 인용문으로 표시 */
function parseBio(b) {
  const secs = [], top = { title: "", items: [], paras: [] }; let cur = top, quote = null;
  for (const raw of String(b || "").split(/\r?\n/)) {
    const l = raw.trim(); if (!l) continue;
    const h = l.match(/^\[(.+)\]$/);
    if (h) { cur = { title: h[1].trim(), items: [], paras: [] }; secs.push(cur); continue; }
    if (/^[“"]/.test(l) && (cur.title === "추천사" || !quote)) { quote = { text: l.replace(/^[“"]|[”"]$/g, ""), by: "" }; continue; }
    if (/^[—–-]{1,2}\s/.test(l) && quote && !quote.by) { quote.by = l.replace(/^[—–-]{1,2}\s*/, ""); continue; }
    if (/^[·•\-*]\s*/.test(l)) cur.items.push(l.replace(/^[·•\-*]\s*/, ""));
    else (cur.title === "추천사" ? top : cur).paras.push(l);
  }
  return { top, quote, secs: secs.filter((x) => x.title !== "추천사" && (x.items.length || x.paras.length)) };
}
const hlChips = (intro, n = 9) => String(intro || "").split("|").map((x) => x.trim()).filter(Boolean).slice(0, n).map((x) => `<span class="hl">${esc(x)}</span>`).join("");
function bioHTML(b) {
  const { top, quote, secs } = parseBio(b);
  if (!secs.length && !quote) return b ? `<p class="bio">${esc(b)}</p>` : "";
  const sec = (x) => `<section class="bsec${x.title === "학력" ? " edu" : ""}${x.title === "현재" ? " now" : ""}"><h3>${esc(x.title)}</h3>
    ${x.paras.map((p) => `<p>${esc(p)}</p>`).join("")}${x.items.length ? `<ul>${x.items.map((i) => { const m = i.match(/^([^:：]{1,12})[:：]\s*(.+)$/); return `<li>${m ? `<b>${esc(m[1])}</b> ${esc(m[2])}` : esc(i)}</li>`; }).join("")}</ul>` : ""}</section>`;
  const now = secs.find((x) => x.title === "현재"), rest = secs.filter((x) => x !== now);
  return `${quote ? `<blockquote class="quote"><p>${esc(quote.text)}</p>${quote.by ? `<cite>— ${esc(quote.by)}</cite>` : ""}</blockquote>` : ""}
    ${top.paras.map((p) => `<p class="bio">${esc(p)}</p>`).join("")}
    ${now ? sec(now) : ""}<div class="bgrid">${rest.map(sec).join("")}</div>`;
}
async function vTeachers() {
  $("#app").innerHTML = `<section class="hero"><small>강사 찾기</small><h1>나에게 맞는 선생님을 직접 고르세요</h1>
   <p>예원·예고와 국내외 음대를 거친 연주자·교수진이 댁으로 찾아가 1:1로 가르칩니다. 디렉터가 경력과 시범 레슨을 확인한 선생님만 등록되며, 매주 정해진 시간에는 선생님의 보너스 Zoom이 열립니다.</p></section>
   <div id="tfBar" class="toolbar"></div><div id="tList"><p class="note">불러오는 중…</p></div>`;
  let T;
  try { [T] = await Promise.all([rpc("api_teachers_public"), catalog ? null : rpc("api_catalog").then((c) => (catalog = c))]); }
  catch (e) { $("#tList").innerHTML = `<div class="banner bad">${missingFn(e) ? "강사 찾기는 서버 업데이트(sql/11_showcase.sql) 후 열립니다." : esc(msgOf(e))}</div>`; return; }
  const draw = () => {
    const insts = [...new Set(T.flatMap((t) => t.instruments || []))];
    const regs = [...new Set(T.flatMap((t) => t.regions || []))];
    $("#tfBar").innerHTML = `<div class="chips">${["", ...insts].map((i) => `<button type="button" class="fc" aria-pressed="${tf.inst === i}" data-i="${esc(i)}">${i ? esc(i) : "전체 악기"}</button>`).join("")}</div>
      ${regs.length ? `<select id="tfR" aria-label="대면 권역" style="max-width:220px"><option value="">대면 권역 전체</option>${regs.map((r) => `<option ${tf.region === r ? "selected" : ""}>${esc(r)}</option>`).join("")}</select>` : ""}`;
    const L = T.filter((t) => (!tf.inst || (t.instruments || []).includes(tf.inst)) && (!tf.region || (t.regions || []).includes(tf.region)));
    const minP = Math.min(...(catalog?.classes || [{ unit_price: 0 }]).map((c) => c.unit_price));
    $("#tList").innerHTML = L.length ? `<div class="tgrid">${L.map((t) => `<a class="tcard" href="#t/${esc(t.id)}">
        <div class="ch">${ava(t.name, false, t.photo_url)}<div><h3>${esc(t.name)}</h3><span class="note">${(t.instruments || []).map(esc).join(" · ")}</span></div></div>
        ${rated(t) && `<div class="ch">${rated(t)}</div>`}
        <div class="hls">${hlChips(t.intro, 3)}</div>
        ${(() => { const n = parseBio(t.bio).secs.find((x) => x.title === "현재"); return n && n.items[0] ? `<p class="tintro">현재 ${esc(n.items[0])}</p>` : ""; })()}
        <div class="ch">${(t.regions || []).length ? `<span class="pill t-info">방문 ${esc(t.regions.join(", "))}</span>` : `<span class="pill t-mu">방문 권역 준비 중</span>`}
          ${bonusText(t.bonus_codes) ? `<span class="pill t-ac">보너스 Zoom</span>` : ""}
          ${t.full ? `<span class="pill t-warn">정원 마감</span>` : t.free_slots ? `<span class="pill t-ok">빈 시간 ${t.free_slots}칸</span>` : `<span class="pill t-mu">시간표 준비 중</span>`}</div>
        <div class="tfoot"><span class="num">회당 ${won(minP)}~</span><span class="btn g sm">프로필 보기</span></div></a>`).join("")}</div>`
      : `<div class="empty"><b>조건에 맞는 강사가 없습니다</b><span>다른 악기나 권역을 골라 보세요.</span></div>`;
    document.querySelectorAll("#tfBar .fc").forEach((b) => (b.onclick = () => { tf.inst = b.dataset.i; draw(); }));
    const r = $("#tfR"); if (r) r.onchange = () => { tf.region = r.value; draw(); };
  };
  draw();
}
async function vTProfile() {
  const id = location.hash.slice(3);
  $("#app").innerHTML = `<p class="note">불러오는 중…</p>`;
  let t;
  try { [t] = await Promise.all([rpc("api_teacher_public", { p_teacher: id }), catalog ? null : rpc("api_catalog").then((c) => (catalog = c))]); }
  catch (e) { $("#app").innerHTML = `<div class="banner bad">${esc(msgOf(e))}</div>`; return; }
  if (!t) { $("#app").innerHTML = `<div class="empty"><b>강사를 찾을 수 없습니다</b><a class="btn g sm" href="#teachers">강사 목록으로</a></div>`; return; }
  // 시간표와 방문 권역이 모두 있어야 이 선생님을 지정해 신청할 수 있다. 하나라도 없으면 악기만 골라 신청으로 보낸다
  const bookable = !!t.free_slots && (t.regions || []).length > 0, inst = (t.instruments || [])[0] || "";
  openTimes[t.id] = (t.free || []).slice().sort((a, b) => a - b);
  const byDay = (L, f) => DAYS.map((d, i) => [d, L.filter((k) => Math.floor(k / 100) === i)]).filter((x) => x[1].length).map(([d, ks]) => `<div class="tday"><b>${d}</b><div class="chips">${ks.map(f).join("")}</div></div>`).join("");
  const free = new Set(t.free || []), half = new Set(t.half || []), sur = Number(catalog.offline_surcharge) || 0, p4 = plan("p4");
  $("#app").innerHTML = `<p><a href="#teachers" class="note">← 강사 목록</a></p>
  <section class="profile">${ava(t.name, true, t.photo_url)}<div><small class="note">${(t.instruments || []).map(esc).join(" · ")}</small><h1>${esc(t.name)}</h1>
    <div class="ch">${rated(t)}${(t.regions || []).length ? `<span class="pill t-info">방문 가능: ${esc(t.regions.join(", "))}</span>` : `<span class="pill t-mu">방문 권역 준비 중</span>`}
    ${bonusText(t.bonus_codes) ? `<span class="pill t-ac">보너스 Zoom 매주 ${esc(bonusText(t.bonus_codes, t.bonus_minutes))}</span>` : ""}</div>
    <div class="hls">${hlChips(t.intro)}</div>
    <div class="ch">${t.full ? `<span class="pill t-warn">정원이 찼습니다</span>` : `<button class="btn p" type="button" id="pick">${bookable ? "이 선생님으로" : esc(inst)} 체험 수업 신청</button>`}<a class="btn g" href="#concerts">정기 연주회 보기</a></div>
    ${t.full ? "" : `<p class="note">체험비는 실비이며, 정규 등록하면 수업료에서 차감합니다.</p>`}</div></section>
  ${!t.full && free.size ? `<section class="times" aria-labelledby="timesH"><h2 id="timesH">비어 있는 시간</h2><p class="note">누르면 ${esc(t.name)} 선생님과 그 시간이 신청서에 담깁니다. 매주 같은 시간 기준입니다.</p>
    ${byDay(openTimes[t.id], (k) => `<button type="button" class="chip" data-time="${k}" aria-label="${slotLabel(k)}에 체험 수업 신청">${k % 100}:00</button>`)}</section>` : ""}
  ${t.bio ? `<div class="sec"><h2>프로필</h2></div><div class="biobox">${bioHTML(t.bio)}</div>` : ""}
  <div class="two" style="margin-top:28px"><div><div class="sec"><h2>레슨비</h2><span class="note">${esc(p4.name)} 월 ${p4.monthly_count}회 기준</span></div>
    <div class="scroll"><table><thead><tr><th>반</th><th class="r">회당</th><th class="r">월 ${p4.monthly_count}회</th></tr></thead><tbody>
    ${catalog.classes.map((c) => `<tr><td>${esc(c.name)} · ${c.minutes}분</td><td class="r num">${won(c.unit_price)}</td><td class="r num">${won(c.unit_price * p4.monthly_count * (1 - disc(p4)))}</td></tr>`).join("")}</tbody></table></div>
    <p class="note">방문 레슨 기준이며 출장비가 포함된 금액입니다. 첫 레슨은 체험레슨(실비, 정규 등록 시 차감)이고, 수강생은 선생님의 보너스 Zoom에 무료로 참여할 수 있습니다.</p></div>
   ${!t.full && free.size && !half.size ? "" : `<div><div class="sec"><h2>레슨 가능 시간</h2><span class="note">이번 주 기준 빈 시간</span></div>
    ${free.size || half.size ? grid((k) => `<div class="cell ${free.has(k) ? "open" : half.has(k) ? "half" : ""}">${free.has(k) ? "가능" : half.has(k) ? "격주만" : ""}</div>`, "pgv")
      : `<div class="gempty"><b>레슨 시간표를 준비하고 있습니다</b><span>선생님이 가능한 시간을 올리면 이곳에 표시됩니다.</span></div>`}
    <div class="legend"><span><i style="background:color-mix(in srgb,var(--ok) 30%,transparent)"></i>매주 가능</span><span><i style="background:var(--ink)"></i>격주만 가능</span></div></div>`}</div>
  ${t.full ? "" : `<div class="mbar off" id="pbar"><span><b>${esc(t.name)}</b>${(t.instruments || []).map(esc).join(" · ")}</span><button class="btn p" type="button" id="pbarB">체험 수업 신청</button></div>`}`;
  const b = $("#pick");
  if (!b) return;
  const start = (time) => {
    if (!(t.instruments || []).includes(form.instrument)) form.instrument = inst;
    form.teacherId = bookable ? t.id : ""; form.slots = bookable && time ? [time] : [];
    if (form.askT !== t.id) form.askSlots = [];
    form.askT = t.id; if (time && !form.askSlots.includes(time)) form.askSlots = [...form.askSlots, time].sort((a, b) => a - b); form.trial = true; picked = true; saveDraft();
    if (bookable) toast(`${t.name.replace(/\s*\(데모\)/, "")} 선생님으로 신청을 시작합니다`);
    else toast(`${t.name.replace(/\s*\(데모\)/, "")} 선생님${time ? ` · ${slotLabel(time)}` : ""}을 문의 내용에 담았습니다`);
    location.hash = "apply";
  };
  b.onclick = $("#pbarB").onclick = () => start();
  document.querySelectorAll("[data-time]").forEach((x) => (x.onclick = () => start(+x.dataset.time)));
  new IntersectionObserver(([x]) => $("#pbar")?.classList.toggle("off", x.isIntersecting)).observe(b);
}

/* ---------------- 정기 연주회 ---------------- */
const fmtDT = (iso) => { const d = new Date(iso); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}(${["일", "월", "화", "수", "목", "금", "토"][d.getDay()]}) ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
let cOpen = null;
async function vConcerts() {
  $("#app").innerHTML = `<section class="hero"><small>정기 연주회</small><h1>배운 곡을 무대에서, 가족과 이웃 앞에서</h1>
   <p>수강생이 한 곡씩 연주하는 정기 발표회입니다. 온라인(Zoom) 음악회는 집에서, 대면 음악회는 단지 인근 공연장에서 열립니다. 관람은 누구나 무료로 신청할 수 있습니다.</p></section><div id="cList" class="list"><p class="note">불러오는 중…</p></div>`;
  let C, apps = [];
  try { [C, apps] = await Promise.all([rpc("api_concerts"), session ? rpc("api_my_applications").catch(() => []) : []]); }
  catch (e) { $("#cList").innerHTML = `<div class="banner bad">${missingFn(e) ? "정기 연주회는 서버 업데이트(sql/11_showcase.sql) 후 열립니다." : esc(msgOf(e))}</div>`; return; }
  const students = [...new Set((apps || []).filter((a) => a.status !== "canceled").map((a) => a.student_name))];
  const now = Date.now();
  const draw = () => {
    $("#cList").innerHTML = C.length ? C.map((c) => {
      const st = new Date(c.starts_at).getTime(), live = now >= st - 30 * 60000 && now <= st + c.duration_min * 60000, past = now > st;
      const joined = (c.mine || []).length > 0, pFull = c.performers >= c.performer_cap, aFull = c.audience >= c.audience_cap;
      const enter = c.kind === "online" ? (joined && c.zoom_url ? (live ? `<a class="btn p" href="${esc(c.zoom_url)}" target="_blank" rel="noopener">음악회 입장 (Zoom)</a>` : `<span class="note">Zoom 입장 버튼은 시작 30분 전부터 열립니다.</span>`) : "")
        : `<a class="btn g sm" target="_blank" rel="noopener" href="https://map.naver.com/p/search/${encodeURIComponent(c.venue_address && !/입력해 주세요/.test(c.venue_address) ? c.venue_address : c.venue_name || "")}">길찾기</a>`;
      return `<article class="card" data-c="${esc(c.id)}"><div class="ch"><span class="pill ${c.kind === "online" ? "t-info" : "t-ac"}">${c.kind === "online" ? "온라인 · Zoom" : "대면"}</span>${!c.open || past ? `<span class="pill t-mu">신청 마감</span>` : ""}<span class="note num">${fmtDT(c.starts_at)} · ${c.duration_min}분</span></div>
        <h3>${esc(c.title)}</h3>${c.description ? `<p>${esc(c.description)}</p>` : ""}
        ${c.kind === "offline" ? `<p class="note">장소: <b>${esc(c.venue_name || "")}</b> ${esc(c.venue_address || "")}</p>` : ""}
        <dl class="facts"><div><dt>연주</dt><dd class="num">${c.performers} / ${c.performer_cap}명</dd></div><div><dt>관람</dt><dd class="num">${c.audience} / ${c.audience_cap}명</dd></div></dl>
        ${(c.program || []).length ? `<details><summary>프로그램 (${c.program.length}곡)</summary><ol class="prog">${c.program.map((x) => `<li><b>${esc(x.name)}</b> <span class="note">${esc(x.instrument)}</span> — ${esc(x.piece)}</li>`).join("")}</ol></details>` : ""}
        ${joined ? `<div class="assign"><span class="note">내 신청</span>${c.mine.map((m) => `<div class="ch"><b>${m.role === "performer" ? "연주" : "관람"} · ${esc(m.name)}</b><span class="note">${m.role === "performer" ? esc(m.piece) : m.guests + "명"}</span>${past ? "" : `<button class="btn x sm" type="button" data-leave="${esc(m.id)}">취소</button>`}</div>`).join("")}</div>` : ""}
        <div class="ch">${enter}${c.open && !past ? `<button class="btn ${students.length ? "p" : "g"} sm" type="button" data-join="performer" ${pFull ? "disabled" : ""}>${pFull ? "연주 마감" : "연주 신청"}</button><button class="btn g sm" type="button" data-join="audience" ${aFull ? "disabled" : ""}>${aFull ? "관람 마감" : "관람 신청"}</button>` : ""}</div>
        ${cOpen && cOpen.id === c.id ? joinForm(cOpen.role, students) : ""}</article>`;
    }).join("") : `<div class="empty"><b>예정된 음악회가 없습니다</b><span>다음 음악회가 열리면 이곳에 공지됩니다.</span></div>`;
    document.querySelectorAll("[data-join]").forEach((b) => (b.onclick = () => {
      if (!session) return needLogin("concerts", "음악회 신청은 로그인 후 할 수 있습니다");
      const id = b.closest("[data-c]").dataset.c;
      if (b.dataset.join === "performer" && !students.length) return toast(MSG.PERFORMER_NEEDS_LESSON);
      cOpen = { id, role: b.dataset.join }; draw(); $("#jName")?.focus();
    }));
    document.querySelectorAll("[data-leave]").forEach((b) => (b.onclick = async () => {
      if (!confirmTwice(b, "정말 취소")) return;
      try { await rpc("api_concert_leave", { p_entry: b.dataset.leave }); toast("신청을 취소했습니다"); vConcerts(); } catch (e) { toast(msgOf(e)); }
    }));
    const f = $("#jForm");
    if (f) {
      $("#jCancel").onclick = () => { cOpen = null; draw(); };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const name = $("#jName").value.trim(), piece = $("#jPiece")?.value.trim() || "", guests = +($("#jGuests")?.value || 1);
        if (!name) return toast("이름을 입력해 주세요");
        if (cOpen.role === "performer" && !piece) return toast(MSG.PIECE_REQUIRED);
        try { await rpc("api_concert_join", { p: { concert_id: cOpen.id, role: cOpen.role, name, piece, guests } }); toast(cOpen.role === "performer" ? "연주 신청이 완료되었습니다" : "관람 신청이 완료되었습니다"); cOpen = null; vConcerts(); }
        catch (err) { toast(msgOf(err)); }
      };
    }
  };
  draw();
}
const confirmTwice = (b, label) => { if (b.dataset.armed) return true; b.dataset.armed = "1"; const o = b.textContent; b.textContent = label + "?"; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = o; } }, 3000); return false; };
function joinForm(role, students) {
  return `<form id="jForm" class="panel stack" novalidate><b>${role === "performer" ? "연주 신청" : "관람 신청"}</b>
    ${role === "performer" ? `<label class="field"><span>연주할 학생</span><select id="jName">${students.map((n) => `<option>${esc(n)}</option>`).join("")}</select></label>
      <label class="field"><span>곡명</span><input type="text" id="jPiece" maxlength="200" placeholder="예: 베토벤 「엘리제를 위하여」"></label>`
    : `<div class="g2"><label class="field"><span>신청자 이름</span><input type="text" id="jName" maxlength="40" placeholder="예: 김하늘"></label>
      <label class="field"><span>관람 인원</span><input type="number" id="jGuests" min="1" max="10" value="1"></label></div>`}
    <div class="ch"><button class="btn p" type="submit">신청</button><button class="btn g" type="button" id="jCancel">닫기</button></div></form>`;
}

/* ---------------- 관리: 음악회 ---------------- */
let cEdit = null;
async function vConcertAdm() {
  $("#app").innerHTML = `<section class="hero"><small>디렉터</small><h1>음악회 관리</h1><p>정기 연주회를 열고, 연주자 순서와 관람 신청을 확인합니다. 온라인 음악회는 디렉터 Zoom 링크를 넣으면 신청자에게만 보입니다.</p></section>
   <div id="caForm"></div><div class="sec"><h2>음악회 목록</h2></div><div id="caList" class="list"><p class="note">불러오는 중…</p></div>`;
  let L;
  try { [L] = await Promise.all([rpc("api_admin_concerts"), catalog ? null : rpc("api_catalog").then((c) => (catalog = c))]); }
  catch (e) { $("#caList").innerHTML = `<div class="banner bad">${missingFn(e) ? "음악회 관리는 서버 업데이트(sql/11_showcase.sql) 후 열립니다." : esc(msgOf(e))}</div>`; return; }
  const local = (iso) => { const d = iso ? new Date(iso) : new Date(Date.now() + 14 * 864e5); if (!iso) d.setHours(10, 0, 0, 0); const z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
  const drawForm = () => {
    const c = cEdit || { kind: "online", duration_min: 90, performer_cap: 12, audience_cap: 50, open: true };
    $("#caForm").innerHTML = `<form class="panel stack" id="caf" novalidate><b>${c.id ? "음악회 수정" : "새 음악회 열기"}</b>
      <div class="g2"><label class="field"><span>제목</span><input type="text" id="ca-title" value="${esc(c.title || "")}" placeholder="예: 제1회 정기 연주회"></label>
       <label class="field"><span>일시</span><input type="datetime-local" id="ca-at" value="${local(c.starts_at)}"></label></div>
      <div class="seg"><label><input type="radio" name="ca-kind" value="online" ${c.kind === "online" ? "checked" : ""}>온라인 (Zoom)</label><label><input type="radio" name="ca-kind" value="offline" ${c.kind === "offline" ? "checked" : ""}>대면</label></div>
      <div class="g2">${c.kind === "online" ? `<label class="field"><span>Zoom 링크</span><input type="url" id="ca-zoom" value="${esc(c.zoom_url || "")}" placeholder="https://zoom.us/j/…"></label>`
        : `<label class="field"><span>장소</span><select id="ca-venue">${(catalog.venues || []).map((v) => `<option value="${esc(v.id)}" ${c.venue_id === v.id ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select></label>`}
       <label class="field"><span>진행 시간 (분)</span><input type="number" id="ca-dur" min="10" max="300" value="${c.duration_min}"></label></div>
      <div class="g2"><label class="field"><span>연주자 정원</span><input type="number" id="ca-pc" min="1" max="100" value="${c.performer_cap}"></label>
       <label class="field"><span>관람 정원</span><input type="number" id="ca-ac" min="0" max="1000" value="${c.audience_cap}"></label></div>
      <label class="field"><span>소개</span><textarea id="ca-desc" rows="3">${esc(c.description || "")}</textarea></label>
      <label class="check"><input type="checkbox" id="ca-open" ${c.open !== false ? "checked" : ""}><span>신청 받기</span></label>
      <div class="ch"><button class="btn p" type="submit">${c.id ? "저장" : "음악회 열기"}</button>${c.id ? `<button class="btn g" type="button" id="ca-new">새로 만들기</button>` : ""}</div></form>`;
    document.querySelectorAll("input[name=ca-kind]").forEach((r) => (r.onchange = () => { cEdit = { ...grab(), kind: r.value }; drawForm(); }));
    const n = $("#ca-new"); if (n) n.onclick = () => { cEdit = null; drawForm(); };
    $("#caf").onsubmit = async (e) => {
      e.preventDefault();
      const d = grab();
      if (!d.title) return toast("제목을 입력해 주세요");
      try { await rpc("api_admin_save_concert", { p: d }); toast(d.id ? "저장했습니다" : "음악회를 열었습니다"); cEdit = null; vConcertAdm(); } catch (err) { toast(msgOf(err)); }
    };
  };
  const grab = () => ({ id: cEdit?.id || null, title: $("#ca-title").value.trim(), kind: document.querySelector("input[name=ca-kind]:checked").value,
    starts_at: new Date($("#ca-at").value).toISOString(), zoom_url: $("#ca-zoom")?.value.trim() || null, venue_id: $("#ca-venue")?.value || null,
    duration_min: +$("#ca-dur").value, performer_cap: +$("#ca-pc").value, audience_cap: +$("#ca-ac").value, description: $("#ca-desc").value, open: $("#ca-open").checked });
  drawForm();
  $("#caList").innerHTML = L.length ? L.map((c) => `<article class="card"><div class="ch"><span class="pill ${c.kind === "online" ? "t-info" : "t-ac"}">${c.kind === "online" ? "온라인" : "대면"}</span>${c.open ? "" : `<span class="pill t-mu">마감</span>`}<h3>${esc(c.title)}</h3><span class="note num">${fmtDT(c.starts_at)}</span></div>
     <dl class="facts"><div><dt>연주</dt><dd class="num">${c.performers} / ${c.performer_cap}명</dd></div><div><dt>관람</dt><dd class="num">${c.audience} / ${c.audience_cap}명</dd></div><div><dt>장소·링크</dt><dd>${esc(c.kind === "online" ? c.zoom_url || "Zoom 링크 미입력" : c.venue_name || "")}</dd></div></dl>
     ${(c.entries || []).length ? `<div class="scroll"><table><thead><tr><th>구분</th><th>이름</th><th>악기·곡명 / 인원</th><th>연락처</th></tr></thead><tbody>${c.entries.map((x, i) => `<tr><td>${x.role === "performer" ? "연주" : "관람"}</td><td>${esc(x.name)}</td><td>${x.role === "performer" ? esc(`${x.instrument} · ${x.piece}`) : x.guests + "명"}</td><td class="num">${esc(x.phone || "")}</td></tr>`).join("")}</tbody></table></div>` : `<p class="note">아직 신청이 없습니다.</p>`}
     <div class="ch"><button class="btn g sm" type="button" data-edit="${esc(c.id)}">수정</button><button class="btn x sm" type="button" data-del="${esc(c.id)}">삭제</button></div></article>`).join("")
    : `<div class="empty"><b>아직 음악회가 없습니다</b><span>위에서 첫 음악회를 열어 보세요.</span></div>`;
  document.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => { cEdit = L.find((c) => c.id === b.dataset.edit); drawForm(); scrollTo(0, 0); }));
  document.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => { if (!confirmTwice(b, "신청까지 모두 삭제")) return; try { await rpc("api_admin_delete_concert", { p_id: b.dataset.del }); toast("삭제했습니다"); vConcertAdm(); } catch (e) { toast(msgOf(e)); } }));
}

/* ---------------- 관리: 권역·장소 ---------------- */
let PL = null;
async function loadPlaces() {
  try { PL = await rpc("api_admin_places"); } catch (e) { if ($("#places")) $("#places").innerHTML = `<div class="banner bad">${esc(msgOf(e))}</div>`; return; }
  drawPlaces();
}
function drawPlaces() {
  const box = $("#places"); if (!box) return;
  const rOpt = (sel) => PL.regions.map((r, i) => `<option value="${i}" ${sel === i ? "selected" : ""}>${esc(r.name || "(새 권역)")}</option>`).join("");
  const rIdx = (v) => { const i = PL.regions.findIndex((r) => r.id && r.id === v.region_id); return i >= 0 ? i : PL.regions.findIndex((r) => r.name === v.region_name); };
  box.innerHTML = `<div class="two"><div><div class="scroll"><table><thead><tr><th>권역</th><th class="r">강사</th><th class="r">사용</th></tr></thead><tbody>
    ${PL.regions.map((r, i) => `<tr><td><input type="text" data-r="${i}" data-k="name" value="${esc(r.name)}" placeholder="예: 송파·강동" aria-label="권역 이름"></td><td class="r num">${r.teachers ?? 0}명</td><td class="r"><input type="checkbox" data-r="${i}" data-k="active" ${r.active !== false ? "checked" : ""} aria-label="사용"></td></tr>`).join("")}</tbody></table></div>
    <button class="btn g sm" type="button" id="addR" style="margin-top:8px">+ 권역 추가</button></div>
   <div><div class="scroll"><table><thead><tr><th>장소</th><th>주소</th><th>권역</th><th class="r">사용</th></tr></thead><tbody>
    ${PL.venues.map((v, i) => `<tr><td><input type="text" data-v="${i}" data-k="name" value="${esc(v.name)}" placeholder="예: ○○아파트 음악실" aria-label="장소 이름"></td><td><input type="text" data-v="${i}" data-k="address" value="${esc(v.address)}" placeholder="도로명 주소" aria-label="주소"></td><td><select data-v="${i}" data-k="region" aria-label="권역">${rOpt(rIdx(v))}</select></td><td class="r"><input type="checkbox" data-v="${i}" data-k="active" ${v.active !== false ? "checked" : ""} aria-label="사용"></td></tr>`).join("")}</tbody></table></div>
    <button class="btn g sm" type="button" id="addV" style="margin-top:8px" ${PL.regions.length ? "" : "disabled"}>+ 장소 추가</button></div></div>
  <div style="margin-top:14px"><button class="btn p" type="button" id="plSave">권역·장소 저장</button></div>`;
  box.querySelectorAll("[data-r]").forEach((i) => (i.oninput = i.onchange = () => { const r = PL.regions[+i.dataset.r]; if (i.dataset.k === "active") r.active = i.checked; else r.name = i.value; }));
  box.querySelectorAll("[data-v]").forEach((i) => (i.oninput = i.onchange = () => { const v = PL.venues[+i.dataset.v], k = i.dataset.k;
    if (k === "active") v.active = i.checked; else if (k === "region") { const r = PL.regions[+i.value]; v.region_id = r.id || ""; v.region_name = r.name; } else v[k] = i.value; }));
  $("#addR").onclick = () => { PL.regions.push({ id: null, name: "", active: true, teachers: 0 }); drawPlaces(); };
  $("#addV").onclick = () => { const r = PL.regions[0]; PL.venues.push({ id: null, region_id: r.id || "", region_name: r.name, name: "", address: "", active: true }); drawPlaces(); };
  $("#plSave").onclick = async () => {
    if (PL.regions.some((r) => !String(r.name || "").trim()) || PL.venues.some((v) => !String(v.name || "").trim())) return toast("권역과 장소 이름을 모두 입력해 주세요");
    try {
      await rpc("api_admin_save_places", { p: { regions: PL.regions.map((r) => ({ id: r.id, name: r.name.trim(), active: r.active !== false })),
        venues: PL.venues.map((v) => ({ id: v.id, region_id: v.region_id || null, region_name: v.region_name || null, name: v.name.trim(), address: v.address || "", active: v.active !== false })) } });
      catalog = await rpc("api_catalog"); toast("권역·장소를 저장했습니다"); loadPlaces();
    } catch (e) { toast(msgOf(e)); }
  };
}

/* ---------------- 시작 ---------------- */
async function loadMe() { if (!session) { me = { logged_in: false, is_admin: false, is_teacher: false }; return; } try { me = await rpc("api_me"); } catch { me = { logged_in: !!session, is_admin: false, is_teacher: false }; } }
(async function start() {
  $("#siteName").textContent = CFG.SITE_NAME || "Musical Arts Center";
  document.title = CFG.SITE_NAME || document.title;
  // 자리표시용 번호(010-0000-0000)는 신뢰를 깎으므로 실제 번호가 들어오기 전엔 숨김
  $("#foot").textContent = /0000-0000/.test(CFG.CONTACT || "") ? "" : (CFG.CONTACT || "");
  captureRedirect();
  if (!CONFIGURED) return render();
  try { [catalog, , roster] = await Promise.all([rpc("api_catalog"), loadMe(), rpc("api_teachers_public").catch(() => null)]); if (!Array.isArray(roster)) roster = null; }
  catch (e) { chrome(); $("#app").innerHTML = `<div class="banner bad"><b>서버에 연결하지 못했습니다.</b> config.js의 주소·공개 키와 sql/06_web_api.sql 실행 여부를 확인해 주세요. (${esc(msgOf(e))})</div>`; return; }
  render();
})();
})();
