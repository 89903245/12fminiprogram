const app = getApp();
const api = require("../../../../utils/repairWorkerApplyApi");

Page({
  data: {
    id: null,
    realName: '',
    phone: '',
    storeName: '',
    storeAddress: '',
    applyReason: '',
    
    // 图片本地临时路径数组（仅展示用，提交时再上传）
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
        // 回显存储的 fileIds
        const sFileIds = data.storeFileIds ? data.storeFileIds.split(',').filter(Boolean) : [];
        const lFileIds = data.licenseFileIds ? data.licenseFileIds.split(',').filter(Boolean) : [];
        
        this.setData({
          id: data.id,
          realName: data.realName || '',
          phone: data.phone || '',
          storeName: data.storeName || '',
          storeAddress: data.storeAddress || '',
          applyReason: data.applyReason || '',
          storeFileIds: sFileIds,
          licenseFileIds: lFileIds,
          // 详情接口若返回 storeFileIds/licenseFileIds，需要调用后端 fileId 查询接口换取 URL 展示图片
          // 这里给出TODO注释并清空或者做临时旧字段兜底（若接口有旧字段可用）
          storeImages: data.storePhoto ? data.storePhoto.split(',').filter(Boolean) : [],
          licenseImages: data.businessLicense ? data.businessLicense.split(',').filter(Boolean) : [],
          // 经销商预填
          dealerPhoneSearch: data.dealerPhone || '',
          selectedDealer: data.dealerId ? { userId: data.dealerId, nickName: data.dealerName, phonenumber: data.dealerPhone } : null
        });
        wx.removeStorageSync('editApplyData');
        wx.setNavigationBarTitle({ title: '修改申请并重新提交' });

        // TODO: 如果只返回了 fileIds，则调用接口根据 fileId 换取 URL 并赋值给 storeImages / licenseImages
      }
    }
  },

  // ======== 1. 封装 uploadFile ========
  uploadFile(filePath) {
    return app.apiUpload('/resource/oss/upload', filePath).then(data => {
      if (data && (data.code === 0 || data.code === 200)) {
        if (data.data && data.data.fileId) return data.data.fileId;
        if (data.data && data.data.ossId) return data.data.ossId;
        throw new Error('未获取到 fileId或ossId');
      }
      throw new Error(data.msg || data.errMsg || '上传接口返回错误码');
    });
  },

  // ======== 2. 图片选择（仅保存本地路径，提交时才上传）========
  chooseImage(type, maxCount) {
    wx.chooseImage({
      count: maxCount,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const currentImages = this.data[type];
        const newImages = [...currentImages, ...res.tempFilePaths];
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

  // ======== 经销商搜索相关 ========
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

  // ======== 3. 提交处理（提交时才上传图片）========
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
    wx.showLoading({ title: '图片上传中...', mask: true });

    // 提交前逐张上传图片，获取 fileId
    const uploadImages = async (paths) => {
      const fileIds = [];
      for (const path of paths) {
        // 已是网络地址（编辑回显），跳过上传
        if (typeof path === 'string' && path.startsWith('http')) {
          fileIds.push(path);
          continue;
        }
        const fileId = await this.uploadFile(path); // 失败时自动抛出，进入 catch
        fileIds.push(fileId);
      }
      return fileIds;
    };

    let storeFileIds, licenseFileIds;
    try {
      storeFileIds = await uploadImages(storeImages);
      licenseFileIds = await uploadImages(licenseImages);
    } catch (err) {
      console.error('图片上传失败:', err);
      wx.hideLoading();
      wx.showToast({ title: err.message || '图片上传失败，请重试', icon: 'none' });
      this.setData({ submitting: false });
      return;
    }

    wx.showLoading({ title: '提交中...', mask: true });
    
    try {
      const payload = {
        realName,
        phone,
        storeName,
        storeAddress,
        applyReason,
        storeFileIds: storeFileIds.join(','),
        licenseFileIds: licenseFileIds.join(',')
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
      // 请求结果必须使用后端规定的标准成功码鉴别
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
      wx.showToast({ title: '上传或提交异常，请稍后重试', icon: 'none' });
      this.setData({ submitting: false });
    }
  }
});
