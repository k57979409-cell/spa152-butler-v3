/**
 * ============================================================================
 * 專案名稱：152足體養生會館（重愛館＋蓮潭館）智能管家數位導航系統
 * 檔案名稱：app_core.js
 * 版本規格：V3.0 開工定案版（單檔嚴守 <= 800 行）
 * 核心職責：
 *   1. 綁定正式 GAS Web App API 網址（採 text/plain 避開瀏覽器 CORS 預檢）
 *   2. 自動產生 Idempotency Key 防止連點雙倍開單與扣帳
 *   3. 支援 URL ?uid= 參數直達（免 LIFF）＋無密碼綁定＋L1~L4 權限頁籤分流
 *   4. 提供跨模組共用狀態（AppState）與格式化工具
 * ============================================================================
 */

const APP_CONFIG = Object.freeze({
  GAS_API_URL: 'https://script.google.com/macros/s/AKfycbzMR9m_oMeQeIM-kwmYAIofPsr_SdADKLtGmvcpwBSMqB3Qibu78gU5hnMUelE9aHp7SA/exec',
  STORAGE_UID_KEY: 'SPA152_V3_UID'
});

const AppState = {
  uid: '',
  user: null,
  master: null,
  health: null,
  activeTab: '',
  activeBranch: '重愛館'
};

/**
 * 統一 POST 呼叫 GAS 後端（以 text/plain 送出 JSON，避免 GitHub Pages 觸發 CORS OPTIONS 預檢）
 */
async function callGasApi(action, payload, opts) {
  const options = opts || {};
  const uid = options.uid !== undefined ? options.uid : AppState.uid;
  const idemKey = options.idempotencyKey || (
    options.mutating
      ? ('UI-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8))
      : ''
  );

  const res = await fetch(APP_CONFIG.GAS_API_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: action,
      uid: uid,
      idempotencyKey: idemKey,
      payload: payload || {}
    })
  });

  if (!res.ok) {
    throw new Error('伺服器連線失敗（HTTP ' + res.status + '）');
  }
  const data = await res.json();
  if (!data || data.ok === false) {
    throw new Error((data && data.error) ? data.error : '後端執行發生未知錯誤');
  }
  return data;
}

/**
 * 後端健康檢查（GET ?action=health）
 */
async function checkApiConnectionUI() {
  const pill = document.getElementById('health-pill');
  const box = document.getElementById('health-json');
  const meta = document.getElementById('hdr-meta');

  if (pill) { pill.className = 'pill pill-gray'; pill.textContent = '連線檢測中…'; }
  try {
    const res = await fetch(APP_CONFIG.GAS_API_URL + '?action=health', { method: 'GET', redirect: 'follow' });
    const data = await res.json();
    AppState.health = data;

    if (data && data.ok) {
      if (pill) { pill.className = 'pill pill-green'; pill.textContent = '後端連線正常'; }
      if (box) box.textContent = JSON.stringify(data, null, 2);
      if (meta) meta.textContent = '營業日：' + data.businessDate + '｜版本 ' + data.version;
      updateProxyHeaderBadge(!!data.proxyEnabled);
      return data;
    }
    throw new Error('健康檢查回傳異常');
  } catch (err) {
    if (pill) { pill.className = 'pill pill-red'; pill.textContent = '連線失敗'; }
    if (box) box.textContent = '❌ 無法連線至 GAS 後端：' + err.message;
    if (meta) meta.textContent = '連線異常，請檢查 Web App 部署權限';
    return null;
  }
}

function updateProxyHeaderBadge(enabled) {
  const badge = document.getElementById('hdr-proxy-badge');
  if (!badge) return;
  badge.classList.remove('hidden');
  badge.className = enabled ? 'pill pill-yellow' : 'pill pill-gray';
  badge.textContent = enabled ? '休假代理：開啟中' : '休假代理：關閉';
}

