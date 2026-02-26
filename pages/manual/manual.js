const repairApi = require('../../utils/repairApi');

Page({
  data: {
    activeTab: 'fault', // 'fault' or 'basic'
    searchQuery: '',
    faultCodes: [],
    filteredFaultCodes: [],
    loading: false,
    isOffline: false
  },

  onLoad() {
    this.fetchManualList();
  },

  async fetchManualList() {
    this.setData({ loading: true });
    wx.showLoading({ title: '加载中...' });

    try {
      // 检查网络状态
      const network = await new Promise(resolve => wx.getNetworkType({ success: resolve }));

      if (network.networkType === 'none') {
        throw new Error('OFFLINE');
      }

      const res = await repairApi.getRepairManualList();
      if (res && (res.code === 0 || res.code === 200)) {
        const manualList = this.formatManualData(res.rows || []);
        this.setData({
          faultCodes: manualList,
          filteredFaultCodes: manualList,
          isOffline: false
        });
        // 缓存数据到本地
        wx.setStorageSync('repairManualCache', manualList);
      } else {
        throw new Error(res.msg || '获取手册失败');
      }
    } catch (err) {
      console.warn('获取手册失败，尝试读取离线缓存：', err);
      const cachedData = wx.getStorageSync('repairManualCache');
      if (cachedData) {
        this.setData({
          faultCodes: cachedData,
          filteredFaultCodes: cachedData,
          isOffline: true
        });
        wx.showToast({ title: '当前处于离线模式', icon: 'none' });
      } else {
        wx.showToast({ title: err.message === 'OFFLINE' ? '网络未连接且无缓存' : '加载失败', icon: 'none' });
      }
    } finally {
      this.setData({ loading: false });
      wx.hideLoading();
    }
  },

  formatManualData(rows) {
    // 根据记录id升序排序
    const sortedRows = [...rows].sort((a, b) => (a.id || 0) - (b.id || 0));
    return sortedRows.map(item => {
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
