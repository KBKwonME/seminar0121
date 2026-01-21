// src/analyzeMain.js
import { initializeApp } from "firebase/app";
import { getAuth, onAuthStateChanged, signOut } from "firebase/auth";
import {
  getFirestore,
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
} from "firebase/firestore";

import { firebaseConfig } from "./firebaseConfig.js";

// ---------- Firebase init ----------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- DOM ----------
const userBadge = document.getElementById("userBadge");
const logoutBtn = document.getElementById("logoutBtn");
const statusEl = document.getElementById("status");

const surveyCountEl = document.getElementById("surveyCount");
const questionSelect = document.getElementById("questionSelect");
const distNoteEl = document.getElementById("distNote");

const avgCanvas = document.getElementById("avgChart");
const distCanvas = document.getElementById("distChart");

const albumEl = document.getElementById("album");
const imageCountEl = document.getElementById("imageCount");

// ---------- Helpers ----------
function setStatus(msg, type = "info") {
  statusEl.textContent = msg || "";
  statusEl.dataset.type = type;
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDomain(d) {
  if (d === "affective") return "정의적";
  if (d === "cognitive") return "인지";
  if (d === "psychomotor") return "심동";
  return d || "-";
}

function formatGrade(g) {
  if (g === "1") return "고1";
  if (g === "2") return "고2";
  if (g === "3") return "고3";
  if (g === "other") return "기타";
  return g || "-";
}

function safeNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}

// ---------- Survey question mapping ----------
// (surveyMain.js에서 저장한 answers keys와 동일해야 함)
const QUESTIONS = [
  { id: "Q1_interest", label: "Q1 흥미", text: "수학 수업 내용이 흥미롭게 느껴진다." },
  { id: "Q2_value", label: "Q2 가치", text: "수학을 배우는 것이 의미 있고 가치 있다고 느낀다." },
  { id: "Q3_selfefficacy", label: "Q3 자신감", text: "수학 문제를 스스로 해결할 수 있다는 자신감이 있다." },
  { id: "Q4_anxiety_rev", label: "Q4 불안", text: "수학 수업/평가를 생각하면 불안하거나 긴장된다." },
  { id: "Q5_persistence", label: "Q5 끈기", text: "어려운 문제도 포기하지 않고 끝까지 시도한다." },
];

const LIKERT = [1, 2, 3, 4, 5];

function initQuestionSelect() {
  questionSelect.innerHTML = QUESTIONS.map(
    (q) => `<option value="${q.id}">${escapeHtml(q.label)} - ${escapeHtml(q.text)}</option>`
  ).join("");
}

