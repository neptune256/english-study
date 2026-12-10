import { db, today, addDays, REMOTE } from "./db.js";
import { typeStats, PASSAGES_PER_DAY, GRAMMAR, DEEP } from "./planner.js";
import { recall, masteryLabel, isDue, MASTERED_DAYS } from "./memory.js";

const DAY = new URLSearchParams(location.search).get("day") || today(); // ?day= to preview another date
let filter = "all";

const $app = document.getElementById("app");
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const CIRCLED = ["①", "②", "③", "④", "⑤"];
const pct = (a, b) => (b ? Math.round((100 * a) / b) + "%" : "–");
const STAGE_KO = {
  recall: "떠올리기", match: "짝 맞추기", listen: "듣고 뜻", synonym: "유의어", usage: "어색한 문장", dictation: "듣고 쓰기", sense: "여러 뜻",
  meaning: "뜻 고르기", word: "단어 고르기", cloze: "빈칸", context: "지문 속 의미", translate: "해석", spell: "철자",
};
const stageKo = (s) => (s?.startsWith("final:") ? "최종 점검(" + (STAGE_KO[s.slice(6)] || s.slice(6)) + ")" : STAGE_KO[s] || s);
const mins = (ms) => Math.max(1, Math.round(ms / 60000)) + "분";

let D;
// 정독 (deep reading): the student's choice instead of the analysis; 2+ wrong of 5 → analysis too.
const DEEP_FAIL = 2;
const deepOf = (d) => (d.summary?.deep?.id ? { ...d.summary.deep, p: D.passageById[d.summary.deep.id], results: d.summary.deep.results || [] } : null);
const deepRight = (dp) => dp.results.filter((r) => r.correct).length;
const deepUsed = () => new Set(D.daily.map((d) => d.summary?.deep?.id).filter(Boolean));

async function load() {
  const [state, daily, events, progress, passages, words, submissions] = await Promise.all([
    db.state(), db.allDaily(), db.events(), db.progress(), db.passages(), db.words(), db.submissions(),
  ]);
  D = {
    state, daily, events, progress, passages, words, submissions,
    wordById: Object.fromEntries(words.map((w) => [w.id, w])),
    passageById: Object.fromEntries(passages.map((p) => [p.id, p])),
  };
  render();
}

function streak() {
  const done = new Set(D.daily.filter((d) => d.reading_done_at).map((d) => d.day));
  let n = 0;
  const d = new Date(today() + "T00:00:00Z");
  if (!done.has(today())) d.setUTCDate(d.getUTCDate() - 1);
  while (done.has(d.toISOString().slice(0, 10))) {
    n++;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return n;
}

function render() {
  const used = new Set(D.daily.flatMap((d) => d.passage_ids));
  const unused = D.passages.filter((p) => !used.has(p.id));
  const poolLeft = unused.filter((p) => p.qtype !== GRAMMAR && p.qtype !== DEEP).length;
  const usedDeep = deepUsed();
  const deepLeft = D.passages.filter((p) => p.qtype === DEEP && !usedDeep.has(p.id)).length;
  const grammarLeft = unused.filter((p) => p.qtype === GRAMMAR).length;
  const daysLeft = Math.min(Math.floor(poolLeft / PASSAGES_PER_DAY), grammarLeft);
  const learned = D.progress.filter((p) => p.learned_on).length;
  const mastered = D.progress.filter((p) => (p.stability ?? 0) >= MASTERED_DAYS).length;
  const due = D.progress.filter((p) => isDue(p, DAY)).length;
  const avgR = learned ? D.progress.filter((p) => p.learned_on).reduce((a, p) => a + recall(p, DAY), 0) / learned : 0;

  const runout = addDays(DAY, daysLeft);
  $app.innerHTML = `
    <header class="top"><h1>학습 대시보드</h1><span class="small"><a href="math-teacher.html${location.search}" class="muted">수학 대시보드 →</a> · <a href="index.html" class="muted">학생 화면 →</a></span></header>
    ${REMOTE ? "" : `<p class="note">로컬 테스트 모드: 이 브라우저에 저장된 기록만 보입니다.</p>`}
    ${Math.floor(poolLeft / PASSAGES_PER_DAY) <= 5 ? `<div class="alert">⚠ 새 <b>독해 지문</b>이 약 <b>${Math.floor(poolLeft / PASSAGES_PER_DAY)}일분</b>(${poolLeft}개) 남았습니다.
      컴퓨터를 켜고 Claude 앱을 열어 두면 저녁 8시 예약 작업이 자동으로 채웁니다.
      바닥나도 앱은 멈추지 않고 예전에 틀린 지문을 다시 냅니다.</div>` : ""}
    ${grammarLeft <= 5 ? `<div class="alert">⚠ 새 <b>어법 문제</b>가 ${grammarLeft}개 남았습니다.
      넣어 두신 모의고사 PDF의 어법 문제(29번)는 모두 만들어서, 자동 보충으로는 더 만들 수 없습니다.
      새 어법 문제가 필요하면 교육청 모의고사(3·7·10월) PDF를 더 넣어 주세요.
      그전까지는 앱이 예전 어법 문제를 틀린 것부터 다시 냅니다 (독해는 영향 없음).</div>` : ""}
    <div class="kpis">
      <div class="kpi lv-ctl">
        <div class="v"><button class="lv-btn" data-d="-0.5" ${D.state.level <= 1 ? "disabled" : ""} aria-label="난이도 낮추기">−</button><span>${D.state.level}</span><button class="lv-btn" data-d="0.5" ${D.state.level >= 5 ? "disabled" : ""} aria-label="난이도 높이기">+</button></div>
        <div class="l">출제 지문 난이도 (1~5)</div>
        <label class="l lv-lock"><input type="checkbox" id="lv-lock" ${D.state.level_locked ? "checked" : ""}/> 고정 <span class="muted">${D.state.level_locked ? "· 자동 조절 꺼짐" : "· 꺼 두면 정답률로 자동 조절"}</span></label>
        <div class="l muted" id="lv-msg"></div>
      </div>
      <div class="kpi"><div class="v">${D.state.word_level}</div><div class="l">단어 수준 (1~5)</div></div>
      <div class="kpi"><div class="v">${streak()}일</div><div class="l">연속 학습</div></div>
      <div class="kpi"><div class="v">${learned}</div><div class="l">외운 단어 · 완전 암기 ${mastered}</div></div>
      <div class="kpi"><div class="v">${learned ? Math.round(avgR * 100) + "%" : "–"}</div><div class="l">외운 단어 평균 기억 확률</div></div>
      <div class="kpi"><div class="v">${due}</div><div class="l">오늘까지 복습할 단어</div></div>
    </div>
    <div class="sec-tools"><button class="btn" id="sec-open">모두 펼치기</button><button class="btn" id="sec-close">모두 접기</button></div>
    ${homeworkSection()}
    <h2>주간 테스트 <span class="muted small">토·일 · 지난주에 배운 단어 (약한 단어 전부 + 나머지 일부) · 객관식</span></h2>
    <div id="weekly">${weeklySection()}</div>

    <h2>지문 창고 <span class="muted small">아직 학생에게 내지 않은 지문 · 매일 독해 ${PASSAGES_PER_DAY}개 + 어법 1개씩 씁니다</span></h2>
    ${stockSection(unused, poolLeft, grammarLeft, daysLeft, runout, deepLeft)}

    <h2>날짜별 기록</h2>
    ${dailyTable()}
    <div id="detail"></div>

    <h2>지문 분석 제출물 <span class="muted small">학생이 올린 PDF (채점 없음)</span></h2>
    ${submissionList()}

    <h2>단어 숙지도 <span class="muted small">기억 확률 = 지금 물어보면 맞힐 확률 추정치. 90% 아래로 떨어지는 날이 복습일입니다.</span></h2>
    <div id="mastery">${masterySection()}</div>

    <h2>유형별 정답률</h2>${typeTable()}

    <h2>지문·정답·풀이 <span class="muted small">(정답은 Claude가 직접 풀어 만든 것입니다. 검증 전 지문은 표시됩니다)</span></h2>
    ${bank()}`;
  makeSections();

  $app.querySelectorAll("tr.click").forEach((tr) =>
    tr.addEventListener("click", () => {
      $app.querySelectorAll("tr.sel").forEach((x) => x.classList.remove("sel"));
      tr.classList.add("sel");
      showDay(tr.dataset.day);
    })
  );
  // A day in the 14-day strip opens that day's detail below the date table.
  $app.querySelectorAll(".hw-dot[data-day]").forEach((b) =>
    b.addEventListener("click", () => {
      if (!D.daily.some((d) => d.day === b.dataset.day)) return;
      $app.querySelectorAll("tr.sel").forEach((x) => x.classList.remove("sel"));
      $app.querySelector(`tr.click[data-day="${b.dataset.day}"]`)?.classList.add("sel");
      const sec = $app.querySelector("#detail")?.closest("details.sec");
      if (sec) sec.open = true; // the day's detail lives in 날짜별 기록
      showDay(b.dataset.day);
      $app.querySelector("#detail")?.scrollIntoView({ behavior: "smooth", block: "start" });
    })
  );
  bindMastery();
  bindWeekly();
  bindLevel();
  $app.querySelectorAll(".open-pdf").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); openPdf(b); }));
  if (D.daily.length) showDay(D.daily[0].day);
}

