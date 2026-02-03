const repairApi = require('../../utils/repairApi');

Page({
  data: {
    activeTab: 'fault', // 'fault' or 'basic'
    searchQuery: '',
    faultCodes: [],
    filteredFaultCodes: [],
    loading: false
  },

  onLoad() {
    this.fetchManualList();
  },

  async fetchManualList() {
    this.setData({ loading: true });
    wx.showLoading({ title: '加载中...' });
    try {
      const res = await repairApi.getRepairManualList();
      // 适配 code 0 或 200
      if (res && (res.code === 0 || res.code === 200)) {
        const manualList = (res.rows || []).map(item => {
          // 处理解决方法：优先使用 solutions 数组，如果没有则尝试从 solution 字符串拆分
          let solutions = [];
          if (Array.isArray(item.solutions) && item.solutions.length > 0) {
            solutions = item.solutions;
          } else if (item.solution) {
            solutions = item.solution.split('\n').map(s => s.trim()).filter(s => s);
          }

          // 处理检查部位：优先使用 checks 数组
          let checks = [];
          if (Array.isArray(item.checks)) {
            checks = item.checks;
          } else if (item.checks) {
            checks = item.checks.split('\n').map(s => s.trim()).filter(s => s);
          }

          return {
            ...item,
            code: item.code,
            title: item.title,
            cause: item.cause,
            checks: checks,
            analysis: item.analysis || '',
            solutions: solutions,
            videoUrl: item.videoUrl,
            expanded: false
          };
        });
        this.setData({
          faultCodes: manualList,
          filteredFaultCodes: manualList
        });
      } else {
        wx.showToast({ title: res.msg || '获取手册失败', icon: 'none' });
      }
    } catch (err) {
      console.error('获取手册异常：', err);
      wx.showToast({ title: '网络异常', icon: 'none' });
    } finally {
      this.setData({ loading: false });
      wx.hideLoading();
    }
  },

  onSearch(e) {
    const query = e.detail.value.toLowerCase();
    const filtered = this.data.faultCodes.filter(item =>
      (item.code && item.code.toLowerCase().includes(query)) ||
      (item.title && item.title.toLowerCase().includes(query)) ||
      (item.cause && item.cause.toLowerCase().includes(query))
    );
    this.setData({
      searchQuery: query,
      filteredFaultCodes: filtered
    });
  },

  toggleExpand(e) {
    const index = e.currentTarget.dataset.index;
    const key = `filteredFaultCodes[${index}].expanded`;
    this.setData({
      [key]: !this.data.filteredFaultCodes[index].expanded
    });
  },

  switchTab(e) {
    this.setData({
      activeTab: e.currentTarget.dataset.tab
    });
  },

  goReport() {
    wx.navigateTo({
      url: '/pages/client/issues/issues',
    });
  }
});
