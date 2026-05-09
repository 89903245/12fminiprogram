// pages/client/activate/activate.js
const app = getApp();
const deviceApi = require('../../../utils/deviceApi.js');
const bmsApi = require('../../../utils/bmsApi.js');
const repairApi = require('../../../utils/repairApi.js');
const { getSafeLocation, getActivationAddress } = require('../../../utils/location.js');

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

    // 锂电额外字段（绑定时可选，对应 BatteryBindBo）
    bmsForm: {
      vehiclePlate: '',
      vehicleVin: '',
      vehicleModel: '',
      remark: ''
    },

    // 状态
    canSubmit: false,
    isSubmitting: false,
    location: null, // 存储定位信息
    snError: '',
    showPasswordModal: false,
    inputPassword: '',
    passwordFocus: false,

    // 设备类型: 'ac' 空调 | 'bms' 锂电
    deviceType: 'ac',
    deviceTypeText: '空调',
    connectionType: '4g'
  },

  // 调试日志（默认关闭，避免与轮询/状态日志混杂）
  _dbgEnabled() {
    try {
      return !!wx.getStorageSync('DEBUG_DEVICE_LOG');
    } catch (e) {
      return false;
    }
  },
  _dlog(event, payload) {
    if (!this._dbgEnabled()) return;
    if (payload !== undefined) console.log(`[安装激活] ${event}`, payload);
    else console.log(`[安装激活] ${event}`);
  },

  onLoad(options) {
    const dt = (options && options.deviceType) ? String(options.deviceType).toLowerCase() : 'ac';
    const deviceType = (dt === 'bms' || dt === 'lithium' || dt === 'lidian') ? 'bms' : 'ac';
    const deviceTypeText = deviceType === 'bms' ? '锂电' : '空调';
    const connectionType = (options && options.connectionType) ? String(options.connectionType).toLowerCase() : '4g';
    this.setData({ deviceType, deviceTypeText, connectionType });
    try {
      wx.setNavigationBarTitle({ title: `${deviceTypeText}-4G激活` });
    } catch (e) { /* ignore */ }
    this.initPage();
  },

  // ============ 锂电额外字段输入处理 ============
  onBmsVehiclePlateInput(e) {
    this.setData({ 'bmsForm.vehiclePlate': e.detail.value });
  },
  onBmsVehicleVinInput(e) {
    this.setData({ 'bmsForm.vehicleVin': e.detail.value });
  },
  onBmsVehicleModelInput(e) {
    this.setData({ 'bmsForm.vehicleModel': e.detail.value });
  },
  onBmsRemarkInput(e) {
    this.setData({ 'bmsForm.remark': e.detail.value });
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

  // 获取位置信息
  getCurrentLocation() {
    getSafeLocation({ type: 'gcj02' })
      .then((res) => {
        this._dlog('location ok', res);
        this.setData({
          location: {
            latitude: res.latitude,
            longitude: res.longitude,
            timestamp: new Date().toISOString() // 记录定位时间
          }
        });
      })
      .catch((err) => {
        console.error('定位失败:', err);
        wx.showToast({
          title: '请授权位置信息以便记录安装地点',
          icon: 'none'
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
        this._dlog('scanCode', res);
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
    const maxCount = 5 - currentImages.length;

    if (maxCount <= 0) return;

    wx.chooseImage({
      count: maxCount,
      sizeType: ['compressed'],
      sourceType: ['camera', 'album'],
      success: async (res) => {
        const common = require('../../../utils/common.js');
        const filteredPaths = await common.filterDuplicateImages(res.tempFilePaths, currentImages);
        if (filteredPaths.length === 0) return;

        const newImages = [...currentImages, ...filteredPaths];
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
    const { formData, deviceType } = this.data;
    const sn = formData.productCode.trim();

    if (deviceType === 'bms') {
      // 锂电：SN 格式由第三方平台校验，前端只做基础长度判断
      const isSnValid = !sn || /^[A-Za-z0-9]{8,32}$/.test(sn);
      this.setData({
        snError: isSnValid ? '' : 'SN 格式错误：仅支持 8~32 位英文/数字',
        canSubmit: /^[A-Za-z0-9]{8,32}$/.test(sn)
      });
      return;
    }

    // 空调：原 6 位数字 + MO + 14 位数字
    const snRegex = /^\d{6}MO\d{14}$/;
    const isSnValid = !sn || snRegex.test(sn);
    this.setData({
      snError: isSnValid ? '' : '格式错误: 6位数字+MO+14位数字',
      canSubmit: snRegex.test(sn)
    });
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
    if (!this.data.canSubmit) return;
    this.startSubmit();
  },

  // 显示密码弹窗
  showPasswordModal() {
    this.setData({
      showPasswordModal: true,
      inputPassword: '',
      passwordFocus: true
    });
  },

  // 关闭密码弹窗
  closePasswordModal() {
    this.setData({
      showPasswordModal: false,
      inputPassword: '',
      passwordFocus: false
    });
  },

  // 密码输入处理
  onPasswordInput(e) {
    this.setData({
      inputPassword: e.detail.value
    });
  },

  // 提交表单准备阶段
  async startSubmit() {
    const sn = this.data.formData.productCode.trim();

    // 锂电：不需要密码 / 旧设备检测，直接进入绑定流程
    if (this.data.deviceType === 'bms') {
      if (!/^[A-Za-z0-9]{8,32}$/.test(sn)) {
        wx.showToast({ title: 'SN 格式错误', icon: 'none', duration: 3000 });
        return;
      }
      this.confirmActivation();
      return;
    }

    // 空调原有流程
    const snRegex = /^\d{6}MO\d{14}$/;
    if (!snRegex.test(sn)) {
      wx.showToast({ title: 'SN码格式错误，应为6位数字+MO+14位数字', icon: 'none', duration: 3000 });
      return;
    }

    wx.showLoading({ title: '正在检测设备...' });
    try {
      const checkRes = await deviceApi.checkCreateTime(sn);
      let isOldDevice = false;
      if (checkRes && checkRes.code === 200 && checkRes.data && checkRes.data.createTime) {
        const createTimeStr = checkRes.data.createTime.replace(/-/g, '/');
        const createDate = new Date(createTimeStr);
        const cutoffDate = new Date('2026/02/27 00:00:00');
        if (createDate < cutoffDate) {
          isOldDevice = true;
        }
      }
      this.setData({ isOldDevice });
      wx.hideLoading();

      if (isOldDevice) {
        // 老设备不显示密码弹窗，直接激活
        this.confirmActivation();
      } else {
        // 新设备显示密码弹窗
        this.showPasswordModal();
      }
    } catch (error) {
      console.error('检测设备失败:', error);
      wx.hideLoading();
      // 报错时默认按新设备处理，显示密码框
      this.setData({ isOldDevice: false });
      this.showPasswordModal();
    }
  },

  // 确认激活执行
  async confirmActivation() {
    const isBms = this.data.deviceType === 'bms';

    // ============ 锂电分支：仅 SN + 可选车辆字段，无密码/无定位 ============
    if (isBms) {
      const sn = this.data.formData.productCode.trim();
      if (!sn) {
        wx.showToast({ title: '请输入 SN', icon: 'none' });
        return;
      }
      this.setData({ isSubmitting: true });
      wx.showLoading({ title: '正在绑定...' });
      try {
        const { vehiclePlate, vehicleVin, vehicleModel, remark } = this.data.bmsForm;
        const result = await bmsApi.bindBmsDevice(sn, {
          vehiclePlate: vehiclePlate.trim(),
          vehicleVin: vehicleVin.trim(),
          vehicleModel: vehicleModel.trim(),
          remark: remark.trim()
        });
        this._dlog('bms bind result', result);
        wx.hideLoading();
        if (result && result.code === 200) {
          wx.setStorageSync('selectedDeviceImei', sn);
          wx.showToast({ title: '绑定成功', icon: 'success', duration: 1800 });
          setTimeout(() => {
            wx.reLaunch({ url: '/pages/client/remote/remote' });
          }, 1800);
        } else {
          throw new Error((result && (result.msg || result.message)) || '绑定失败');
        }
      } catch (e) {
        console.error('[锂电激活] 失败:', e);
        wx.hideLoading();
        wx.showToast({ title: e.message || '绑定失败', icon: 'none', duration: 2500 });
      } finally {
        this.setData({ isSubmitting: false });
      }
      return;
    }

    // ============ 空调原有分支：保持不变 ============
    const { isOldDevice, inputPassword } = this.data;
    let password = inputPassword.trim();

    if (!isOldDevice) {
      if (!password || password.length !== 6) {
        wx.showToast({ title: '请输入6位数字密码', icon: 'none' });
        return;
      }
    } else {
      password = '';
    }

    this.setData({ isSubmitting: true });
    this.closePasswordModal();
    wx.showLoading({ title: '正在激活...' });

    try {
      const sn = this.data.formData.productCode;
      let addr = null;
      try {
        addr = await getActivationAddress();
      } catch (e) {
        addr = null;
      }

      if (!addr || typeof addr.latitude !== 'number' || typeof addr.longitude !== 'number') {
        wx.hideLoading();
        await new Promise((resolve) => {
          wx.showModal({
            title: '需要定位权限',
            content: '请允许定位权限后再继续绑定/激活设备。',
            confirmText: '去设置',
            cancelText: '取消',
            success: (res) => {
              if (res.confirm) {
                wx.openSetting({ success: () => resolve() });
              } else {
                resolve();
              }
            },
            fail: () => resolve()
          });
        });
        throw new Error('请先开启定位权限');
      }

      const location = {
        latitude: addr.latitude,
        longitude: addr.longitude,
        province: addr.province || '',
        city: addr.city || '',
        district: addr.district || '',
        address: addr.address || '',
        accuracyMeters: typeof addr.accuracyMeters === 'number' ? addr.accuracyMeters : undefined
      };

      const body = { sn };
      if (password) body.password = password;
      body.location = location;
      const result = await app.apiRequest('/pro/banding/bind', 'POST', body);
      this._dlog('bind result', result);

      if (result && (result.code === 200 || result.code === 0)) {
        wx.hideLoading();
        wx.showToast({ title: '激活成功', icon: 'success', duration: 2000 });
        wx.setStorageSync('selectedDeviceImei', this.data.formData.productCode);
        try {
          const sn2 = this.data.formData.productCode;
          this._dlog('send unlock lock=1', { sn: sn2 });
          const lockRes = await deviceApi.setDeviceDesiredProperty(sn2, { lock: 1 });
          this._dlog('unlock result', lockRes);
        } catch (lockErr) {
          console.error('[激活] 解锁指令发送失败（不影响激活结果）:', lockErr);
        }
        setTimeout(() => {
          wx.reLaunch({ url: '/pages/client/remote/remote' });
        }, 2000);
      } else {
        throw new Error(result && (result.msg || result.message) ? (result.msg || result.message) : '激活失败');
      }
    } catch (error) {
      console.error('激活失败:', error);
      wx.showToast({ title: error.message || '服务器连接失败', icon: 'none' });
    } finally {
      this.setData({ isSubmitting: false });
    }
  },

  // 跳转到加装4G模块界面
  onAdd4GModule() {
    wx.redirectTo({
      url: '/pages/client/add4g/add4g'
    });
  },

  // 播放操作指导视频
  async onPlayGuideVideo() {
    wx.showLoading({ title: '加载中...' });

    try {
      const res = await repairApi.getManualList({
        code: '操作指南',
        title: '4G'
      });
      if (res && res.code === 200 && res.rows && res.rows.length > 0) {
        const videoUrl = res.rows[0].videoUrl;

        if (!videoUrl) {
          throw new Error('暂无视频地址');
        }

        // 使用预览媒体功能播放视频
        wx.previewMedia({
          sources: [{
            url: videoUrl,
            type: 'video'
          }],
          success: () => {
            wx.hideLoading();
          },
          fail: (err) => {
            wx.hideLoading();
            console.error('播放视频失败:', err);
            wx.showToast({
              title: '播放失败',
              icon: 'none'
            });
          }
        });
      } else {
        throw new Error('未找到操作指南');
      }
    } catch (err) {
      wx.hideLoading();
      console.error('获取指导视频失败:', err);
      wx.showToast({
        title: '暂无指导视频',
        icon: 'none'
      });
    }
  }
})
