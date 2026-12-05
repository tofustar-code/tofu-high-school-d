const SITE_CONFIG = {
  githubUrl: "https://tofustar-code.github.io/tofu-high-school-d/",
  supabaseUrl: "https://susfxvtsampovqaqdaeh.supabase.co",
  supabaseKey: "sb_publishable_SdKJ4L_jxXVNXxqdz9hZuA_ak7Phb_S",
  teacherUid: "3e499c7d-71b3-4ab6-8c98-8f19be3be79a",
  thinkerbellUrl: "https://sites.google.com/view/tofu1/%ED%99%88",
  chatgptUrl: "https://chatgpt.com/"
};

const CLASSES = ["1반", "2반", "3반", "4반", "5반", "6반"];
const GROUPS = ["1모둠", "2모둠", "3모둠", "4모둠", "5모둠"];
const SCHOOL_TYPES = ["일반고", "특성화고", "마이스터고", "특목고", "자사고", "기타"];

class SupabaseClient {
  constructor(url, anonKey) {
    this.url = url.replace(/\/+$/, "");
    this.anonKey = anonKey;
    this.accessToken = null;
    this.user = null;
    this.localAdminMode = false;
    this.restoreSession();
  }

  restoreSession() {
    try {
      const raw = localStorage.getItem("dubu_sb_auth_v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.localAdminMode) {
          this.localAdminMode = true;
          this.user = { id: SITE_CONFIG.teacherUid, email: "teacher@local.admin" };
          return;
        }
        if (parsed.access_token && parsed.user) {
          this.accessToken = parsed.access_token;
          this.user = parsed.user;
        }
      }
    } catch (e) {}
  }

  isJwtExpiredOrNearExpiry(jwt) {
    if (!jwt || typeof jwt !== "string" || !jwt.includes(".")) return false;
    try {
      const parts = jwt.split(".");
      if (parts.length !== 3) return false;
      const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const jsonStr = decodeURIComponent(escape(atob(b64)));
      const payload = JSON.parse(jsonStr);
      if (!payload.exp) return false;
      const nowSec = Math.floor(Date.now() / 1000);
      return payload.exp <= nowSec + 30;
    } catch (e) {
      return false;
    }
  }

  async refreshAccessTokenIfNeeded() {
    if (!this.accessToken) return;
    if (!this.isJwtExpiredOrNearExpiry(this.accessToken)) return;
    try {
      const raw = localStorage.getItem("dubu_sb_auth_v1");
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.refresh_token) {
        const res = await fetch(`${this.url}/auth/v1/token?grant_type=refresh_token`, {
          method: "POST",
          headers: { "apikey": this.anonKey, "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: parsed.refresh_token })
        });
        if (res.ok) {
          const refreshed = await res.json();
          if (refreshed.access_token) {
            this.accessToken = refreshed.access_token;
            if (refreshed.user) this.user = refreshed.user;
            localStorage.setItem("dubu_sb_auth_v1", JSON.stringify(refreshed));
            return;
          }
        }
      }
    } catch (e) {}
    // 갱신 불가 시 만료된 사용자 토큰을 비우고 anonKey로 전환
    this.accessToken = null;
    if (!this.localAdminMode) {
      this.user = null;
      localStorage.removeItem("dubu_sb_auth_v1");
    }
  }

  getHeaders(extra = {}, forceAnon = false) {
    const useUserToken = !forceAnon && this.accessToken && !this.isJwtExpiredOrNearExpiry(this.accessToken);
    const token = useUserToken ? this.accessToken : this.anonKey;
    return {
      "apikey": this.anonKey,
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
      ...extra
    };
  }

  async requestWithJwtRecovery(method, path, extraHeaders = {}, body = undefined) {
    await this.refreshAccessTokenIfNeeded();
    const opts = {
      method,
      headers: this.getHeaders(extraHeaders, false)
    };
    if (body !== undefined) opts.body = JSON.stringify(body);

    let res = await fetch(`${this.url}${path}`, opts);
    if (!res.ok) {
      const txt = await res.text();
      if (/PGRST303|JWT expired/i.test(txt) && this.accessToken) {
        // 만료된 사용자 JWT를 제거하고 anon 키로 재시도
        this.accessToken = null;
        if (!this.localAdminMode) {
          this.user = null;
          localStorage.removeItem("dubu_sb_auth_v1");
        }
        const retryOpts = {
          method,
          headers: this.getHeaders(extraHeaders, true)
        };
        if (body !== undefined) retryOpts.body = JSON.stringify(body);
        res = await fetch(`${this.url}${path}`, retryOpts);
        if (res.ok) return res;
        const retryTxt = await res.text();
        throw new Error(retryTxt);
      }
      throw new Error(txt);
    }
    return res;
  }

  async signInWithPassword(email, password) {
    const res = await fetch(`${this.url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { "apikey": this.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) {
      const rawMsg = data.error_description || data.msg || data.message || "인증 실패";
      if (/invalid login credentials/i.test(rawMsg)) {
        throw new Error("이메일 또는 비밀번호가 일치하지 않습니다. (Supabase Authentication > Users에 해당 이메일 계정이 생성·확인되었는지 확인해 주세요.)");
      }
      throw new Error(rawMsg);
    }
    this.localAdminMode = false;
    this.accessToken = data.access_token;
    this.user = data.user;
    localStorage.setItem("dubu_sb_auth_v1", JSON.stringify(data));
    return data;
  }

  activateLocalTeacherMode() {
    this.localAdminMode = true;
    this.user = { id: SITE_CONFIG.teacherUid, email: "관리자 모드(로컬 인증)" };
    localStorage.setItem("dubu_sb_auth_v1", JSON.stringify({ localAdminMode: true }));
  }

  async signOut() {
    this.accessToken = null;
    this.user = null;
    this.localAdminMode = false;
    localStorage.removeItem("dubu_sb_auth_v1");
  }

  isTeacherAdmin() {
    return !!(this.localAdminMode || (this.user && this.user.id === SITE_CONFIG.teacherUid));
  }

  async select(table, queryString = "") {
    const q = queryString ? (queryString.startsWith("?") ? queryString : `?${queryString}`) : "";
    try {
      const res = await this.requestWithJwtRecovery("GET", `/rest/v1/${table}${q}`);
      return await res.json();
    } catch (e) {
      throw new Error(`[${table} 조회 오류] ${e.message}`);
    }
  }

  async insert(table, payload, returning = true) {
    const extra = { "Prefer": returning ? "return=representation" : "return=minimal" };
    try {
      const res = await this.requestWithJwtRecovery("POST", `/rest/v1/${table}`, extra, payload);
      return returning ? await res.json() : true;
    } catch (e) {
      throw new Error(`[${table} 저장 오류] ${e.message}`);
    }
  }

  async upsert(table, payload, onConflict = "") {
    const conflictParam = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : "";
    const extra = { "Prefer": "resolution=merge-duplicates,return=representation" };
    try {
      const res = await this.requestWithJwtRecovery("POST", `/rest/v1/${table}${conflictParam}`, extra, payload);
      return await res.json();
    } catch (e) {
      throw new Error(`[${table} 갱신 오류] ${e.message}`);
    }
  }

  async update(table, filterQuery, payload) {
    const q = filterQuery.startsWith("?") ? filterQuery : `?${filterQuery}`;
    const extra = { "Prefer": "return=representation" };
    try {
      const res = await this.requestWithJwtRecovery("PATCH", `/rest/v1/${table}${q}`, extra, payload);
      return await res.json();
    } catch (e) {
      throw new Error(`[${table} 수정 오류] ${e.message}`);
    }
  }

  async delete(table, filterQuery) {
    const q = filterQuery.startsWith("?") ? filterQuery : `?${filterQuery}`;
    try {
      await this.requestWithJwtRecovery("DELETE", `/rest/v1/${table}${q}`);
      return true;
    } catch (e) {
      throw new Error(`[${table} 삭제 오류] ${e.message}`);
    }
  }
}

const sb = new SupabaseClient(SITE_CONFIG.supabaseUrl, SITE_CONFIG.supabaseKey);

function getAssetPath(filename) {
  const path = window.location.pathname;
  if (path.includes("/pages/")) return `../assets/${filename}`;
  return `assets/${filename}`;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, "&#39;");
}

function showToast(msg) {
  let el = document.getElementById("dubuToast");
  if (!el) {
    el = document.createElement("div");
    el.id = "dubuToast";
    el.className = "toast hidden";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(window.__dubuToastTimer);
  window.__dubuToastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
}

function getClientActorKey() {
  let k = localStorage.getItem("dubu_actor_key_v1");
  if (!k) {
    k = "actor_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36);
    localStorage.setItem("dubu_actor_key_v1", k);
  }
  return k;
}

function getCurrentStudentSession() {
  try {
    const raw = localStorage.getItem("dubu_student_session_v1");
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveStudentSession(sess) {
  localStorage.setItem("dubu_student_session_v1", JSON.stringify(sess));
}

function makeRoomKey(className, groupName, year = new Date().getFullYear()) {
  return `${year}__${className}__${groupName}`;
}
function getVisitedSteps() {
  try {
    const raw = localStorage.getItem("dubu_visited_steps_v1");
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(Number) : [];
  } catch (e) {
    return [];
  }
}

function markStepVisited(stepNum) {
  const cur = new Set(getVisitedSteps());
  cur.add(Number(stepNum));
  localStorage.setItem("dubu_visited_steps_v1", JSON.stringify(Array.from(cur)));
}