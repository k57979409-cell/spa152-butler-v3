/**
 * ============================================================================
 * 專案名稱：152足體養生會館（重愛館＋蓮潭館）智能管家數位導航系統
 * 檔案名稱：view_counter.js
 * 版本規格：V3.0 開工定案版（單檔嚴守 <= 800 行）
 * 核心職責：
 *   1. L3 櫃台平板即時看板（36 槽位狀態、5 分鐘清潔倒數與提早解鎖、四色牌位）
 *   2. 智慧三維派工媒合（技能/性別/孕婦禁忌/長輩1樓硬鎖/跨館支援）與原子開單
 *   3. 一單五聯動收銀結帳（4種服務收款＋組合搭券補差額）與第 5 通路現場賣券
 *   4. 早晚班電子交班試算、未結帳清單核對與實盤現金溢短差寫入
 *   5. 60 秒動態防代打打卡 QR 碼自動刷新看板
 * ============================================================================
 */

const CounterState = {
  subTab: 'board', // board | dispatch | checkout | handover | qr
  boardData: null,
  ordersData: [],
  matchResult: null,
  shiftPreview: null,
  qrData: null,
  selectedCheckoutOrderId: '',
  cleanTimerId: null,
  qrTimerId: null
};

function clearCounterTimers_() {
  if (CounterState.cleanTimerId) {
    clearInterval(CounterState.cleanTimerId);
    CounterState.cleanTimerId = null;
  }
  if (CounterState.qrTimerId) {
    clearInterval(CounterState.qrTimerId);
    CounterState.qrTimerId = null;
  }
}

/**
 * 掛載至全域：供 app_core.js switchTab('counter') 呼叫
 */
window.renderCounterWorkbench = async function () {
  clearCounterTimers_();
  const root = document.getElementById('view-counter');
  if (!root || !AppState.user) return;

  const canSwitchBranch = AppState.user.roleLevel !== 'L3' || AppState.user.branch === '雙館';
  const branchOptions = ['重愛館', '蓮潭館'].map(b =>
    '<option value="' + b + '"' + (AppState.activeBranch === b ? ' selected' : '') + '>' + b + '</option>'
  ).join('');

  root.innerHTML =
    '<div class="card" style="padding:12px 16px;">' +
      '<div class="card-header" style="margin-bottom:10px;">' +
        '<div class="btn-row">' +
          '<strong>🏢 執勤分館：</strong>' +
          '<select id="ct-branch-select" ' + (canSwitchBranch ? '' : 'disabled') + ' onchange="ctChangeBranch(this.value)" style="padding:6px 10px;border-radius:8px;border:1px solid #cbd5e1;font-weight:700;">' +
            branchOptions +
          '</select>' +
          '<button class="btn btn-outline btn-sm" onclick="ctRefreshActiveSubTab()">🔄 重新整理</button>' +
        '</div>' +
        '<span id="ct-board-meta" class="muted" style="margin:0;">載入即時狀態中…</span>' +
      '</div>' +
      '<div class="btn-row" id="ct-subtabs">' +
        ctSubTabBtn_('board', '🛋️ 槽位與四色牌位') +
        ctSubTabBtn_('dispatch', '✨ 智慧三維派工') +
        ctSubTabBtn_('checkout', '💰 收銀結帳與賣券') +
        ctSubTabBtn_('handover', '🧾 早晚班電子交班') +
        ctSubTabBtn_('qr', '📱 60秒打卡QR') +
      '</div>' +
    '</div>' +
    '<div id="ct-body"></div>';

  await ctSwitchSubTab(CounterState.subTab);
};

function ctSubTabBtn_(id, label) {
  const active = CounterState.subTab === id ? 'btn-primary' : 'btn-outline';
  return '<button class="btn btn-sm ' + active + '" data-subtab="' + id + '" onclick="ctSwitchSubTab(\'' + id + '\')">' + label + '</button>';
}

async function ctChangeBranch(branch) {
  AppState.activeBranch = branch;
  CounterState.matchResult = null;
  CounterState.shiftPreview = null;
  CounterState.qrData = null;
  await ctRefreshActiveSubTab();
}

async function ctSwitchSubTab(subTab) {
  clearCounterTimers_();
  CounterState.subTab = subTab;
  document.querySelectorAll('#ct-subtabs button').forEach(btn => {
    const isAct = btn.dataset.subtab === subTab;
    btn.className = 'btn btn-sm ' + (isAct ? 'btn-primary' : 'btn-outline');
  });
  await ctRefreshActiveSubTab();
}

async function ctRefreshActiveSubTab() {
  clearCounterTimers_();
  if (CounterState.subTab === 'board') await ctRenderBoard_();
  else if (CounterState.subTab === 'dispatch') ctRenderDispatch_();
  else if (CounterState.subTab === 'checkout') await ctRenderCheckout_();
  else if (CounterState.subTab === 'handover') await ctRenderHandover_();
  else if (CounterState.subTab === 'qr') await ctRenderQr_();
}

