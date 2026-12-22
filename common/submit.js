// =========================================================
//  암호와 수 — 공통 입력·채점·제출 파일
//  모든 차시 페이지가 이 파일 하나를 불러 씁니다.
//  웹앱 주소는 아래 WEB_APP_URL 한 곳에만 적습니다.
//
//  페이지에서 쓰는 법
//   <input data-q="문항 이름">            → 답 입력칸 (textarea, select도 가능)
//   <button data-check="문항 이름">확인</button> → 바로 채점 (정답 탭과 비교)
//   <textarea data-q="문항 이름" data-free>  → 빈칸 안내에서 세지 않는 칸 (상황에 따라 비워도 되는 칸)
//   <canvas data-draw="문항 이름"></canvas>  → 손그림 칸 (지우기 버튼 자동 추가)
//   <input id="studentId">, <button id="submitBtn">, <p id="submitStatus">
//   CN.init({ lesson: "폴더이름", goto: n => show(n) })
//   슬라이드 진행 점: <div id="deckDots"></div>  (슬라이드 = .slide, 선택 활동은 data-optional)
//   빈칸 안내:       <div id="emptyList"></div>  (제출 화면에 둠)
//   슬라이드를 넘길 때 CN.refresh(현재번호) 를 부르면 현재 점이 표시됩니다.
// =========================================================
const WEB_APP_URL = "https://script.google.com/macros/s/AKfycby8qyRpI9g4y6S4MqrMumLNqxovFefAq2peDS1pa3sEOzJbEnvRXZTMc19ny-BmIJZb/exec"; // 앱스크립트 웹앱 배포 후 "https://script.google.com/macros/s/.../exec" 를 넣습니다.

