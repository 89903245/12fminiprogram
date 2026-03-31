const api = require("../../../../utils/repairWorkerApplyApi");

Page({
  data: {
    records: [],
    pageNum: 1,
    pageSize: 10,
    total: 0,
    loading: false,
    hasMore: true
  },

  onShow() {
    this.fetchRecords(true);
  },

  onPullDownRefresh() {
    this.fetchRecords(true).then(() => {
      wx.stopPullDownRefresh();
    });
  },

  onReachBottom() {
    if (!this.data.loading && this.data.hasMore) {
      this.setData({ pageNum: this.data.pageNum + 1 }, () => {
        this.fetchRecords();
      });
    }
  },

  async fetchRecords(isRefresh = false) {
    if (this.data.loading) return;
    this.setData({ loading: true });

    if (isRefresh) {
      this.setData({ pageNum: 1, hasMore: true });
    }

    const _pageNum = isRefresh ? 1 : this.data.pageNum;

    try {
      const res = await api.getApplyList({
        pageNum: _pageNum,
        pageSize: this.data.pageSize
      });

      const result = (res && res.rows !== undefined) ? res : (res && res.data && res.data.rows !== undefined ? res.data : res);

      if (result && (result.code === 0 || result.code === 200)) {
        const rows = result.rows || [];
        const total = result.total || 0;
        
        this.setData({
          records: isRefresh ? rows : this.data.records.concat(rows),
          total: total,
          hasMore: isRefresh ? rows.length < total : (this.data.records.length + rows.length) < total
        });
      } else {
        if (isRefresh) {
          this.setData({ records: [], total: 0, hasMore: false });
        }
      }
    } catch (err) {
      console.error(err);
      wx.showToast({ title: '加载失败', icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  },

  goToEdit(e) {
    const item = e.currentTarget.dataset.item;
    wx.setStorageSync('editApplyData', item);
    wx.navigateTo({
      url: '../apply/apply?edit=true'
    });
  },

  goToDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({
      url: `../detail/detail?id=${id}`
    });
  },

  goToApply() {
    wx.navigateTo({
      url: '../apply/apply'
    });
  }
});
