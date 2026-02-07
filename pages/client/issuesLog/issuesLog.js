const issueApi = require("../../../utils/issueApi");

Page({
  data: {
    searchQuery: '',
    filterDate: '',
    sortOrder: 'desc',
    records: [],
    filteredRecords: [],
    total: 0,
    pageNum: 1,
    pageSize: 10,
    loading: false,
    hasMore: true
  },

  onLoad(options) {
    this.fetchRecords(true);
  },

  /**
   * 下拉刷新
   */
  onPullDownRefresh() {
    this.setData({ pageNum: 1, hasMore: true }, () => {
      this.fetchRecords(true).then(() => {
        wx.stopPullDownRefresh();
      });
    });
  },

  /**
   * 上拉加载更多
   */
  onReachBottom() {
    if (!this.data.loading && this.data.hasMore) {
      this.setData({ pageNum: this.data.pageNum + 1 }, () => {
        this.fetchRecords();
      });
    }
  },

  /**
   * 获取报修记录
   */
  async fetchRecords(isRefresh = false) {
    if (this.data.loading) return;
    this.setData({ loading: true });

    try {
      const params = {
        pageNum: this.data.pageNum,
        pageSize: this.data.pageSize
      };

      const res = await issueApi.getMyFaultReportList(params);

      // 兼容处理：有些接口返回数据在 data 字段下，有些在根目录
      const result = (res && res.rows !== undefined) ? res : (res && res.data && res.data.rows !== undefined ? res.data : res);

      if (result && (result.code === 0 || result.code === 200)) {
        const rows = result.rows || [];
        const total = result.total || 0;
        const newRecords = rows.map(item => this.mapRecord(item));

        this.setData({
          records: isRefresh ? newRecords : this.data.records.concat(newRecords),
          total: total,
          hasMore: isRefresh ? newRecords.length < total : (this.data.records.length + newRecords.length) < total
        }, () => {
          this.filterRecords();
        });
      } else {
        console.warn("API返回异常状态码:", result && result.code);
        if (isRefresh) {
          this.setData({ records: [], filteredRecords: [], total: 0, hasMore: false });
        }
      }
    } catch (err) {
      console.error("获取记录失败", err);
      wx.showToast({ title: '加载失败', icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  },

  /**
   * 将API返回的模型映射到UI模型
   */
  mapRecord(item) {
    const statusMap = {
      '0': { text: '待处理', type: 'warning' },
      '1': { text: '处理中', type: 'primary' },
      '2': { text: '已处理', type: 'success' }
    };

    const statusInfo = statusMap[item.processStatus] || { text: '未知', type: 'info' };

    // 尝试从 reportId 提取时间 (格式: FR_YYYYMMDDHHMMSS...)
    let dateStr = item.createTime || '';
    if (!dateStr && item.reportId && item.reportId.length >= 16) {
      const d = item.reportId;
      dateStr = `${d.substring(2, 6)}-${d.substring(6, 8)}-${d.substring(8, 10)} ${d.substring(10, 12)}:${d.substring(12, 14)}:${d.substring(14, 16)}`;
    }

    return {
      id: item.id,
      reportId: item.reportId,
      sn: item.sn,
      contactPhone: item.contactPhone,
      submitDate: dateStr,
      status: statusInfo.text,
      statusType: statusInfo.type,
      description: item.faultPhenomenon,
      images: (item.ossImageUrl && typeof item.ossImageUrl === 'string') ? item.ossImageUrl.split(',') : [],
      feedback: item.reserveField || '',
      expanded: false
    };
  },

  onSearch(e) {
    this.setData({ searchQuery: e.detail.value.toLowerCase(), pageNum: 1, hasMore: true }, () => {
      this.fetchRecords(true);
    });
  },

  onDateFilterChange(e) {
    this.setData({ filterDate: e.detail.value, pageNum: 1, hasMore: true }, () => {
      this.fetchRecords(true);
    });
  },

  clearDateFilter() {
    this.setData({ filterDate: '', pageNum: 1, hasMore: true }, () => {
      this.fetchRecords(true);
    });
  },

  toggleSort() {
    this.setData({
      sortOrder: this.data.sortOrder === 'desc' ? 'asc' : 'desc',
      pageNum: 1,
      hasMore: true
    }, () => {
      this.fetchRecords(true);
    });
  },

  filterRecords() {
    const { records, searchQuery, filterDate } = this.data;

    // The API already handles SN search and sorting. 
    // We only need to filter by date if the API doesn't support it well or for extra polish.
    let filtered = records.filter(item => {
      // Small local filter to sync UI if something was missed
      const matchKeyword = !searchQuery ||
        (item.sn && item.sn.toLowerCase().includes(searchQuery)) ||
        (item.description && item.description.toLowerCase().includes(searchQuery));

      const matchDate = !filterDate || (item.submitDate && item.submitDate.startsWith(filterDate));

      return matchKeyword && matchDate;
    });

    this.setData({ filteredRecords: filtered });
  },

  toggleExpand(e) {
    const id = e.currentTarget.dataset.id;
    const records = this.data.filteredRecords.map(item => {
      if (item.id === id) {
        return { ...item, expanded: !item.expanded };
      }
      return item;
    });
    this.setData({
      filteredRecords: records
    });
  },

  previewImage(e) {
    const { url, images } = e.currentTarget.dataset;
    wx.previewImage({
      current: url,
      urls: images
    });
  }
})