/**
 * ==================== 分頁 1：即時槽位鎖與四色牌位看板 ====================
 */
async function ctRenderBoard_() {
  const body = document.getElementById('ct-body');
  body.innerHTML = '<div class="card"><p class="muted">正在讀取 ' + escapeHtml(AppState.activeBranch) + ' 槽位與四色牌位…</p></div>';

  try {
    const data = await callGasApi('get_board', { branch: AppState.activeBranch });
    CounterState.boardData = data;
    const meta = document.getElementById('ct-board-meta');
    if (meta) meta.textContent = '營業日：' + data.businessDate + '｜更新：' + data.serverTime;

    const slots = data.slots || [];
    const queue = (data.queue || []).slice().sort((a, b) => {
      const rank = { GREEN: 1, YELLOW: 2, RED: 3, GRAY: 9 };
      if ((rank[a.color] || 9) !== (rank[b.color] || 9)) return (rank[a.color] || 9) - (rank[b.color] || 9);
      return (a.queueOrder || 999) - (b.queueOrder || 999);
    });

    const cntAvail = slots.filter(s => s.status === 'AVAILABLE').length;
    const cntOcc = slots.filter(s => s.status === 'OCCUPIED').length;
    const cntClean = slots.filter(s => s.status === 'CLEANING').length;
    const cntGreen = queue.filter(q => q.color === 'GREEN').length;

    const slotsHtml = slots.map(s => {
      const badgeMap = {
        AVAILABLE: ['pill-green', '空閒可派'],
        OCCUPIED: ['pill-red', '服務中'],
        CLEANING: ['pill-yellow', '清潔冷卻'],
        DISABLED: ['pill-gray', '停用']
      };
      const b = badgeMap[s.status] || ['pill-gray', s.status];
      const floorTag = s.floor === '1F' ? '🟢 1F優先' : s.floor;

      let extra = '<div class="muted" style="margin:0;font-size:12px;">' + escapeHtml(s.facilityType) + '｜' + floorTag + '</div>';
      if (s.status === 'OCCUPIED') {
        extra += '<div style="font-size:12px;font-weight:700;color:#b91c1c;">師傅 #' + escapeHtml(s.therapistId) + '｜單號 ' + escapeHtml((s.currentOrderId || '').slice(-5)) + '</div>';
      } else if (s.status === 'CLEANING') {
        extra += '<div class="ct-clean-cd" data-until="' + (s.cleaningUntilMs || 0) + '" style="font-size:12px;font-weight:700;color:#854d0e;">倒數計算中…</div>' +
          '<button class="btn btn-warning btn-sm" style="margin-top:4px;" onclick="ctEarlyUnlock(\'' + escapeHtml(s.slotCode) + '\')">提早解鎖</button>';
      }

      return '<div class="slot-card slot-' + escapeHtml(s.status) + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">' +
          '<strong>' + escapeHtml(s.slotCode) + '</strong>' +
          '<span class="pill ' + b[0] + '">' + b[1] + '</span>' +
        '</div>' +
        '<div style="font-size:12px;">' + escapeHtml(s.slotName) + '</div>' +
        extra +
      '</div>';
    }).join('');

    const queueHtml = queue.map(q => {
      const lblMap = { GREEN: '綠・待命', YELLOW: '黃・將完工', RED: '紅・服務中', GRAY: '灰・休假' };
      let btnHtml = '';
      if (q.color === 'GREEN') {
        btnHtml = '<button class="btn btn-outline btn-sm" onclick="ctSetStatus(\'' + escapeHtml(q.therapistId) + '\',\'GRAY\')">切休假</button>';
      } else if (q.color === 'GRAY' && q.workStatus === '在職') {
        btnHtml = '<button class="btn btn-success btn-sm" onclick="ctSetStatus(\'' + escapeHtml(q.therapistId) + '\',\'GREEN\')">切上班</button>';
      } else if (q.color === 'RED') {
        btnHtml = '<button class="btn btn-warning btn-sm" onclick="ctMarkYellow(\'' + escapeHtml(q.therapistId) + '\')">將完工(黃)</button>';
      }
      return '<div class="queue-chip q-' + escapeHtml(q.color) + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;">' +
          '<strong>#' + escapeHtml(q.therapistId) + '（' + escapeHtml(q.gender) + '）</strong>' +
          '<span style="font-size:11px;font-weight:700;">' + (lblMap[q.color] || q.color) + '</span>' +
        '</div>' +
        '<div class="muted" style="margin:0;font-size:11px;">順位：' + (q.queueOrder < 9000 ? q.queueOrder : '-') + '｜班別：' + escapeHtml(q.shiftWindow) + '</div>' +
        (q.currentSlotCode ? '<div style="font-size:11px;color:#b91c1c;">槽位：' + escapeHtml(q.currentSlotCode) + '</div>' : '') +
        (btnHtml ? '<div style="margin-top:4px;">' + btnHtml + '</div>' : '') +
      '</div>';
    }).join('');

    body.innerHTML =
      '<div class="kpi-grid">' +
        '<div class="kpi-box"><div class="kpi-label">空閒可派槽位</div><div class="kpi-val" style="color:var(--green);">' + cntAvail + ' / ' + slots.length + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">服務佔用中</div><div class="kpi-val" style="color:var(--red);">' + cntOcc + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">5分鐘清潔鎖</div><div class="kpi-val" style="color:#b45309;">' + cntClean + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">綠牌待命師傅</div><div class="kpi-val" style="color:var(--primary);">' + cntGreen + ' 位</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header"><h3>🛋️ ' + escapeHtml(AppState.activeBranch) + ' 即時槽位看板（預設 1 樓優先）</h3></div>' +
        '<div class="slot-grid">' + slotsHtml + '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header"><h3>🎴 四色牌位佇列（休長假自動鎖灰隱藏）</h3></div>' +
        '<div class="queue-grid">' + queueHtml + '</div>' +
      '</div>';

    ctStartCleaningCountdown_();
  } catch (err) {
    body.innerHTML = '<div class="card"><p style="color:var(--red);">讀取看板失敗：' + escapeHtml(err.message) + '</p></div>';
  }
}