// ---------- Simple canvas charts (no external libs) ----------
function drawBarChart(canvas, labels, values, opts = {}) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;

  // ✅ 하단 여백을 넉넉히 (라벨/숫자 잘림 방지)
  const padding = 44;
  const topPad = 18;
  const bottomPad = opts.bottomPad ?? 92; // <- 핵심: 52 → 92

  ctx.clearRect(0, 0, W, H);

  // background
  ctx.fillStyle = "rgba(255,255,255,0.02)";
  ctx.fillRect(0, 0, W, H);

  const maxV = Math.max(1, ...values.map((v) => (Number.isFinite(v) ? v : 0)));
  const minV = opts.min ?? 0;
  const maxY = opts.max ?? maxV;

  const plotX0 = padding;
  const plotY0 = topPad;
  const plotW = W - padding * 2;
  const plotH = H - topPad - bottomPad;

  // axes
  ctx.strokeStyle = "rgba(0,0,0,0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotX0, plotY0);
  ctx.lineTo(plotX0, plotY0 + plotH);
  ctx.lineTo(plotX0 + plotW, plotY0 + plotH);
  ctx.stroke();

  // y ticks
  const ticks = opts.ticks ?? 4;
  ctx.fillStyle = "rgba(0,0,0,0.65)";
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";

  for (let t = 0; t <= ticks; t++) {
    const y = plotY0 + (plotH * t) / ticks;
    const v = maxY - ((maxY - minV) * t) / ticks;

    ctx.strokeStyle = "rgba(0,0,0,0.06)";
    ctx.beginPath();
    ctx.moveTo(plotX0, y);
    ctx.lineTo(plotX0 + plotW, y);
    ctx.stroke();

    ctx.fillText(v.toFixed(opts.yDecimals ?? 0), 8, y + 4);
  }

  // bars
  const n = labels.length;
  const gap = 12;
  const barW = Math.max(24, (plotW - gap * (n - 1)) / n);

  ctx.textBaseline = "alphabetic";

  for (let i = 0; i < n; i++) {
    const v = Number.isFinite(values[i]) ? values[i] : 0;

    const x = plotX0 + i * (barW + gap);
    const h = ((v - minV) / (maxY - minV)) * plotH;
    const y = plotY0 + plotH - h;

    // bar
    ctx.fillStyle = "rgba(37, 99, 235, 0.55)";
    ctx.fillRect(x, y, barW, h);

    // value text (bar top)
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
    const txt = opts.valueFormat ? opts.valueFormat(v) : String(v);
    ctx.fillText(txt, x + 4, Math.max(14, y - 8));

    // ✅ x label: 하단 영역 안쪽(캔버스 안)으로 확실히
    ctx.fillStyle = "rgba(0,0,0,0.70)";
    ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
    const lab = String(labels[i]);

    // 라벨 위치를 plot 아래 + 32px로 고정
    const labX = x + 2;
    const labY = plotY0 + plotH + 32;

    ctx.fillText(lab, labX, labY);
  }

  // ✅ 추가로 (선택) x축 아래에 보조 눈금(분포 그래프에서 1~5가 더 또렷)
  if (opts.showXTicks) {
    ctx.strokeStyle = "rgba(0,0,0,0.06)";
    for (let i = 0; i < n; i++) {
      const x = plotX0 + i * (barW + gap);
      ctx.beginPath();
      ctx.moveTo(x + barW / 2, plotY0 + plotH);
      ctx.lineTo(x + barW / 2, plotY0 + plotH + 8);
      ctx.stroke();
    }
  }
}

function drawCountChart(canvas, labels, counts) {
  drawBarChart(canvas, labels, counts, {
    min: 0,
    max: Math.max(1, ...counts),
    ticks: 4,
    yDecimals: 0,
    valueFormat: (v) => String(Math.round(v)),
  });
}

// ---------- Data aggregation ----------
let surveys = []; // {answers, ...}
let images = [];  // {...}

function computeSurveyStats(surveysArr) {
  const n = surveysArr.length;

  // averages per question
  const sums = Object.fromEntries(QUESTIONS.map((q) => [q.id, 0]));
  const counts = Object.fromEntries(QUESTIONS.map((q) => [q.id, 0]));

  // distributions per question (1..5)
  const dist = Object.fromEntries(
    QUESTIONS.map((q) => [q.id, Object.fromEntries(LIKERT.map((k) => [k, 0]))])
  );

  for (const s of surveysArr) {
    const a = s.answers || {};
    for (const q of QUESTIONS) {
      const v = safeNum(a[q.id]);
      if (v == null) continue;
      if (!LIKERT.includes(v)) continue;

      sums[q.id] += v;
      counts[q.id] += 1;
      dist[q.id][v] += 1;
    }
  }

  const avgs = QUESTIONS.map((q) => {
    const c = counts[q.id];
    return c ? sums[q.id] / c : NaN;
  });

  return { n, avgs, dist, countsPerQuestion: counts };
}

function updateSurveyUI() {
  const stats = computeSurveyStats(surveys);
  surveyCountEl.textContent = String(stats.n);

  // 평균 그래프
  const avgLabels = QUESTIONS.map((q) => q.label);
  const avgValues = stats.avgs.map((v) => (Number.isFinite(v) ? Number(v.toFixed(2)) : 0));

  drawBarChart(avgCanvas, avgLabels, avgValues, {
    min: 1,
    max: 5,
    ticks: 4,
    yDecimals: 0,
    valueFormat: (v) => (Number.isFinite(v) ? v.toFixed(2) : "-"),
  });

  // 선택 문항 분포
  const qid = questionSelect.value || QUESTIONS[0].id;
  const qObj = QUESTIONS.find((x) => x.id === qid) || QUESTIONS[0];
  const d = stats.dist[qid] || Object.fromEntries(LIKERT.map((k) => [k, 0]));
  const distLabels = LIKERT.map((k) => String(k));
  const distCounts = LIKERT.map((k) => d[k] || 0);

  drawCountChart(distCanvas, distLabels, distCounts);
  distNoteEl.textContent = `문항: ${qObj.label} - ${qObj.text}`;
}

