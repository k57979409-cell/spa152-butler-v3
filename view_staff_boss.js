/**
 * ============================================================================
 * 專案名稱：152足體養生會館（重愛館＋蓮潭館）智能管家數位導航系統
 * 檔案名稱：view_staff_boss.js
 * 版本規格：V3.0 開工定案版（單檔嚴守 <= 800 行）
 * 核心職責：
 *   1. L4 師傅手機端白名單 7 卡片（牌位/排班/跨店/借支/全勤餐費/即時業績/月結簽收）
 *   2. 60 秒動態 QR 碼防代打打卡、9/17/24 借支申請、電子薪資條簽收與服務備註回填
 *   3. L1 闆娘雙館戰情室（即時業績、115年期初基準對比、休假代理開關、月結薪放行）
 *   4. L1/L2 行政審核中心（借支審核、罰則人工複核、休假登錄、月結試算與榮譽假結算）
 *   5. L1 系統串接設定（GitHub Pages 網址、Firebase 熱層與 LINE 憑證免改碼設定）
 * ============================================================================
 */

const StaffState = {
  targetTherapistId: '501',
  yearMonth: ''
};

const BossState = {
  subTab: 'warroom', // warroom | ops | payroll | settings
  yearMonth: ''
};

function getDefaultYearMonth_() {
  const biz = (AppState.health && AppState.health.businessDate) ? AppState.health.businessDate : '';
  if (biz && biz.length >= 7) return biz.slice(0, 7);
  const d = new Date();
  const m = d.getMonth() + 1;
  return d.getFullYear() + '-' + (m < 10 ? '0' + m : '' + m);
}

/**
 * ============================================================================
 * 模組 A：L4 師傅手機端白名單 7 卡片與打卡工作台
 * ============================================================================
 */
window.renderStaffWorkbench = async function () {
  const root = document.getElementById('view-staff');
  if (!root || !AppState.user) return;

  const isL4 = AppState.user.roleLevel === 'L4';
  if (isL4 && AppState.user.therapistId) {
    StaffState.targetTherapistId = AppState.user.therapistId;
  }
  if (!StaffState.yearMonth) {
    StaffState.yearMonth = getDefaultYearMonth_();
  }

  const thControlHtml = isL4
    ? '<span class="pill pill-blue">師傅編號：#' + escapeHtml(StaffState.targetTherapistId) + '（僅限本人檢視）</span>'
    : '<label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;">' +
        '預覽師傅編號：' +
        '<input id="st-th-id" type="text" value="' + escapeHtml(StaffState.targetTherapistId) + '" style="width:90px;padding:6px 8px;border-radius:8px;border:1px solid #cbd5e1;">' +
      '</label>';

  root.innerHTML =
    '<div class="card" style="padding:12px 16px;">' +
      '<div class="card-header" style="margin-bottom:0;">' +
        '<div class="btn-row">' +
          thControlHtml +
          '<label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;">' +
            '查詢月份：' +
            '<input id="st-ym" type="month" value="' + escapeHtml(StaffState.yearMonth) + '" style="padding:6px 8px;border-radius:8px;border:1px solid #cbd5e1;">' +
          '</label>' +
          '<button class="btn btn-primary btn-sm" onclick="stReloadCards()">🔄 載入 7 卡片</button>' +
        '</div>' +
        '<span class="muted" style="margin:0;">客戶電話已於 API 層強制遮蔽</span>' +
      '</div>' +
    '</div>' +
    '<div id="st-body"></div>';

  await stReloadCards();
};