// ───────────── passage difficulty control ─────────────
// The planner picks passages closest to state.level. The teacher can move it (0.5 steps) and
// lock it; when locked, the end-of-day update in the student app leaves the passage level alone.
let levelMsg = "";
async function saveLevel(patch) {
  const prev = D.state;
  D.state = { ...D.state, ...patch };
  try {
    await db.saveState(D.state);
    levelMsg = "저장했어요 · 내일 내는 지문부터 적용돼요";
  } catch (e) {
    D.state = prev;
    levelMsg = `저장하지 못했어요 (${e.message})`;
  }
  render();
}

function bindLevel() {
  const msg = $app.querySelector("#lv-msg");
  if (msg && levelMsg) msg.textContent = levelMsg;
  levelMsg = "";
  $app.querySelectorAll(".lv-btn").forEach((b) =>
    b.addEventListener("click", () => {
      const level = Math.min(5, Math.max(1, Math.round((D.state.level + Number(b.dataset.d)) * 2) / 2));
      if (level !== D.state.level) saveLevel({ level });
    })
  );
  $app.querySelector("#lv-lock")?.addEventListener("change", (e) => saveLevel({ level_locked: e.target.checked }));
}

// ───────────── foldable sections ─────────────
// Each top-level <h2> and everything after it (until the next <h2>) becomes one <details>
// section. Click the title to fold/unfold; the choice is remembered in this browser.
const SEC_KEY = "teacher:sec:";
const secOpen = (key) => {
  try { return localStorage.getItem(SEC_KEY + key) !== "0"; } catch { return true; }
};
const secRemember = (key, open) => {
  try { localStorage.setItem(SEC_KEY + key, open ? "1" : "0"); } catch { /* storage blocked: not remembered */ }
};

function makeSections() {
  let cur = null;
  for (const el of [...$app.children]) {
    if (el.tagName === "H2") {
      const key = (el.childNodes[0]?.textContent || el.textContent).trim();
      const d = document.createElement("details");
      d.className = "sec";
      d.open = secOpen(key);
      const s = document.createElement("summary");
      el.replaceWith(d);
      s.appendChild(el);
      d.appendChild(s);
      d.addEventListener("toggle", () => secRemember(key, d.open));
      cur = d;
    } else if (cur) cur.appendChild(el);
  }
  const all = (open) => $app.querySelectorAll("details.sec").forEach((d) => (d.open = open));
  $app.querySelector("#sec-open")?.addEventListener("click", () => all(true));
  $app.querySelector("#sec-close")?.addEventListener("click", () => all(false));
}

// ───────────── homework check (did the student do yesterday's / today's work?) ─────────────
/** Each part of a day's work with done/total, and the day's overall status. */
function dayWork(day) {
  const d = D.daily.find((x) => x.day === day);
  if (!d) return { day, opened: false, status: "none", parts: [], ms: 0 };
  const s = d.summary || {};
  const ev = D.events.filter((e) => e.day === day);
  const read = s.readingDone || [];
  // The analysis covers the problems answered wrong; a day with none needs no analysis.
  const readAll = d.passage_ids.every((id) => (s.readingDone || []).find((r) => r.id === id));
  // Only a wrong 독해 answer calls for it: missing just the grammar question skips the last step.
  const qtypeOf = (id) => D.passages.find((p) => p.id === id)?.qtype;
  const readWrong = read.filter((r) => !r.correct && qtypeOf(r.id) !== GRAMMAR);
  const gramOnly = readAll && !readWrong.length && read.some((r) => !r.correct);
  const needsAnalysis = s.analysis || (readAll ? readWrong.length > 0 : d.passage_ids.length > 0);
  const parts = [];
  if (d.review_ids.length) {
    const n = new Set(s.reviewsDone || []).size;
    parts.push({ name: "복습", done: n, total: d.review_ids.length, ok: n >= d.review_ids.length });
  }
  if (d.word_ids.length) {
    const n = (s.wordsDone || []).length;
    const ok = n >= d.word_ids.length && Boolean(s.finalDone);
    parts.push({
      name: "단어 외우기", done: n, total: d.word_ids.length, ok,
      note: n >= d.word_ids.length && !s.finalDone ? "최종 점검 남음" : "",
    });
  }
  if (d.passage_ids.length) {
    const correct = read.filter((r) => r.correct).length;
    parts.push({
      name: "독해 + 어법", done: read.length, total: d.passage_ids.length, ok: read.length >= d.passage_ids.length,
      note: read.length ? `${correct}/${read.length} 정답` : "",
    });
  }
  if (s.weekly) {
    const T = s.weekly, right = T.results.filter((r) => r.ok).length;
    parts.push({
      name: "주간 테스트", done: T.results.length, total: T.ids.length, ok: Boolean(T.done),
      note: T.results.length ? `${right}/${T.results.length} 정답` : "",
    });
  }
  // Last step: the analysis or a 정독 passage (2+ wrong in 정독 → the analysis as well).
  const dp = deepOf(d);
  const deepDone = Boolean(dp?.done), deepBad = deepDone && dp.results.length - deepRight(dp) >= DEEP_FAIL;
  if (dp) parts.push({ name: "정독 지문", done: dp.results.length, total: 5, ok: deepDone, note: deepDone ? `${deepRight(dp)}/${dp.results.length} 정답${deepBad ? " · 분석도 해야 함" : ""}` : "푸는 중" });
  if (s.analysis || deepBad) parts.push({ name: "지문 분석 PDF", done: s.analysis ? 1 : 0, total: 1, ok: Boolean(s.analysis), note: s.analysis ? "제출함" : "" });
  else if (needsAnalysis && !deepDone && !dp) parts.push({ name: "지문 분석 또는 정독", done: 0, total: 1, ok: false, note: readAll ? "" : "독해 후 학생이 고름" });
  else if (!needsAnalysis && readAll && d.passage_ids.length) parts.push({ name: "분석·정독", done: 1, total: 1, ok: true, note: gramOnly ? "어법만 틀려서 쉬는 날 · 수업 때 어법 확인" : "독해·어법 다 맞혀서 쉬는 날 🎉" });
  const started = parts.some((p) => p.done > 0) || ev.length > 0;
  const status = parts.every((p) => p.ok) ? "done" : started ? "part" : "none";
  return { day, opened: true, status, parts, ms: ev.reduce((a, e) => a + (e.ms || 0), 0), analysis: s.analysis };
}