function toggleBindModeHint() {
  const mode = document.getElementById('bind-mode').value;
  const lbl = document.getElementById('bind-key-label');
  const inp = document.getElementById('bind-key');
  if (mode === 'phone') {
    lbl.textContent = '手機號碼（與權限主檔一致）';
    inp.placeholder = '例如：0917031861';
  } else {
    lbl.textContent = '師傅編號（如 501、8）';
    inp.placeholder = '例如：501';
  }
}

async function loginWithUidInput() {
  const uid = (document.getElementById('auth-uid').value || '').trim();
  if (!uid) {
    showToast('請輸入 LINE UID', 'err');
    return;
  }
  await authenticateAndEnter(uid);
}

async function submitNoPasswordBind() {
  let uid = (document.getElementById('auth-uid').value || '').trim();
  const mode = document.getElementById('bind-mode').value;
  const keyVal = (document.getElementById('bind-key').value || '').trim();

  if (!uid) {
    showToast('請先於上方輸入您的 LINE UID（或由官方 LINE 連結進入）', 'err');
    return;
  }
  if (!keyVal) {
    showToast('請填寫師傅編號或手機號碼', 'err');
    return;
  }

  try {
    const payload = mode === 'phone'
      ? { lineUid: uid, phone: keyVal }
      : { lineUid: uid, therapistId: keyVal };
    const res = await callGasApi('bind_uid', payload, { uid: uid, mutating: true });
    showToast(res.message || '綁定成功！', 'ok');
    await authenticateAndEnter(uid);
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/**
 * 執行 whoami 身份驗證並依角色層級載入對應工作台
 */
async function authenticateAndEnter(uid) {
  try {
    showToast('正在驗證身份權限…', 'info');
    const who = await callGasApi('whoami', {}, { uid: uid });
    if (!who.bound || !who.user) {
      showToast('此 UID 尚未綁定，請於下方完成無密碼綁定。', 'err');
      document.getElementById('auth-uid').value = uid;
      return;
    }

    AppState.uid = uid;
    AppState.user = who.user;
    localStorage.setItem(APP_CONFIG.STORAGE_UID_KEY, uid);

    const master = await callGasApi('get_master_data', {}, { uid: uid });
    AppState.master = master;
    AppState.activeBranch = (who.user.branch === '蓮潭館') ? '蓮潭館' : '重愛館';
    updateProxyHeaderBadge(!!master.proxyEnabled);

    const userPill = document.getElementById('hdr-user-pill');
    userPill.textContent = who.user.name + '（' + who.user.roleLevel + '｜' + who.user.branch + '）';
    userPill.classList.remove('hidden');
    document.getElementById('btn-logout').classList.remove('hidden');

    document.getElementById('screen-auth').classList.add('hidden');
    document.getElementById('screen-app').classList.remove('hidden');

    buildRoleTabs(who.user.roleLevel);
    showToast('歡迎回來，' + who.user.name, 'ok');
  } catch (err) {
    showToast('登入失敗：' + err.message, 'err');
  }
}

function buildRoleTabs(role) {
  const tabs = [];
  if (role === 'L1') {
    tabs.push({ id: 'boss', label: '📊 闆娘雙館戰情室' });
    tabs.push({ id: 'counter', label: '🖥️ 櫃台派工收銀看板' });
    tabs.push({ id: 'staff', label: '📱 師傅端查詢預覽' });
  } else if (role === 'L2') {
    tabs.push({ id: 'counter', label: '🖥️ 櫃台派工收銀看板' });
    tabs.push({ id: 'boss', label: '🛡️ 行政代理與審核中心' });
  } else if (role === 'L3') {
    tabs.push({ id: 'counter', label: '🖥️ ' + AppState.user.branch + ' 櫃台看板' });
  } else {
    tabs.push({ id: 'staff', label: '📱 我的 7 卡片與打卡' });
  }

  const nav = document.getElementById('role-tabs');
  nav.innerHTML = tabs.map(t =>
    '<button class="tab-btn" data-tab="' + t.id + '" onclick="switchTab(\'' + t.id + '\')">' + t.label + '</button>'
  ).join('');

  switchTab(tabs[0].id);
}

function switchTab(tabId) {
  AppState.activeTab = tabId;
  document.querySelectorAll('#role-tabs .tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });

  ['counter', 'staff', 'boss'].forEach(id => {
    const el = document.getElementById('view-' + id);
    if (el) el.classList.toggle('hidden', id !== tabId);
  });

  if (tabId === 'counter') {
    if (typeof window.renderCounterWorkbench === 'function') {
      window.renderCounterWorkbench();
    } else {
      renderPendingModuleCard('view-counter', 'view_counter.js（步驟 5-2）', '櫃台平板看板（36 槽位、三維派工、一單五聯動收銀、電子交班、60 秒 QR 碼）');
    }
  } else if (tabId === 'staff') {
    if (typeof window.renderStaffWorkbench === 'function') {
      window.renderStaffWorkbench();
    } else {
      renderPendingModuleCard('view-staff', 'view_staff_boss.js（步驟 5-3）', '師傅手機端白名單 7 卡片、QR 碼打卡、9/17/24 借支與電子薪資條簽收');
    }
  } else if (tabId === 'boss') {
    if (typeof window.renderBossWorkbench === 'function') {
      window.renderBossWorkbench();
    } else {
      renderPendingModuleCard('view-boss', 'view_staff_boss.js（步驟 5-3）', '闆娘雙館戰情室、休假代理開關、借支／罰則審核與月結薪 L1 紅線放行');
    }
  }
}

function renderPendingModuleCard(containerId, fileName, desc) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML =
    '<div class="card">' +
      '<div class="card-header"><h2>✅ 核心身份與 API 通道已就緒</h2><span class="pill pill-green">' + escapeHtml(AppState.user.roleLevel) + ' 驗證通過</span></div>' +
      '<p class="muted">等待載入模組 <strong>' + escapeHtml(fileName) + '</strong>：' + escapeHtml(desc) + '。</p>' +
      '<p class="muted">目前主檔已成功同步 <strong>' + ((AppState.master && AppState.master.services) ? AppState.master.services.length : 0) + '</strong> 項營業項目與 <strong>' + ((AppState.master && AppState.master.tickets) ? AppState.master.tickets.length : 0) + '</strong> 種票券規格。</p>' +
    '</div>';
}

function logoutSession() {
  localStorage.removeItem(APP_CONFIG.STORAGE_UID_KEY);
  AppState.uid = '';
  AppState.user = null;
  document.getElementById('screen-app').classList.add('hidden');
  document.getElementById('screen-auth').classList.remove('hidden');
  document.getElementById('hdr-user-pill').classList.add('hidden');
  document.getElementById('btn-logout').classList.add('hidden');
  showToast('已登出目前工作台', 'info');
}

/* ==================== 共用顯示工具 ==================== */
function showToast(msg, type) {
  const wrap = document.getElementById('toast-container');
  if (!wrap) return;
  const div = document.createElement('div');
  div.className = 'toast ' + (type === 'ok' ? 'toast-ok' : (type === 'err' ? 'toast-err' : 'toast-info'));
  div.textContent = msg;
  wrap.appendChild(div);
  setTimeout(() => { div.remove(); }, 3600);
}

function fmtMoney(n) {
  return '$' + Number(n || 0).toLocaleString('en-US');
}

function escapeHtml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* 啟動入口：優先讀 URL ?uid=，其次讀本機記憶 */
window.addEventListener('DOMContentLoaded', async () => {
  await checkApiConnectionUI();
  const qs = new URLSearchParams(window.location.search);
  const urlUid = (qs.get('uid') || '').trim();
  const savedUid = (localStorage.getItem(APP_CONFIG.STORAGE_UID_KEY) || '').trim();
  const autoUid = urlUid || savedUid;

  if (autoUid) {
    document.getElementById('auth-uid').value = autoUid;
    await authenticateAndEnter(autoUid);
  }
});
