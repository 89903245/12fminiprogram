// pages/client/lithium/bindingLog/bindingLog.js
// 锂电"绑定记录"：GET /pro/battery/banding-log/sn?sn=xxx
const bmsApi = require('../../../../utils/bmsApi');

// action -> 中文 + 配色
const ACTION_MAP = {
  bind:           { text: '绑定',     theme: 'primary' },
  unbind:         { text: '解绑',     theme: 'warn'    },
  replace_bind:   { text: '换绑',     theme: 'info'    },
  replaceBind:    { text: '换绑',     theme: 'info'    },
  rebind:         { text: '重新绑定', theme: 'info'    },
  update:         { text: '更新',     theme: 'muted'   }
};

function fmtTime(t) {
  if (!t) return '--';
  if (typeof t === 'string') return t.replace('T', ' ').slice(0, 19);
  const d = new Date(t);
  if (isNaN(d.getTime())) return String(t);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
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
    initialLoaded: false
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

  async loadList(reset) {
    if (this.data.loading) return;
    if (!this.data.sn) return;
    const pageNum = reset ? 1 : this.data.pageNum + 1;
    this.setData({ loading: true });
    try {
      const res = await bmsApi.getBmsBindingLogBySn(this.data.sn, { pageNum, pageSize: this.data.pageSize });
      // 后端 TableDataInfo: { total, rows, code, msg }
      const total = (res && res.total) || 0;
      const rows = (res && Array.isArray(res.rows)) ? res.rows : [];
      const mapped = rows.map((r) => {
        const meta = ACTION_MAP[r.action] || { text: r.action || '操作', theme: 'muted' };
        return {
          ...r,
          actionText: meta.text,
          actionTheme: meta.theme,
          createTimeText: fmtTime(r.createTime || r.bindTime || r.unbindTime),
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
      console.error('[绑定记录] 加载失败:', e);
      wx.showToast({ title: '加载失败', icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  }
});