// ---------- Image album UI ----------
function renderAlbum() {
  imageCountEl.textContent = `이미지 수: ${images.length}`;

  if (images.length === 0) {
    albumEl.innerHTML = `<div class="muted">업로드된 이미지가 없습니다.</div>`;
    return;
  }

  albumEl.innerHTML = images
    .map((img) => {
      const itemId = escapeHtml(img.itemId ?? "-");
      const grade = escapeHtml(formatGrade(img.grade));
      const domain = escapeHtml(formatDomain(img.domain));
      const url = escapeHtml(img.downloadURL ?? "");
      const storagePath = escapeHtml(img.storagePath ?? "");

      return `
        <div class="album-item">
          <div class="album-thumb">
            ${
              url
                ? `<img src="${url}" alt="uploaded" loading="lazy" />`
                : `<div class="thumb thumb--empty muted">No Image</div>`
            }
          </div>
          <div class="album-meta">
            <div class="album-line"><b>문항</b> ${itemId}</div>
            <div class="album-line"><b>학년</b> ${grade} / <b>영역</b> ${domain}</div>
            <div class="album-line muted" style="font-size:12px;"><b>Storage</b> ${storagePath}</div>
            ${
              url
                ? `<a class="album-link" href="${url}" target="_blank" rel="noopener noreferrer">URL 열기</a>`
                : ""
            }
          </div>
        </div>
      `;
    })
    .join("");
}

// ---------- Firestore listeners ----------
let unsubscribeSurveys = null;
let unsubscribeImages = null;

function startListeners() {
  if (!unsubscribeSurveys) {
    // 최신순 300개 (원하면 증가 가능)
    const qSurveys = query(collection(db, "surveys"), orderBy("createdAt", "desc"), limit(300));
    unsubscribeSurveys = onSnapshot(
      qSurveys,
      (snap) => {
        surveys = [];
        snap.forEach((d) => surveys.push({ id: d.id, ...d.data() }));
        updateSurveyUI();
        setStatus("데이터 로드 완료.", "ok");
      },
      (err) => {
        console.error(err);
        setStatus(`설문 로드 실패: ${err?.message || "unknown error"}`, "err");
      }
    );
  }

  if (!unsubscribeImages) {
    const qImages = query(collection(db, "images"), orderBy("createdAt", "desc"), limit(60));
    unsubscribeImages = onSnapshot(
      qImages,
      (snap) => {
        images = [];
        snap.forEach((d) => images.push({ id: d.id, ...d.data() }));
        renderAlbum();
      },
      (err) => {
        console.error(err);
        setStatus(`이미지 로드 실패: ${err?.message || "unknown error"}`, "err");
      }
    );
  }
}

// ---------- Auth ----------
let currentUser = null;

onAuthStateChanged(auth, (user) => {
  if (!user) {
    window.location.href = "/index.html";
    return;
  }
  currentUser = user;

  const name = user.displayName || "사용자";
  const email = user.email || "";
  userBadge.textContent = `${name}${email ? ` (${email})` : ""}`;
  userBadge.classList.remove("hidden");

  setStatus("데이터를 불러오는 중...", "info");
  startListeners();
});

logoutBtn.addEventListener("click", async () => {
  try {
    setStatus("로그아웃 중...", "info");
    await signOut(auth);
    window.location.href = "/index.html";
  } catch (err) {
    console.error(err);
    setStatus(`로그아웃 실패: ${err?.message || "unknown error"}`, "err");
  }
});

// ---------- UI init ----------
initQuestionSelect();
questionSelect.addEventListener("change", () => updateSurveyUI());
