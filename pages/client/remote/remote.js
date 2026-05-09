// pages/client/remote/remote.js
// 遥控 Tab 入口：设备 & 连接方式选择
const app = getApp();
const deviceApi = require('../../../utils/deviceApi');
const bmsApi = require('../../../utils/bmsApi');

Page({
  data: {
    userInfo: '',
    hasUserInfo: false,
    devices: [],          // 合并后的设备卡片列表
    loading: false,
    showAddDeviceDropdown: false, // 顶部"连接方式"展开状态
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    this.UserInfoStorageCheck();
    this.loadDevices();
  },

  onPullDownRefresh() {
    this.loadDevices().finally(() => wx.stopPullDownRefresh());
  },

  UserInfoStorageCheck() {
    if (app.globalData.hasUserInfo && app.globalData.userInfo) {
      this.setData({
        hasUserInfo: app.globalData.hasUserInfo,
        userInfo: app.globalData.userInfo
      });
    }
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  // 通用 401 处理
  handleApiResult(res) {
    if (res && res.code === 401) {
      wx.showModal({
        title: '提醒',
        content: '登录信息已过期，请重新登录',
        showCancel: false,
        success: (r) => { if (r.confirm) this.onGoLogin(); }
      });
      return false;
    }
    return true;
  },

  // 加载所有设备（空调 4G/蓝牙 + 锂电 4G）
  async loadDevices() {
    if (!this.data.hasUserInfo) return;
    this.setData({ loading: true });

    const cards = [];

    // === 1) 空调（沿用原 /pro/banding/my 接口）===
    try {
      const res = await deviceApi.getUserActiveDevice();
      if (this.handleApiResult(res) && res && res.code === 200) {
        // 4G 空调
        const bindings = (res.data && (res.data.bindings || res.data.activeList || res.data.list || res.data.records))
          || (Array.isArray(res.data) ? res.data : []);
        if (Array.isArray(bindings)) {
          bindings.forEach((item, idx) => {
            cards.push({
              key: `ac4g_${item.sn || idx}`,
              deviceType: 'aircon',
              connectionType: '4g',
              name: item.modelName || (item.sn ? '驻车空调' + String(item.sn).slice(-4) : '驻车空调'),
              modelName: item.modelName || '驻车空调',
              sn: item.sn || '',
              imei: item.imei || '',
              activationDate: this._formatTime(item.bindTime) || '--',
              image: item.finishImages && item.finishImages[0] ? item.finishImages[0] : ''
            });
          });
        }
        // 蓝牙空调
        const btRaw = (res.btActivelist || res.btActiveList
          || (res.data && (res.data.btActivelist || res.data.btActiveList))) || [];
        const savedBT = wx.getStorageSync('savedBTDevices') || [];
        if (Array.isArray(btRaw)) {
          btRaw.forEach((item, idx) => {
            const cached = savedBT.find(d => d.sn === item.sn);
            const effectiveDeviceId = (cached && cached.deviceId) ? cached.deviceId : (item.mac || item.btName || '');
            cards.push({
              key: `acbt_${item.sn || idx}`,
              deviceType: 'aircon',
              connectionType: 'bluetooth',
              name: item.deviceName || item.btName || ('蓝牙空调' + (idx + 1)),
              modelName: item.deviceName || '蓝牙空调',
              sn: item.sn || '',
              btName: item.btName || '',
              mac: item.mac || '',
              deviceId: effectiveDeviceId,
              activationDate: this._formatTime(item.createTime) || '--',
              image: ''
            });
          });
        }
      }
    } catch (e) {
      console.warn('[遥控] 空调列表请求异常:', e);
    }

    // === 2) 锂电（BMS）4G ===
    // 接口：GET /pro/battery/my -> data: ProBatteryBandingVo[]
    // 锂电蓝牙后端尚未提供，暂只展示 4G
    try {
      const res = await bmsApi.getUserBmsDevice();
      if (this.handleApiResult(res) && res && res.code === 200) {
        const list = Array.isArray(res.data) ? res.data : [];
        list.forEach((item, idx) => {
          cards.push({
            key: `bms4g_${item.sn || item.batteryBandingId || idx}`,
            deviceType: 'lithium',
            connectionType: '4g',
            name: item.vehiclePlate || (item.sn ? '锂电' + String(item.sn).slice(-4) : '锂电池'),
            modelName: item.vehicleModel || '锂电池',
            sn: item.sn || '',
            vehiclePlate: item.vehiclePlate || '',
            vehicleVin: item.vehicleVin || '',
            vehicleModel: item.vehicleModel || '',
            remark: item.remark || '',
            activationDate: this._formatTime(item.bindTime) || '--',
            image: ''
          });
        });
      }
    } catch (e) {
      console.warn('[遥控] 锂电列表请求异常:', e);
    }

    this.setData({ devices: cards, loading: false });
  },

  _formatTime(time) {
    if (!time) return '';
    const date = new Date(time);
    if (isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  },

  // 顶部"连接方式"下拉
  toggleAddDeviceDropdown() {
    this.setData({ showAddDeviceDropdown: !this.data.showAddDeviceDropdown });
  },

  closeAllDropdowns() {
    if (this.data.showAddDeviceDropdown) {
      this.setData({ showAddDeviceDropdown: false });
    }
  },

  noOp() { },

  _ensureLogin(action) {
    if (!wx.getStorageSync('hasUserInfo')) {
      wx.showModal({
        title: '未登录',
        content: `${action}需要检测用户信息 \r\n点击确定跳转登录界面`,
        success: (res) => { if (res.confirm) this.onGoLogin(); }
      });
      return false;
    }
    return true;
  },

  // 点击 "4G 连接"
  onClick4G() {
    wx.vibrateShort({ type: 'light' });
    this.setData({ showAddDeviceDropdown: false });
    if (!this._ensureLogin('4G远程遥控')) return;
    this._chooseDeviceTypeForAdd('4g');
  },

  // 点击 "蓝牙连接"
  onClickBluetooth() {
    wx.vibrateShort({ type: 'light' });
    this.setData({ showAddDeviceDropdown: false });
    if (!this._ensureLogin('蓝牙连接')) return;
    this._chooseDeviceTypeForAdd('bluetooth');
  },

  _chooseDeviceTypeForAdd(connType) {
    wx.showActionSheet({
      itemList: ['空调', '锂电'],
      success: (res) => {
        const deviceType = res.tapIndex === 0 ? 'aircon' : 'lithium';
        // 蓝牙 + 锂电：后端暂未提供，先给出明确提示
        if (connType === 'bluetooth' && deviceType === 'lithium') {
          wx.showModal({
            title: '暂未开放',
            content: '锂电的蓝牙连接功能正在开发中，请先使用 4G 远程方式。',
            showCancel: false
          });
          return;
        }
        if (connType === '4g') {
          wx.navigateTo({
            url: `/pages/client/activate/activate?deviceType=${deviceType}&connectionType=4g`
          });
        } else {
          wx.navigateTo({
            url: `/pages/client/activate/bluetooth-connect?deviceType=${deviceType}`
          });
        }
      }
    });
  },

  // 点击设备卡片 -> 进入对应控制页
  onSelectDevice(e) {
    const key = e.currentTarget.dataset.key;
    const device = this.data.devices.find(d => d.key === key);
    if (!device) return;

    wx.vibrateShort({ type: 'light' });

    // 写入选中标识，方便复用旧的 selectedDeviceImei 逻辑
    if (device.sn) wx.setStorageSync('selectedDeviceImei', device.sn);

    if (device.deviceType === 'aircon') {
      // 空调：复用原页面
      const sn = device.sn || '';
      const conn = device.connectionType || '4g';
      wx.navigateTo({
        url: `/pages/client/index/index?sn=${encodeURIComponent(sn)}&conn=${conn}`
      });
    } else {
      // 锂电：跳到新页面
      const sn = device.sn || '';
      const conn = device.connectionType || '4g';
      wx.navigateTo({
        url: `/pages/client/lithium/lithium?sn=${encodeURIComponent(sn)}&conn=${conn}&name=${encodeURIComponent(device.name || '')}`
      });
    }
  },

  // 长按 / 删除按钮 -> 解绑设备
  onUnpairDevice(e) {
    const key = e.currentTarget.dataset.key;
    const device = this.data.devices.find(d => d.key === key);
    if (!device) return;

    const typeLabel = device.deviceType === 'aircon' ? '空调' : '锂电';
    const connLabel = device.connectionType === 'bluetooth' ? '蓝牙' : '4G';
    const deviceLabel = device.name || device.sn || '该设备';

    wx.showModal({
      title: '确认移除设备',
      content: `确定要移除${connLabel}${typeLabel}【${deviceLabel}】吗？\n\n移除后该设备将无法使用智能遥控功能，需重新绑定才能恢复。`,
      confirmText: '确认移除',
      confirmColor: '#e74c3c',
      success: async (res) => {
        if (!res.confirm) return;

        try {
          if (device.deviceType === 'aircon') {
            if (device.connectionType === '4g') {
              const r = await deviceApi.unbind4GDevice(device.sn);
              if (!this.handleApiResult(r)) return;
            } else {
              if (device.btName) {
                await deviceApi.deleteBluetoothActive(device.btName);
              }
              // 清除本地缓存
              let savedBTDevices = wx.getStorageSync('savedBTDevices') || [];
              savedBTDevices = savedBTDevices.filter(d => d.sn !== device.sn);
              wx.setStorageSync('savedBTDevices', savedBTDevices);
            }
          } else {
            // 锂电
            if (device.connectionType === '4g') {
              const r = await bmsApi.unbindBmsDevice(device.sn);
              if (!this.handleApiResult(r)) return;
            } else {
              if (device.btName) {
                await bmsApi.deleteBmsBluetoothActive(device.btName);
              }
            }
          }
          wx.showToast({ title: '移除成功', icon: 'success' });
          await this.loadDevices();
        } catch (err) {
          console.error('[遥控] 解绑失败:', err);
          wx.showToast({ title: '操作失败', icon: 'none' });
        }
      }
    });
  }
});