function ctStartCleaningCountdown_() {
  const tick = () => {
    const now = Date.now();
    document.querySelectorAll('.ct-clean-cd').forEach(el => {
      const until = Number(el.dataset.until) || 0;
      const diffSec = Math.max(0, Math.ceil((until - now) / 1000));
      if (diffSec <= 0) {
        el.textContent = '清潔完畢（點整理釋放）';
      } else {
        const m = Math.floor(diffSec / 60);
        const s = diffSec % 60;
        el.textContent = '清潔倒數 ' + m + ':' + (s < 10 ? '0' + s : s);
      }
    });
  };
  tick();
  CounterState.cleanTimerId = setInterval(tick, 1000);
}

async function ctEarlyUnlock(slotCode) {
  try {
    const res = await callGasApi('early_unlock_clean', { branch: AppState.activeBranch, slotCode: slotCode });
    showToast(res.message || '已提早解鎖', 'ok');
    await ctRenderBoard_();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function ctSetStatus(therapistId, targetColor) {
  try {
    await callGasApi('set_therapist_status', { branch: AppState.activeBranch, therapistId: therapistId, targetColor: targetColor });
    showToast('師傅 #' + therapistId + ' 狀態已更新', 'ok');
    await ctRenderBoard_();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function ctMarkYellow(therapistId) {
  const mins = prompt('師傅 #' + therapistId + ' 預計幾分鐘後完工（預排黃牌）？', '10');
  if (mins === null) return;
  try {
    await callGasApi('mark_pre_ready', { branch: AppState.activeBranch, therapistId: therapistId, remainMin: Number(mins) || 10 });
    showToast('已標記師傅 #' + therapistId + ' 為將完工預排（黃牌）', 'ok');
    await ctRenderBoard_();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/**
 * ==================== 分頁 2：智慧三維派工媒合與原子開單 ====================
 */
function ctRenderDispatch_() {
  const body = document.getElementById('ct-body');
  const services = (AppState.master && AppState.master.services) ? AppState.master.services : [];
  const srvOpts = services.map(s =>
    '<option value="' + escapeHtml(s.code) + '">' + escapeHtml(s.code + '｜' + s.name + '（' + fmtMoney(s.price) + '／基數' + fmtMoney(s.splitBase) + '）') + '</option>'
  ).join('');

  body.innerHTML =
    '<div class="card">' +
      '<div class="card-header"><h3>✨ 步驟 1｜三維硬過濾條件（技能・性別・孕婦・1樓硬鎖）</h3></div>' +
      '<div class="form-grid three-col">' +
        '<label class="field"><span>服務項目（17 項標準價目）</span><select id="dp-service">' + srvOpts + '</select></label>' +
        '<label class="field"><span>師傅性別偏好</span><select id="dp-gender"><option value="不指定">不指定</option><option value="男">指定男師傅</option><option value="女">指定女師傅</option></select></label>' +
        '<label class="field"><span>派工方式</span><select id="dp-designated"><option value="false">輪牌（派工後移隊尾）</option><option value="true">點鐘指定（維持輪牌順位）</option></select></label>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:12px;">' +
        '<label><input type="checkbox" id="dp-pregnant"> 🤰 孕婦客戶（自動剔除禁忌師傅）</label>' +
        '<label><input type="checkbox" id="dp-elderly"> ♿ 長輩/行動不便硬鎖 1 樓</label>' +
        '<label><input type="checkbox" id="dp-backwalk"> 🦶 需具備踩背技能</label>' +
        '<label><input type="checkbox" id="dp-double"> 👫 雙人同行包廂</label>' +
        '<label><input type="checkbox" id="dp-cross"> 🚗 納入跨館支援師傅</label>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:14px;">' +
        '<button class="btn btn-primary" onclick="ctRunSmartMatch()">🔍 執行智慧三維媒合</button>' +
      '</div>' +
    '</div>' +
    '<div id="dp-result-wrap"></div>';

  if (CounterState.matchResult) {
    ctRenderMatchResult_(CounterState.matchResult);
  }
}

async function ctRunSmartMatch() {
  const wrap = document.getElementById('dp-result-wrap');
  wrap.innerHTML = '<div class="card"><p class="muted">正在執行三維規則引擎媒合…</p></div>';

  try {
    const payload = {
      branch: AppState.activeBranch,
      serviceCode: document.getElementById('dp-service').value,
      genderPref: document.getElementById('dp-gender').value,
      isPregnant: document.getElementById('dp-pregnant').checked,
      isElderlyFloor1: document.getElementById('dp-elderly').checked,
      requireBackWalk: document.getElementById('dp-backwalk').checked,
      needDoubleRoom: document.getElementById('dp-double').checked,
      includeCrossBranch: document.getElementById('dp-cross').checked
    };
    const res = await callGasApi('match_dispatch', payload);
    CounterState.matchResult = res;
    ctRenderMatchResult_(res);
  } catch (err) {
    wrap.innerHTML = '<div class="card"><p style="color:var(--red);">媒合失敗：' + escapeHtml(err.message) + '</p></div>';
  }
}

function ctRenderMatchResult_(res) {
  const wrap = document.getElementById('dp-result-wrap');
  const ths = res.recommendedTherapists || [];
  const slots = res.recommendedSlots || [];
  const ex = res.excludedStats || {};

  const thOpts = ths.map(t => {
    const cTag = { GREEN: '🟢綠', YELLOW: '🟡黃', RED: '🔴紅' }[t.color] || t.color;
    const crossLbl = t.isCrossBranch ? '【跨館:' + t.homeBranch + '】' : '';
    const pregLbl = t.pregnancyTag ? '｜' + t.pregnancyTag : '';
    return '<option value="' + escapeHtml(t.therapistId) + '" data-cross="' + (t.isCrossBranch ? '1' : '0') + '">' +
      escapeHtml(cTag + ' #' + t.therapistId + '（' + t.gender + '｜順位' + t.queueOrder + '｜' + t.homeSplitLabel + '）' + crossLbl + pregLbl) +
    '</option>';
  }).join('');

  const slotOpts = slots.map(s =>
    '<option value="' + escapeHtml(s.slotCode) + '">' +
      escapeHtml(s.floor + '｜' + s.slotCode + ' ' + s.slotName + '（' + s.facilityType + '）') +
    '</option>'
  ).join('');

  const warnHtml = res.warning
    ? '<div style="padding:10px 12px;border-radius:8px;background:#fef2f2;color:#b91c1c;font-weight:700;margin-bottom:12px;">' + escapeHtml(res.warning) + '</div>'
    : '';

  wrap.innerHTML =
    '<div class="card">' +
      '<div class="card-header">' +
        '<h3>✅ 步驟 2｜確認師傅、1 樓優先槽位並原子鎖床開單</h3>' +
        '<span class="pill pill-blue">篩除：技能不符 ' + (ex.skillMismatch || 0) + ' / 孕婦禁忌 ' + (ex.pregnancyBlocked || 0) + ' / 休假 ' + (ex.leaveOrOff || 0) + '</span>' +
      '</div>' +
      warnHtml +
      '<div class="form-grid two-col">' +
        '<label class="field"><span>推薦師傅（依本館→綠/黃→順位排列，共 ' + ths.length + ' 位）</span>' +
          '<select id="dp-chosen-th" onchange="ctToggleCrossTypeUI()">' + (thOpts || '<option value="">無符合條件之師傅</option>') + '</select>' +
        '</label>' +
        '<label class="field"><span>推薦槽位（1F 優先，共 ' + slots.length + ' 個空位）</span>' +
          '<select id="dp-chosen-slot">' + (slotOpts || '<option value="">目前無可用空位</option>') + '</select>' +
        '</label>' +
        '<label class="field"><span>客戶稱呼</span><input id="dp-cust-name" type="text" placeholder="例如：陳先生、林小姐" value="現場客"></label>' +
        '<label class="field"><span>客戶手機（查舊客與票券用）</span><input id="dp-cust-phone" type="tel" placeholder="例如：0912345678"></label>' +
        '<label class="field hidden" id="dp-cross-type-wrap"><span>跨館拆帳屬性</span>' +
          '<select id="dp-cross-type"><option value="公派支援">公司公派支援（7 成）</option><option value="客戶指定跨館">客人指定跨館勞點（6 成）</option></select>' +
        '</label>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:14px;">' +
        '<button class="btn btn-success" ' + (ths.length && slots.length ? '' : 'disabled') + ' onclick="ctSubmitCreateOrder()">🚀 確認開單並鎖定槽位</button>' +
      '</div>' +
    '</div>';

  ctToggleCrossTypeUI();
}

function ctToggleCrossTypeUI() {
  const sel = document.getElementById('dp-chosen-th');
  const wrap = document.getElementById('dp-cross-type-wrap');
  if (!sel || !wrap) return;
  const opt = sel.options[sel.selectedIndex];
  const isCross = opt && opt.dataset.cross === '1';
  wrap.classList.toggle('hidden', !isCross);
}

async function ctSubmitCreateOrder() {
  const thId = document.getElementById('dp-chosen-th').value;
  const slotCode = document.getElementById('dp-chosen-slot').value;
  if (!thId || !slotCode) {
    showToast('請先確認可用師傅與槽位', 'err');
    return;
  }

  try {
    const payload = {
      branch: AppState.activeBranch,
      slotCode: slotCode,
      therapistId: thId,
      serviceCode: document.getElementById('dp-service').value,
      customerName: document.getElementById('dp-cust-name').value.trim() || '現場客',
      customerPhone: document.getElementById('dp-cust-phone').value.trim(),
      isDesignated: document.getElementById('dp-designated').value === 'true',
      genderPref: document.getElementById('dp-gender').value,
      isPregnant: document.getElementById('dp-pregnant').checked,
      isElderlyFloor1: document.getElementById('dp-elderly').checked,
      crossType: document.getElementById('dp-cross-type') ? document.getElementById('dp-cross-type').value : '公派支援'
    };
    const res = await callGasApi('create_order', payload, { mutating: true });
    showToast('開單成功！單號：' + res.orderId + '（已鎖床 ' + res.slotCode + '）', 'ok');
    CounterState.matchResult = null;
    await ctSwitchSubTab('board');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/**
 * ==================== 分頁 3：一單五聯動收銀結帳與現場賣券 ====================
 */
async function ctRenderCheckout_() {
  const body = document.getElementById('ct-body');
  body.innerHTML = '<div class="card"><p class="muted">正在載入今日 ' + escapeHtml(AppState.activeBranch) + ' 訂單清單…</p></div>';

  try {
    const res = await callGasApi('get_orders', { branch: AppState.activeBranch });
    const orders = res.orders || [];
    CounterState.ordersData = orders;

    const activeOrders = orders.filter(o => o.status === '服務中');
    const doneOrders = orders.filter(o => o.status !== '服務中').reverse();
    const canVoid = AppState.user.roleLevel === 'L1' || (AppState.user.roleLevel === 'L2' && AppState.master && AppState.master.proxyEnabled);

    const activeRows = activeOrders.length
      ? activeOrders.map(o =>
          '<tr>' +
            '<td><strong>' + escapeHtml(o.orderId) + '</strong></td>' +
            '<td>' + escapeHtml(o.slotCode) + '</td>' +
            '<td>#' + escapeHtml(o.therapistId) + (o.isCross ? ' <span class="pill pill-yellow">跨館</span>' : '') + '</td>' +
            '<td>' + escapeHtml(o.customerName) + '</td>' +
            '<td>' + escapeHtml(o.serviceName) + '</td>' +
            '<td>' + fmtMoney(o.standardPrice) + '</td>' +
            '<td><button class="btn btn-success btn-sm" onclick="ctSelectOrderToPay(\'' + escapeHtml(o.orderId) + '\')">收銀結帳</button></td>' +
          '</tr>'
        ).join('')
      : '<tr><td colspan="7" class="muted">目前無進行中待結帳訂單。</td></tr>';

    const doneRows = doneOrders.length
      ? doneOrders.map(o =>
          '<tr>' +
            '<td>' + escapeHtml(o.orderId) + '</td>' +
            '<td><span class="pill ' + (o.status === '已結帳' ? 'pill-green' : 'pill-red') + '">' + escapeHtml(o.status) + '</span></td>' +
            '<td>' + escapeHtml(o.shift) + '</td>' +
            '<td>#' + escapeHtml(o.therapistId) + '</td>' +
            '<td>' + escapeHtml(o.serviceName) + '</td>' +
            '<td>' + escapeHtml(o.paymentChannel) + '</td>' +
            '<td>' + fmtMoney(o.ticketOffset) + ' / <strong>' + fmtMoney(o.actualPaid) + '</strong></td>' +
            '<td>' + (canVoid && o.status === '已結帳' ? '<button class="btn btn-danger btn-sm" onclick="ctVoidOrder(\'' + escapeHtml(o.orderId) + '\')">紅字作廢</button>' : '-') + '</td>' +
          '</tr>'
        ).join('')
      : '<tr><td colspan="8" class="muted">今日尚無已結帳紀錄。</td></tr>';

    const ticketOpts = ((AppState.master && AppState.master.tickets) || []).map(t =>
      '<option value="' + escapeHtml(t.code) + '">' + escapeHtml(t.name + '（' + fmtMoney(t.bookPrice) + '/本）') + '</option>'
    ).join('');

    body.innerHTML =
      '<div class="card">' +
        '<div class="card-header"><h3>💰 服務中待結帳清單（一單五聯動收銀）</h3><span class="pill pill-blue">' + activeOrders.length + ' 筆進行中</span></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>單號</th><th>槽位</th><th>師傅</th><th>客戶</th><th>服務項目</th><th>標準價</th><th>操作</th></tr></thead><tbody>' + activeRows + '</tbody></table></div>' +
      '</div>' +
      '<div id="ct-pay-panel"></div>' +
      '<div class="card">' +
        '<div class="card-header"><h3>🎟️ 第 5 收款通路｜現場賣券專區（無行動支付）</h3></div>' +
        '<div class="form-grid three-col">' +
          '<label class="field"><span>票券種類</span><select id="tk-code">' + ticketOpts + '</select></label>' +
          '<label class="field"><span>購買本數</span><input id="tk-qty" type="number" min="1" value="1"></label>' +
          '<label class="field"><span>收款方式</span><select id="tk-pay"><option value="現金">現金</option><option value="匯款">匯款</option></select></label>' +
          '<label class="field"><span>購券貴賓稱呼</span><input id="tk-name" type="text" value="購券貴賓"></label>' +
          '<label class="field"><span>貴賓手機</span><input id="tk-phone" type="tel" placeholder="09xxxxxxxx"></label>' +
        '</div>' +
        '<div class="btn-row" style="margin-top:12px;"><button class="btn btn-primary" onclick="ctSubmitSellTicket()">確認現場賣券入帳</button></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header"><h3>📜 今日營業日（' + escapeHtml(res.businessDate) + '）已結帳與作廢流水</h3></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>單號</th><th>狀態</th><th>班別</th><th>師傅</th><th>項目</th><th>通路</th><th>券抵 / 實收</th><th>管理</th></tr></thead><tbody>' + doneRows + '</tbody></table></div>' +
      '</div>';

    if (CounterState.selectedCheckoutOrderId && activeOrders.some(o => o.orderId === CounterState.selectedCheckoutOrderId)) {
      ctSelectOrderToPay(CounterState.selectedCheckoutOrderId);
    }
  } catch (err) {
    body.innerHTML = '<div class="card"><p style="color:var(--red);">載入訂單失敗：' + escapeHtml(err.message) + '</p></div>';
  }
}

function ctSelectOrderToPay(orderId) {
  CounterState.selectedCheckoutOrderId = orderId;
  const ord = CounterState.ordersData.find(o => o.orderId === orderId);
  const panel = document.getElementById('ct-pay-panel');
  if (!ord || !panel) return;

  panel.innerHTML =
    '<div class="card" style="border:2px solid var(--green);">' +
      '<div class="card-header"><h3>🧾 正在結帳：' + escapeHtml(ord.orderId) + '（' + escapeHtml(ord.serviceName) + '｜' + fmtMoney(ord.standardPrice) + '）</h3></div>' +
      '<p class="muted">結帳將一次連動：寫入流水帳、跨館7/6拆帳對帳表、票券庫存、當班應收現金，並自動啟動槽位 ' + escapeHtml(ord.slotCode) + ' 的 5 分鐘清潔倒數鎖。</p>' +
      '<div class="form-grid three-col">' +
        '<label class="field"><span>收款通路（僅限核定通路）</span>' +
          '<select id="pay-channel" onchange="ctToggleTicketFields()">' +
            '<option value="現金">現金</option>' +
            '<option value="匯款">匯款</option>' +
            '<option value="腳券核銷">腳券核銷（單張面額 $750）</option>' +
            '<option value="指壓/體券核銷">指壓/體券核銷（單張面額 $950）</option>' +
          '</select>' +
        '</label>' +
        '<label class="field hidden" id="pay-tqty-wrap"><span>核銷張數</span><input id="pay-tqty" type="number" min="1" value="1"></label>' +
        '<label class="field hidden" id="pay-rem-wrap"><span>組合搭券差額補繳方式</span><select id="pay-rem"><option value="現金">現金補差額</option><option value="匯款">匯款補差額</option></select></label>' +
        '<label class="field"><span>服務後身體狀況／力道備註</span><input id="pay-note" type="text" placeholder="選填：如右肩緊繃、力道適中"></label>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:12px;">' +
        '<button class="btn btn-success" onclick="ctConfirmCheckout(\'' + escapeHtml(ord.orderId) + '\')">✅ 確認結帳並啟動 5 分鐘清潔鎖</button>' +
        '<button class="btn btn-outline" onclick="document.getElementById(\'ct-pay-panel\').innerHTML=\'\'">取消</button>' +
      '</div>' +
    '</div>';
  ctToggleTicketFields();
  panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function ctToggleTicketFields() {
  const ch = document.getElementById('pay-channel').value;
  const isTkt = ch === '腳券核銷' || ch === '指壓/體券核銷';
  document.getElementById('pay-tqty-wrap').classList.toggle('hidden', !isTkt);
  document.getElementById('pay-rem-wrap').classList.toggle('hidden', !isTkt);
}

async function ctConfirmCheckout(orderId) {
  try {
    const ch = document.getElementById('pay-channel').value;
    const payload = {
      orderId: orderId,
      paymentChannel: ch,
      ticketQty: (ch === '腳券核銷' || ch === '指壓/體券核銷') ? (Number(document.getElementById('pay-tqty').value) || 1) : 0,
      remainderMethod: document.getElementById('pay-rem').value,
      therapistNote: document.getElementById('pay-note').value.trim()
    };
    const res = await callGasApi('checkout_order', payload, { mutating: true });
    showToast('結帳完成！通路：' + res.payment.channelLabel + '｜實收 ' + fmtMoney(res.payment.actualPaid) + '（已啟動 5 分鐘清潔鎖）', 'ok');
    CounterState.selectedCheckoutOrderId = '';
    await ctRenderCheckout_();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function ctSubmitSellTicket() {
  try {
    const payload = {
      branch: AppState.activeBranch,
      ticketCode: document.getElementById('tk-code').value,
      bookQty: Number(document.getElementById('tk-qty').value) || 1,
      payMethod: document.getElementById('tk-pay').value,
      customerName: document.getElementById('tk-name').value.trim() || '購券貴賓',
      customerPhone: document.getElementById('tk-phone').value.trim()
    };
    const res = await callGasApi('sell_ticket', payload, { mutating: true });
    showToast('賣券成功！單號 ' + res.orderId + '｜實收 ' + fmtMoney(res.totalAmount) + '（' + res.totalSheets + ' 張）', 'ok');
    await ctRenderCheckout_();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function ctVoidOrder(orderId) {
  const reason = prompt('【紅字作廢留存，嚴禁刪單】請輸入作廢原因：', '開錯項目重開');
  if (!reason) return;
  try {
    await callGasApi('void_order', { orderId: orderId, reason: reason }, { mutating: true });
    showToast('訂單 ' + orderId + ' 已紅字作廢並留存稽核紀錄', 'ok');
    await ctRenderCheckout_();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/**
 * ==================== 分頁 4：早晚班電子交班與溢短差核算 ====================
 */
async function ctRenderHandover_() {
  const body = document.getElementById('ct-body');
  const defaultDate = (AppState.health && AppState.health.businessDate) ? AppState.health.businessDate : '';
  const hourNow = new Date().getHours();
  const defaultShift = (hourNow >= 5 && hourNow < 17) ? '早班' : '晚班';

  body.innerHTML =
    '<div class="card">' +
      '<div class="card-header"><h3>🧾 早晚班電子交班與現金盤點（' + escapeHtml(AppState.activeBranch) + '）</h3></div>' +
      '<div class="form-grid three-col">' +
        '<label class="field"><span>營業日</span><input id="ho-date" type="date" value="' + escapeHtml(defaultDate) + '"></label>' +
        '<label class="field"><span>交班班別</span><select id="ho-shift"><option value="早班"' + (defaultShift === '早班' ? ' selected' : '') + '>早班</option><option value="晚班"' + (defaultShift === '晚班' ? ' selected' : '') + '>晚班</option></select></label>' +
        '<label class="field"><span>本班零用金支出（元）</span><input id="ho-petty" type="number" min="0" value="0"></label>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:12px;">' +
        '<button class="btn btn-primary" onclick="ctLoadShiftPreview()">📊 試算系統應收與進行中清單</button>' +
      '</div>' +
    '</div>' +
    '<div id="ho-preview-wrap"></div>';

  await ctLoadShiftPreview();
}

async function ctLoadShiftPreview() {
  const wrap = document.getElementById('ho-preview-wrap');
  wrap.innerHTML = '<div class="card"><p class="muted">正在彙算當班現金、匯款與票券流水…</p></div>';
  try {
    const payload = {
      branch: AppState.activeBranch,
      businessDate: document.getElementById('ho-date').value,
      shift: document.getElementById('ho-shift').value,
      pettyCashExpense: Number(document.getElementById('ho-petty').value) || 0
    };
    const p = await callGasApi('shift_preview', payload);
    CounterState.shiftPreview = p;

    wrap.innerHTML =
      '<div class="kpi-grid">' +
        '<div class="kpi-box"><div class="kpi-label">系統應收淨現金</div><div class="kpi-val" style="color:var(--green);">' + fmtMoney(p.expectedCash) + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">匯款筆數 / 總額</div><div class="kpi-val">' + p.transferCount + ' 筆 / ' + fmtMoney(p.transferTotal) + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">票券核銷 / 現場賣券</div><div class="kpi-val">' + p.ticketRedeemCount + ' 張 / ' + fmtMoney(p.ticketSaleTotal) + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">當班服務總業績</div><div class="kpi-val" style="color:var(--primary);">' + fmtMoney(p.serviceRevenueTotal) + '</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header"><h3>💵 抽屜實盤核對與送出交班</h3></div>' +
        '<p class="muted">尚未結帳／進行中清單：<strong>' + escapeHtml((p.inServiceList && p.inServiceList.length) ? p.inServiceList.join('；') : '無進行中訂單') + '</strong></p>' +
        '<div class="form-grid three-col">' +
          '<label class="field"><span>抽屜實盤現金（元）</span><input id="ho-actual" type="number" value="' + p.expectedCash + '"></label>' +
          '<label class="field"><span>留存備用金（元）</span><input id="ho-reserve" type="number" value="5000"></label>' +
          '<label class="field"><span>交辦待辦事項（借支/跨店）</span><input id="ho-todo" type="text" placeholder="選填交接備註"></label>' +
        '</div>' +
        '<div class="btn-row" style="margin-top:12px;">' +
          '<button class="btn btn-success" onclick="ctSubmitHandover()">✅ 送出電子交班單並核算溢短差</button>' +
        '</div>' +
      '</div>';
  } catch (err) {
    wrap.innerHTML = '<div class="card"><p style="color:var(--red);">試算失敗：' + escapeHtml(err.message) + '</p></div>';
  }
}

async function ctSubmitHandover() {
  try {
    const payload = {
      branch: AppState.activeBranch,
      businessDate: document.getElementById('ho-date').value,
      shift: document.getElementById('ho-shift').value,
      pettyCashExpense: Number(document.getElementById('ho-petty').value) || 0,
      actualDrawerCash: Number(document.getElementById('ho-actual').value),
      reserveFloatCash: Number(document.getElementById('ho-reserve').value) || 0,
      todoNotes: document.getElementById('ho-todo').value.trim()
    };
    const res = await callGasApi('submit_handover', payload, { mutating: true });
    showToast('交班完成（' + res.handoverId + '）｜結果：' + res.varianceLabel, res.cashVariance === 0 ? 'ok' : 'info');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/**
 * ==================== 分頁 5：60 秒動態打卡 QR 碼（防代打） ====================
 */
async function ctRenderQr_() {
  const body = document.getElementById('ct-body');
  body.innerHTML = '<div class="card"><p class="muted">正在向後端簽發 ' + escapeHtml(AppState.activeBranch) + ' 60 秒動態防代打 QR 碼…</p></div>';

  try {
    const res = await callGasApi('generate_qr', { branch: AppState.activeBranch });
    CounterState.qrData = res;
    const qrImgUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=230x230&data=' + encodeURIComponent(res.token);
    let remain = Number(res.expiresInSec) || 60;

    body.innerHTML =
      '<div class="card" style="text-align:center;max-width:520px;margin:0 auto;">' +
        '<div class="card-header" style="justify-content:center;"><h3>📱 ' + escapeHtml(res.branch) + '｜60 秒動態防代打打卡 QR 碼</h3></div>' +
        '<p class="muted">每 60 秒自動換新簽章，禁止截圖代打；師傅打卡即自動累計當日餐費 $50。</p>' +
        '<img src="' + qrImgUrl + '" alt="動態打卡QR碼" style="width:230px;height:230px;border:8px solid #fff;border-radius:12px;box-shadow:0 4px 16px rgba(0,0,0,0.12);">' +
        '<div style="margin:12px 0;font-size:18px;font-weight:800;color:var(--primary);" id="ct-qr-cd">剩餘有效：' + remain + ' 秒</div>' +
        '<pre class="code-box" style="text-align:left;word-break:break-all;white-space:pre-wrap;">' + escapeHtml(res.token) + '</pre>' +
        '<div class="btn-row" style="justify-content:center;margin-top:12px;">' +
          '<button class="btn btn-outline btn-sm" onclick="ctCopyQrToken()">📋 複製動態碼（測試用）</button>' +
          '<button class="btn btn-primary btn-sm" onclick="ctRenderQr_()">🔄 立即刷新</button>' +
        '</div>' +
      '</div>';

    CounterState.qrTimerId = setInterval(() => {
      remain--;
      const cdEl = document.getElementById('ct-qr-cd');
      if (cdEl) cdEl.textContent = '剩餘有效：' + Math.max(0, remain) + ' 秒';
      if (remain <= 0) {
        clearCounterTimers_();
        if (CounterState.subTab === 'qr' && AppState.activeTab === 'counter') {
          ctRenderQr_();
        }
      }
    }, 1000);
  } catch (err) {
    body.innerHTML = '<div class="card"><p style="color:var(--red);">簽發 QR 碼失敗：' + escapeHtml(err.message) + '</p></div>';
  }
}

function ctCopyQrToken() {
  if (!CounterState.qrData || !CounterState.qrData.token) return;
  navigator.clipboard.writeText(CounterState.qrData.token)
    .then(() => showToast('已複製 60 秒動態打卡碼', 'ok'))
    .catch(() => showToast('複製失敗，請手動選取黑框文字', 'err'));
}
