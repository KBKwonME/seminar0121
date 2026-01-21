// src/imageMain.js
import { initializeApp } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  signOut,
} from "firebase/auth";
import {
  getFirestore,
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  deleteDoc,
  doc,
  serverTimestamp,
} from "firebase/firestore";
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject,
} from "firebase/storage";

import { firebaseConfig } from "./firebaseConfig.js";

// ---------- Firebase init ----------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

// ---------- DOM ----------
const userBadge = document.getElementById("userBadge");
const logoutBtn = document.getElementById("logoutBtn");

const uploadForm = document.getElementById("uploadForm");
const itemIdEl = document.getElementById("itemId");
const gradeEl = document.getElementById("grade");
const domainEl = document.getElementById("domain");
const imageFileEl = document.getElementById("imageFile");

const uploadBtn = document.getElementById("uploadBtn");
const resetBtn = document.getElementById("resetBtn");
const statusEl = document.getElementById("status");

const listEl = document.getElementById("list");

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

function sanitizeForPath(s) {
  // Storage 경로 안전용(너무 엄격할 필요는 없지만 최소한의 정리)
  return String(s).trim().replaceAll(/[^\w\-]/g, "_").slice(0, 60) || "item";
}

function resetFormUI() {
  uploadForm.reset();
  setStatus("", "info");
}

function bytesToMB(bytes) {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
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

  setStatus("이미지를 업로드하거나 목록을 확인하세요.", "info");
  startListListener();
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

// ---------- Upload ----------
uploadForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;

  const itemId = itemIdEl.value.trim();
  const grade = gradeEl.value;
  const domain = domainEl.value;
  const file = imageFileEl.files?.[0];

  if (!itemId) return setStatus("문항 ID를 입력하세요.", "warn");
  if (!grade) return setStatus("대상 학년을 선택하세요.", "warn");
  if (!domain) return setStatus("영역을 선택하세요.", "warn");
  if (!file) return setStatus("이미지 파일을 선택하세요.", "warn");

  if (!file.type.startsWith("image/")) {
    return setStatus("이미지 파일만 업로드할 수 있습니다.", "warn");
  }

  // (선택) 업로드 제한: 예시로 10MB
  const MAX_MB = 10;
  if (bytesToMB(file.size) > MAX_MB) {
    return setStatus(`파일이 너무 큽니다. ${MAX_MB}MB 이하로 업로드하세요.`, "warn");
  }

  try {
    uploadBtn.disabled = true;
    setStatus("업로드 중...", "info");

    // Storage 경로 설계: images/{uid}/{timestamp}_{itemId}_{filename}
    const safeItemId = sanitizeForPath(itemId);
    const ts = Date.now();
    const safeName = sanitizeForPath(file.name);
    const storagePath = `images/${currentUser.uid}/${ts}_${safeItemId}_${safeName}`;

    const storageRef = ref(storage, storagePath);

    // 업로드
    const snapshot = await uploadBytes(storageRef, file, {
      contentType: file.type,
      customMetadata: {
        uid: currentUser.uid,
        itemId,
        grade,
        domain,
      },
    });

    // 다운로드 URL
    const downloadURL = await getDownloadURL(snapshot.ref);

    // Firestore 메타 저장
    const docData = {
      type: "item_image_v1",
      createdAt: serverTimestamp(),

      uid: currentUser.uid,

      itemId,
      grade,
      domain,

      file: {
        name: file.name,
        size: file.size,
        contentType: file.type,
      },

      storagePath,
      downloadURL,
    };

    await addDoc(collection(db, "images"), docData);

    setStatus("업로드 완료.", "ok");
    resetFormUI();
  } catch (err) {
    console.error(err);
    setStatus(`업로드 실패: ${err?.message || "unknown error"}`, "err");
  } finally {
    uploadBtn.disabled = false;
  }
});

resetBtn.addEventListener("click", () => resetFormUI());

// ---------- List + Delete ----------
let unsubscribeList = null;

function startListListener() {
  if (unsubscribeList) return;

  const q = query(collection(db, "images"), orderBy("createdAt", "desc"), limit(30));

  unsubscribeList = onSnapshot(
    q,
    (snap) => {
      const rows = [];
      snap.forEach((d) => rows.push({ id: d.id, ...d.data() }));

      if (rows.length === 0) {
        listEl.innerHTML = `<div class="muted">아직 업로드된 이미지가 없습니다.</div>`;
        return;
      }

      listEl.innerHTML = rows
        .map((r) => renderRow(r))
        .join("");

      // 삭제 버튼 핸들러 바인딩
      rows.forEach((r) => {
        const btn = document.getElementById(`del_${r.id}`);
        if (btn) {
          btn.addEventListener("click", () => handleDelete(r));
        }
      });
    },
    (err) => {
      console.error(err);
      setStatus(`목록 로드 실패: ${err?.message || "unknown error"}`, "err");
    }
  );
}

function renderRow(r) {
  const itemId = escapeHtml(r.itemId ?? "");
  const grade = escapeHtml(r.grade ?? "");
  const domain = escapeHtml(r.domain ?? "");
  const url = escapeHtml(r.downloadURL ?? "");
  const storagePath = escapeHtml(r.storagePath ?? "");

  // 간단 카드형 + 이미지 미리보기 + URL + 삭제 버튼
  return `
    <div class="list-item">
      <div class="list-item__left">
        <div class="meta">
          <div><b>문항 ID</b> ${itemId}</div>
          <div><b>학년</b> ${grade} / <b>영역</b> ${domain}</div>
          <div class="muted" style="font-size:12px;"><b>Storage</b> ${storagePath}</div>
          <div class="url">
            <b>URL</b>
            <a class="link" href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>
          </div>
        </div>
      </div>

      <div class="list-item__right">
        ${
          url
            ? `<img class="thumb" src="${url}" alt="uploaded image" loading="lazy" />`
            : `<div class="thumb thumb--empty muted">No Preview</div>`
        }
        <button id="del_${r.id}" class="btn btn-ghost btn-danger" type="button">
          삭제
        </button>
      </div>
    </div>
  `;
}

async function handleDelete(row) {
  if (!currentUser) return;

  // (권장) 본인 업로드만 삭제 가능
  if (row.uid && row.uid !== currentUser.uid) {
    setStatus("본인이 업로드한 항목만 삭제할 수 있습니다.", "warn");
    return;
  }

  const ok = window.confirm("이 항목을 삭제할까요? (스토리지 파일 + DB 기록 삭제)");
  if (!ok) return;

  try {
    setStatus("삭제 중...", "info");

    // 1) Storage 파일 삭제
    if (row.storagePath) {
      const fileRef = ref(storage, row.storagePath);
      await deleteObject(fileRef);
    }

    // 2) Firestore 문서 삭제
    await deleteDoc(doc(db, "images", row.id));

    setStatus("삭제 완료.", "ok");
  } catch (err) {
    console.error(err);
    setStatus(`삭제 실패: ${err?.message || "unknown error"}`, "err");
  }
}
