// pages/client/activate/activate.js
const app = getApp();

Page({
  data: {
    formData: {
      productCode: '',
      licensePlate: '',
      userPhone: '',
      installerPhone: '',
      processImages: [],
      finishImages: []
    },

    // 状态
    canSubmit: false,
    isSubmitting: false,
    location: null, // 存储定位信息
    connectionType: '4g', // 连接方式：'4g' 或 'bluetooth'
    
    // 蓝牙激活相关
    isVerifying: false, // 是否正在验证
    locationVerified: false // 地理位置是否验证通过
  },

  onLoad(options) {
    // 接收连接方式参数
    const connectionType = options.connectionType || '4g';
    this.setData({
      connectionType: connectionType
    });
    this.initPage();
  },

  initPage() {
    // 自动获取定位
    // this.getCurrentLocation();

    // 自动填充手机号逻辑
    // const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo');
    // const userPhone = userInfo && (userInfo.phone || userInfo.phoneNumber);
    // const userRole = userInfo && userInfo.role; // 假设role字段存在

    // if (userPhone) {
    //   if (userRole === 'worker') {
    //     // 如果是维修工提交，自动填充安装师傅手机号
    //     this.setData({
    //       'formData.installerPhone': userPhone
    //     });
    //   } else {
    //     // 默认为普通用户/产品用户提交，填充用户手机号
    //     this.setData({
    //       'formData.userPhone': userPhone
    //     });
    //   }
    // }

    this.checkCanSubmit();
  },

  // 获取位置信息（返回Promise）
  async getCurrentLocation() {
    return new Promise((resolve, reject) => {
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
          resolve();
        },
        fail: (err) => {
          console.error('定位失败:', err);
          wx.showModal({
            title: '定位失败',
            content: '请授权位置信息以便进行地理位置验证',
            showCancel: false,
            success: () => {
              reject(err);
            }
          });
        }
      });
    });
  },

  // 输入处理
  onProductCodeInput(e) {
    this.setData({ 'formData.productCode': e.detail.value });
    this.checkCanSubmit();
  },

  onLicensePlateInput(e) {
    this.setData({ 'formData.licensePlate': e.detail.value });
    this.checkCanSubmit();
  },

  onUserPhoneInput(e) {
    this.setData({ 'formData.userPhone': e.detail.value });
    this.checkCanSubmit();
  },

  onInstallerPhoneInput(e) {
    this.setData({ 'formData.installerPhone': e.detail.value });
    this.checkCanSubmit();
  },

  // 扫码
  onScanQRCode() {
    wx.scanCode({
      success: (res) => {
        console.log('扫码结果:', res);
        this.setData({ 'formData.productCode': res.result });
        this.checkCanSubmit();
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
    const currentImages = type === 'process' ? this.data.formData.processImages : this.data.formData.finishImages;
    const maxCount = 3 - currentImages.length;

    if (maxCount <= 0) return;

    wx.chooseImage({
      count: maxCount,
      sizeType: ['compressed'],
      sourceType: ['camera', 'album'],
      success: (res) => {
        const newImages = [...currentImages, ...res.tempFilePaths];
        if (type === 'process') {
          this.setData({ 'formData.processImages': newImages });
        } else {
          this.setData({ 'formData.finishImages': newImages });
        }
        this.checkCanSubmit();
      }
    });
  },

  // 选择安装过程照片
  onChooseProcessImage() {
    this.chooseImage('process');
  },

  // 选择安装完成照片
  onChooseFinishImage() {
    this.chooseImage('finish');
  },

  // 预览图片
  previewImage(url, images) {
    wx.previewImage({
      current: url,
      urls: images
    });
  },

  onPreviewProcessImage(e) {
    this.previewImage(e.currentTarget.dataset.url, this.data.formData.processImages);
  },

  onPreviewFinishImage(e) {
    this.previewImage(e.currentTarget.dataset.url, this.data.formData.finishImages);
  },

  // 删除图片
  deleteImage(index, type) {
    wx.showModal({
      title: '确认删除',
      content: '确定要删除这张照片吗？',
      success: (res) => {
        if (res.confirm) {
          const images = type === 'process' ? [...this.data.formData.processImages] : [...this.data.formData.finishImages];
          images.splice(index, 1);

          if (type === 'process') {
            this.setData({ 'formData.processImages': images });
          } else {
            this.setData({ 'formData.finishImages': images });
          }
          this.checkCanSubmit();
        }
      }
    });
  },

  onDeleteProcessImage(e) {
    this.deleteImage(e.currentTarget.dataset.index, 'process');
  },

  onDeleteFinishImage(e) {
    this.deleteImage(e.currentTarget.dataset.index, 'finish');
  },

  // 验证表单
  checkCanSubmit() {
    const { formData } = this.data;
    const phoneRegex = /^1[3-9]\d{9}$/;

    const isValid =
      formData.productCode.trim() !== ''
    // formData.licensePlate.trim() !== '' &&
    // phoneRegex.test(formData.userPhone) &&
    // phoneRegex.test(formData.installerPhone)
    // formData.processImages.length < 0 &&
    // formData.finishImages.length < 0;

    this.setData({ canSubmit: isValid });
  },

  // 上传多张图片到云存储
  async uploadImages(imagePaths, folder) {
    const uploadPromises = imagePaths.map(async (filePath) => {
      const cloudPath = `activations/${folder}/${Date.now()}-${Math.random().toString(36).substr(2, 9)}.jpg`;
      const result = await wx.cloud.uploadFile({
        cloudPath: cloudPath,
        filePath: filePath
      });
      return result.fileID;
    });
    return Promise.all(uploadPromises);
  },

  // 提交表单
  async onSubmit() {
    if (!this.data.canSubmit) {
      wx.showToast({ title: '请输入机器码', icon: 'none' });
      return;
    }

    // 蓝牙激活模式：先验证地理位置
    if (this.data.connectionType === 'bluetooth') {
      // 如果已经验证通过，跳转到蓝牙连接页面
      if (this.data.locationVerified) {
        this.goToBluetoothConnection();
        return;
      }
      // 否则进行验证
      await this.verifyLocationForBluetooth();
    } else {
      // 4G激活模式：直接提交
      this.startSubmit();
    }
  },

  // 蓝牙激活：验证地理位置
  async verifyLocationForBluetooth() {
    if (this.data.isVerifying) return;

    this.setData({ isVerifying: true });
    wx.showLoading({ title: '正在验证...' });

    try {
      // 1. 获取地理位置
      await this.getCurrentLocation();

      if (!this.data.location) {
        throw new Error('获取位置信息失败，请重试');
      }

      // 2. 调用API验证地理位置
      const queryParams = {
        sn: this.data.formData.productCode,
        longitude: this.data.location.longitude,
        latitude: this.data.location.latitude,
        btName: '' // 蓝牙名称默认为空
      };

      const queryString = Object.keys(queryParams)
        .map(key => `${key}=${encodeURIComponent(queryParams[key])}`)
        .join('&');

      const result = await app.apiRequest(`/pro/btActive/activate?${queryString}`, 'POST', {});

      console.log('蓝牙激活验证结果:', result);

      // 调试模式：只要 code=200 就验证通过
      const isSuccess = result && (result.code === 0 || result.code === 200);

      if (isSuccess) {
        this.setData({
          locationVerified: true,
          showLocationVerify: false, // 不再显示验证结果卡片
          isVerifying: false
        });

        wx.hideLoading();
        wx.showToast({
          title: '验证通过',
          icon: 'success',
          duration: 2000
        });
      } else {
        // 验证失败
        wx.hideLoading();
        this.setData({ isVerifying: false });
        
        wx.showModal({
          title: '激活失败',
          content: '区域不匹配',
          showCancel: false,
          confirmText: '知道了'
        });
      }
    } catch (error) {
      wx.hideLoading();
      this.setData({ isVerifying: false });
      console.error('验证失败:', error);
      
      wx.showModal({
        title: '激活失败',
        content: '区域不匹配',
        showCancel: false,
        confirmText: '知道了'
      });
    }
  },

  // 跳转到蓝牙连接页面
  goToBluetoothConnection() {
    if (!this.data.location) {
      wx.showToast({
        title: '位置信息缺失，请重新验证',
        icon: 'none'
      });
      return;
    }

    // 将激活信息存储到全局变量
    const activationParams = {
      activationMode: true,
      sn: this.data.formData.productCode,
      latitude: this.data.location.latitude,
      longitude: this.data.location.longitude
    };

    app.globalData.activationParams = activationParams;
    console.log('[goToBluetoothConnection] 参数已存储:', activationParams);

    // 跳转到蓝牙连接页面
    wx.navigateTo({
      url: '/pages/client/activate/bluetooth-connect',
      success: () => {
        console.log('[goToBluetoothConnection] 跳转成功');
      },
      fail: (err) => {
        console.error('[goToBluetoothConnection] 跳转失败:', err);
        app.globalData.activationParams = null;
        wx.showToast({
          title: '跳转失败，请重试',
          icon: 'none'
        });
      }
    });
  },

  async startSubmit() {
    this.setData({ isSubmitting: true });
    wx.showLoading({ title: '正在激活...' });

    try {
      // 调用新的绑定接口，仅需提交 SN 码
      const result = await app.apiRequest("/pro/banding/bind", "POST", {
        sn: this.data.formData.productCode
      });

      console.log('绑定结果:', result);

      if (result && (result.code === 200 || result.code === 0)) {
        wx.hideLoading();
        wx.showToast({
          title: '激活成功',
          icon: 'success',
          duration: 2000
        });
        // 延迟返回上一页
        setTimeout(() => {
          wx.navigateBack();
        }, 2000);
      } else {
        throw new Error(result && (result.msg || result.message) ? (result.msg || result.message) : '激活失败');
      }

    } catch (error) {
      console.error('激活失败:', error);
      wx.showToast({
        title: error.message || '服务器连接失败',
        icon: 'none'
      });
    } finally {
      this.setData({ isSubmitting: false });
    }
  }
})