const HW_LABEL = { done: "다 했어요", part: "일부만 했어요", none: "안 했어요" };
const HW_MARK = { done: "✓", part: "◐", none: "✗" };
const weekday = (day) => "일월화수목금토"[new Date(day + "T00:00:00Z").getUTCDay()];
const md = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`;

function homeworkCard(day, title) {
  const w = dayWork(day);
  const isToday = day === DAY;
  // Today is still going: "not yet" instead of "didn't do it".
  const label = isToday && w.status !== "done" ? (w.status === "part" ? "하는 중" : "아직 시작 안 함") : HW_LABEL[w.status];
  const cls = isToday && w.status !== "done" ? "wait" : w.status;
  return `<div class="hw-card hw-${cls}">
    <div class="hw-head">
      <div><div class="hw-title">${title}</div><div class="muted small">${md(day)} (${weekday(day)})</div></div>
      <div class="hw-badge">${isToday && w.status === "none" ? "·" : HW_MARK[w.status]} ${label}</div>
    </div>
    ${w.opened
      ? `<ul class="hw-parts">${w.parts.map((p) => `
          <li class="${p.ok ? "ok" : p.done ? "half" : isToday ? "todo" : "no"}">
            <span class="hw-mk">${p.ok ? "✓" : p.done ? "◐" : isToday ? "·" : "✗"}</span>
            <span class="hw-name">${p.name}</span>
            <span class="hw-num">${p.total > 1 ? `${p.done}/${p.total}` : ""}${p.note ? ` <span class="muted small">${p.note}</span>` : ""}</span>
            ${p.name === "지문 분석 PDF" && w.analysis ? `<button class="btn open-pdf" data-path="${esc(w.analysis.path)}">PDF 열기</button>` : ""}
          </li>`).join("")}</ul>
         <div class="muted small">공부한 시간 약 ${w.ms ? mins(w.ms) : "0분"}</div>`
      : `<p class="muted">${isToday ? "오늘은 아직 앱을 열지 않았어요." : "이날은 앱을 열지 않았어요."}</p>`}
  </div>`;
}

function homeworkSection() {
  const days = Array.from({ length: 14 }, (_, i) => addDays(DAY, i - 13));
  const firstDay = D.daily.map((d) => d.day).sort()[0] || DAY; // before this the app wasn't in use
  const dots = days.map((day) => {
    const w = dayWork(day);
    const pre = day < firstDay;
    const cls = pre ? "pre" : day === DAY && w.status !== "done" ? "wait" : w.status;
    const tip = pre ? "시작 전" : day === DAY && w.status !== "done" ? "오늘 · 진행 중" : HW_LABEL[w.status];
    return `<button class="hw-dot hw-${cls}" ${w.opened ? `data-day="${day}"` : ""} title="${md(day)} ${tip}">
      <span class="hw-dm">${pre ? "–" : day === DAY && w.status === "none" ? "·" : HW_MARK[w.status]}</span><span class="hw-dd">${md(day)}</span><span class="hw-dw">${weekday(day)}</span></button>`;
  });
  const last7 = days.slice(6, 13).filter((d) => d >= firstDay).map(dayWork); // up to 7 days before today
  const full = last7.filter((w) => w.status === "done").length;
  return `<h2 style="margin-top:6px">과제 확인</h2>
    <div class="hw-grid">${homeworkCard(addDays(DAY, -1), "어제")}${homeworkCard(DAY, "오늘")}</div>
    <div class="hw-strip-head muted small">최근 2주 · 지난 ${last7.length}일 중 <b>${full}일</b> 다 했어요 · 날짜를 누르면 그날 기록이 아래에 열립니다</div>
    <div class="hw-strip">${dots.join("")}</div>`;
}

function stockSection(unused, poolLeft, grammarLeft, daysLeft, runout, deepLeft) {
  const learnedIds = new Set(D.progress.filter((p) => p.learned_on).map((p) => p.word_id));
  const basicLeft = D.words.filter((w) => w.voca && !learnedIds.has(w.id)).length;
  const reading = unused.filter((p) => p.qtype !== GRAMMAR && p.qtype !== DEEP);
  const bands = [
    { name: "쉬움 1~1.5", lo: 1, hi: 1.5 }, { name: "보통 2~2.5", lo: 2, hi: 2.5 },
    { name: "어려움 3~3.5", lo: 3, hi: 3.5 }, { name: "최상 4~5", lo: 4, hi: 5 },
  ].map((b) => ({ ...b, n: reading.filter((p) => p.difficulty >= b.lo && p.difficulty <= b.hi).length }));
  const lvl = D.state.level;
  const maxN = Math.max(1, ...bands.map((b) => b.n));
  const types = {};
  for (const p of reading) types[p.qtype] = (types[p.qtype] || 0) + 1;
  const lastAdded = D.passages.map((p) => p.created_at).filter(Boolean).sort().pop();
  const readDays = Math.floor(poolLeft / PASSAGES_PER_DAY);
  return `<div class="stock">
    <div class="kpi ${readDays <= 5 ? "warn" : ""}"><div class="v">${poolLeft}개</div><div class="l">남은 독해 지문 · ${readDays}일분</div></div>
    <div class="kpi ${grammarLeft <= 5 ? "warn" : ""}"><div class="v">${grammarLeft}개</div><div class="l">남은 어법 문제 · ${grammarLeft}일분</div></div>
    <div class="kpi ${basicLeft < 30 ? "warn" : ""}"><div class="v">${basicLeft}개</div><div class="l">남은 기본 단어 (수능필수 5000) · 하루 10개</div></div>
    <div class="kpi ${deepLeft <= 1 ? "warn" : ""}"><div class="v">${deepLeft}개</div><div class="l">남은 정독 지문 · 학생이 고를 때만 씀 (5개씩 보충)</div></div>
    <div class="kpi ${daysLeft <= 5 ? "warn" : ""}"><div class="v">${runout.slice(5).replace("-", "/")}</div><div class="l">예상 소진일 (매일 공부할 때)</div></div>
    <div class="kpi"><div class="v">${D.passages.length}개</div><div class="l">전체 보유${lastAdded ? ` · 최근 보충 ${new Date(lastAdded).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}` : ""}</div></div>
  </div>
  <div class="two">
    <div class="card"><div class="small muted">남은 독해 지문 난이도 (학생 수준 ${lvl} 구간 강조)</div>
      ${bands.map((b) => `<div class="band ${lvl >= b.lo - 0.5 && lvl <= b.hi + 0.5 ? "here" : ""}">
        <span class="bn">${b.name}</span>
        <div class="bar-bg"><div class="bar-fg" style="width:${(100 * b.n) / maxN}%"></div></div><b>${b.n}</b></div>`).join("")}
    </div>
    <div class="card"><div class="small muted">남은 독해 지문 유형</div>
      <div class="types">${Object.entries(types).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<span class="pill">${esc(t)} ${n}</span>`).join("") || "<span class='muted'>없음</span>"}</div>
    </div>
  </div>`;
}

const TEST_KO = { meaning: "뜻 고르기", word: "단어 고르기", cloze: "빈칸", synonym: "유의어", sense: "여러 뜻", listen: "듣고 뜻", usage: "어색한 문장" };

/** All weekly tests, newest first: {week (its Saturday), day (set that holds it), T}. */
function weeklyTests() {
  return D.daily
    .filter((d) => d.summary?.weekly)
    .map((d) => ({ week: d.summary.weekly.week || d.day, day: d.day, T: d.summary.weekly }))
    .sort((a, b) => b.week.localeCompare(a.week));
}
const testScore = (T) => {
  const total = T.results.length, right = T.results.filter((r) => r.ok).length;
  return { total, right, p: total ? Math.round((100 * right) / total) : 0 };
};

