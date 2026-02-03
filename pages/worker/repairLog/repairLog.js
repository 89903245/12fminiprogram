// pages/worker/repairLog/repairLog.js
const repairApi = require("../../../utils/repairApi");
Page({
  data: {
    searchQuery: '',
    filterDate: '',
    sortOrder: 'desc',
    records: [],
    filteredRecords: [],
    loading: false
  },

  onLoad(options) {
    this.fetchRecords();
  },

  onPullDownRefresh() {
    this.fetchRecords().then(() => {
      wx.stopPullDownRefresh();
    });
  },

  async fetchRecords() {
    this.setData({ loading: true });
    wx.showLoading({ title: '加载中...' });
    try {
      const res = await repairApi.getRepairRecordList();
      if (res && (res.code === 200 || res.code === 0)) {
        const records = (res.rows || []).map(item => {
          let params = {};
          try {
            params = typeof item.params === 'string' ? JSON.parse(item.params) : (item.params || {});
          } catch (e) { console.error("Parse params failed", e); }

          return {
            id: item.id,
            sn: item.sn,
            licensePlate: item.customerPlate || '未知车牌',
            userPhone: item.customerPhone || '未知手机',
            repairDate: item.repairTime ? item.repairTime.replace('T', ' ').substring(0, 16) : '',
            status: '已维修',
            statusType: 'success',
            faultDescription: item.faultDescription || '无说明',
            location: params.address || '未知地点',
            beforeImages: item.beforeRepairPhoto ? item.beforeRepairPhoto.split(',') : [],
            afterImages: item.afterRepairPhoto ? item.afterRepairPhoto.split(',') : [],
            expanded: false
          };
        });
        this.setData({ records }, () => {
          this.filterRecords();
        });
      } else {
        throw new Error(res.msg || '获取记录失败');
      }
    } catch (err) {
      console.error(err);
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    } finally {
      this.setData({ loading: false });
      wx.hideLoading();
    }
  },

  onSearch(e) {
    this.setData({ searchQuery: e.detail.value.toLowerCase() }, () => {
      this.filterRecords();
    });
  },

  onDateFilterChange(e) {
    this.setData({ filterDate: e.detail.value }, () => {
      this.filterRecords();
    });
  },

  clearDateFilter() {
    this.setData({ filterDate: '' }, () => {
      this.filterRecords();
    });
  },

  toggleSort() {
    this.setData({
      sortOrder: this.data.sortOrder === 'desc' ? 'asc' : 'desc'
    }, () => {
      this.filterRecords();
    });
  },

  filterRecords() {
    const { records, searchQuery, filterDate, sortOrder } = this.data;

    let filtered = records.filter(item => {
      const matchKeyword = !searchQuery ||
        (item.sn && item.sn.toLowerCase().includes(searchQuery)) ||
        (item.licensePlate && item.licensePlate.toLowerCase().includes(searchQuery)) ||
        (item.userPhone && item.userPhone.toLowerCase().includes(searchQuery)) ||
        (item.faultDescription && item.faultDescription.toLowerCase().includes(searchQuery));

      const matchDate = !filterDate || (item.repairDate && item.repairDate.startsWith(filterDate));

      return matchKeyword && matchDate;
    });

    filtered.sort((a, b) => {
      const dateA = new Date(a.repairDate.replace(/-/g, '/'));
      const dateB = new Date(b.repairDate.replace(/-/g, '/'));
      return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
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