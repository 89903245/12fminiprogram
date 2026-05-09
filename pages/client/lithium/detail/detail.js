// pages/client/lithium/detail/detail.js
// 设备详情：每 30 秒自动拉取一次最新状态
const AUTO_REFRESH_MS = 30 * 1000;

Page({
  data: {
    info: null,
    cellVoltages: [],
    cellTemps: [],
    autoRefreshing: false   // 显示自动刷新中的小指示
  },

  onLoad() {
    this.syncData();
  },

  onShow() {
    this._isActive = true;
    // 进入页面时立刻同步一次最新内存数据，避免和父页轮询打架
    this.syncData();
    this.startAutoRefresh();
  },

  onHide() {
    this._isActive = false;
    this.stopAutoRefresh();
  },

  onUnload() {
    this._isActive = false;
    this.stopAutoRefresh();
  },

  // ============ 自动刷新 ============
  startAutoRefresh() {
    if (this._autoTimer) return;
    this._autoTimer = setInterval(() => {
      if (this._isActive) this._autoRefreshOnce();
    }, AUTO_REFRESH_MS);
  },

  stopAutoRefresh() {
    if (this._autoTimer) {
      clearInterval(this._autoTimer);
      this._autoTimer = null;
    }
  },

  _autoRefreshOnce() {
    const prevPage = this._getPrevPage();
    if (!prevPage || typeof prevPage.loadStatus !== 'function') return;
    this.setData({ autoRefreshing: true });
    Promise.resolve(prevPage.loadStatus(false))
      .then(() => this.syncData())
      .catch((err) => console.warn('[detail] 自动刷新失败:', err))
      .then(() => this.setData({ autoRefreshing: false }));
  },

  // ============ 下拉刷新 ============
  onPullDownRefresh() {
    const prevPage = this._getPrevPage();
    if (prevPage && typeof prevPage.loadStatus === 'function') {
      Promise.resolve(prevPage.loadStatus(true))
        .then(() => this.syncData())
        .catch(() => {})
        .then(() => wx.stopPullDownRefresh());
    } else {
      wx.stopPullDownRefresh();
    }
  },

  // ============ 数据同步 ============
  syncData() {
    const prevPage = this._getPrevPage();
    if (!prevPage) return;
    this.setData({
      info: prevPage.data.info || {},
      cellVoltages: prevPage.data.cellVoltages || [],
      cellTemps: prevPage.data.cellTemps || []
    });
  },

  _getPrevPage() {
    const pages = getCurrentPages();
    if (pages.length < 2) return null;
    return pages[pages.length - 2];
  }
});