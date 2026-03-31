const app = getApp();
const api = require("../../../../utils/repairWorkerApplyApi");
const formAPI = require("../../../../utils/formAPI.js");

Page({
  data: {
    id: null,
    realName: '',
    phone: '',
    storeName: '',
    storeAddress: '',
    applyReason: '',
    storeImages: [],
    licenseImages: [],
    
    // 绑定经销商
    dealerPhoneSearch: '',
    selectedDealer: null,
    isSearchingDealer: false,
    searchError: '',
    
    submitting: false
  },

  onLoad(options) {
    if (options.edit === 'true') {
      const data = wx.getStorageSync('editApplyData');
      if (data) {
        this.setData({
          id: data.id,
          realName: data.realName || '',
          phone: data.phone || '',
          storeName: data.storeName || '',
          storeAddress: data.storeAddress || '',
          applyReason: data.applyReason || '',
          storeImages: data.storePhoto ? data.storePhoto.split(',').filter(Boolean) : [],
          licenseImages: data.businessLicense ? data.businessLicense.split(',').filter(Boolean) : [],
          // 经销商预填 (如果后端返回了绑定的 dealerPhone/dealerUserId，可在此处理或再次查询)
          dealerPhoneSearch: data.dealerPhone || '',
          selectedDealer: data.dealerId ? { userId: data.dealerId, nickName: data.dealerName, phonenumber: data.dealerPhone } : null
        });
        wx.removeStorageSync('editApplyData');
        wx.setNavigationBarTitle({ title: '修改申请并重新提交' });
      }
    }
  },

  // 图片选择相关
  chooseImage(type, maxCount) {
    wx.chooseImage({
      count: maxCount,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: async (res) => {
        const common = require('../../../../utils/common.js');
        const currentImages = this.data[type];

        const filteredPaths = await common.filterDuplicateImages(res.tempFilePaths, currentImages);
        if (filteredPaths.length === 0) return;

        const newImages = [...currentImages, ...filteredPaths];

        this.setData({ [type]: newImages });
      }
    });
  },

  onChooseStoreImage() {
    const max = 5 - this.data.storeImages.length;
    if (max > 0) this.chooseImage('storeImages', max);
  },
  onDeleteStoreImage(e) {
    const index = e.currentTarget.dataset.index;
    const images = [...this.data.storeImages];
    images.splice(index, 1);
    this.setData({ storeImages: images });
  },
  onPreviewStoreImage(e) {
    wx.previewImage({ current: e.currentTarget.dataset.url, urls: this.data.storeImages });
  },

  onChooseLicenseImage() {
    const max = 5 - this.data.licenseImages.length;
    if (max > 0) this.chooseImage('licenseImages', max);
  },
  onDeleteLicenseImage(e) {
    const index = e.currentTarget.dataset.index;
    const images = [...this.data.licenseImages];
    images.splice(index, 1);
    this.setData({ licenseImages: images });
  },
  onPreviewLicenseImage(e) {
    wx.previewImage({ current: e.currentTarget.dataset.url, urls: this.data.licenseImages });
  },

  // 经销商搜索相关
  async onSearchDealer() {
    const phone = this.data.dealerPhoneSearch.trim();
    if (!phone) {
      this.setData({ searchError: '请输入手机号' });
      return;
    }

    this.setData({ isSearchingDealer: true, searchError: '' });
    try {
      const res = await app.apiRequest('/pro/repairDealerBind/getDealerByPhone', 'GET', { phone: phone });
      if (res && (res.code === 200 || res.code === 0) && res.data) {
        this.setData({
          selectedDealer: res.data,
          isSearchingDealer: false
        });
      } else {
        this.setData({
          searchError: res.msg || '未找到该经销商',
          isSearchingDealer: false
        });
      }
    } catch (err) {
      this.setData({
        searchError: '查询失败，请检查网络',
        isSearchingDealer: false
      });
    }
  },

  onRemoveDealer() {
    this.setData({
      selectedDealer: null,
      dealerPhoneSearch: ''
    });
  },

  // 提交
  async submitApply() {
    const { id, realName, phone, storeName, storeAddress, applyReason, storeImages, licenseImages, selectedDealer, submitting } = this.data;
    
    if (submitting) return;

    if (!realName.trim()) return wx.showToast({ title: '请输入真实姓名', icon: 'none' });
    if (!phone.trim()) return wx.showToast({ title: '请输入联系电话', icon: 'none' });
    if (!/^1[3-9]\d{9}$/.test(phone)) return wx.showToast({ title: '手机号格式不正确', icon: 'none' });
    if (!storeName.trim()) return wx.showToast({ title: '请输入店面名称', icon: 'none' });
    if (!storeAddress.trim()) return wx.showToast({ title: '请输入店面地址', icon: 'none' });
    if (!applyReason.trim()) return wx.showToast({ title: '请输入申请描述', icon: 'none' });
    if (storeImages.length === 0) return wx.showToast({ title: '请至少上传一张店面照片', icon: 'none' });
    if (licenseImages.length === 0) return wx.showToast({ title: '请至少上传一张营业执照', icon: 'none' });

    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中...' });
    
    try {
      // 图片上传逻辑
      const uploadPromises = (images) => Promise.all(
        images.map(async (img) => {
          if (img.startsWith('http')) return img; // 已上传的图片
          return await formAPI.uploadImg(img);
        })
      );

      const storePhotoStr = (await uploadPromises(storeImages)).join(',');
      const businessLicenseStr = (await uploadPromises(licenseImages)).join(',');

      const payload = {
        realName,
        phone,
        storeName,
        storeAddress,
        applyReason,
        storePhoto: storePhotoStr,
        businessLicense: businessLicenseStr
      };
      
      if (selectedDealer) {
        payload.dealerId = selectedDealer.userId;
        payload.dealerPhone = selectedDealer.phonenumber;
        payload.dealerName = selectedDealer.nickName || selectedDealer.userName;
      }
      
      if (id) {
        payload.id = id;
      }

      const res = await api.submitApply(payload);

      wx.hideLoading();
      if (res && (res.code === 0 || res.code === 200)) {
        wx.showToast({ title: '提交成功', icon: 'success' });
        setTimeout(() => {
          if (id) {
            wx.navigateBack();
          } else {
            wx.redirectTo({
              url: '../list/list'
            });
          }
        }, 1500);
      } else {
        wx.showToast({ title: res.msg || '提交失败', icon: 'none' });
        this.setData({ submitting: false });
      }
    } catch (err) {
      console.error(err);
      wx.hideLoading();
      wx.showToast({ title: '上传或提交异常', icon: 'none' });
      this.setData({ submitting: false });
    }
  }
});