const CN = (() => {
  // 학번으로 제출한 답 불러오기. 러닝페어(12/10) 동안 false로 껐다가 행사 뒤 다시 켬(v25).
  // 끄려면 false로 바꾸고 페이지들의 submit.js 버전 번호를 올린다.
  const LOAD_ENABLED = true;
  const ID_RE = /^1(0[1-6])(0[1-9]|[12][0-9]|30)$/; // 우리 반 학번 (1학년 1~6반) → "n반 m번"으로 보여 줌
  // 제출은 숫자 5자리면 모두 받는다 (러닝페어 손님 등). 세특에서는 '세특_제외' 규칙으로 거른다.
  const OK_ID = /^\d{5}$/;
  const GUEST_ID = "10130"; // 손님 제출을 guest- 탭에 남길 때 쓰는 자리 채움 학번 (시트가 형식만 검사함)
  let lesson = "";
  let onBadId = null;
  let pageLoad = true; // 페이지에서 Deck.init({ load: false })로 끄면 그 페이지는 제출한 답을 불러오지 않는다 (포트폴리오)
  let goto = null;
  let current = 0;
  const attempts = {};
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  const QUEUE = "cn-queue";
  const restoreMark = {}; // 문항 이름 → "맞음" 표시를 지금 답에 맞게 다시 그리는 함수

  function post(body) {
    if (!WEB_APP_URL) return Promise.reject(new Error("no-url"));
    return fetch(WEB_APP_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body)
    }).then(r => r.json());
  }

  function fields() { return [...document.querySelectorAll("[data-q]")]; }

  function collect() {
    const answers = {};
    fields().forEach(el => { answers[el.dataset.q] = el.value.trim(); });
    const drawings = {};
    document.querySelectorAll("canvas[data-draw]").forEach(c => {
      if (c.dataset.dirty === "1") drawings[c.dataset.draw] = c.toDataURL("image/png");
    });
    return { answers, drawings };
  }

  // 임시 저장 (새로고침해도 입력이 남도록)
  function saveDraft() {
    const draft = {};
    fields().forEach(el => { draft[el.dataset.q] = el.value; });
    store.set("cn-draft-" + lesson, { draft, attempts });
  }
  function loadDraft() {
    const id = store.get("cn-student-id", "");
    const idEl = document.getElementById("studentId");
    if (idEl && id) idEl.value = id;
    const saved = store.get("cn-draft-" + lesson, null);
    if (!saved) return;
    fields().forEach(el => { if (saved.draft[el.dataset.q] != null) el.value = saved.draft[el.dataset.q]; });
    Object.assign(attempts, saved.attempts || {});
  }

  // 바로 채점
  function setupChecks() {
    checkNames = new Set([...document.querySelectorAll("[data-check]")].map(b => b.dataset.check));
    document.querySelectorAll("[data-check]").forEach(btn => {
      const name = btn.dataset.check;
      const input = document.querySelector(`[data-q="${name}"]`);
      let mark = btn.nextElementSibling;
      if (!mark || !mark.classList.contains("check-mark")) {
        mark = document.createElement("span");
        mark.className = "check-mark";
        btn.after(mark);
      }
      mark.style.whiteSpace = "nowrap"; // "맞음 ✓"의 ✓만 다음 줄로 떨어지지 않게
      let checked = null;   // 마지막으로 채점한 답
      if (input) {
        // 답을 고치면 예전 채점 표시는 지운다 (고친 답이 채점된 것처럼 보이지 않게)
        input.addEventListener("input", () => {
          if (checked !== null && input.value.trim() !== checked) { mark.textContent = ""; mark.className = "check-mark"; checked = null; }
        });
        // 한 줄 입력칸에서 엔터를 누르면 확인
        if (input.tagName === "INPUT") input.addEventListener("keydown", e => {
          if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); btn.click(); }
        });
      }
      // 새로고침하거나 제출한 답을 불러와도, 맞힌 답이 그대로면 "맞음" 표시를 되살린다
      restoreMark[name] = () => {
        const prev = attempts[name];
        if (input && prev && prev.solved && prev.answer != null && prev.answer === input.value.trim()) {
          checked = prev.answer; mark.textContent = "맞음 ✓"; mark.className = "check-mark ok";
        } else { checked = null; mark.textContent = ""; mark.className = "check-mark"; }
      };
      setTimeout(restoreMark[name], 0);
      btn.addEventListener("click", () => {
        if (!input || !input.value.trim()) { mark.textContent = "답을 먼저 쓰세요"; mark.className = "check-mark"; return; }
        if (!WEB_APP_URL) { mark.textContent = "채점 준비 중"; mark.className = "check-mark"; return; }
        const a = attempts[name] || { tries: 0, solved: false };
        if (!a.solved) a.tries += 1;
        attempts[name] = a;
        btn.disabled = true;
        mark.textContent = "확인 중…"; mark.className = "check-mark";
        const sent = input.value.trim();
        post({ action: "check", lesson, item: name, answer: sent })
          .then(res => {
            if (input.value.trim() !== sent) {
              mark.textContent = "";
              return;
            }
            checked = sent;
            if (!res.ok) { mark.textContent = "확인할 수 없음"; return; }
            if (res.correct) { a.solved = true; a.answer = sent; mark.textContent = "맞음 ✓"; mark.className = "check-mark ok"; }
            else { mark.textContent = "다시 생각해 봐요"; mark.className = "check-mark no"; }
          })
          .catch(() => { mark.textContent = input.value.trim() === sent ? "연결 오류, 다시 눌러 주세요" : ""; })
          .finally(() => { btn.disabled = false; saveDraft(); renderProgress(); });
      });
    });
  }

  // 손그림 칸
  function setupDrawings() {
    document.querySelectorAll("canvas[data-draw]").forEach(c => {
      const ctx = c.getContext("2d");
      const fit = () => {
        const r = c.getBoundingClientRect();
        if (!r.width) return;
        const img = c.dataset.dirty === "1" ? c.toDataURL() : null;
        c.width = r.width * 2; c.height = r.height * 2;
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        if (img) { const i = new Image(); i.onload = () => ctx.drawImage(i, 0, 0, c.width, c.height); i.src = img; }
      };
      fit(); new ResizeObserver(fit).observe(c);
      let drawing = false;
      const pos = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2]; };
      c.style.touchAction = "none";
      c.addEventListener("pointerdown", e => { drawing = true; c.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pos(e)); });
      c.addEventListener("pointermove", e => {
        if (!drawing) return;
        ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.strokeStyle = "#15171a";
        ctx.lineTo(...pos(e)); ctx.stroke(); c.dataset.dirty = "1";
      });
      c.addEventListener("pointerup", () => { drawing = false; });
      const clear = document.createElement("button");
      clear.type = "button"; clear.className = "btn"; clear.textContent = "그림 지우기";
      clear.onclick = () => { c.dataset.dirty = "0"; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); };
      c.after(clear);
    });
  }

  // 슬라이드별 진행 상황
  function slideList() { return [...document.querySelectorAll(".slide")]; }
  let checkNames = new Set();
  function progress() {
    return slideList().map((sl, i) => {
      // data-free 칸(상황에 따라 비워 둘 수 있는 칸)은 세지 않고, 학번 칸은 바른 학번이면 채운 것으로 셉니다.
      // 확인 버튼이 있는 칸은 지금 쓴 답으로 "맞음"이 나와야 채운 것으로 셉니다.
      const f = [...sl.querySelectorAll("[data-q]:not([data-free])")];
      let filled = f.filter(el => {
        const v = el.value.trim();
        if (!v) return false;
        if (!checkNames.has(el.dataset.q)) return true;
        const a = attempts[el.dataset.q];
        return !!(a && a.solved && a.answer === v);
      }).length;
      const idEl = sl.querySelector("#studentId");
      if (idEl) { f.push(idEl); if (OK_ID.test(idEl.value)) filled++; }
      return { i, total: f.length, filled, optional: sl.hasAttribute("data-optional"), title: sl.dataset.title || "" };
    });
  }
  function renderProgress() {
    const pr = progress();
    const dots = document.getElementById("deckDots");
    if (dots) {
      if (dots.children.length !== pr.length) {
        dots.innerHTML = "";
        pr.forEach(p => {
          const b = document.createElement("button");
          b.type = "button"; b.className = "dot-btn";
          b.addEventListener("click", () => goto && goto(p.i));
          dots.appendChild(b);
        });
      }
      pr.forEach((p, k) => {
        const b = dots.children[k];
        const state = !p.total ? "none" : p.filled === p.total ? "done" : p.filled ? "part" : "empty";
        b.className = "dot-btn " + state + (p.optional ? " optional" : "") + (k === current ? " now" : "");
        b.title = `${k + 1}. ${p.title}` + (p.total ? ` (${p.filled}/${p.total}칸)` : "");
        b.setAttribute("aria-label", b.title);
      });
    }
    const box = document.getElementById("emptyList");
    if (box) {
      const need = pr.filter(p => p.total && p.filled < p.total && !p.optional);
      const opt = pr.filter(p => p.total && p.filled < p.total && p.optional);
      box.innerHTML = "";
      const line = (label, list) => {
        if (!list.length) return;
        const row = document.createElement("p"); row.className = "empty-row"; row.textContent = label;
        list.forEach(p => {
          const b = document.createElement("button");
          b.type = "button"; b.className = "btn mini";
          b.textContent = `${p.i + 1}번 · ${p.total - p.filled}칸`;
          b.title = p.title;
          b.addEventListener("click", () => goto && goto(p.i));
          row.appendChild(b);
        });
        box.appendChild(row);
      };
      if (!need.length && !opt.length) { box.innerHTML = '<p class="empty-row ok">모든 칸을 채웠어요. 제출해 보세요!</p>'; return; }
      if (!need.length) box.innerHTML = '<p class="empty-row ok">꼭 할 활동은 모두 채웠어요.</p>';
      line("아직 빈칸이나 '맞음'이 안 나온 답이 있는 슬라이드:", need);
      line("선택 활동의 빈칸:", opt);
    }
  }
  function refresh(n) { if (typeof n === "number") current = n; renderProgress(); }

  // 보내지 못한 제출을 다시 보냄
  function flushQueue() {
    const q = store.get(QUEUE, []).filter(item => item.subId); // 제출번호 없는 옛 보관본은 버림
    store.set(QUEUE, q);
    if (!q.length || !WEB_APP_URL) return Promise.resolve(0);
    return q.reduce((p, item) => p.then(left =>
      post(item).then(res => (res.ok || res.error === "학번 형식 오류" ? left : left.concat([item]))).catch(() => left.concat([item]))
    ), Promise.resolve([])).then(left => { store.set(QUEUE, left); return q.length - left.length; });
  }

  function setupSubmit() {
    const btn = document.getElementById("submitBtn");
    const idEl = document.getElementById("studentId");
    const status = document.getElementById("submitStatus");
    if (!btn || !idEl) return;
    const say = (t, cls) => { status.textContent = t; status.className = "status " + (cls || ""); };
    // 학번 칸은 첫 슬라이드에 두고, 확인 문구는 학번 칸 옆(#studentIdStatus)과 제출 화면(#studentIdView)에 보여 줍니다.
    const idStatus = document.getElementById("studentIdStatus");
    const idView = document.getElementById("studentIdView");
    const sayId = (t, cls) => { if (idStatus) { idStatus.textContent = t; idStatus.className = "status " + (cls || ""); } };
    const showId = () => {
      const v = idEl.value;
      if (idView) idView.textContent = ID_RE.test(v) ? `${v} (${+v.slice(1, 3)}반 ${+v.slice(3)}번)` : OK_ID.test(v) ? v : "아직 입력하지 않았어요";
      if (!v) sayId("");
      else if (v.length < 5) sayId("5자리를 모두 써 주세요.");
      else if (!ID_RE.test(v)) sayId(`학번 ${v}, 반가워요!`, "ok");
      else sayId(`${+v.slice(1, 3)}반 ${+v.slice(3)}번 학생, 반가워요!`, "ok");
    };
    let asked = ""; // 이미 서버에 물어본 학번 (같은 학번으로 여러 번 묻지 않음)
    idEl.addEventListener("input", () => {
      idEl.value = idEl.value.replace(/\D/g, "").slice(0, 5);
      if (OK_ID.test(idEl.value)) store.set("cn-student-id", idEl.value);
      showId();
      renderProgress();
      if (!OK_ID.test(idEl.value)) asked = ""; // 학번을 지웠다가 다시 쓰면 다시 물어본다
      else if (idEl.value !== asked) {
        asked = idEl.value;
        // 다른 학번으로 불러온 답이 화면에 있으면 지운다 (친구 답을 불러와 내 학번으로 내지 못하게)
        const from = store.get("cn-loaded-" + lesson, "");
        if (from && from !== idEl.value) { clearLoaded(); sayId(`다른 학번(${from})으로 불러온 답은 지웠어요.${LOAD_ENABLED ? ' 내 학번으로 제출한 답이 있으면 불러올게요.' : ''}`, "error"); }
        loadSubmitted(idEl.value, sayId, showId);
      }
    });
    showId();
    // 이 기기에 학번이 이미 저장돼 있고 칸이 모두 비어 있으면(다른 기기에서 하던 경우) 바로 불러온다
    if (OK_ID.test(idEl.value) && !fields().some(el => el.value.trim())) { asked = idEl.value; loadSubmitted(idEl.value, sayId, showId); }
    // 같은 내용을 두 번 내지 않도록, 마지막으로 제출에 성공한 내용의 지문을 기기에 남깁니다.
    const SENT = "cn-sent-" + lesson;
    const signOf = (id, answers, drawings) => {
      const t = id + "\u0001" + JSON.stringify(answers) + "\u0001" + JSON.stringify(drawings);
      let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
      return h + ":" + t.length;
    };
    let askedBlank = ""; // 빈칸이 있다고 한 번 알려 준 내용 (같은 내용으로 한 번 더 누르면 제출)
    btn.addEventListener("click", () => {
      const id = idEl.value.trim();
      if (!OK_ID.test(id)) {
        say("첫 화면에서 학번 5자리를 써 주세요. 예) 1반 5번 → 10105", "error");
        if (typeof onBadId === "function") onBadId();
        idEl.focus(); return;
      }
      const loadedFrom = store.get("cn-loaded-" + lesson, "");
      if (loadedFrom && loadedFrom !== id) {
        say(`다른 학번(${loadedFrom})으로 불러온 답은 낼 수 없어요. 첫 화면 학번을 다시 확인하세요.`, "error");
        return;
      }
      store.set("cn-student-id", id);
      const { answers, drawings } = collect();
      if (!Object.values(answers).some(v => v) && !Object.keys(drawings).length) {
        say("아직 쓴 답이 없어요. 활동을 하고 나서 제출해 주세요.", "error");
        return;
      }
      const empty = progress().filter(p => !p.optional).reduce((a, p) => a + (p.total - p.filled), 0);
      const sign = signOf(id, answers, drawings);
      if (store.get(SENT, "") === sign) {
        say("이미 같은 내용으로 냈어요. 답을 고친 뒤에 내면 새로 저장됩니다.", "ok");
        return;
      }
      if (empty && askedBlank !== sign) {
        askedBlank = sign;
        say(`아직 빈칸이나 '맞음'이 안 나온 답이 ${empty}개 있어요. 아래 버튼으로 찾아가 채우거나, 이대로 내려면 제출 버튼을 한 번 더 누르세요.`, "error");
        return;
      }
      askedBlank = "";
      const tries = {};
      Object.keys(attempts).forEach(k => { tries[k] = attempts[k].solved ? attempts[k].tries : "미해결(" + attempts[k].tries + ")"; });
      const subId = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      const body = { action: "submit", subId, lesson, studentId: id, answers, attempts: tries, drawings, clientTime: new Date().toISOString() };
      btn.disabled = true; say("제출하는 중…");
      const done = count => (store.set(SENT, sign), say(`제출했습니다. (${count}번째 제출)` + (empty ? ` 빈칸이나 '맞음'이 안 나온 답이 ${empty}개 있어요. 아래 버튼으로 찾아가 채운 뒤 다시 내도 됩니다.` : ""), "ok"));
      // 제출 응답을 못 받으면, 짧은 확인 요청으로 저장됐는지 다시 물어봅니다.
      const confirmSaved = (left) => new Promise(r => setTimeout(r, 2500))
        .then(() => post({ action: "status", lesson, subId }))
        .then(res => (res.ok && res.found ? res.count : (left > 1 ? confirmSaved(left - 1) : 0)))
        .catch(() => (left > 1 ? confirmSaved(left - 1) : 0));
      post(body)
        .then(res => {
          // 시트 쪽이 우리 반 학번만 받는 경우(손님 학번): 오류 대신 체험 완료로 안내하고 보관하지 않는다
          if (!res.ok && res.error === "학번 형식 오류") {
            // 시트가 우리 반 학번만 받는 동안: 손님 제출은 따로 된 "guest-차시" 탭에 남긴다 (학생 탭과 섞이지 않음).
            // 그 탭의 학번 칸은 자리 채움용 번호이고, 실제로 쓴 학번은 "손님 학번" 열에 있다.
            const guest = Object.assign({}, body, { lesson: "guest-" + lesson, studentId: GUEST_ID, subId: body.subId + "g",
              answers: Object.assign({ "손님 학번": id }, answers) });
            post(guest).catch(() => {});
            store.set(SENT, sign); say("체험해 주셔서 고마워요! 😊", "ok"); return;
          }
          if (!res.ok) throw new Error(res.error || "fail");
          done(res.count);
        })
        .catch(err => {
          console.warn("제출 응답 오류:", err);
          if (err.message === "no-url") {
            const q = store.get(QUEUE, []); q.push(body); store.set(QUEUE, q);
            say("아직 제출 주소가 준비되지 않아 이 기기에 보관했습니다.", "error");
            return;
          }
          say("제출을 확인하는 중…");
          return confirmSaved(4).then(count => {
            if (count) { done(count); return; }
            const q = store.get(QUEUE, []); q.push(body); store.set(QUEUE, q);
            say("응답을 받지 못해 이 기기에 보관했습니다. 다음에 이 페이지를 열 때 자동으로 다시 보냅니다. (두 번 저장되지는 않습니다)", "error");
          });
        })
        .finally(() => { btn.disabled = false; });
    });
  }

  // 다른 기기에서 이어 하기: 그 학번이 이 차시에 마지막으로 제출한 답을 시트에서 불러온다.
  // 인터넷이 없거나 제출 기록이 없으면 아무것도 하지 않는다. (손그림은 불러오지 않음)
  function loadSubmitted(id, sayId, showId) {
    if (!LOAD_ENABLED || !pageLoad || !WEB_APP_URL) return;
    post({ action: "load", lesson, studentId: id })
      .then(res => {
        if (!res || !res.ok || !res.found || !res.answers) return;
        const els = fields().filter(el => res.answers[el.dataset.q] != null);
        if (!els.length) return;
        const same = els.every(el => el.value.trim() === String(res.answers[el.dataset.q]).trim());
        if (same) return;
        const written = fields().some(el => el.value.trim());
        const when = new Date(res.time);
        const whenText = isNaN(when) ? "전에" : when.toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }) + "에";
        if (written && !confirm(`${whenText} 제출한 답이 있어요. 불러올까요?\n지금 이 화면에 쓴 답은 제출한 답으로 바뀝니다.`)) return;
        els.forEach(el => {
          el.value = String(res.answers[el.dataset.q]);
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        });
        Object.keys(res.attempts || {}).forEach(k => {
          const v = String(res.attempts[k]);
          const m = v.match(/^미해결\((\d+)\)$/);
          if (m) attempts[k] = { tries: +m[1], solved: false };
          else if (/^\d+$/.test(v)) attempts[k] = { tries: +v, solved: true, answer: String(res.answers[k] ?? "").trim() };
        });
        Object.values(restoreMark).forEach(f => f());
        store.set("cn-loaded-" + lesson, id); // 이 화면의 답은 이 학번에서 불러온 것
        saveDraft();
        renderProgress();
        showId();
        const draw = document.querySelector("canvas[data-draw]") ? " 손그림은 불러오지 않아요." : "";
        sayId(`${+id.slice(1, 3)}반 ${+id.slice(3)}번 학생, ${whenText} 제출한 답을 불러왔어요. (${res.count}번째 제출)${draw}`, "ok");
      })
      .catch(() => {});
  }

  // 다른 학번에서 불러온 답을 모두 지운다.
  function clearLoaded() {
    fields().forEach(el => {
      el.value = "";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    Object.keys(attempts).forEach(k => delete attempts[k]);
    Object.values(restoreMark).forEach(f => f());
    store.set("cn-loaded-" + lesson, "");
    saveDraft();
    renderProgress();
  }

  // 체험용 "처음부터" 버튼: 이 기기(브라우저)에 남은 이 차시의 답·학번을 지우고 처음 화면으로 다시 연다.
  // 보내지 못한 제출(cn-queue)과 메인 입구 암호(cn-gate)는 지우지 않는다. 오프라인판(srcdoc)에는 자체 버튼이 있어 넣지 않는다.
  function setupReset() {
    if (location.protocol === "about:" || document.getElementById("cnResetBtn")) return;
    const st = document.createElement("style");
    st.textContent = "#cnResetBtn{flex:none;align-self:center;margin-left:auto;display:inline-flex;align-items:center;gap:5px;min-height:38px;padding:0 14px;border:1px solid #c9c4b8;border-radius:999px;background:#fbf9f3;color:#15171a;font:inherit;font-size:14px;font-weight:700;cursor:pointer;white-space:nowrap}#cnResetBtn:hover{background:#e7e3d9}#cnResetBtn.float{position:fixed;top:10px;right:10px;z-index:50}@media(max-width:520px){#cnResetBtn{min-height:36px;padding:0 11px;font-size:13px}}";
    document.head.appendChild(st);
    const b = document.createElement("button");
    b.type = "button"; b.id = "cnResetBtn"; b.textContent = "↺ 처음부터";
    b.title = "이 기기에 남아 있는 답과 학번을 지우고 처음부터 해요";
    b.setAttribute("aria-label", "이 기기에 남은 답 지우고 처음부터");
    const bar = document.querySelector(".topbar");
    if (bar) { const badge = bar.querySelector(".badge"); badge ? bar.insertBefore(b, badge) : bar.appendChild(b); }
    else { b.classList.add("float"); document.body.appendChild(b); }
    b.addEventListener("click", () => {
      if (!confirm("이 기기에 남아 있는 답과 학번을 모두 지우고 처음부터 할까요?\n(이미 제출한 답은 지워지지 않아요)")) return;
      try {
        Object.keys(localStorage).forEach(k => {
          if (k === "cn-student-id" || /^cn-(draft|loaded|sent)-/.test(k)) localStorage.removeItem(k);
        });
        sessionStorage.clear();
      } catch (e) {}
      fields().forEach(el => { el.value = ""; });
      location.replace(location.pathname + location.search);
    });
  }

  function init(opts) {
    lesson = opts.lesson;
    onBadId = opts.onBadId || null;
    goto = opts.goto || null;
    pageLoad = opts.load !== false;
    loadDraft();
    fields().forEach(el => {
      // 이름표(label)가 없는 칸은 화면 읽기 프로그램이 읽을 이름을 붙인다
      if (el.type !== "hidden" && !el.closest("label") && !el.getAttribute("aria-label")) el.setAttribute("aria-label", el.dataset.q);
      el.addEventListener("input", () => { saveDraft(); renderProgress(); });
      el.addEventListener("change", () => { saveDraft(); renderProgress(); });
    });
    // 서술형 칸은 400자까지 (AI 대화를 통째로 붙여 넣는 것을 막음). 페이지에서 따로 정한 칸은 그대로 둔다
    fields().forEach(el => { if (el.tagName === "TEXTAREA" && !(el.maxLength > 0)) el.maxLength = 400; });
    // AI에게 묻는 활동이 없는 슬라이드의 서술형 칸에는 "내 말로 쓰기" 안내를 넣는다
    fields().forEach(el => {
      if (el.tagName !== "TEXTAREA" || el.placeholder) return;
      const sl = el.closest(".slide");
      const lab = el.closest("label");
      if (lab && /계산 과정/.test(lab.textContent)) { el.placeholder = "계산한 식을 차례로 써 보세요."; return; }
      if (sl && /AI/.test(sl.textContent)) return;
      el.placeholder = "내 생각을 내 말로 써 보세요.";
    });
    setupChecks();
    setupDrawings();
    setupSubmit();
    setupReset();
    renderProgress();
    flushQueue();
    window.addEventListener("online", flushQueue);
  }

  return { init, refresh };
})();

/* 화면 꺼짐 방지 (러닝페어 부스 태블릿용): 이 페이지가 보이는 동안 화면이 꺼지지 않게 한다.
   지원하지 않는 브라우저에서는 아무 일도 하지 않는다. 다른 앱에 갔다 오거나 화면을 누르면 다시 건다. */
(function () {
  if (!("wakeLock" in navigator)) return;
  let lock = null;
  const keep = () => {
    if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
    navigator.wakeLock.request("screen").then(l => { lock = l; }).catch(() => {});
  };
  keep();
  document.addEventListener("visibilitychange", keep);
  ["pointerdown", "keydown"].forEach(t => document.addEventListener(t, keep, { passive: true }));
})();