function weeklySection() {
  const tests = weeklyTests();
  // This weekend's test not taken yet?
  const dow = new Date(DAY + "T00:00:00Z").getUTCDay();
  const sat = dow === 6 ? DAY : dow === 0 ? addDays(DAY, -1) : null;
  const pending = sat && !tests.some((t) => t.week === sat && t.T.done)
    ? `<div class="alert" style="border-color:var(--accent)">이번 주 테스트(${md(sat)} 토)는 아직 ${tests.some((t) => t.week === sat) ? "푸는 중" : "안 봤어요"} · 일요일까지 열려 있어요.</div>` : "";
  if (!tests.length) return pending + `<div class="card muted">아직 본 주간 테스트가 없습니다. 테스트는 매주 토요일에 열리고 일요일까지 볼 수 있습니다.</div>`;

  // How often each word was missed across all tests (for "또 틀림").
  const missCount = {};
  for (const { T } of tests) for (const r of T.results) if (!r.ok) missCount[r.id] = (missCount[r.id] || 0) + 1;

  const latest = tests[0], prev = tests[1];
  const s = testScore(latest.T), ps = prev ? testScore(prev.T) : null;
  const byKind = {};
  for (const r of latest.T.results) {
    const k = (byKind[r.kind] ||= { n: 0, ok: 0 });
    k.n++;
    if (r.ok) k.ok++;
  }
  const wrong = latest.T.results.filter((r) => !r.ok);
  const diff = ps ? s.p - ps.p : null;

  return pending + `
    <div class="card wk-latest">
      <div class="wk-head">
        <div>
          <div class="muted small">최근 테스트 · ${md(latest.week)} 주${latest.T.finished_on && latest.T.finished_on !== latest.week ? ` · ${md(latest.T.finished_on)}(${weekday(latest.T.finished_on)})에 봄` : ""}${latest.T.done ? "" : ` · <span class="x">진행 중 ${s.total}/${latest.T.ids.length}</span>`}</div>
          <div class="wk-score">${s.right}<span class="muted"> / ${s.total}</span> <span class="wk-pct">${s.p}%</span>
            ${diff !== null ? `<span class="small ${diff >= 0 ? "o" : "x"}">지난주 대비 ${diff >= 0 ? "▲" : "▼"} ${Math.abs(diff)}%p</span>` : ""}</div>
        </div>
        <div class="wk-actions">
          <button class="btn" data-copy="${latest.day}">틀린 단어 복사</button>
          <button class="btn primary" data-print="${latest.day}">복습 퀴즈지 인쇄</button>
        </div>
      </div>
      <div class="wk-kinds">${Object.entries(byKind).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n).map(([k, v]) => `
        <div class="band"><span class="bn">${TEST_KO[k] || k}</span>
          <div class="bar-bg"><div class="bar-fg ${v.ok / v.n < 0.6 ? "lv-fading" : ""}" style="width:${(100 * v.ok) / v.n}%"></div></div><b>${v.ok}/${v.n}</b></div>`).join("")}</div>
      ${wrong.length ? `<div class="tbl-wrap"><table>
        <tr><th>#</th><th>틀린 단어 (${wrong.length})</th><th>뜻</th><th>유형</th><th>학생이 고른 답</th><th>정답</th></tr>
        ${wrong.map((r, i) => {
          const w = D.wordById[r.id];
          const again = missCount[r.id] > 1;
          return `<tr><td class="muted">${i + 1}</td><td><b>${esc(w?.word || r.id)}</b>${again ? ` <span class="pill warn">${missCount[r.id]}번째 틀림</span>` : ""}</td>
            <td class="small">${esc(w?.meaning)}</td><td class="small">${TEST_KO[r.kind] || r.kind}</td>
            <td class="small x">${esc(r.picked || "")}</td><td class="small o">${esc(r.right || "")}</td></tr>`;
        }).join("")}</table></div>` : `<p class="o">틀린 단어 없음 🎉</p>`}
    </div>
    ${tests.length > 1 ? `<div class="tbl-wrap"><table>
      <tr><th>주</th><th>점수</th><th>정답률</th><th>틀린 단어</th><th></th></tr>
      ${tests.map(({ week, day, T }) => {
        const t = testScore(T);
        const miss = T.results.filter((r) => !r.ok).map((r) => D.wordById[r.id]?.word || r.id);
        return `<tr><td>${md(week)} 주</td><td><b>${t.right}/${t.total}</b>${T.done ? "" : ` <span class="pill warn">진행 중</span>`}</td>
          <td><div class="bar-cell"><div class="bar-bg"><div class="bar-fg" style="width:${t.p}%"></div></div>${t.p}%</div></td>
          <td class="small">${esc(miss.join(", ")) || "–"}</td>
          <td style="white-space:nowrap"><button class="btn" data-copy="${day}">복사</button> <button class="btn" data-print="${day}">인쇄</button></td></tr>`;
      }).join("")}</table></div>` : ""}`;
}

function testWrongWords(day) {
  const T = D.daily.find((d) => d.day === day)?.summary.weekly;
  return (T?.results || []).filter((r) => !r.ok).map((r) => D.wordById[r.id]).filter(Boolean);
}

function bindWeekly() {
  $app.querySelectorAll("[data-copy]").forEach((b) =>
    b.addEventListener("click", async () => {
      const words = testWrongWords(b.dataset.copy);
      const text = words.map((w, i) => `${i + 1}. ${w.word} - ${w.meaning}`).join("\n");
      try {
        await navigator.clipboard.writeText(text);
        const t = b.textContent;
        b.textContent = `복사됨 (${words.length}개)`;
        setTimeout(() => (b.textContent = t), 1500);
      } catch {
        prompt("아래 내용을 복사하세요", text);
      }
    })
  );
  $app.querySelectorAll("[data-print]").forEach((b) => b.addEventListener("click", () => printQuiz(b.dataset.print)));
}

/** Review quiz sheet from a test's wrong words: questions (word → meaning, meaning → word), then the answer key. */
function printQuiz(day) {
  const T = D.daily.find((d) => d.day === day)?.summary.weekly;
  const words = testWrongWords(day);
  if (!words.length) return alert("틀린 단어가 없어요.");
  // Half the items ask for the meaning, half for the word, in mixed order.
  const items = words.map((w, i) => ({ w, toKo: i % 2 === 0 })).sort(() => Math.random() - 0.5);
  const sheet = document.createElement("div");
  sheet.className = "print-sheet";
  sheet.innerHTML = `
    <div class="print-bar no-print"><button class="btn primary" id="pq-print">인쇄</button><button class="btn" id="pq-close">닫기</button></div>
    <h1>주간 테스트 복습 퀴즈 · ${md(T?.week || day)} 주 · ${words.length}문제</h1>
    <p class="pg">이름: ____________ &nbsp; 날짜: ____________ &nbsp; 점수: ______ / ${words.length}</p>
    <ol class="pq">${items.map(({ w, toKo }) => `<li>${toKo ? `<b>${esc(w.word)}</b> <span class="pg">(${esc(w.pos)})</span> → 뜻: ______________________` : `${esc(w.meaning)} → 영어: ______________________`}</li>`).join("")}</ol>
    <div class="pq-key">
      <h1>정답</h1>
      <ol class="pq small">${items.map(({ w }) => `<li><b>${esc(w.word)}</b> = ${esc(w.meaning)}</li>`).join("")}</ol>
    </div>`;
  document.body.appendChild(sheet);
  document.body.classList.add("printing");
  const close = () => { sheet.remove(); document.body.classList.remove("printing"); };
  sheet.querySelector("#pq-print").addEventListener("click", () => window.print());
  sheet.querySelector("#pq-close").addEventListener("click", close);
  window.scrollTo(0, 0);
}