async function stReloadCards() {
  const body = document.getElementById('st-body');
  if (!body) return;

  const thInp = document.getElementById('st-th-id');
  const ymInp = document.getElementById('st-ym');
  if (thInp && thInp.value.trim()) StaffState.targetTherapistId = thInp.value.trim();
  if (ymInp && ymInp.value.trim()) StaffState.yearMonth = ymInp.value.trim();

  body.innerHTML = '<div class="card"><p class="muted">正在載入 #' + escapeHtml(StaffState.targetTherapistId) + ' 師傅的 7 卡片資料…</p></div>';

  try {
    const res = await callGasApi('get_therapist_cards', {
      therapistId: StaffState.targetTherapistId,
      yearMonth: StaffState.yearMonth
    });
    const c = res.cards || {};
    const c1 = c.card1_WorkAndQueue || {};
    const c2 = c.card2_Schedule || {};
    const c3 = c.card3_CrossBranch || {};
    const c4 = c.card4_Loan || {};
    const c5 = c.card5_AttendanceAndAllowances || {};
    const c6 = c.card6_Revenue || {};
    const c7 = c.card7_MonthlyPayslip || null;

    const colorMeta = {
      GREEN: ['pill-green', '綠・輪牌待命'],
      YELLOW: ['pill-yellow', '黃・將完工預排'],
      RED: ['pill-red', '紅・服務中'],
      GRAY: ['pill-gray', '灰・休假／暫離']
    }[c1.color] || ['pill-gray', c1.color || '-'];

    const revPct = Math.min(100, Math.round(((c6.monthServiceRevenue || 0) / (c6.honorLeaveThreshold || 120000)) * 100));

    // 卡片 3：跨店明細列
    const crossRows = (c3.details && c3.details.length)
      ? c3.details.map(d =>
          '<tr><td>' + escapeHtml(d.date) + '</td><td>' + escapeHtml(d.supportBranch) + '</td><td>' + escapeHtml(d.type) + '</td><td>' + Math.round((d.rate || 0) * 100) + '%</td><td><strong>' + fmtMoney(d.commission) + '</strong></td></tr>'
        ).join('')
      : '<tr><td colspan="5" class="muted">本月尚無跨館支援紀錄。</td></tr>';

    // 卡片 4：借支申請區塊（L4 鎖定今日營業日；L1 預覽可選測試日期）
    const isL1 = AppState.user.roleLevel === 'L1';
    const loanDateField = isL1
      ? '<label class="field"><span>測試申請日（L1預覽專用，預設今日）</span><input id="st-loan-date" type="date" value="' + escapeHtml(c4.applyDate || '') + '"></label>'
      : '';

    // 卡片 7：月結電子薪資條與簽收按鈕
    let payslipHtml = '<p class="muted">本月電子薪資條尚未產製（每月 1 日至月底結算，次月 3 號發薪，遇假日順延）。</p>';
    if (c7) {
      const canSign = c7.releaseStatus === '已放行' && c7.signStatus !== '已簽收';
      payslipHtml =
        '<div class="kpi-grid">' +
          '<div class="kpi-box"><div class="kpi-label">薪資單號</div><div class="kpi-val" style="font-size:15px;">' + escapeHtml(c7.payslipId) + '</div></div>' +
          '<div class="kpi-box"><div class="kpi-label">預定發薪日（領現）</div><div class="kpi-val" style="font-size:16px;">' + escapeHtml(c7.payday) + '</div></div>' +
          '<div class="kpi-box"><div class="kpi-label">應發實領現金</div><div class="kpi-val" style="color:var(--green);">' + fmtMoney(c7.netCash) + '</div></div>' +
          '<div class="kpi-box"><div class="kpi-label">放行／簽收狀態</div><div class="kpi-val" style="font-size:15px;">' + escapeHtml(c7.releaseStatus + ' ／ ' + c7.signStatus) + '</div></div>' +
        '</div>' +
        (canSign
          ? '<button class="btn btn-success" onclick="stSignPayslip(\'' + escapeHtml(c7.payslipId) + '\')">✍️ 確認明細無誤並簽收電子薪資條</button>'
          : (c7.signedAt ? '<p class="muted" style="color:var(--green);font-weight:700;">✅ 已於 ' + escapeHtml(c7.signedAt) + ' 完成電子簽收留存。</p>' : '<p class="muted">等待闆娘最終放行後即可簽收。</p>'));
    }

    body.innerHTML =
      '<div class="form-grid two-col">' +
        // 卡片 1：工作與四色牌位 + 60秒QR打卡
        '<div class="card">' +
          '<div class="card-header"><h3>1️⃣ 今日工作與四色牌位</h3><span class="pill ' + colorMeta[0] + '">' + colorMeta[1] + '</span></div>' +
          '<div class="kpi-grid">' +
            '<div class="kpi-box"><div class="kpi-label">目前輪牌順位</div><div class="kpi-val">' + (c1.queueOrder && c1.queueOrder < 9000 ? '#' + c1.queueOrder : '-') + '</div></div>' +
            '<div class="kpi-box"><div class="kpi-label">服務中槽位</div><div class="kpi-val" style="font-size:16px;">' + escapeHtml(c1.currentSlot || '待命中') + '</div></div>' +
          '</div>' +
          '<hr class="divider">' +
          '<div class="form-grid">' +
            '<label class="field"><span>📲 60 秒動態 QR 碼上班打卡（防代打，自動計餐費 $50）</span>' +
              '<input id="st-qr-token" type="text" placeholder="貼上掃描到的 152QR|... 動態碼">' +
            '</label>' +
            '<div class="btn-row"><button class="btn btn-success btn-sm" onclick="stSubmitQrCheckin()">✅ 送出防代打打卡</button></div>' +
          '</div>' +
        '</div>' +

        // 卡片 2：個人排班與發薪日
        '<div class="card">' +
          '<div class="card-header"><h3>2️⃣ 個人排班與全勤基準</h3><span class="pill pill-blue">班別 ' + escapeHtml(c2.shiftWindow || '-') + '</span></div>' +
          '<div class="kpi-grid">' +
            '<div class="kpi-box"><div class="kpi-label">標準月休額度</div><div class="kpi-val">' + (c2.standardOffQuota || 0) + ' 天</div></div>' +
            '<div class="kpi-box"><div class="kpi-label">本月已休天數</div><div class="kpi-val">' + (c2.usedOffDays || 0) + ' 天</div></div>' +
            '<div class="kpi-box"><div class="kpi-label">次月發薪日</div><div class="kpi-val" style="font-size:16px;">' + escapeHtml(c2.nextPayday || '-') + '</div></div>' +
          '</div>' +
          '<p class="muted" style="margin:0;">提醒：每月 3 號為例行月會暨領薪日（遇假日順延至次一工作日）。</p>' +
        '</div>' +
      '</div>' +

      '<div class="form-grid two-col">' +
        // 卡片 5：全勤、餐費與罰則複核
        '<div class="card">' +
          '<div class="card-header"><h3>5️⃣ 全勤、餐費與罰則複核</h3>' +
            '<span class="pill ' + (c5.fullAttendanceQualified ? 'pill-green' : 'pill-gray') + '">' + (c5.fullAttendanceQualified ? '保有全勤 $1,000' : '無全勤資格') + '</span>' +
          '</div>' +
          '<div class="kpi-grid">' +
            '<div class="kpi-box"><div class="kpi-label">累計餐費（$50/天）</div><div class="kpi-val" style="color:var(--green);">' + fmtMoney(c5.mealAllowanceAccrued) + '</div></div>' +
            '<div class="kpi-box"><div class="kpi-label">已複核罰款扣項</div><div class="kpi-val" style="color:var(--red);">' + fmtMoney(c5.confirmedPenalty) + '</div></div>' +
            '<div class="kpi-box"><div class="kpi-label">待主管複核提醒</div><div class="kpi-val">' + (c5.pendingAlerts || 0) + ' 筆</div></div>' +
          '</div>' +
        '</div>' +

        // 卡片 6：即時業績與榮譽假進度
        '<div class="card">' +
          '<div class="card-header"><h3>6️⃣ 個人即時業績與榮譽假</h3><span class="pill pill-blue">' + (c6.monthOrderCount || 0) + ' 單</span></div>' +
          '<div class="kpi-grid">' +
            '<div class="kpi-box"><div class="kpi-label">本月施作總業績</div><div class="kpi-val" style="color:var(--primary);">' + fmtMoney(c6.monthServiceRevenue) + '</div></div>' +
            '<div class="kpi-box"><div class="kpi-label">本月實賺抽成</div><div class="kpi-val" style="color:var(--green);">' + fmtMoney(c6.monthCommission) + '</div></div>' +
          '</div>' +
          '<div style="font-size:12px;font-weight:700;margin-bottom:4px;">破 12 萬榮譽假進度：' + revPct + '%（目標 ' + fmtMoney(c6.honorLeaveThreshold || 120000) + '）</div>' +
          '<div style="height:10px;background:#e2e8f0;border-radius:999px;overflow:hidden;">' +
            '<div style="height:100%;width:' + revPct + '%;background:linear-gradient(90deg,#1a73e8,#0f9d58);"></div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // 卡片 4：9/17/24 借支防呆試算與申請
      '<div class="card">' +
        '<div class="card-header"><h3>4️⃣ 個人借支試算與申請（僅每月 9 / 17 / 24 號開放）</h3>' +
          '<span class="pill ' + (c4.isOpenDay ? 'pill-green' : 'pill-gray') + '">' + (c4.isOpenDay ? '今日開放登記' : '非開放日鎖定') + '</span>' +
        '</div>' +
        '<p class="muted">' + escapeHtml(c4.message || '') + '</p>' +
        '<div class="kpi-grid">' +
          '<div class="kpi-box"><div class="kpi-label">累計已實賺抽成</div><div class="kpi-val">' + fmtMoney(c4.earnedCommission) + '</div></div>' +
          '<div class="kpi-box"><div class="kpi-label">本月累計已借</div><div class="kpi-val" style="color:var(--red);">' + fmtMoney(c4.borrowedSoFar) + '</div></div>' +
          '<div class="kpi-box"><div class="kpi-label">當期可借上限</div><div class="kpi-val" style="color:var(--primary);">' + fmtMoney(c4.maxBorrowable) + '</div></div>' +
          '<div class="kpi-box"><div class="kpi-label">100%防超借剩餘空間</div><div class="kpi-val">' + fmtMoney(c4.remainingHardRoom) + '</div></div>' +
        '</div>' +
        '<div class="form-grid three-col">' +
          '<label class="field"><span>申請借支金額（元）</span><input id="st-loan-amt" type="number" min="100" step="100" placeholder="例如：3000"></label>' +
          loanDateField +
          '<label class="field"><span>借支備註</span><input id="st-loan-note" type="text" placeholder="選填"></label>' +
        '</div>' +
        '<div class="btn-row" style="margin-top:12px;">' +
          '<button class="btn btn-primary" onclick="stSubmitLoan(false)">📝 送出借支申請</button>' +
          (isL1 ? '<button class="btn btn-danger btn-sm" onclick="stSubmitLoan(true)">🔓 L1 特例超額登記</button>' : '') +
        '</div>' +
      '</div>' +

      // 卡片 3：跨店支援明細
      '<div class="card">' +
        '<div class="card-header"><h3>3️⃣ 個人跨店支援紀錄（公派 7 成／指定 6 成）</h3><span class="pill pill-yellow">合計 ' + fmtMoney(c3.totalCommission) + '</span></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>營業日</th><th>支援分館</th><th>跨館屬性</th><th>成數</th><th>應得抽成</th></tr></thead><tbody>' + crossRows + '</tbody></table></div>' +
      '</div>' +

      // 卡片 7：月結電子薪資條
      '<div class="card">' +
        '<div class="card-header"><h3>7️⃣ 個人月結電子薪資條與簽收</h3></div>' +
        payslipHtml +
      '</div>' +

      // 附屬功能：今日個人訂單服務後身體狀況回填
      '<div class="card">' +
        '<div class="card-header"><h3>🩺 今日服務訂單備註回填（方便下次回訪無縫銜接）</h3>' +
          '<button class="btn btn-outline btn-sm" onclick="stLoadMyTodayOrders()">載入今日訂單</button>' +
        '</div>' +
        '<div id="st-orders-wrap"><p class="muted" style="margin:0;">點擊右上角按鈕載入今日本人服務清單。</p></div>' +
      '</div>';
  } catch (err) {
    body.innerHTML = '<div class="card"><p style="color:var(--red);">載入 7 卡片失敗：' + escapeHtml(err.message) + '</p></div>';
  }
}

