// pages/client/lithium/workLog/workLog.js
// 锂电"指令记录"：GET /pro/battery/command-log/sn?sn=xxx
// 展示指定 SN 在第三方开放平台的控制指令调用记录
const bmsApi = require('../../../../utils/bmsApi');

// 第三方 action -> 中文名（与控制按钮一致）
const ACTION_LABEL = {
  forceStart:      '强启',
  heating:         '加热',
  cancelHeating:   '取消加热',
  powerOff:        '进入休眠',
  powerOn:         '取消休眠',
  smartchgOpen:    '打开智能充电',
  smartchgClose:   '关闭智能充电',
  appointHot:      '预约加热',
  bmsLock:         '锁电/解锁',
  overdueBmsLock:  '逾期断电',
  forceOpen:       '强制MOS-开',
  forceClose:      '强制MOS-关',
  schgmosOpen:     '充电MOS-开',
  schgmosClose:    '充电MOS-关',
  dsgmosOpen:      '放电MOS-开',
  dsgmosClose:     '放电MOS-关'
};

// apiType -> 中文 + 配色
const API_TYPE_MAP = {
  command:    { text: '控制指令', icon: '⚡', theme: 'primary' },
  control:    { text: '控制指令', icon: '⚡', theme: 'primary' },
  info:       { text: '查询信息', icon: 'ℹ️', theme: 'info'    },
  detail:     { text: '查询详情', icon: 'ℹ️', theme: 'info'    },
  bind:       { text: '绑定操作', icon: '🔗', theme: 'success' },
  unbind:     { text: '解绑操作', icon: '🔓', theme: 'warn'    },
  list:       { text: '列表查询', icon: '📋', theme: 'muted'   },
  login:      { text: '登录认证', icon: '🔑', theme: 'muted'   }
};

function fmtTime(t) {
  if (!t) return '--';
  if (typeof t === 'string') return t.replace('T', ' ').slice(0, 19);
  const d = new Date(t);
  if (isNaN(d.getTime())) return String(t);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// 尝试从请求体或路径里抽取 action 名称
function extractAction(row) {
  // 1. 显式字段
  if (row.action) return row.action;
  // 2. 路径推断
  const path = row.httpPath || '';
  if (/Login/i.test(path)) return 'login';
  if (/SigBmsInfo/i.test(path)) return 'detail-db';
  if (/userInfo/i.test(path)) return 'detail-cache';
  if (/DevList/i.test(path)) return 'list';
  // 3. 请求体 JSON 解析
  if (typeof row.requestBody === 'string') {
    try {
      const obj = JSON.parse(row.requestBody);
      if (obj && obj.action) return obj.action;
    } catch (e) { /* ignore */ }
  } else if (row.requestBody && row.requestBody.action) {
    return row.requestBody.action;
  }
  return '';
}

Page({
  data: {
    sn: '',
    list: [],
    total: 0,
    pageNum: 1,
    pageSize: 20,
    hasMore: true,
    loading: false,
    initialLoaded: false,
    expandedId: null
  },

  onLoad(options) {
    const sn = (options && options.sn) ? decodeURIComponent(options.sn) : '';
    this.setData({ sn });
    if (!sn) {
      wx.showToast({ title: '缺少设备 SN', icon: 'none' });
      this.setData({ initialLoaded: true });
      return;
    }
    this.loadList(true);
  },

  onPullDownRefresh() {
    this.loadList(true).finally(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loading) {
      this.loadList(false);
    }
  },

  toggleExpand(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ expandedId: this.data.expandedId === id ? null : id });
  },

  async loadList(reset) {
    if (this.data.loading) return;
    if (!this.data.sn) return;
    const pageNum = reset ? 1 : this.data.pageNum + 1;
    this.setData({ loading: true });
    try {
      const res = await bmsApi.getBmsCommandLogBySn(this.data.sn, { pageNum, pageSize: this.data.pageSize });
      const total = (res && res.total) || 0;
      const rows = (res && Array.isArray(res.rows)) ? res.rows : [];

      const mapped = rows.map((r) => {
        const apiType = (r.apiType || '').toLowerCase();
        const meta = API_TYPE_MAP[apiType] || { text: r.apiType || '调用', icon: '🔧', theme: 'muted' };

        const action = extractAction(r);
        const actionLabel = ACTION_LABEL[action] || action || '';

        // success 字段后端可能是 true/false 或 1/0/'true'/'false'
        const successRaw = r.success;
        const isSuccess =
          successRaw === true ||
          successRaw === 1 ||
          successRaw === '1' ||
          successRaw === 'true';

        return {
          ...r,
          apiTypeText: meta.text,
          apiTypeIcon: meta.icon,
          apiTypeTheme: meta.theme,
          action,
          actionLabel,
          isSuccess,
          createTimeText: fmtTime(r.createTime),
          snTail: r.sn ? r.sn.slice(-6) : '--'
        };
      });

      const newList = reset ? mapped : this.data.list.concat(mapped);
      this.setData({
        list: newList,
        total,
        pageNum,
        hasMore: newList.length < total,
        initialLoaded: true
      });
    } catch (e) {
      console.error('[工作日志] 加载失败:', e);
      wx.showToast({ title: '加载失败', icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  }
});