function submissionList() {
  if (!D.submissions.length) return `<div class="card muted">아직 제출된 분석이 없습니다.</div>`;
  return `<div class="tbl-wrap"><table>
    <tr><th>날짜</th><th>지문</th><th>학생 정답 여부</th><th>파일</th><th>제출 시각</th><th></th></tr>
    ${D.submissions.map((s) => {
      const p = D.passageById[s.passage_id];
      const d = D.daily.find((x) => x.day === s.day);
      const r = d?.summary.readingDone?.find((x) => x.id === s.passage_id);
      return `<tr>
        <td>${esc(s.day)}</td>
        <td>${esc(p?.source || s.passage_id)} <span class="small muted">${esc(p?.qtype || "")}</span></td>
        <td>${r ? `<span class="ox ${r.correct ? "o" : "x"}">${r.correct ? "O" : "X"}</span>` : "–"}</td>
        <td class="small">${esc(s.file_name || "")} ${s.size ? `(${(s.size / 1048576).toFixed(1)}MB)` : ""}</td>
        <td class="small">${new Date(s.submitted_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</td>
        <td><button class="btn open-pdf" data-path="${esc(s.path)}">PDF 열기</button></td>
      </tr>`;
    }).join("")}</table></div>`;
}

async function openPdf(btn) {
  // Open the tab right away (inside the click) so it isn't blocked, then fill it.
  const w = window.open("", "_blank");
  btn.disabled = true;
  try {
    const blob = await db.analysisFile(btn.dataset.path);
    if (!blob) {
      w?.close();
      alert("로컬 테스트 모드에서는 파일이 저장되지 않아요.");
      return;
    }
    const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
    if (w) w.location.href = url;
    else location.href = url;
  } catch (e) {
    w?.close();
    alert(e.message);
  } finally {
    btn.disabled = false;
  }
}

// ───────────── word mastery ─────────────
const LABEL_ORDER = ["fading", "due", "fresh", "solid", "mastered"];
const LABEL_TEXT = { fading: "잊는 중", due: "복습 필요", fresh: "익히는 중", solid: "탄탄", mastered: "완전 암기" };

function wordRows() {
  const wrongBy = {}, msBy = {};
  for (const e of D.events) {
    if (!e.word_id) continue;
    if (!e.correct) wrongBy[e.word_id] = (wrongBy[e.word_id] || 0) + 1;
    if (e.kind === "drill" && e.first_try && e.ms) (msBy[e.word_id] ||= []).push(e.ms);
  }
  return D.progress
    .filter((p) => p.learned_on)
    .map((p) => {
      const ms = msBy[p.word_id] || [];
      return {
        p, w: D.wordById[p.word_id], R: recall(p, DAY), label: masteryLabel(p, DAY),
        wrong: wrongBy[p.word_id] || 0, avgMs: ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : null,
      };
    })
    .sort((a, b) => a.R - b.R);
}

function masterySection() {
  const rows = wordRows();
  if (!rows.length) return `<div class="card muted">아직 외운 단어가 없습니다.</div>`;
  const count = Object.fromEntries(LABEL_ORDER.map((k) => [k, rows.filter((r) => r.label.key === k).length]));
  // Reviews coming up over the next 14 days.
  const ahead = Array.from({ length: 14 }, (_, i) => {
    const d = addDays(DAY, i);
    const n = D.progress.filter((p) => p.next_review && (i === 0 ? p.next_review <= d : p.next_review === d)).length;
    return { d, n };
  });
  const maxN = Math.max(1, ...ahead.map((a) => a.n));
  const shown = filter === "all" ? rows : rows.filter((r) => r.label.key === filter);
  const dday = (d) => {
    if (!d) return "더 안 봄";
    const n = Math.round((new Date(d) - new Date(DAY)) / 86400000);
    return n <= 0 ? `<b class="x">오늘</b>` : `${d.slice(5)} (D-${n})`;
  };
  return `
    <div class="chips">
      <button class="chip ${filter === "all" ? "on" : ""}" data-f="all">전체 ${rows.length}</button>
      ${LABEL_ORDER.map((k) => `<button class="chip lv-${k} ${filter === k ? "on" : ""}" data-f="${k}">${LABEL_TEXT[k]} ${count[k]}</button>`).join("")}
    </div>
    <div class="card forecast">
      <div class="small muted">앞으로 14일 복습 예정 단어 수</div>
      <div class="fc-row">${ahead.map((a, i) => `
        <div class="fc" title="${a.d}: ${a.n}개">
          <div class="fc-bar"><div style="height:${(100 * a.n) / maxN}%"></div></div>
          <div class="fc-n">${a.n || ""}</div><div class="fc-d">${i === 0 ? "오늘" : a.d.slice(8)}</div>
        </div>`).join("")}</div>
    </div>
    <div class="tbl-wrap"><table>
      <tr><th>단어</th><th>뜻</th><th>기억 확률</th><th>상태</th><th>기억 지속</th><th>첫날 퀴즈</th><th>평균 응답</th><th>복습 · 실수</th><th>다음 복습</th></tr>
      ${shown.map(({ p, w, R, label, wrong, avgMs }) => `<tr>
        <td><b>${esc(w?.word || p.word_id)}</b></td>
        <td class="small">${esc(w?.meaning)}</td>
        <td><div class="bar-cell"><div class="bar-bg"><div class="bar-fg lv-${label.key}" style="width:${Math.round(R * 100)}%"></div></div>${Math.round(R * 100)}%</div></td>
        <td><span class="pill lv-${label.key}">${label.text}</span></td>
        <td>${p.stability != null ? (p.stability < 1 ? "1일 미만" : Math.round(p.stability) + "일") : "–"}</td>
        <td>${p.drill_score != null ? Math.round(p.drill_score * 100) + "점" : "–"}</td>
        <td>${avgMs ? (avgMs / 1000).toFixed(1) + "초" : "–"}</td>
        <td>${p.reps || 0}회 · <span class="${p.lapses ? "x" : ""}">${p.lapses || 0}</span> <span class="small muted">(오답 ${wrong})</span></td>
        <td>${dday(p.next_review)}</td>
      </tr>`).join("")}
    </table></div>
    <p class="small muted">기억 지속 = 마지막 복습 후 기억 확률이 90%로 떨어지기까지 걸리는 일수. 첫날 퀴즈 = 처음 외운 날 7단계 퀴즈를 첫 시도에 맞힌 정도(어려운 단계·빠른 응답일수록 높음). 복습에서 맞히면 기억 지속이 늘고, 틀리면 30%로 줄어듭니다.</p>`;
}

function bindMastery() {
  $app.querySelectorAll("#mastery .chip").forEach((b) =>
    b.addEventListener("click", () => {
      filter = b.dataset.f;
      $app.querySelector("#mastery").innerHTML = masterySection();
      bindMastery();
    })
  );
}

function dailyTable() {
  if (!D.daily.length) return `<div class="card muted">아직 기록이 없습니다.</div>`;
  const rows = D.daily.map((d) => {
    const ev = D.events.filter((e) => e.day === d.day);
    const drill = ev.filter((e) => e.kind === "drill" && e.first_try);
    const rev = ev.filter((e) => e.kind === "review");
    const read = d.summary.readingDone || [];
    const ms = ev.reduce((a, e) => a + (e.ms || 0), 0);
    const st = d.summary.stats;
    return `<tr class="click" data-day="${d.day}">
      <td>${d.day}</td>
      <td>${(d.summary.wordsDone || []).length}/${d.word_ids.length}${(d.summary.relearnIds || []).length ? ` <span class="tag-re">(다시 ${d.summary.relearnIds.length})</span>` : ""}${(d.summary.basicIds || []).length ? ` <span class="tag-re">(기본 ${d.summary.basicIds.length}${(d.summary.knownIds || []).length ? ` · 이미 앎 ${d.summary.knownIds.length}` : ""})</span>` : ""} · 첫 시도 ${pct(drill.filter((e) => e.correct).length, drill.length)}</td>
      <td>${rev.length ? `${rev.filter((e) => e.correct).length}/${rev.length}` : "–"}</td>
      <td>${d.passage_ids.map((id) => {
        const r = read.find((x) => x.id === id);
        const p = D.passageById[id];
        return `${r ? `<span class="ox ${r.correct ? "o" : "x"}">${r.correct ? "O" : "X"}</span>` : "·"} <span class="small">${esc(p?.qtype)}</span>`;
      }).join(" &nbsp; ")}</td>
      <td>${deepOf(d)?.done ? `${deepRight(deepOf(d))}/${deepOf(d).results.length}` : deepOf(d) ? "푸는 중" : "–"}</td>
      <td>${d.summary.analysis ? `<button class="btn open-pdf" data-path="${esc(d.summary.analysis.path)}">PDF</button>` : "–"}</td>
      <td>${d.level_at_start}${st ? ` → ${st.levelAfter}` : ""}</td>
      <td>${ms ? mins(ms) : "–"}</td>
    </tr>`;
  });
  return `<div class="tbl-wrap"><table>
    <tr><th>날짜</th><th>단어 (완료 · 첫 시도 정답률)</th><th>복습</th><th>독해</th><th>정독</th><th>분석</th><th>수준</th><th>소요</th></tr>
    ${rows.join("")}</table></div>`;
}

function showDay(day) {
  const d = D.daily.find((x) => x.day === day);
  const ev = D.events.filter((e) => e.day === day);
  const wordRows = d.word_ids.map((id) => {
    const w = D.wordById[id];
    const mine = ev.filter((e) => e.kind === "drill" && e.word_id === id);
    const wrongStages = mine.filter((e) => !e.correct).map((e) => stageKo(e.stage));
    const re = (d.summary.relearnIds || []).includes(id);
    const basic = (d.summary.basicIds || []).includes(id), known = (d.summary.knownIds || []).includes(id);
    return `<tr><td><b>${esc(w?.word)}</b>${re ? `<span class="tag-re">다시 배우기</span>` : ""}${basic ? `<span class="tag-re">기본</span>` : ""}</td><td>${esc(w?.meaning)}</td>
      <td>${known ? `<span class="muted">이미 알아요</span>` : mine.length ? (wrongStages.length ? `<span class="x">${wrongStages.length}회</span> <span class="small muted">${[...new Set(wrongStages)].join(", ")}</span>` : `<span class="o">0</span>`) : "미학습"}</td></tr>`;
  });
  const read = d.summary.readingDone || [];
  const passages = d.passage_ids.map((id) => {
    const p = D.passageById[id];
    const rs = read.filter((r) => r.id === id);
    return p.questions.map((q) => {
      const r = rs.find((x) => x.qnum === q.qnum);
      return `<details class="p"><summary>${esc(p.source)} · ${esc(p.qtype)} · 난이도 ${p.difficulty}
        ${r ? `· 학생 ${CIRCLED[r.pick - 1]} / 정답 ${CIRCLED[q.answer - 1]} <span class="ox ${r.correct ? "o" : "x"}">${r.correct ? "O" : "X"}</span> · ${mins(r.ms)}` : "· 아직 안 풂"}
        ${p.answer_verified ? "" : `<span class="pill warn">정답 검증 필요</span>`}</summary>
        ${passageView(p, q)}</details>`;
    }).join("");
  });
  $app.querySelector("#detail").innerHTML = `
    <div class="detail-head"><h2>${day} 상세</h2>
      <span class="detail-btns"><button class="btn primary" id="class-pdf">수업용 PDF 만들기</button>
      <button class="btn" id="tr-pdf">해석 PDF 만들기</button></span></div>
    <div class="two">
      <div><div class="tbl-wrap"><table><tr><th>단어</th><th>뜻</th><th>오답</th></tr>${wordRows.join("")}</table></div></div>
      <div class="card">${passages.join("")}${deepDetail(d)}</div>
    </div>`;
  $app.querySelector("#class-pdf").addEventListener("click", () => printClass(day));
  $app.querySelector("#tr-pdf").addEventListener("click", () => printTranslation(day));
}

/** The day's 정독 passage: the text once, then each question with the student's answer. */
function deepDetail(d) {
  const dp = deepOf(d);
  if (!dp?.p) return "";
  const p = dp.p;
  return `<details class="p"><summary><b>${esc(p.source)}</b> · ${dp.done ? `${deepRight(dp)}/${dp.results.length} 정답` : "푸는 중"}</summary>
    <div class="pbody">${esc(p.body.replace(/\{\/?u\}/g, "")).split(/\n{2,}/).map((x, i) => `<p>[${i + 1}] ${x}</p>`).join("")}</div>
    ${p.questions.map((q) => {
      const r = dp.results.find((x) => x.qnum === q.qnum);
      return `<p class="small"><b>Q${q.qnum}. ${esc(q.stem)}</b> ${r ? `· 학생 ${CIRCLED[r.pick - 1]} / 정답 ${CIRCLED[q.answer - 1]} <span class="ox ${r.correct ? "o" : "x"}">${r.correct ? "O" : "X"}</span>` : ""}</p>
        <ol class="small">${q.choices.map((c, i) => `<li ${i + 1 === q.answer ? 'class="o"' : ""}>${esc(c)}</li>`).join("")}</ol>
        <p class="small muted">${esc(q.explanation)}</p>`;
    }).join("")}
  </details>`;
}

// ───────────── translation handout: each passage in English, then its Korean translation ─────────────
function printTranslation(day) {
  const d = D.daily.find((x) => x.day === day);
  if (!d) return;
  const ps = [...d.passage_ids, d.summary?.deep?.id].filter(Boolean).map((id) => D.passageById[id]).filter(Boolean);
  const plain = (t) => esc((t || "").replace(/\{\/?u\}/g, "")).replace(/_{3,}/g, "_____");
  const paras = (t) => t.split(/\n{2,}/).map((x) => `<p>${x.replace(/\n/g, "<br>")}</p>`).join("");
  const missing = ps.filter((p) => !p.translation?.text).length;
  const sheet = document.createElement("div");
  sheet.className = "print-sheet tr-sheet";
  sheet.innerHTML = `
    <div class="print-bar no-print">
      <button class="btn primary" id="tr-print">PDF로 저장 / 인쇄</button>
      <button class="btn" id="tr-close">닫기</button>
      <span class="muted small">인쇄 창에서 대상(프린터)을 "PDF로 저장"으로 고르면 파일로 받아집니다.</span>
    </div>
    <h1 class="pc-title">독해 지문 해석 · ${md(day)} (${weekday(day)})</h1>
    <p class="pg">지문 ${ps.length}개${missing ? ` · 해석 준비 중 ${missing}개` : ""} · 어법 지문은 바르게 고친 문장으로 해석했습니다.</p>
    ${ps.map((p, i) => {
      const q = p.questions[0];
      const tr = p.translation || {};
      const engChoices = q.choices.some((c) => /[A-Za-z]{3}/.test(c));
      // Key words of this passage (most important first), shown bold in the English text.
      const kw = (p.words || [])
        .map((pw) => ({ pw, w: D.wordById[pw.id] }))
        .filter((x) => x.w)
        .sort((a, b) => (b.pw.importance || 0) - (a.pw.importance || 0));
      const forms = [...new Set(kw.map((x) => x.pw.surface).filter(Boolean))].sort((a, b) => b.length - a.length);
      const bold = (html) => forms.length
        ? html.replace(new RegExp(`(?<![A-Za-z-])(${forms.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![A-Za-z])`, "gi"), "<b class=\"kw\">$1</b>")
        : html;
      const wordBox = kw.length || p.glossary?.length
        ? `<div class="tr-words"><div class="tr-tag">단어</div>
            <div class="tr-wgrid">${kw.map(({ pw, w }) => {
              const shown = pw.surface && pw.surface.toLowerCase() !== w.word.toLowerCase() ? `${esc(pw.surface)} <span class="pg">← ${esc(w.word)}</span>` : esc(w.word);
              return `<div class="tr-w"><b>${shown}</b> <span class="pg">${esc(w.pos)}</span><div>${esc(w.meaning)}</div></div>`;
            }).join("")}</div>
            ${p.glossary?.length ? `<div class="pg tr-gl">${p.glossary.map((g) => "* " + esc(g)).join("&nbsp;&nbsp;")}</div>` : ""}
          </div>`
        : "";
      return `<section class="tr-p">
        <div class="pc-qhead"><b>${i + 1}. ${esc(p.qtype)}</b> <span class="pg">${esc(p.source)} · 정답 ${p.qtype === DEEP ? p.questions.map((x) => `Q${x.qnum} ${CIRCLED[x.answer - 1]}`).join(" ") : CIRCLED[q.answer - 1]}</span></div>
        <div class="tr-en">
          ${p.box ? `<div class="given">${bold(plain(p.box)).replace(/\n/g, "<br>")}</div>` : ""}
          ${paras(bold(plain(p.body)))}
        </div>
        <div class="tr-ko">
          <div class="tr-tag">해석</div>
          ${tr.text
            ? `${tr.box ? `<div class="given">${esc(tr.box).replace(/\n/g, "<br>")}</div>` : ""}${paras(esc(tr.text))}`
            : `<p class="pg">이 지문의 해석은 아직 준비되지 않았어요.</p>`}
        </div>
        ${p.qtype !== DEEP && engChoices && tr.choices?.length ? `<table class="tr-ch">${q.choices.map((c, j) => `
          <tr class="${j + 1 === q.answer ? "ans" : ""}"><td>${CIRCLED[j]}</td><td>${esc(c)}</td><td>${esc(tr.choices[j] || "")}</td></tr>`).join("")}</table>` : ""}
        ${wordBox}
      </section>`;
    }).join("")}`;
  document.body.appendChild(sheet);
  document.body.classList.add("printing");
  const title = document.title;
  document.title = `영어지문해석_${day}`; // default PDF file name
  const close = () => { sheet.remove(); document.body.classList.remove("printing"); document.title = title; };
  sheet.querySelector("#tr-print").addEventListener("click", () => window.print());
  sheet.querySelector("#tr-close").addEventListener("click", close);
  window.scrollTo(0, 0);
}

// ───────────── class handout: one day's words + reading questions, then an answer key ─────────────
/** Passage text for print: underlines kept, blanks as lines, paragraphs kept. */
function printBody(text) {
  return esc(text)
    .replace(/\{u\}/g, "<u>").replace(/\{\/u\}/g, "</u>")
    .replace(/_{3,}/g, "<span class='pblank'></span>")
    .split(/\n{2,}/).map((x) => `<p>${x.replace(/\n/g, "<br>")}</p>`).join("");
}

function printClass(day) {
  const d = D.daily.find((x) => x.day === day);
  if (!d) return;
  const read = d.summary.readingDone || [];
  const words = d.word_ids.map((id) => D.wordById[id]).filter(Boolean);
  const reviews = (d.review_ids || []).map((id) => D.wordById[id]).filter(Boolean);
  // One numbered item per question (a passage normally has one).
  const items = d.passage_ids.flatMap((id) => {
    const p = D.passageById[id];
    return p ? p.questions.map((q) => ({ p, q, r: read.find((x) => x.id === id && x.qnum === q.qnum) })) : [];
  });
  // The student's own analysis PDF (if submitted) goes in as page images after the reading section.
  const analysis = d.summary.analysis;
  // Older submissions name one passage; newer ones list every wrong problem analyzed.
  const anIds = analysis ? analysis.passage_ids || [analysis.passage_id] : [];
  const anLabel = anIds.map((id) => {
    const no = items.findIndex(({ p }) => p.id === id) + 1;
    const p = D.passageById[id];
    return `${no ? `${no}번 ` : ""}${esc(p ? `${p.qtype}` : id)}`;
  }).join(" · ");
  const dp = deepOf(d);
  const grammarNo = analysis ? 4 : 3;
  const choicesHtml = (q) => {
    const symbolsOnly = q.choices.every((c, i) => c.trim() === CIRCLED[i]); // 어법·무관: marks are in the text
    return symbolsOnly
      ? `<div class="pc-row">${q.choices.map((c) => `<span>${esc(c)}</span>`).join("")}</div>`
      : `<ol class="pc-list">${q.choices.map((c, i) => `<li><span class="pc-n">${CIRCLED[i]}</span> ${esc(c)}</li>`).join("")}</ol>`;
  };
  const wordList = (list) => `<div class="pw-grid">${list.map((w) => `
      <div class="pw"><b>${esc(w.word)}</b> <span class="pw-pos">${esc(w.pos)}</span><div>${esc(w.meaning)}</div></div>`).join("")}</div>`;
  // Grammar lesson for the day's 어법 question(s): concept, rules, examples, traps, practice.
  const grammar = items.map((it, i) => ({ ...it, n: i + 1 })).filter(({ p }) => p.qtype === GRAMMAR && p.lesson);
  // Example markup: [✗wrong|✓right] or [✓right]
  const markEx = (s) => esc(s)
    .replace(/\[✗([^|\]]+)\|✓([^\]]+)\]/g, '(<s class="gx">$1</s> / <b class="go">$2</b>)')
    .replace(/\[✓([^\]]+)\]/g, '<b class="go">$1</b>');
  const lessonHtml = ({ p, q, n }) => {
    const L = p.lesson;
    return `<section class="gl">
      <h3 class="gl-title">${esc(L.title)} <span class="pg">(${n}번 어법 문제 · 포인트: ${esc(q.point || "")})</span></h3>
      <div class="gl-key">${esc(L.key)}</div>
      <div class="gl-h">규칙</div><ol class="gl-list">${L.rules.map((r) => `<li>${esc(r)}</li>`).join("")}</ol>
      <div class="gl-h">예문 <span class="pg">(취소선 = 틀린 형태, 굵은 글씨 = 맞는 형태)</span></div>
      <ul class="gl-ex">${L.examples.map((e) => `<li>${markEx(e.en)}<div class="pg">${esc(e.ko)} · ${esc(e.note)}</div></li>`).join("")}</ul>
      <div class="gl-h">자주 하는 실수</div><ul class="gl-list">${L.traps.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      <div class="gl-h">푸는 순서</div><div class="gl-steps">${L.steps.map((s, i) => `<span>${i + 1}. ${esc(s)}</span>`).join(" → ")}</div>
      <div class="gl-h">연습 문제 <span class="pg">괄호 안에서 알맞은 것을 고르세요</span></div>
      <ol class="gl-practice">${L.practice.map((x) => `<li>${esc(x.q)}</li>`).join("")}</ol>
    </section>`;
  };
  // The question's explanation, one line per choice (①..⑤), for the answer key.
  const perChoice = (expl) => {
    const parts = expl.split(/\s(?=[①②③④⑤]\s)/);
    return `<div class="pc-expl">${esc(parts[0])}</div>${parts.length > 1 ? `<ul class="gl-list">${parts.slice(1).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`;
  };

  const sheet = document.createElement("div");
  sheet.className = "print-sheet class-sheet";
  sheet.innerHTML = `
    <div class="print-bar no-print">
      <button class="btn primary" id="pc-print">PDF로 저장 / 인쇄</button>
      <button class="btn" id="pc-close">닫기</button>
      <span class="muted small">인쇄 창에서 대상(프린터)을 "PDF로 저장"으로 고르면 파일로 받아집니다.</span>
    </div>
    <h1 class="pc-title">영어 수업 자료 · ${md(day)} (${weekday(day)})</h1>
    <p class="pg">단어 ${words.length}개${reviews.length ? ` · 복습 단어 ${reviews.length}개` : ""} · 독해 ${items.length}문제</p>

    <h2 class="pc-h">1. 이날 외운 단어</h2>
    ${words.length ? wordList(words) : `<p class="pg">이날은 새 단어가 없었습니다.</p>`}
    ${reviews.length ? `<h3 class="pc-h3">복습한 단어</h3>${wordList(reviews)}` : ""}

    <h2 class="pc-h">2. 독해 문제</h2>
    ${items.map(({ p, q }, i) => `
      <section class="pc-q">
        <div class="pc-qhead"><b>${i + 1}.</b> ${esc(p.instruction)} <span class="pg">(${esc(p.source)} · ${esc(p.qtype)})</span></div>
        ${p.box ? `<div class="given">${esc(p.box).replace(/\n/g, "<br>")}</div>` : ""}
        <div class="pbody">${printBody(p.body)}</div>
        ${p.glossary?.length ? `<div class="pg">${p.glossary.map((g) => "* " + esc(g)).join("&nbsp;&nbsp;")}</div>` : ""}
        ${choicesHtml(q)}
      </section>`).join("")}

    ${dp?.p ? `<h2 class="pc-h">2-1. 정독 지문 <span class="pg">${esc(dp.p.source)}${dp.done ? ` · 학생 ${deepRight(dp)}/${dp.results.length} 정답` : ""}</span></h2>
      <section class="pc-q">
        <div class="pbody">${printBody(dp.p.body)}</div>
        ${dp.p.questions.map((q) => `<div class="pc-qhead"><b>Q${q.qnum}.</b> ${esc(q.stem).replace(/\n/g, "<br>")}</div>${choicesHtml(q)}`).join("")}
      </section>` : ""}

    ${analysis ? `<div class="an-page">
      <h2 class="pc-h">3. 학생이 분석한 틀린 문제 <span class="pg">${anLabel}</span></h2>
      <div id="an-pages"><p class="pg" id="an-status">학생이 제출한 분석 PDF를 불러오는 중…</p></div>
    </div>` : ""}

    ${grammar.length ? `<div class="gl-page"><h2 class="pc-h">${grammarNo}. 오늘의 어법 수업</h2>${grammar.map(lessonHtml).join("")}</div>` : ""}

    <div class="pc-key">
      <h1 class="pc-title">답지 · ${md(day)}</h1>
      <table class="pc-sum"><tr><th>번호</th><th>유형</th><th>정답</th><th>학생 답</th></tr>
        ${items.map(({ p, q, r }, i) => `<tr><td>${i + 1}</td><td>${esc(p.qtype)}</td><td><b>${CIRCLED[q.answer - 1]}</b></td>
          <td>${r ? `${CIRCLED[r.pick - 1]} ${r.correct ? "○" : "✕"}` : "안 풂"}</td></tr>`).join("")}
      </table>
      ${items.map(({ p, q, r }, i) => `
        <section class="pc-a">
          <div class="pc-qhead"><b>${i + 1}. 정답 ${CIRCLED[q.answer - 1]}</b> <span class="pg">${esc(p.source)} · ${esc(p.qtype)}${r ? ` · 학생 ${CIRCLED[r.pick - 1]} ${r.correct ? "(맞음)" : "(틀림)"}` : " · 학생 안 풂"}</span></div>
          ${q.choices.some((c, j) => c.trim() !== CIRCLED[j]) ? `<div class="pg">정답 선택지: ${esc(q.choices[q.answer - 1])}</div>` : ""}
          ${q.point ? `<div><b>어법 포인트</b> ${esc(q.point)}</div>` : ""}
          ${p.qtype === GRAMMAR ? `<div><b>해설 (선택지별)</b></div>${perChoice(q.explanation)}` : `<div class="pc-expl"><b>해설</b> ${esc(q.explanation)}</div>`}
          ${p.answer_verified ? "" : `<div class="pg">※ 정답·해설은 Claude가 직접 풀어 만든 것으로, 아직 선생님 검증 전입니다.</div>`}
        </section>`).join("")}
      ${dp?.p ? `<section class="pc-a">
        <div class="pc-qhead"><b>정독 지문 정답</b> <span class="pg">${esc(dp.p.source)}</span></div>
        ${dp.p.questions.map((q) => {
          const r = dp.results.find((x) => x.qnum === q.qnum);
          return `<div><b>Q${q.qnum}. 정답 ${CIRCLED[q.answer - 1]}</b> <span class="pg">${r ? `학생 ${CIRCLED[r.pick - 1]} ${r.correct ? "(맞음)" : "(틀림)"}` : "학생 안 풂"}</span></div>
            <div class="pc-expl">${esc(q.explanation)}</div>`;
        }).join("")}
        <div class="pg">※ 정독 지문과 문제는 Claude가 학생이 외운 단어로 만든 것입니다.</div>
      </section>` : ""}
      ${grammar.map(({ p }) => `
        <section class="pc-a">
          <div class="pc-qhead"><b>어법 수업 연습 문제 정답</b> <span class="pg">${esc(p.lesson.title)}</span></div>
          <ol class="gl-list">${p.lesson.practice.map((x) => `<li><b>${esc(x.a)}</b> <span class="pg">· ${esc(x.why)}</span></li>`).join("")}</ol>
        </section>`).join("")}
    </div>`;
  document.body.appendChild(sheet);
  document.body.classList.add("printing");
  const title = document.title;
  document.title = `영어수업자료_${day}`; // default PDF file name
  const close = () => { sheet.remove(); document.body.classList.remove("printing"); document.title = title; };
  const printBtn = sheet.querySelector("#pc-print");
  printBtn.addEventListener("click", () => window.print());
  sheet.querySelector("#pc-close").addEventListener("click", close);
  window.scrollTo(0, 0);
  if (analysis) {
    // Hold printing until the student's pages are in, so the PDF isn't saved without them.
    const label = printBtn.textContent;
    printBtn.disabled = true;
    printBtn.textContent = "학생 분석 PDF 불러오는 중…";
    renderAnalysisPages(analysis.path, sheet.querySelector("#an-pages")).finally(() => {
      printBtn.disabled = false;
      printBtn.textContent = label;
    });
  }
}

// MuPDF (WebAssembly, jsDelivr) turns each page of the student's PDF into an image the print
// sheet can hold. (pdf.js can't draw the Korean fonts iPad Safari embeds; MuPDF can.)
// Loaded only when a handout has a student PDF.
const MUPDF = "https://cdn.jsdelivr.net/npm/mupdf@1.27.0/dist/mupdf.js";
let mupdfReady = null;
const loadMuPdf = () => (mupdfReady ||= import(MUPDF).catch((e) => { mupdfReady = null; throw new Error("PDF 엔진을 불러오지 못했어요"); }));

async function renderAnalysisPages(path, box) {
  const status = (msg) => (box.innerHTML = `<p class="pg">${esc(msg)}</p>`);
  try {
    const blob = await db.analysisFile(path);
    if (!blob) return status("로컬 테스트 모드에서는 제출 파일이 없어요.");
    const [mupdf, data] = await Promise.all([loadMuPdf(), blob.arrayBuffer()]);
    const doc = mupdf.Document.openDocument(new Uint8Array(data), "application/pdf");
    const n = doc.countPages();
    const imgs = [];
    for (let i = 0; i < n; i++) {
      const page = doc.loadPage(i);
      const [x0, , x1] = page.getBounds();
      const s = Math.min(3, 1600 / (x1 - x0)); // sharp enough to print
      const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false, true);
      const url = URL.createObjectURL(new Blob([pix.asJPEG(88)], { type: "image/jpeg" }));
      imgs.push(`<img class="an-img" alt="학생 분석 ${i + 1}쪽" src="${url}">`);
    }
    box.innerHTML = `<p class="pg">학생 제출본 · ${n}쪽</p>${imgs.join("")}`;
    // Print only once the images are decoded.
    await Promise.all([...box.querySelectorAll("img")].map((im) => im.decode().catch(() => {})));
  } catch (e) {
    console.error(e);
    status(`학생 분석 PDF를 넣지 못했어요 (${e.message}). 대시보드의 "PDF 열기"로 따로 볼 수 있어요.`);
  }
}

function passageView(p, q) {
  return `${p.box ? `<div class="pbody given">${esc(p.box)}</div>` : ""}
    <div class="pbody">${esc(p.body.replace(/\{\/?u\}/g, ""))}</div>
    <ol class="small">${q.choices.map((c, i) => `<li ${i + 1 === q.answer ? 'class="o"' : ""}>${esc(c)}</li>`).join("")}</ol>
    ${q.point ? `<p class="small"><b>어법 포인트</b> ${esc(q.point)}</p>` : ""}
    <p class="small"><b>풀이</b> ${esc(q.explanation)}</p>`;
}

function typeTable() {
  const s = Object.entries(typeStats(D.events, D.passageById)).sort((a, b) => a[1].correct / a[1].n - b[1].correct / b[1].n);
  if (!s.length) return `<div class="card muted">아직 없습니다.</div>`;
  return `<div class="tbl-wrap"><table><tr><th>유형</th><th>정답률</th><th>문항</th></tr>
    ${s.map(([t, v]) => `<tr><td>${esc(t)}</td><td><div class="bar-cell"><div class="bar-bg"><div class="bar-fg" style="width:${(100 * v.correct) / v.n}%"></div></div>${pct(v.correct, v.n)}</div></td><td>${v.correct}/${v.n}</td></tr>`).join("")}
  </table></div>`;
}

function bank() {
  const used = new Set([...D.daily.flatMap((d) => d.passage_ids), ...deepUsed()]);
  return `<div class="card">${D.passages.map((p) => p.questions.map((q) => `
    <details class="p"><summary>${esc(p.source)} · ${esc(p.qtype)} · 난이도 ${p.difficulty} · 정답 ${CIRCLED[q.answer - 1]}
      ${used.has(p.id) ? `<span class="pill">출제됨</span>` : ""}${p.answer_verified ? "" : `<span class="pill warn">검증 필요</span>`}</summary>
      ${passageView(p, q)}
      <p class="small muted">핵심 단어: ${p.words.map((w) => esc(D.wordById[w.id]?.word || w.id)).join(", ")}</p>
    </details>`).join("")).join("")}</div>`;
}

load().catch((e) => {
  console.error(e);
  $app.innerHTML = `<div class="card"><h2>불러오지 못했어요</h2><p class="muted small">${esc(e.message)}</p></div>`;
});
