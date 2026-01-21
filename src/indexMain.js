// src/indexMain.js
// Firebase modular(v9+) 사용
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";

// 프로젝트 요구사항: firebaseConfig js에 설정 저장해서 사용
// 아래 경로는 예시입니다. 실제 파일 위치에 맞춰 수정하세요.
// 예: /src/firebaseConfig.js  (export const firebaseConfig = {...})
import { firebaseConfig } from "./firebaseConfig.js";

// ---------- Firebase init ----------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

// ---------- DOM ----------
const loginBtn = document.getElementById("loginBtn");
const logoutBtn = document.getElementById("logoutBtn");
const userBadge = document.getElementById("userBadge");
const statusEl = document.getElementById("status");

const goSurvey = document.getElementById("goSurvey");
const goImage = document.getElementById("goImage");
const goAnalyze = document.getElementById("goAnalyze");

// ---------- Helpers ----------
function setStatus(msg, type = "info") {
  statusEl.textContent = msg || "";
  statusEl.dataset.type = type;
}

function setEnabled(linkEl, enabled) {
  if (enabled) {
    linkEl.classList.remove("disabled");
    linkEl.setAttribute("aria-disabled", "false");
    linkEl.tabIndex = 0;
  } else {
    linkEl.classList.add("disabled");
    linkEl.setAttribute("aria-disabled", "true");
    linkEl.tabIndex = -1;
  }
}

function renderAuthed(user) {
  // UI: 로그인 버튼 숨기고 로그아웃 버튼 표시
  loginBtn.classList.add("hidden");
  logoutBtn.classList.remove("hidden");

  // Badge 표시
  const name = user.displayName || "사용자";
  const email = user.email || "";
  userBadge.textContent = `${name}${email ? ` (${email})` : ""}`;
  userBadge.classList.remove("hidden");

  // 메뉴 활성화
  setEnabled(goSurvey, true);
  setEnabled(goImage, true);
  setEnabled(goAnalyze, true);

  setStatus("로그인 완료. 기능을 사용할 수 있습니다.", "ok");
}

function renderUnAuthed() {
  loginBtn.classList.remove("hidden");
  logoutBtn.classList.add("hidden");

  userBadge.classList.add("hidden");
  userBadge.textContent = "";

  setEnabled(goSurvey, false);
  setEnabled(goImage, false);
  setEnabled(goAnalyze, false);

  setStatus("로그인이 필요합니다.", "warn");
}

// disabled 상태에서 클릭 방지 (a 태그)
[goSurvey, goImage, goAnalyze].forEach((a) => {
  a.addEventListener("click", (e) => {
    if (a.classList.contains("disabled")) {
      e.preventDefault();
      setStatus("로그인 후 이용할 수 있습니다.", "warn");
    }
  });
});

// ---------- Events ----------
loginBtn.addEventListener("click", async () => {
  try {
    setStatus("로그인 중...", "info");
    await signInWithPopup(auth, provider);
    // onAuthStateChanged에서 UI 갱신
  } catch (err) {
    console.error(err);
    setStatus(`로그인 실패: ${err?.message || "unknown error"}`, "err");
  }
});

logoutBtn.addEventListener("click", async () => {
  try {
    setStatus("로그아웃 중...", "info");
    await signOut(auth);
  } catch (err) {
    console.error(err);
    setStatus(`로그아웃 실패: ${err?.message || "unknown error"}`, "err");
  }
});

// ---------- Auth state ----------
onAuthStateChanged(auth, (user) => {
  if (user) renderAuthed(user);
  else renderUnAuthed();
});
