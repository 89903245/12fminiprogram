// pages/worker/repair/repair.js
const app = getApp();
const formAPI = require("../../../utils/formAPI");

Page({
  data: {
    formData: {
      productCode: '',
      description: '',
      userPhone: '',
      licensePlate: '',
      workerPhone: '', // 维修工手机号，从用户信息获取
      beforeImages: [],
      afterImages: []
    },

    // 状态
    canSubmit: false,
    isSubmitting: false,
    location: null, // 存储定位信息

    // 校验信息
    validations: {
      productCode: { isValid: true, msg: '' },
      description: { isValid: true, msg: '' },
      userPhone: { isValid: true, msg: '' },
      licensePlate: { isValid: true, msg: '' }
    }
  },

  onLoad() {
    this.initPage();
  },

  initPage() {
    // 自动填充手机号逻辑
    const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo');
    const workerPhone = userInfo && (userInfo.userPhone || userInfo.phone || userInfo.phoneNumber);

    if (workerPhone) {
      this.setData({
        'formData.workerPhone': workerPhone
      });
    }

    // 自动获取定位
    this.getCurrentLocation();
    this.checkCanSubmit();
  },

  // 获取位置信息
  getCurrentLocation() {
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        console.log('定位成功:', res);
        this.setData({
          location: {
            latitude: res.latitude,
            longitude: res.longitude,
            timestamp: new Date().toISOString()
          }
        });
      },
      fail: (err) => {
        console.error('定位失败:', err);
        wx.showToast({
          title: '请授权位置信息以便记录维修地点',
          icon: 'none'
        });
      }
    });
  },

  // 输入处理
  onProductCodeInput(e) {
    const val = e.detail.value;
    this.setData({ 'formData.productCode': val });
    this.validateField('productCode', val);
  },

  onDescriptionInput(e) {
    const val = e.detail.value;
    this.setData({ 'formData.description': val });
    this.validateField('description', val);
  },

  onUserPhoneInput(e) {
    const val = e.detail.value;
    this.setData({ 'formData.userPhone': val });
    this.validateField('userPhone', val);
  },

  onLicensePlateInput(e) {
    const val = e.detail.value;
    this.setData({ 'formData.licensePlate': val });
    this.validateField('licensePlate', val);
  },

  // 单字段校验逻辑
  validateField(field, value) {
    let isValid = true;
    let msg = '';
    const phoneRegex = /^1[3-9]\d{9}$/;

    switch (field) {
      case 'productCode':
        if (!value.trim()) {
          isValid = false;
          msg = '请输入产品序列号';
        }
        break;
      case 'description':
        if (!value.trim()) {
          isValid = false;
          msg = '请输入故障描述';
        }
        break;
      case 'userPhone':
        if (!value) {
          isValid = false;
          msg = '请输入用户手机号';
        } else if (!phoneRegex.test(value)) {
          isValid = false;
          msg = '手机号格式错误';
        }
        break;
      case 'licensePlate':
        if (!value.trim()) {
          isValid = false;
          msg = '请输入车牌号码';
        } else if (value.length < 7) {
          isValid = false;
          msg = '车牌号码格式不正确';
        }
        break;
    }

    this.setData({
      [`validations.${field}`]: { isValid, msg }
    }, () => {
      this.checkCanSubmit();
    });
  },

  // 扫码
  onScanQRCode() {
    wx.scanCode({
      success: (res) => {
        console.log('扫码结果:', res);
        const val = res.result;
        this.setData({ 'formData.productCode': val });
        this.validateField('productCode', val);
      },
      fail: (err) => {
        if (!err.errMsg.includes('cancel')) {
          wx.showToast({ title: '扫码失败', icon: 'none' });
        }
      }
    });
  },

  // 选择图片通用方法
  chooseImage(type) {
    const currentImages = type === 'before' ? this.data.formData.beforeImages : this.data.formData.afterImages;
    const maxCount = 3 - currentImages.length;

    if (maxCount <= 0) return;

    wx.chooseImage({
      count: maxCount,
      sizeType: ['compressed'],
      sourceType: ['camera', 'album'],
      success: (res) => {
        const newImages = [...currentImages, ...res.tempFilePaths];
        if (type === 'before') {
          this.setData({ 'formData.beforeImages': newImages });
        } else {
          this.setData({ 'formData.afterImages': newImages });
        }
        this.checkCanSubmit();
      }
    });
  },

  // 选择维修前照片
  onChooseBeforeImage() {
    this.chooseImage('before');
  },

  // 选择维修后照片
  onChooseAfterImage() {
    this.chooseImage('after');
  },

  // 预览图片
  previewImage(url, images) {
    wx.previewImage({
      current: url,
      urls: images
    });
  },

  onPreviewBeforeImage(e) {
    this.previewImage(e.currentTarget.dataset.url, this.data.formData.beforeImages);
  },

  onPreviewAfterImage(e) {
    this.previewImage(e.currentTarget.dataset.url, this.data.formData.afterImages);
  },

  // 删除图片
  deleteImage(index, type) {
    wx.showModal({
      title: '确认删除',
      content: '确定要删除这张照片吗？',
      success: (res) => {
        if (res.confirm) {
          const images = type === 'before' ? [...this.data.formData.beforeImages] : [...this.data.formData.afterImages];
          images.splice(index, 1);

          if (type === 'before') {
            this.setData({ 'formData.beforeImages': images });
          } else {
            this.setData({ 'formData.afterImages': images });
          }
          this.checkCanSubmit();
        }
      }
    });
  },

  onDeleteBeforeImage(e) {
    this.deleteImage(e.currentTarget.dataset.index, 'before');
  },

  onDeleteAfterImage(e) {
    this.deleteImage(e.currentTarget.dataset.index, 'after');
  },

  // 验证表单
  checkCanSubmit() {
    const { formData, validations } = this.data;

    const hasRequiredValues =
      formData.productCode.trim() !== '' &&
      formData.description.trim() !== '' &&
      formData.userPhone.trim() !== '' &&
      formData.licensePlate.trim() !== '' &&
      formData.beforeImages.length > 0 &&
      formData.afterImages.length > 0;

    // 检查是否有失败的校验
    const hasValidationErrors = Object.values(validations).some(v => !v.isValid);

    this.setData({ canSubmit: hasRequiredValues && !hasValidationErrors });
  },

  // 提交表单
  async onSubmit(e) {
    if (!this.data.canSubmit) return;

    if (!this.data.location) {
      wx.showToast({ title: '正在获取定位...', icon: 'loading' });
      this.getCurrentLocation();
      setTimeout(() => {
        if (!this.data.location) {
          wx.showToast({ title: '无法获取定位，请检查权限', icon: 'none' });
        } else {
          const formDataFromEvent = e.detail.value;
          this.startSubmit(formDataFromEvent);
        }
      }, 1000);
      return;
    }

    const formDataFromEvent = e.detail.value;
    this.startSubmit(formDataFromEvent);
  },

  // 上传多张图片
  async uploadImages(imagePaths) {
    if (!imagePaths || imagePaths.length === 0) return [];
    try {
      const uploadPromises = imagePaths.map(path => formAPI.uploadImg(path));
      const results = await Promise.all(uploadPromises);
      return results;
    } catch (err) {
      console.error("图片上传失败", err);
      throw err;
    }
  },

  async startSubmit(eventData) {
    this.setData({ isSubmitting: true });
    wx.showLoading({ title: '提交中...' });

    try {
      // 1. 上传图片
      const beforeImageRes = await this.uploadImages(this.data.formData.beforeImages);
      const afterImageRes = await this.uploadImages(this.data.formData.afterImages);

      const beforeImgsUrl = beforeImageRes.map(r => r.url);
      const afterImgsUrl = afterImageRes.map(r => r.url);

      // 2. 准备提交数据
      const { location } = this.data;
      const submitData = {
        productSn: eventData.productSn || this.data.formData.productCode,
        description: eventData.description || this.data.formData.description,
        driverPhone: eventData.driverPhone || this.data.formData.userPhone,
        licensePlate: eventData.licensePlate || this.data.formData.licensePlate,
        customerPhone: this.data.formData.workerPhone, // 维修工手机号
        beforeRepairPhotos: beforeImgsUrl.join(','),
        afterRepairPhotos: afterImgsUrl.join(','),
        latitude: location ? location.latitude : null,
        longitude: location ? location.longitude : null,
        address: location ? location.address : ''
      };

      const result = await formAPI.uploadMaintenanceForm(submitData);

      const res = result.result || result; // 兼容不同可能的返回结构
      if (res && (res.success || res.code === 200 || res.code === 0)) {
        wx.hideLoading();
        wx.showToast({
          title: '提交成功',
          icon: 'success',
          duration: 2000
        });
        setTimeout(() => {
          wx.navigateBack();
        }, 2000);
      } else {
        throw new Error(res.msg || res.message || '提交失败');
      }

    } catch (error) {
      console.error('提交失败:', error);
      wx.hideLoading();
      wx.showToast({ title: '提交失败', icon: 'none' });
    } finally {
      this.setData({ isSubmitting: false });
    }
  }
})