async function stSubmitQrCheckin() {
  const token = (document.getElementById('st-qr-token').value || '').trim();
  if (!token) { showToast('請先貼上 60 秒動態打卡 QR 碼', 'err'); return; }
  try {
    const res = await callGasApi('checkin_qr', {
      qrToken: token,
      therapistId: StaffState.targetTherapistId
    }, { mutating: true });
    showToast(res.alreadyCheckedIn ? res.message : ('打卡成功！分館：' + res.branch + '（已累計本日餐費 $50）'), 'ok');
    await stReloadCards();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function stSubmitLoan(isSpecial) {
  const amount = Number(document.getElementById('st-loan-amt').value || 0);
  if (amount <= 0) { showToast('請輸入大於 0 的借支金額', 'err'); return; }
  const dateEl = document.getElementById('st-loan-date');
  const payload = {
    therapistId: StaffState.targetTherapistId,
    amount: amount,
    note: (document.getElementById('st-loan-note').value || '').trim(),
    allowSpecialOverride: !!isSpecial
  };
  if (AppState.user.roleLevel === 'L1' && dateEl && dateEl.value) {
    payload.applyDate = dateEl.value;
  }
  try {
    const res = await callGasApi('apply_loan', payload, { mutating: true });
    showToast('借支登記成功（單號 ' + res.loanId + '｜狀態：' + res.reviewStatus + '）', 'ok');
    await stReloadCards();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function stSignPayslip(payslipId) {
  if (!confirm('確認本月電子薪資條金額無誤並完成簽收？')) return;
  try {
    const res = await callGasApi('sign_payslip', { payslipId: payslipId }, { mutating: true });
    showToast('電子薪資條簽收完成！簽收時間：' + res.signedAt, 'ok');
    await stReloadCards();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function stLoadMyTodayOrders() {
  const wrap = document.getElementById('st-orders-wrap');
  wrap.innerHTML = '<p class="muted">讀取今日訂單中…</p>';
  try {
    const res = await callGasApi('get_orders', {});
    const myOrders = (res.orders || []).filter(o => String(o.therapistId) === String(StaffState.targetTherapistId));
    if (!myOrders.length) {
      wrap.innerHTML = '<p class="muted" style="margin:0;">今日尚無 #' + escapeHtml(StaffState.targetTherapistId) + ' 師傅之服務訂單。</p>';
      return;
    }
    wrap.innerHTML = '<div class="table-wrap"><table class="data-table"><thead><tr><th>單號</th><th>客戶（電話遮蔽）</th><th>項目</th><th>現有備註</th><th>操作</th></tr></thead><tbody>' +
      myOrders.map(o =>
        '<tr>' +
          '<td>' + escapeHtml(o.orderId) + '</td>' +
          '<td>' + escapeHtml(o.customerName + ' ' + (o.customerPhone || '')) + '</td>' +
          '<td>' + escapeHtml(o.serviceName) + '</td>' +
          '<td>' + escapeHtml(o.note || '-') + '</td>' +
          '<td><button class="btn btn-outline btn-sm" onclick="stFillOrderNote(\'' + escapeHtml(o.orderId) + '\')">填寫身體備註</button></td>' +
        '</tr>'
      ).join('') +
      '</tbody></table></div>';
  } catch (err) {
    wrap.innerHTML = '<p style="color:var(--red);">讀取失敗：' + escapeHtml(err.message) + '</p>';
  }
}

async function stFillOrderNote(orderId) {
  const note = prompt('請輸入客人本次身體狀況與力道反應（如：右肩特別緊、怕痛偏輕）：', '');
  if (!note || !note.trim()) return;
  try {
    await callGasApi('update_therapist_note', { orderId: orderId, bodyConditionNote: note.trim() });
    showToast('已寫入服務回饋備註', 'ok');
    await stLoadMyTodayOrders();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/**
 * ============================================================================
 * 模組 B：L1 闆娘雙館戰情室 與 L2 行政代理審核中心
 * ============================================================================
 */
window.renderBossWorkbench = async function () {
  const root = document.getElementById('view-boss');
  if (!root || !AppState.user) return;

  const isL1 = AppState.user.roleLevel === 'L1';
  if (!BossState.yearMonth) BossState.yearMonth = getDefaultYearMonth_();
  if (!isL1 && (BossState.subTab === 'warroom' || BossState.subTab === 'settings')) {
    BossState.subTab = 'ops';
  }

  root.innerHTML =
    '<div class="card" style="padding:12px 16px;">' +
      '<div class="card-header" style="margin-bottom:10px;">' +
        '<div class="btn-row">' +
          '<strong>' + (isL1 ? '👑 L1 闆娘雙館戰情室' : '🛡️ L2 行政代理與審核中心') + '</strong>' +
          '<input id="bs-ym" type="month" value="' + escapeHtml(BossState.yearMonth) + '" onchange="BossState.yearMonth=this.value;bsRefreshActive()" style="padding:6px 8px;border-radius:8px;border:1px solid #cbd5e1;">' +
          '<button class="btn btn-outline btn-sm" onclick="bsRefreshActive()">🔄 重新整理</button>' +
        '</div>' +
        '<span class="pill ' + (isL1 ? 'pill-green' : 'pill-yellow') + '">' + (isL1 ? '最高權限（全功能開放）' : '五大資安紅線鎖死保護') + '</span>' +
      '</div>' +
      '<div class="btn-row" id="bs-subtabs">' +
        (isL1 ? bsTabBtn_('warroom', '📊 雙館戰情與代理開關') : '') +
        bsTabBtn_('ops', '✅ 借支／罰則審核與休假') +
        bsTabBtn_('payroll', '💵 月結薪資與榮譽假') +
        (isL1 ? bsTabBtn_('settings', '⚙️ 系統串接設定(5-4)') : '') +
      '</div>' +
    '</div>' +
    '<div id="bs-body"></div>';

  await bsRefreshActive();
};

function bsTabBtn_(id, label) {
  const act = BossState.subTab === id ? 'btn-primary' : 'btn-outline';
  return '<button class="btn btn-sm ' + act + '" data-bstab="' + id + '" onclick="bsSwitchTab(\'' + id + '\')">' + label + '</button>';
}

async function bsSwitchTab(tabId) {
  BossState.subTab = tabId;
  document.querySelectorAll('#bs-subtabs button').forEach(btn => {
    btn.className = 'btn btn-sm ' + (btn.dataset.bstab === tabId ? 'btn-primary' : 'btn-outline');
  });
  await bsRefreshActive();
}

async function bsRefreshActive() {
  if (BossState.subTab === 'warroom') await bsRenderWarRoom_();
  else if (BossState.subTab === 'ops') bsRenderOps_();
  else if (BossState.subTab === 'payroll') bsRenderPayroll_();
  else if (BossState.subTab === 'settings') bsRenderSettings_();
}

/**
 * 闆娘分頁 1：雙館即時戰情室、115 年期初基準對比與一鍵休假代理開關（L1 紅線專享）
 */
async function bsRenderWarRoom_() {
  const body = document.getElementById('bs-body');
  body.innerHTML = '<div class="card"><p class="muted">正在彙算雙館即時業績與 115 年基準…</p></div>';

  try {
    const data = await callGasApi('boss_warroom', { yearMonth: BossState.yearMonth });
    updateProxyHeaderBadge(!!data.proxyEnabled);
    if (AppState.master) AppState.master.proxyEnabled = !!data.proxyEnabled;

    const tl = data.todayLive || {};
    const caT = tl['重愛館'] || {};
    const ltT = tl['蓮潭館'] || {};
    const allT = tl['雙館合計'] || {};
    const mtd = (data.monthToDate && data.monthToDate.branches) ? data.monthToDate.branches : {};
    const todos = data.pendingTodos || {};
    const quota = data.linePushQuota || { used: 0, limit: 200 };

    const baseRows = (data.baseline115 || []).map(b =>
      '<tr><td><strong>' + escapeHtml(b.branch) + '</strong></td><td>' + fmtMoney(b.amRev) + '</td><td>' + fmtMoney(b.pmRev) + '</td><td><strong>' + fmtMoney(b.totalRev) + '</strong></td></tr>'
    ).join('');

    body.innerHTML =
      '<div class="card" style="border:2px solid ' + (data.proxyEnabled ? 'var(--yellow)' : 'var(--border)') + ';">' +
        '<div class="card-header">' +
          '<h3>🛡️ 闆娘休假代理開關（五大絕對紅線永遠鎖死）</h3>' +
          '<span class="pill ' + (data.proxyEnabled ? 'pill-yellow' : 'pill-gray') + '">' + (data.proxyEnabled ? '代理模式：開啟中' : '代理模式：關閉') + '</span>' +
        '</div>' +
        '<p class="muted">開啟後，已授權 L2 店長／會計可代行排班調度、當日零用金與紅字改單；但仍絕對禁止刪除歷史帳單、修改拆帳公式、檢視總淨利、放行月結薪與超額借支。</p>' +
        '<div class="btn-row">' +
          '<button class="btn ' + (data.proxyEnabled ? 'btn-danger' : 'btn-warning') + '" onclick="bsToggleProxy(' + (!data.proxyEnabled) + ')">' +
            (data.proxyEnabled ? '🔴 一鍵關閉休假代理模式' : '🟢 一鍵開啟休假代理模式') +
          '</button>' +
          '<span class="pill pill-blue">本月 LINE 緊急推播額度：' + quota.used + ' / ' + quota.limit + ' 則</span>' +
        '</div>' +
      '</div>' +

      '<div class="kpi-grid">' +
        '<div class="kpi-box"><div class="kpi-label">今日雙館即時總業績</div><div class="kpi-val" style="color:var(--primary);">' + fmtMoney(allT.totalRev) + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">本月雙館累計業績（' + escapeHtml(data.yearMonth) + '）</div><div class="kpi-val" style="color:var(--green);">' + fmtMoney(mtd['雙館合計'] ? mtd['雙館合計'].revenue : 0) + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">本月預估店家毛利（紅線）</div><div class="kpi-val" style="color:#0f766e;">' + fmtMoney(data.monthToDate ? data.monthToDate.estimatedStoreGrossProfit : 0) + '</div></div>' +
        '<div class="kpi-box"><div class="kpi-label">待辦稽核紅點</div><div class="kpi-val" style="font-size:15px;">借支 ' + (todos.loans || 0) + '｜罰則 ' + (todos.penalties || 0) + '｜低評 ' + (todos.lowRatings || 0) + '</div></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h3>🏪 今日營業日（' + escapeHtml(data.businessDate) + '）雙館早晚班即時明細</h3></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>館別</th><th>早班業績</th><th>晚班業績</th><th>合計業績</th><th>實收現金</th><th>實收匯款</th><th>現場賣券</th><th>已結單數</th></tr></thead><tbody>' +
          '<tr><td><strong>重愛館</strong></td><td>' + fmtMoney(caT.amRev) + '</td><td>' + fmtMoney(caT.pmRev) + '</td><td><strong>' + fmtMoney(caT.totalRev) + '</strong></td><td>' + fmtMoney(caT.cashTotal) + '</td><td>' + fmtMoney(caT.transferTotal) + '</td><td>' + fmtMoney(caT.ticketSaleTotal) + '</td><td>' + (caT.checkedOutCount || 0) + '</td></tr>' +
          '<tr><td><strong>蓮潭館</strong></td><td>' + fmtMoney(ltT.amRev) + '</td><td>' + fmtMoney(ltT.pmRev) + '</td><td><strong>' + fmtMoney(ltT.totalRev) + '</strong></td><td>' + fmtMoney(ltT.cashTotal) + '</td><td>' + fmtMoney(ltT.transferTotal) + '</td><td>' + fmtMoney(ltT.ticketSaleTotal) + '</td><td>' + (ltT.checkedOutCount || 0) + '</td></tr>' +
          '<tr style="background:#f0fdf4;"><td><strong>雙館合計</strong></td><td><strong>' + fmtMoney(allT.amRev) + '</strong></td><td><strong>' + fmtMoney(allT.pmRev) + '</strong></td><td><strong>' + fmtMoney(allT.totalRev) + '</strong></td><td><strong>' + fmtMoney(allT.cashTotal) + '</strong></td><td><strong>' + fmtMoney(allT.transferTotal) + '</strong></td><td><strong>' + fmtMoney(allT.ticketSaleTotal) + '</strong></td><td><strong>' + (allT.checkedOutCount || 0) + '</strong></td></tr>' +
        '</tbody></table></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h3>📈 115 年度 1～11 月雙館彙總基準（年度成長對比參照）</h3></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>館別</th><th>1~11月早會累計</th><th>1~11月晚會累計</th><th>1~11月總業績</th></tr></thead><tbody>' + baseRows + '</tbody></table></div>' +
      '</div>';
  } catch (err) {
    body.innerHTML = '<div class="card"><p style="color:var(--red);">戰情室讀取受限或失敗：' + escapeHtml(err.message) + '</p></div>';
  }
}

async function bsToggleProxy(enable) {
  const reason = prompt(enable ? '請輸入開啟「闆娘休假代理模式」備註（如：出國休假）：' : '請輸入關閉代理模式備註：', enable ? '闆娘休假期間授權代理' : '闆娘回歸關閉代理');
  if (reason === null) return;
  try {
    const res = await callGasApi('toggle_boss_proxy', { enable: enable, reason: reason }, { mutating: true });
    updateProxyHeaderBadge(!!res.proxyEnabled);
    showToast(res.proxyEnabled ? '已開啟休假代理模式（五大紅線仍鎖死）' : '已關閉休假代理模式', 'ok');
    await bsRenderWarRoom_();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/**
 * 闆娘／L2 分頁 2：借支審核、罰則人工複核與師傅休假登錄
 */
function bsRenderOps_() {
  const body = document.getElementById('bs-body');
  const today = (AppState.health && AppState.health.businessDate) ? AppState.health.businessDate : '';

  body.innerHTML =
    '<div class="card">' +
      '<div class="card-header"><h3>💸 師傅借支審核與發放登記（一般限額內 L1/L2；超額特例限 L1）</h3></div>' +
      '<div class="form-grid three-col">' +
        '<label class="field"><span>借支單號（表 13）</span><input id="op-loan-id" type="text" placeholder="例如：LN-20261209-501-xxxx"></label>' +
        '<label class="field"><span>審核決議</span><select id="op-loan-act"><option value="approve_paid">核准並標記已發放</option><option value="approve_wait">核准（待發放）</option><option value="reject">駁回申請</option></select></label>' +
        '<label class="field"><span>審核備註</span><input id="op-loan-note" type="text" placeholder="選填"></label>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:12px;"><button class="btn btn-primary" onclick="bsSubmitLoanReview()">✅ 送出借支審核</button></div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-header"><h3>⚖️ 遲到／違規罰則人工複核（系統僅提醒，主管複核確認才扣款）</h3></div>' +
      '<div class="form-grid three-col">' +
        '<label class="field"><span>出勤紀錄編號（表 14）</span><input id="op-att-id" type="text" placeholder="例如：ATT-20261227-501-xxxx"></label>' +
        '<label class="field"><span>複核決議</span><select id="op-att-confirm"><option value="true">確認扣款</option><option value="false">免罰結案</option></select></label>' +
        '<label class="field"><span>扣款金額（元）</span><input id="op-att-fine" type="number" min="0" value="0"></label>' +
      '</div>' +
      '<div class="form-grid" style="margin-top:10px;"><label class="field"><span>複核說明</span><input id="op-att-note" type="text" placeholder="例如：遲到轉外場確認／已報備免罰"></label></div>' +
      '<div class="btn-row" style="margin-top:12px;"><button class="btn btn-warning" onclick="bsSubmitPenaltyReview()">⚖️ 送出人工複核結果</button></div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-header"><h3>📅 師傅排休／請假登錄（自動連動全勤月休 5/6/7 天判定）</h3></div>' +
      '<div class="form-grid three-col">' +
        '<label class="field"><span>分館</span><select id="op-off-branch"><option value="重愛館">重愛館</option><option value="蓮潭館">蓮潭館</option></select></label>' +
        '<label class="field"><span>師傅編號</span><input id="op-off-th" type="text" placeholder="例如：501、36"></label>' +
        '<label class="field"><span>休假日期</span><input id="op-off-date" type="date" value="' + escapeHtml(today) + '"></label>' +
        '<label class="field"><span>假別</span><select id="op-off-type"><option value="排休">排休</option><option value="請假">請假</option></select></label>' +
        '<label class="field"><span>備註</span><input id="op-off-note" type="text" placeholder="選填"></label>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:12px;"><button class="btn btn-success" onclick="bsSubmitOffDay()">📅 寫入休假紀錄</button></div>' +
    '</div>';
}

async function bsSubmitLoanReview() {
  const loanId = (document.getElementById('op-loan-id').value || '').trim();
  if (!loanId) { showToast('請輸入借支單號', 'err'); return; }
  const mode = document.getElementById('op-loan-act').value;
  try {
    const res = await callGasApi('review_loan', {
      loanId: loanId,
      approve: mode !== 'reject',
      markPaid: mode === 'approve_paid',
      note: (document.getElementById('op-loan-note').value || '').trim()
    }, { mutating: true });
    showToast('借支單 ' + res.loanId + ' 已更新：' + res.reviewStatus + ' / ' + res.payoutStatus, 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function bsSubmitPenaltyReview() {
  const recordId = (document.getElementById('op-att-id').value || '').trim();
  if (!recordId) { showToast('請輸入出勤紀錄編號', 'err'); return; }
  try {
    const res = await callGasApi('review_penalty', {
      recordId: recordId,
      confirmPenalty: document.getElementById('op-att-confirm').value === 'true',
      penaltyAmount: Number(document.getElementById('op-att-fine').value || 0),
      note: (document.getElementById('op-att-note').value || '').trim()
    }, { mutating: true });
    showToast('複核完成：' + res.reviewStatus + '（扣款 ' + fmtMoney(res.penaltyAmount) + '）', 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function bsSubmitOffDay() {
  const thId = (document.getElementById('op-off-th').value || '').trim();
  if (!thId) { showToast('請輸入師傅編號', 'err'); return; }
  try {
    const res = await callGasApi('record_off_day', {
      branch: document.getElementById('op-off-branch').value,
      therapistId: thId,
      businessDate: document.getElementById('op-off-date').value,
      offType: document.getElementById('op-off-type').value,
      note: (document.getElementById('op-off-note').value || '').trim()
    }, { mutating: true });
    showToast('已登錄 #' + res.therapistId + ' 休假（' + res.businessDate + ' ' + res.offType + '）', 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/**
 * 闆娘／L2 分頁 3：月結薪資試算、榮譽假排行榜與 L1 紅線放行
 */
function bsRenderPayroll_() {
  const body = document.getElementById('bs-body');
  const isL1 = AppState.user.roleLevel === 'L1';

  body.innerHTML =
    '<div class="card">' +
      '<div class="card-header"><h3>💵 ' + escapeHtml(BossState.yearMonth) + ' 月結電子薪資條與榮譽假作業</h3></div>' +
      '<p class="muted">步驟：1. 產製當月薪資條試算（扣除服收 $100、併計跨館 7/6 拆、正職全勤 $1,000、餐費 $50/天、借支扣抵） → 2. 更新榮譽假排行榜（破 12 萬／好評第一） → 3. 由 L1 闆娘點擊最終放行，開放師傅手機簽收。</p>' +
      '<div class="btn-row">' +
        '<button class="btn btn-primary" onclick="bsGeneratePayroll()">1️⃣ 產製／重算本月薪資條</button>' +
        '<button class="btn btn-outline" onclick="bsUpdateRanking()">🏆 結算本月榮譽假排行榜</button>' +
        (isL1
          ? '<button class="btn btn-danger" onclick="bsApprovePayroll()">🔓 2️⃣ L1 闆娘最終放行月結薪</button>'
          : '<button class="btn btn-outline" disabled>🔒 月結薪放行（L1 紅線鎖定）</button>') +
      '</div>' +
    '</div>' +
    '<div id="bs-payroll-out"></div>';
}

async function bsGeneratePayroll() {
  const out = document.getElementById('bs-payroll-out');
  out.innerHTML = '<div class="card"><p class="muted">正在精算雙館全體在職師傅月結薪資…</p></div>';
  try {
    const res = await callGasApi('gen_payroll', { yearMonth: BossState.yearMonth }, { mutating: true });
    const rows = (res.items || []).map(x =>
      '<tr><td>' + escapeHtml(x.payslipId) + '</td><td>#' + escapeHtml(x.therapistId) + '</td><td>' + fmtMoney(x.fullAtt) + '</td><td>' + fmtMoney(x.mealTotal) + '</td><td><strong>' + fmtMoney(x.netCash) + '</strong></td></tr>'
    ).join('');
    out.innerHTML =
      '<div class="card">' +
        '<div class="card-header"><h3>✅ 薪資條試算完成（共 ' + res.count + ' 位｜預定發薪日：' + escapeHtml(res.payday) + '）</h3></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>薪資單號</th><th>師傅編號</th><th>全勤獎金</th><th>餐費津貼</th><th>應發實領現金</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="muted">尚無資料</td></tr>') + '</tbody></table></div>' +
      '</div>';
    showToast('已產製 ' + res.count + ' 筆薪資條（待闆娘放行）', 'ok');
  } catch (err) {
    out.innerHTML = '<div class="card"><p style="color:var(--red);">產製失敗：' + escapeHtml(err.message) + '</p></div>';
  }
}

async function bsUpdateRanking() {
  const out = document.getElementById('bs-payroll-out');
  try {
    const res = await callGasApi('update_ranking', { yearMonth: BossState.yearMonth }, { mutating: true });
    const rows = (res.ranking || []).map((r, i) =>
      '<tr><td>#' + (i + 1) + '</td><td>#' + escapeHtml(r.therapistId) + '</td><td>' + fmtMoney(r.revenue) + '</td><td>' + r.goodCount + ' 則</td><td><strong>+' + r.honorLeaveDays + ' 天</strong></td></tr>'
    ).join('');
    out.innerHTML =
      '<div class="card">' +
        '<div class="card-header"><h3>🏆 ' + escapeHtml(res.yearMonth) + ' 師傅業績與榮譽假排行榜</h3></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>名次</th><th>師傅</th><th>當月總業績</th><th>5星好評數</th><th>新增榮譽假</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="muted">當月尚無已結帳業績</td></tr>') + '</tbody></table></div>' +
      '</div>';
    showToast('榮譽假排行榜已更新至表 22', 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function bsApprovePayroll() {
  if (!confirm('【L1 絕對紅線操作】確定最終放行 ' + BossState.yearMonth + ' 月結電子薪資條？放行後將鎖定數據並開放師傅手機簽收。')) return;
  try {
    const res = await callGasApi('approve_payroll', { yearMonth: BossState.yearMonth }, { mutating: true });
    showToast('已最終放行 ' + res.releasedCount + ' 筆月結薪資條！', 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/**
 * 闆娘／顧問分頁 4：L1 系統串接設定（免碰程式碼直接儲存 GitHub Pages、Firebase 與 LINE 金鑰）
 */
function bsRenderSettings_() {
  const body = document.getElementById('bs-body');
  const currentUrl = window.location.origin + window.location.pathname;

  body.innerHTML =
    '<div class="card">' +
      '<div class="card-header"><h3>🌐 步驟 5-4 串接設定｜寫入前端工作台網址（供 LINE 選單回傳）</h3></div>' +
      '<div class="form-grid">' +
        '<label class="field"><span>GitHub Pages 正式網址</span><input id="cfg-front-url" type="url" value="' + escapeHtml(currentUrl) + '"></label>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:12px;"><button class="btn btn-primary" onclick="bsSaveFrontendUrl()">💾 儲存前端網址至後端</button></div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-header"><h3>🔥 Firebase 即時熱層 ＋ LINE 官方帳號憑證設定（加密存於 ScriptProperties）</h3></div>' +
      '<p class="muted">所有金鑰皆僅存於您的 GAS 後端腳本屬性，不會寫入試算表或暴露於前端網頁。留空的欄位不會覆蓋原值。</p>' +
      '<div class="form-grid two-col">' +
        '<label class="field"><span>Firebase Realtime DB URL</span><input id="cfg-fb-url" type="url" placeholder="https://xxx-default-rtdb.asia-southeast1.firebasedatabase.app"></label>' +
        '<label class="field"><span>Firebase Database Secret（選填）</span><input id="cfg-fb-sec" type="password" placeholder="若規則需驗證再填"></label>' +
        '<label class="field"><span>LINE Channel Access Token</span><input id="cfg-line-tok" type="password" placeholder="貼上長期 Access Token"></label>' +
        '<label class="field"><span>LINE Channel Secret</span><input id="cfg-line-sec" type="password" placeholder="貼上 Channel Secret"></label>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:12px;">' +
        '<button class="btn btn-success" onclick="bsSaveCredentials()">🔐 儲存外部串接憑證</button>' +
        '<button class="btn btn-outline" onclick="bsTestReconcile()">🧪 試跑一次對帳引擎（不寄信不重置）</button>' +
      '</div>' +
    '</div>';
}

async function bsSaveFrontendUrl() {
  const url = (document.getElementById('cfg-front-url').value || '').trim();
  if (!url) { showToast('請輸入前端網址', 'err'); return; }
  try {
    const res = await callGasApi('save_frontend_url', { frontendUrl: url });
    showToast('已儲存前端網址：' + res.frontendBaseUrl, 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function bsSaveCredentials() {
  const payload = {};
  const fbUrl = document.getElementById('cfg-fb-url').value.trim();
  const fbSec = document.getElementById('cfg-fb-sec').value.trim();
  const lineTok = document.getElementById('cfg-line-tok').value.trim();
  const lineSec = document.getElementById('cfg-line-sec').value.trim();

  if (fbUrl) payload.firebaseUrl = fbUrl;
  if (fbSec) payload.firebaseSecret = fbSec;
  if (lineTok) payload.lineToken = lineTok;
  if (lineSec) payload.lineSecret = lineSec;

  if (!Object.keys(payload).length) {
    showToast('請至少填寫一項憑證再儲存', 'err');
    return;
  }
  try {
    const res = await callGasApi('save_credentials', payload);
    showToast('已安全寫入憑證：' + res.updatedKeys.join(', '), 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function bsTestReconcile() {
  try {
    const res = await callGasApi('run_reconcile_now', { dryRun: true, resetBoards: false }, { mutating: true });
    showToast('對帳試跑完成（營業日 ' + res.targetDate + '｜雙館總業績 ' + fmtMoney(res.stats['雙館合計'].totalRev) + '）', 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}
