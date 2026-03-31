const api = require("../../../../utils/repairWorkerApplyApi");

Page({
  data: {
    id: '',
    detail: null,
    storeImages: [],
    licenseImages: []
  },

  onLoad(options) {
    if (options.id) {
      this.setData({ id: options.id });
      this.fetchDetail(options.id);
    } else {
      wx.showToast({ title: '参数错误', icon: 'none' });
    }
  },

  async fetchDetail(id) {
    wx.showLoading({ title: '加载中' });
    try {
      const res = await api.getApplyDetail(id);
      
      const result = (res && res.data !== undefined) ? res.data : res;

      if (res && (res.code === 0 || res.code === 200)) {
        this.setData({ 
          detail: result,
          storeImages: result.storePhoto ? result.storePhoto.split(',').filter(Boolean) : [],
          licenseImages: result.businessLicense ? result.businessLicense.split(',').filter(Boolean) : []
        });
      } else {
        wx.showToast({ title: res.msg || '加载失败', icon: 'none' });
      }
    } catch (err) {
      console.error(err);
      wx.showToast({ title: '网络或服务异常', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  previewStoreImage(e) {
    const url = e.currentTarget.dataset.url;
    wx.previewImage({
      current: url,
      urls: this.data.storeImages
    });
  },

  previewLicenseImage(e) {
    const url = e.currentTarget.dataset.url;
    wx.previewImage({
      current: url,
      urls: this.data.licenseImages
    });
  }
});
