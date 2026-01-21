// src/surveyMain.js
import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import {
  getFirestore,
  collection,
  addDoc,
  serverTimestamp,
} from "firebase/firestore";

import { firebaseConfig } from "./firebaseConfig.js";

// ---------- Firebase init ----------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- DOM ----------
const userBadge = document.getElementById("userBadge");
const logoutBtn = document.getElementById("logoutBtn");

const surveyForm = document.getElementById("surveyForm");
const questionsEl = document.getElementById("questions");
const statusEl = document.getElementById("status");

const gradeEl = document.getElementById("grade");
const classTypeEl = document.getElementById("classType");

const submitBtn = document.getElementById("submitBtn");
const resetBtn = document.getElementById("resetBtn");

// ---------- Survey definition (Affective domain, HS Math) ----------
const SCALE = [
  { v: 1, label: "1 전혀 그렇지 않다" },
  { v: 2, label: "2 그렇지 않다" },
  { v: 3, label: "3 보통이다" },
  { v: 4, label: "4 그렇다" },
  { v: 5, label: "5 매우 그렇다" },
];

const QUESTIONS = [
  {
    id: "Q1_interest",
    text: "수학 수업 내용이 흥미롭게 느껴진다.",
  },
  {
    id: "Q2_value",
    text: "수학을 배우는 것이 나에게 의미 있고 가치 있다고 느낀다.",
  },
  {
    id: "Q3_selfefficacy",
    text: "수학 문제를 스스로 해결할 수 있다는 자신감이 있다.",
  },
  {
    id: "Q4_anxiety_rev",
    text: "수학 수업이나 평가를 생각하면 불안하거나 긴장된다.",
    reverseCoded: true, // 분석 시 필요하면 역채점 가능하도록 표시
  },
  {
    id: "Q5_persistence",
    text: "어려운 수학 문제도 포기하지 않고 끝까지 시도하려고 한다.",
  },
];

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

function renderQuestions() {
  const html = QUESTIONS.map((q, idx) => {
    const name = q.id;
    const title = `${idx + 1}. ${escapeHtml(q.text)}`;
    const note = q.reverseCoded ? `<div class="qnote muted">* (분석 시 역채점 문항)</div>` : "";
    const options = SCALE.map(
      (s) => `
        <label class="radio">
          <input type="radio" name="${name}" value="${s.v}" required />
          <span>${escapeHtml(s.label)}</span>
        </label>
      `
    ).join("");

    return `
      <div class="qcard">
        <div class="qtitle">${title}</div>
        ${note}
        <div class="qopts">${options}</div>
      </div>
    `;
  }).join("");

  questionsEl.innerHTML = html;
}

function getAnswersFromForm(formEl) {
  const fd = new FormData(formEl);
  const answers = {};
  for (const q of QUESTIONS) {
    const v = fd.get(q.id);
    if (v == null) return { ok: false, reason: `${q.id} 누락` };
    answers[q.id] = Number(v);
  }
  return { ok: true, answers };
}

function resetFormUI() {
  surveyForm.reset();
  setStatus("", "info");
}

// ---------- Auth ----------
let currentUser = null;

onAuthStateChanged(auth, (user) => {
  if (!user) {
    // 로그인 안 되어 있으면 메인으로 돌려보냄
    window.location.href = "/index.html";
    return;
  }

  currentUser = user;

  const name = user.displayName || "사용자";
  const email = user.email || "";
  userBadge.textContent = `${name}${email ? ` (${email})` : ""}`;
  userBadge.classList.remove("hidden");

  setStatus("응답을 작성한 뒤 제출하세요.", "info");
});

// 로그아웃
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

// ---------- Submit ----------
surveyForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) {
    setStatus("로그인 상태가 아닙니다. 메인으로 이동합니다.", "warn");
    window.location.href = "/index.html";
    return;
  }

  // 기본 메타
  const grade = gradeEl.value;
  const classType = (classTypeEl.value || "").trim();

  if (!grade) {
    setStatus("대상 학년을 선택하세요.", "warn");
    return;
  }

  const parsed = getAnswersFromForm(surveyForm);
  if (!parsed.ok) {
    setStatus("모든 문항에 응답하세요.", "warn");
    return;
  }

  // Firestore 저장 payload
  const docData = {
    type: "affective_math_survey_v1",
    createdAt: serverTimestamp(),

    // 익명화/식별자 전략: 기본은 uid 저장 (분석/중복 방지용)
    // 원하면 email은 저장하지 않는 것이 일반적으로 안전함.
    uid: currentUser.uid,

    meta: {
      grade,
      classType: classType || null,
      userAgent: navigator.userAgent,
      locale: navigator.language,
    },

    answers: parsed.answers,

    // 문항 정의(버전 관리/추후 분석 편의)
    questions: QUESTIONS.map((q) => ({
      id: q.id,
      text: q.text,
      reverseCoded: !!q.reverseCoded,
      scale: "1-5 Likert",
    })),
  };

  try {
    submitBtn.disabled = true;
    setStatus("제출 중...", "info");

    await addDoc(collection(db, "surveys"), docData);

    setStatus("제출 완료. 감사합니다.", "ok");
    // 제출 후 초기화(원치 않으면 주석 처리)
    resetFormUI();
  } catch (err) {
    console.error(err);
    setStatus(`제출 실패: ${err?.message || "unknown error"}`, "err");
  } finally {
    submitBtn.disabled = false;
  }
});

// 초기화 버튼
resetBtn.addEventListener("click", () => {
  resetFormUI();
});

// ---------- Render ----------
renderQuestions();
