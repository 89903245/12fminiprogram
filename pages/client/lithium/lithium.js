// pages/client/lithium/lithium.js
const app = getApp();
const bmsApi = require('../../../utils/bmsApi');

// BMS 状态枚举（与 qdbattery 第三方文档一致）
const WK_MAP = { 1: '搁置', 2: '放电', 3: '充电' };
const HEAT_MAP = { 1: '加热中', 2: '未加热' };
// 在线状态：cache 接口为 1=在线 0=离线；db 接口为 10=在线 20=离线，做兼容
const ONLINE_MAP = { 1: '在线', 0: '离线', 10: '在线', 20: '离线' };
const MOS_MAP = { 1: '吸合', 2: '断开', 18: '用户主动断开' };

// 字段兼容工具：cache 是 snake_case，db 是 camelCase
function pick(obj, ...keys) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return undefined;
}

Page({
  data: {
    sn: '',
    conn: '4g',          // 4g | bluetooth
    name: '',
    loading: true,
    online: false,
    raw: null,           // 接口原始 result
    info: null,          // 处理后的格式化对象
    cellVoltages: [],    // [{idx, mv, percent, isMax, isMin}]
    cellTemps: [],       // [{idx, value}]
    showInfoDetail: false,
    showBookHeatModal: false,
    bookHeatMinutes: 30, // 预约加热到多少分钟后开始
    sending: false,      // 控制按钮防抖
    isHeating: false,
    isSleeping: false,
    isSmartCharging: false,

    // —— 前端预判（依据 BMS 物理条件） ——
    // 强启条件：vmin>2.5V & tmin>0°C & tmax<65°C & 至少一个 MOS 断开
    forceStartDisabled: false,
    forceStartReason: '',
    // 加热开启条件：tmax≤30°C & tz<60°C & tf<60°C & vmin≥2900mV & tmin≤15°C
    heatOnDisabled: false,
    heatOnReason: ''
  },

  onLoad(options) {
    const sn = options.sn || '';
    const conn = options.conn || '4g';
    const name = options.name ? decodeURIComponent(options.name) : '';
    this.setData({ sn, conn, name: name || ('锂电' + sn.slice(-4)) });
    if (sn) this.loadStatus(true);
  },

  onShow() {
    this._isActive = true;
    this.startPolling();
  },

  onHide() {
    this._isActive = false;
    this.stopPolling();
  },

  onUnload() {
    this._isActive = false;
    this.stopPolling();
  },

  onPullDownRefresh() {
    this.loadStatus(true).finally(() => wx.stopPullDownRefresh());
  },

  startPolling() {
    if (this._pollTimer) return;
    this._pollTimer = setInterval(() => {
      if (this._isActive) this.loadStatus(false);
    }, 5000);
  },

  stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  },

  // ============ 状态拉取 ============
  async loadStatus(showLoading) {
    if (!this.data.sn) return;
    if (showLoading) wx.showLoading({ title: '加载中...', mask: true });
    try {
      // 后端 R<{ ... third party JSON ... }>
      const res = await bmsApi.getBmsInfo(this.data.sn);
      if (showLoading) wx.hideLoading();
      if (!res || res.code !== 200) {
        this.setData({ loading: false, online: false });
        if (res && res.msg) wx.showToast({ title: res.msg, icon: 'none' });
        return;
      }
      // res.data 是第三方原始 JSON：{ msg, code, result: {...} }
      const inner = res.data || {};
      const r = inner.result || inner.data || inner || {};
      this._formatAndSet(r);
    } catch (e) {
      if (showLoading) wx.hideLoading();
      console.error('[锂电] 状态获取失败:', e);
      this.setData({ loading: false, online: false });
    }
  },

  _formatAndSet(r) {
    // 时间字段：cache 返回字符串 'YYYY-MM-DD HH:mm:ss'，db 返回毫秒戳
    const fmtTime = (ts) => {
      if (ts === null || ts === undefined || ts === '') return '--';
      // 已经是格式化字符串（含 '-' 或空格）
      if (typeof ts === 'string' && /-/.test(ts) && !/^\d+$/.test(ts.trim())) {
        return ts;
      }
      const num = typeof ts === 'number' ? ts : Number(ts);
      if (!num || isNaN(num)) return String(ts);
      const d = new Date(num);
      if (isNaN(d.getTime())) return String(ts);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    };

    // voltages/temperatures 兼容：
    // - cache(userInfo)：v / t 是数组 ["3367", ...]
    // - db(SigBmsInfo)：volatages / temperatures 是逗号或 JSON 字符串 "3315,3317,..."
    const parseList = (val) => {
      if (Array.isArray(val)) return val.map(x => Number(x)).filter(x => !isNaN(x));
      if (typeof val === 'string' && val.trim()) {
        // 优先按 JSON 解析（兼容 "[a, b]" 或带方括号字符串）
        try {
          const arr = JSON.parse(val);
          if (Array.isArray(arr)) return arr.map(x => Number(x)).filter(x => !isNaN(x));
        } catch (e) { /* fallthrough */ }
        // 退化按逗号分隔
        return val.replace(/[\[\]\s]/g, '').split(',').map(x => Number(x)).filter(x => !isNaN(x));
      }
      return [];
    };

    const voltages = parseList(pick(r, 'v', 'volatages', 'voltages'));
    const temperatures = parseList(pick(r, 't', 'temperatures'));

    const vmaxRaw = pick(r, 'vmax', 'v_max');
    const vminRaw = pick(r, 'vmin', 'v_min');
    const tmaxRaw = pick(r, 'tmax', 't_max');
    const tminRaw = pick(r, 'tmin', 't_min');
    const tnumRaw = pick(r, 'tnum', 't_num');
    const battNumRaw = pick(r, 'battNum', 'batt_num');
    const cmosRaw = pick(r, 'cmos', 'c_mos');
    const fmosRaw = pick(r, 'fmos', 'f_mos');
    const cmosEnRaw = pick(r, 'cmosEn', 'c_mos_en');
    const fmosEnRaw = pick(r, 'fmosEn', 'f_mos_en');
    const onlineStatusRaw = pick(r, 'onlineStatus', 'online_status');
    const updatedAtRaw = pick(r, 'updatedAt', 'updated_at');
    const lbsTimeRaw = pick(r, 'lbsTime', 'lbs_time');
    const gpsTimeRaw = pick(r, 'gpsTime', 'gps_time');
    const lbsLngRaw = pick(r, 'lbsLng', 'lbs_lng') || '';
    const lbsLatRaw = pick(r, 'lbsLat', 'lbs_lat') || '';
    const gpsLngRaw = pick(r, 'gpsLng', 'gps_lng') || '';
    const gpsLatRaw = pick(r, 'gpsLat', 'gps_lat') || '';

    const vmax = Number(vmaxRaw) || (voltages.length ? Math.max(...voltages) : 0);
    const vmin = Number(vminRaw) || (voltages.length ? Math.min(...voltages) : 0);

    const range = Math.max(1, vmax - vmin);
    const cellVoltages = voltages.map((mv, idx) => {
      const ratio = (mv - vmin) / range;
      const percent = Math.max(20, Math.round(ratio * 100));
      return {
        idx: idx + 1,
        mv,
        percent,
        isMax: mv === vmax,
        isMin: mv === vmin
      };
    });

    const cellTemps = temperatures.map((t, idx) => ({ idx: idx + 1, value: t }));

    const onlineStatus = Number(onlineStatusRaw);
    const isOnline = onlineStatus === 1 || onlineStatus === 10;

    const errVal = (r.err === undefined || r.err === null) ? '' : String(r.err);
    const hasError = errVal && errVal !== '0' && errVal.replace(/0/g, '') !== '';

    // 数值换算
    const gvV = (Number(r.gv) || 0) / 10;        // 0.1V -> V (按文档示例 265 -> 26.5V 不太合理,按 0.01V 换算更合理 -> 2.65V)
    // ⚠️ 注意：用户原始需求标注"gv 单位 0.01V"，我们沿用原换算（gv/100）
    const gv01 = (Number(r.gv) || 0) / 100;
    const gcA = (Number(r.gc) || 0) / 100;       // 0.01A -> A
    const fullAh = (Number(r.full) || 0) / 10;   // 10AH -> AH
    const remainAh = (Number(r.remain) || 0) / 10;
    const rateCapAh = (Number(r.rateCap) || 0) / 100; // 0.01AH -> AH

    const info = {
      sn: r.sn || '--',
      err: errVal || '--',
      hasError,
      battNum: battNumRaw != null ? battNumRaw : '--',
      soc: r.soc != null ? r.soc : 0,
      soh: r.soh != null ? r.soh : 0,
      wk: r.wk,
      wkText: WK_MAP[Number(r.wk)] || '--',
      onlineStatus,
      onlineText: ONLINE_MAP[onlineStatus] || '--',
      gv: gv01.toFixed(2),
      gc: gcA.toFixed(2),
      gcDirection: gcA > 0 ? 'charge' : (gcA < 0 ? 'discharge' : 'idle'),
      gcAbs: Math.abs(gcA).toFixed(2),
      cnt: r.cnt != null ? r.cnt : '--',
      full: fullAh.toFixed(1),
      remain: remainAh.toFixed(1),
      tz: r.tz != null ? r.tz : '--',
      tf: r.tf != null ? r.tf : '--',
      tmos: r.tmos != null ? r.tmos : '--',
      heat: r.heat,
      heatText: HEAT_MAP[Number(r.heat)] || '--',
      isHeating: Number(r.heat) === 1,
      updatedAt: fmtTime(updatedAtRaw),
      lbsTime: fmtTime(lbsTimeRaw),
      gpsTime: fmtTime(gpsTimeRaw),
      activeTime: r.activeTime || '--',
      rateCap: rateCapAh.toFixed(1),
      hw: r.hw || '--',
      sw: r.sw || '--',
      iccid: r.iccid || '--',
      imei: r.imei || '--',
      cmos: cmosRaw,
      cmosText: MOS_MAP[Number(cmosRaw)] || '--',
      cmosEn: cmosEnRaw,
      fmos: fmosRaw,
      fmosText: MOS_MAP[Number(fmosRaw)] || '--',
      fmosEn: fmosEnRaw,
      vmax: vmax || '--',
      vmin: vmin || '--',
      tmax: tmaxRaw != null ? tmaxRaw : '--',
      tmin: tminRaw != null ? tminRaw : '--',
      tnum: tnumRaw != null ? tnumRaw : '--',
      lbsLng: lbsLngRaw,
      lbsLat: lbsLatRaw,
      gpsLng: gpsLngRaw,
      gpsLat: gpsLatRaw
    };

    // —— 预判按钮可用状态 ——
    const guards = this._computeGuards({
      vmin: Number(vmin) || NaN,
      tmin: Number(tminRaw),
      tmax: Number(tmaxRaw),
      tz: Number(r.tz),
      tf: Number(r.tf),
      cmos: Number(cmosRaw),
      fmos: Number(fmosRaw),
      hasData: voltages.length > 0 || vmaxRaw != null || tminRaw != null
    });

    this.setData({
      raw: r,
      info,
      cellVoltages,
      cellTemps,
      online: isOnline,
      loading: false,
      isHeating: info.isHeating,
      forceStartDisabled: guards.forceStartDisabled,
      forceStartReason: guards.forceStartReason,
      heatOnDisabled: guards.heatOnDisabled,
      heatOnReason: guards.heatOnReason
      // isSleeping / isSmartCharging 第三方 API 未明确暴露状态，保留为本地维护
    });
  },

  /**
   * 根据 BMS 物理量预判 强启 / 加热 是否可开启。
   * 注意：判定不能完全替代后端，但能在数据有效时拦掉绝大多数失败情况。
   * 没有数据（首次加载/设备从未联网）时不主动拦截。
   */
  _computeGuards(n) {
    const fmtMv = (v) => (isFinite(v) && v > 0) ? `${v}mV` : '--';
    const fmtT = (v) => isFinite(v) ? `${v}°C` : '--';

    // 强启
    const fsErrs = [];
    if (!n.hasData) {
      // 首次加载/没数据，先不阻止
    } else {
      if (!isFinite(n.vmin) || n.vmin <= 2500) {
        fsErrs.push(`单体最低电压需 > 2500mV (当前 ${fmtMv(n.vmin)})`);
      }
      if (!isFinite(n.tmin) || n.tmin <= 0) {
        fsErrs.push(`电池最低温度需 > 0°C (当前 ${fmtT(n.tmin)})`);
      }
      if (!isFinite(n.tmax) || n.tmax >= 65) {
        fsErrs.push(`电池最高温度需 < 65°C (当前 ${fmtT(n.tmax)})`);
      }
      // 充放电 MOS 至少一个处于断开（值 != 1 即非"吸合"）
      const cmosClosed = Number(n.cmos) === 1;
      const fmosClosed = Number(n.fmos) === 1;
      if (cmosClosed && fmosClosed) {
        fsErrs.push('充放电 MOS 都吸合，需至少一个处于断开');
      }
    }

    // 加热（仅"开启"判定，"关闭"任何时候都允许）
    const heErrs = [];
    if (!n.hasData) {
      // 没数据时不阻止
    } else {
      if (!isFinite(n.tmax) || n.tmax > 30) {
        heErrs.push(`电芯最高温度需 ≤ 30°C (当前 ${fmtT(n.tmax)})`);
      }
      if (isFinite(n.tz) && n.tz >= 60) {
        heErrs.push(`加热膜1温度需 < 60°C (当前 ${fmtT(n.tz)})`);
      }
      if (isFinite(n.tf) && n.tf >= 60) {
        heErrs.push(`加热膜2温度需 < 60°C (当前 ${fmtT(n.tf)})`);
      }
      if (!isFinite(n.vmin) || n.vmin < 2900) {
        heErrs.push(`单体最低电压需 ≥ 2900mV (当前 ${fmtMv(n.vmin)})`);
      }
      if (!isFinite(n.tmin) || n.tmin > 15) {
        heErrs.push(`电芯最低温度需 ≤ 15°C (当前 ${fmtT(n.tmin)})`);
      }
    }

    return {
      forceStartDisabled: fsErrs.length > 0,
      forceStartReason: fsErrs.join('；'),
      heatOnDisabled: heErrs.length > 0,
      heatOnReason: heErrs.join('；')
    };
  },

  onRefresh() {
    wx.vibrateShort({ type: 'light' });
    this.loadStatus(true);
  },

  onGoDetail() {
    wx.navigateTo({
      url: `/pages/client/lithium/detail/detail?sn=${this.data.sn}`
    });
  },

  onGoLog() {
    if (!this.data.sn) {
      wx.showToast({ title: '设备 SN 缺失', icon: 'none' });
      return;
    }
    wx.navigateTo({
      url: `/pages/client/lithium/workLog/workLog?sn=${encodeURIComponent(this.data.sn)}`
    });
  },

  onGoLocation() {
    if (!this.data.sn) {
      wx.showToast({ title: '设备 SN 缺失', icon: 'none' });
      return;
    }
    wx.navigateTo({
      url: `/pages/client/lithium/location/location?sn=${encodeURIComponent(this.data.sn)}&name=${encodeURIComponent(this.data.name || '')}`
    });
  },

  onGoList() {
    wx.switchTab({
      url: '/pages/client/remote/remote'
    });
  },

  onGoRecord() {
    if (!this.data.sn) {
      wx.showToast({ title: '设备 SN 缺失', icon: 'none' });
      return;
    }
    wx.navigateTo({
      url: `/pages/client/lithium/bindingLog/bindingLog?sn=${encodeURIComponent(this.data.sn)}`
    });
  },

  toggleInfoDetail() {
    this.setData({ showInfoDetail: !this.data.showInfoDetail });
  },

  noOp() {},

  // ============ 控制指令 ============
  /**
   * 解析双层包裹的指令响应：
   * 外层 R<T> = { code, msg, data }
   * 内层 第三方 = { code, msg, ... }
   * 只有外层和内层 code 都 200 才算成功
   */
  _parseControlResult(res) {
    if (!res || res.code !== 200) {
      return { ok: false, msg: (res && res.msg) || '请求失败' };
    }
    // 内层（第三方平台）
    const inner = res.data;
    if (inner && typeof inner === 'object' && inner.code !== undefined) {
      if (Number(inner.code) !== 200) {
        return { ok: false, msg: inner.msg || '设备未响应' };
      }
      return { ok: true, msg: inner.msg || '指令已发送' };
    }
    // 兼容部分接口外层 200 即可（无内层 code）
    return { ok: true, msg: res.msg || '指令已发送' };
  },

  async _doCommand(actionFn, label, opts = {}) {
    if (this.data.sending) return;
    if (!this.data.online && !opts.allowOffline) {
      wx.showToast({ title: '设备离线，无法操作', icon: 'none' });
      return false;
    }
    const confirmed = opts.confirm
      ? await new Promise((resolve) => {
          wx.showModal({
            title: '操作确认',
            content: `确定要执行【${label}】吗？`,
            success: (r) => resolve(r.confirm)
          });
        })
      : true;
    if (!confirmed) return false;

    // 控制 toast 长度（success 图标下最多 7 个汉字）
    const successText = opts.successText || `${label}成功`;
    const loadingText = opts.loadingText || `${label}中...`;

    this.setData({ sending: true });
    wx.showLoading({ title: loadingText, mask: true });
    try {
      const res = await actionFn();
      wx.hideLoading();
      const parsed = this._parseControlResult(res);
      if (parsed.ok) {
        wx.showToast({
          title: successText,
          icon: successText.length <= 7 ? 'success' : 'none',
          duration: 1800
        });
        setTimeout(() => this.loadStatus(false), 800);
        return true;
      } else {
        wx.showToast({ title: parsed.msg || '操作失败', icon: 'none', duration: 2500 });
        return false;
      }
    } catch (e) {
      wx.hideLoading();
      console.error(`[锂电] ${label} 失败:`, e);
      wx.showToast({ title: `${label}失败`, icon: 'none' });
      return false;
    } finally {
      this.setData({ sending: false });
    }
  },

  onForceStart() {
    if (this.data.isSleeping) {
      wx.vibrateShort({ type: 'heavy' });
      wx.showModal({
        title: '设备休眠中',
        content: '当前已开启休眠，请先关闭休眠后再执行强启。',
        showCancel: false,
        confirmText: '我知道了'
      });
      return;
    }
    if (this.data.forceStartDisabled) {
      wx.vibrateShort({ type: 'heavy' });
      wx.showModal({
        title: '当前无法强启',
        content: this.data.forceStartReason + '\n\n（如已修复请下拉刷新最新数据后重试）',
        showCancel: false,
        confirmText: '我知道了'
      });
      return;
    }
    wx.vibrateShort({ type: 'light' });
    this._doCommand(
      () => bmsApi.bmsForceStart(this.data.sn),
      '强启',
      {
        confirm: true,
        allowOffline: true,
        successText: '强启已发送',     // 5 字
        loadingText: '强启发送中...'
      }
    );
  },

  /**
   * 通用开关：成功/进行中文案统一控制在 ≤7 个汉字，避免 success 图标下被截断。
   * - feature: 功能名（"加热" / "休眠" / "智能充电"）
   * - value:   true 表示要打开
   */
  async _doToggle({ value, feature, stateKey, onAction, offAction }) {
    if (this.data.sending) {
      // 防抖：恢复原 UI
      this.setData({ [stateKey]: !value });
      return;
    }
    // 乐观更新（失败再回滚）
    this.setData({ [stateKey]: value, sending: true });
    if (!this.data.online) {
      wx.showToast({ title: '设备离线，无法操作', icon: 'none' });
      this.setData({ [stateKey]: !value, sending: false });
      return;
    }

    const verbing = value ? '开启' : '关闭';
    const successText = `${feature}已${verbing}`;     // e.g. "加热已开启" / "智能充电已开启"(7字)
    const loadingText = `${verbing}${feature}中...`;

    wx.showLoading({ title: loadingText, mask: true });
    try {
      const res = await (value ? onAction(this.data.sn) : offAction(this.data.sn));
      wx.hideLoading();
      const parsed = this._parseControlResult(res);
      if (parsed.ok) {
        wx.showToast({
          title: successText,
          icon: successText.length <= 7 ? 'success' : 'none',
          duration: 1800
        });
        setTimeout(() => this.loadStatus(false), 800);
      } else {
        // 后端/第三方平台拒绝：回滚 UI 并显示真实原因
        this.setData({ [stateKey]: !value });
        wx.showToast({
          title: parsed.msg || `${feature}${verbing}失败`,
          icon: 'none',
          duration: 2500
        });
      }
    } catch (err) {
      wx.hideLoading();
      this.setData({ [stateKey]: !value });
      wx.showToast({
        title: err.message || `${feature}${verbing}失败`,
        icon: 'none'
      });
    } finally {
      this.setData({ sending: false });
    }
  },

  onToggleHeat(e) {
    const val = e.detail.value;
    // 仅"开启"才做条件预判；关闭随时允许
    if (val && this.data.isSleeping) {
      this.setData({ isHeating: false });
      wx.vibrateShort({ type: 'heavy' });
      wx.showModal({
        title: '设备休眠中',
        content: '当前已开启休眠，请先关闭休眠后再开启加热。',
        showCancel: false,
        confirmText: '我知道了'
      });
      return;
    }
    if (val && this.data.heatOnDisabled) {
      this.setData({ isHeating: false });
      wx.vibrateShort({ type: 'heavy' });
      wx.showModal({
        title: '当前无法开启加热',
        content: this.data.heatOnReason + '\n\n（如已修复请下拉刷新最新数据后重试）',
        showCancel: false,
        confirmText: '我知道了'
      });
      return;
    }
    this._doToggle({
      value: val,
      feature: '加热',
      stateKey: 'isHeating',
      onAction: bmsApi.bmsHeat,
      offAction: bmsApi.bmsCancelHeat
    });
  },

  onToggleSleep(e) {
    const val = e.detail.value;
    this._doToggle({
      value: val,
      feature: '休眠',
      stateKey: 'isSleeping',
      onAction: bmsApi.bmsSleep,
      offAction: bmsApi.bmsCancelSleep
    });
  },

  onToggleSmartCharge(e) {
    const val = e.detail.value;
    this._doToggle({
      value: val,
      feature: '智能充电',
      stateKey: 'isSmartCharging',
      onAction: bmsApi.bmsSmartChargeOn,
      offAction: bmsApi.bmsSmartChargeOff
    });
  },

  // ============ 预约加热 ============
  onBookHeat() {
    if (!this.data.online) {
      wx.showToast({ title: '设备离线，无法操作', icon: 'none' });
      return;
    }
    wx.vibrateShort({ type: 'light' });
    this.setData({ showBookHeatModal: true, bookHeatMinutes: 30 });
  },

  closeBookHeat() {
    this.setData({ showBookHeatModal: false });
  },

  changeBookMinutes(e) {
    const delta = parseInt(e.currentTarget.dataset.delta, 10) || 0;
    let m = this.data.bookHeatMinutes + delta;
    if (m < 10) m = 10;
    if (m > 720) m = 720;
    this.setData({ bookHeatMinutes: m });
  },

  async confirmBookHeat() {
    const minutes = this.data.bookHeatMinutes;
    this.setData({ showBookHeatModal: false });

    // 后端 appointHot 需要 'YYYY-MM-DD HH:mm:ss' 格式的预约时间
    const target = new Date(Date.now() + minutes * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    const appointTime = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())} ${pad(target.getHours())}:${pad(target.getMinutes())}:${pad(target.getSeconds())}`;

    await this._doCommand(
      () => bmsApi.bmsBookHeat(this.data.sn, { appointTime, cancel: 0 }),
      '预约加热',
      {
        successText: '预约设置成功',     // 6 字
        loadingText: '预约中...'
      }
    );
  }
});
