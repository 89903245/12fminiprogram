// pages/client/activate/bluetooth-connect.js
const app = getApp();
const deviceApi = require('../../../utils/deviceApi.js');
const bmsApi = require('../../../utils/bmsApi.js');
const repairApi = require('../../../utils/repairApi.js');
const { getSafeLocation } = require('../../../utils/location.js');

Page({
  data: {
    // 设备类型: 'ac' 空调 | 'bms' 锂电
    deviceType: 'ac',
    deviceTypeText: '空调',

    // 激活相关参数
    activationSn: '',
    snError: '', // SN格式校验错误提示
    activationLocation: null,

    // 蓝牙相关状态
    isSearchingBluetooth: false,
    bluetoothDevices: [],
    bluetoothSearchTimer: 30,
    connectedDevice: null,
    connectedDeviceId: null, // 当前连接的设备ID
    isBluetoothConnected: false,
    serviceId: '',
    characteristicId: '',

    // 蜂鸣器指令轮询
    beepCommandTimer: null,

    // 确认激活按钮显示
    showConfirmActivationBtn: false,
    preserveConnection: false, // 是否在跳转时保留蓝牙连接

    // 密码相关
    showPasswordModal: false,
    passwordMode: '', // 'set' (第一拥有者设置) 或 'verify' (普通用户输入)
    passwordType: 'numeric', // 'numeric' 或 'gesture'
    passwordInput: '',
    gestureActive: {}, // 选中的点
    gestureOrder: {}, // 点击顺序
    gesturePath: '', // 最终手势路径 (例如 "1256")
    hasBothPasswords: false,
    showNumericOption: true,
    showGestureOption: true,
    passwordError: '',
    pendingActivationParams: null,
    showEmptyPwdWarning: false // 设置密码为空时的内嵌警告条
  },

  // 调试日志（默认关闭，避免与 4G/轮询/状态日志混杂）
  _dbgEnabled() {
    try {
      return !!wx.getStorageSync('DEBUG_DEVICE_LOG');
    } catch (e) {
      return false;
    }
  },
  _dlog(event, payload) {
    if (!this._dbgEnabled()) return;
    if (payload !== undefined) console.log(`[蓝牙激活] ${event}`, payload);
    else console.log(`[蓝牙激活] ${event}`);
  },
  _dwarn(event, payload) {
    if (!this._dbgEnabled()) return;
    if (payload !== undefined) console.warn(`[蓝牙激活] ${event}`, payload);
    else console.warn(`[蓝牙激活] ${event}`);
  },

  onLoad(options) {
    const dt = (options && options.deviceType) ? String(options.deviceType).toLowerCase() : 'ac';
    const deviceType = (dt === 'bms' || dt === 'lithium' || dt === 'lidian') ? 'bms' : 'ac';
    const deviceTypeText = deviceType === 'bms' ? '锂电' : '空调';
    this.setData({ deviceType, deviceTypeText });
    try {
      wx.setNavigationBarTitle({ title: `${deviceTypeText}-蓝牙连接` });
    } catch (e) { /* ignore */ }
    this._dlog('页面加载', { deviceType });
    setTimeout(() => {
      this.startBluetoothDiscovery();
    }, 500);

    // 监听全局蓝牙连接断开
    wx.onBLEConnectionStateChange((res) => {
      this._dlog(`连接状态变更 ${res.connected ? 'connected' : 'disconnected'}`, { deviceId: res.deviceId });
      if (!res.connected && this.data.connectedDeviceId === res.deviceId) {
        wx.showToast({ title: '设备已断开', icon: 'none' });
        this.clearConnectionStates();
      }
    });
  },

  onHide() {
    if (this.data.preserveConnection) {
      this._dlog('页面隐藏：保留蓝牙连接');
      return;
    }
    // 页面隐藏时（如 switchTab 返回首页）必须清理
    this.stopSearch();
    this.stopBeepCommand();
    this.stopBluetoothDataListener();
    app.globalData.isBluetoothConnected = false;
    app.globalData.bleDeviceId = '';
    app.globalData.bleServiceId = '';
    app.globalData.bleWriteCharId = '';
  },

  onUnload() {
    if (this.data.preserveConnection) {
      this._dlog('页面卸载：保留蓝牙适配器');
      return;
    }
    // 页面卸载时清理蓝牙资源
    this.stopSearch();
    this.stopBeepCommand();
    this.stopBluetoothDataListener();
    app.globalData.isBluetoothConnected = false;
    app.globalData.bleDeviceId = '';
    app.globalData.bleServiceId = '';
    app.globalData.bleWriteCharId = '';
    if (this.data.isBluetoothConnected && this.data.connectedDevice) {
      wx.closeBLEConnection({
        deviceId: this.data.connectedDevice.deviceId
      });
    }
    wx.closeBluetoothAdapter();
  },

  // ==================== 蓝牙搜索功能 ====================

  startBluetoothDiscovery() {
    if (this.data.isSearchingBluetooth) return;

    this.setData({
      isSearchingBluetooth: true,
      bluetoothSearchTimer: 30,
      bluetoothDevices: []
    });

    // 先检查蓝牙状态
    wx.getBluetoothAdapterState({
      success: (res) => {
        this._dlog('蓝牙适配器状态', res);
        if (!res.available) {
          wx.showModal({
            title: '手机蓝牙未开启',
            content: '请先在手机设置中开启蓝牙功能',
            showCancel: false,
            confirmText: '知道了'
          });
          this.setData({ isSearchingBluetooth: false });
          return;
        }

        if (!res.discovering) {
          this.initBluetoothAdapter();
        } else {
          this.startSearch();
        }
      },
      fail: (err) => {
        this._dlog('获取蓝牙状态失败，尝试初始化', err);
        this.initBluetoothAdapter();
      }
    });

    // 搜索倒计时
    this.searchCountdown = setInterval(() => {
      if (this.data.bluetoothSearchTimer > 0) {
        this.setData({ bluetoothSearchTimer: this.data.bluetoothSearchTimer - 1 });
      } else {
        this.stopSearch();
      }
    }, 1000);
  },

  initBluetoothAdapter() {
    wx.openBluetoothAdapter({
      success: (res) => {
        this._dlog('蓝牙模块初始化成功');
        this.startSearch();
      },
      fail: (err) => {
        console.error('[蓝牙激活] 蓝牙初始化失败', err);
        this.setData({ isSearchingBluetooth: false });
        wx.showModal({
          title: '授权提示',
          content: '扫描设备需要您的蓝牙权限，请点击“去授权”手动开启或检查手机蓝牙是否打开',
          confirmText: '去授权',
          success: (res) => {
            if (res.confirm) {
              wx.openSetting({
                success: (settingRes) => {
                  if (settingRes.authSetting['scope.bluetooth']) {
                    wx.showToast({ title: '授权成功，请重试', icon: 'none' });
                  } else {
                    wx.showToast({ title: '授权未开启', icon: 'none' });
                  }
                }
              });
            } else {
              wx.showToast({ title: '您取消了授权', icon: 'none' });
            }
          }
        });
      }
    });
  },

  startSearch() {
    function filterFunc(d) {
      if ((d.name || d.localName) && d.name !== '未知设备') {
        const deviceName = (d.name || d.localName || '').toUpperCase();
        if (deviceName.includes('颐尔福空调')) {
          return true;
        }

        if (d.advertisServiceUUIDs && d.advertisServiceUUIDs.length > 0) {
          for (let i = 0; i < d.advertisServiceUUIDs.length; i++) {
            const uuid = d.advertisServiceUUIDs[i];
            if (uuid.slice(0, 8) === "0000FFE0" || uuid.slice(0, 8) === "0000FFE7") {
              return true;
            }
          }
        }
      }
      return false;
    }

    wx.startBluetoothDevicesDiscovery({
      allowDuplicatesKey: false,
      success: (res) => {
        this._dlog('开始搜索蓝牙设备');
        wx.onBluetoothDeviceFound((res) => {
          const newDevices = res.devices.filter(filterFunc);
          if (newDevices.length > 0) {
            let list = this.data.bluetoothDevices;
            newDevices.forEach(device => {
              const existingIndex = list.findIndex(d => d.deviceId === device.deviceId);
              if (existingIndex === -1) {
                this._dlog('发现设备', { name: device.name || device.localName, deviceId: device.deviceId, RSSI: device.RSSI });
                // 保存RSSI信号强度
                device.rssi = device.RSSI || 0;
                list.push(device);
              } else {
                // 更新已存在设备的RSSI
                list[existingIndex].rssi = device.RSSI || list[existingIndex].rssi || 0;
              }
            });
            // 按信号强度排序（RSSI越大信号越好）
            list.sort((a, b) => (b.rssi || 0) - (a.rssi || 0));
            this.setData({ bluetoothDevices: list });
          }
        });
      },
      fail: (err) => {
        console.error('[蓝牙激活] 搜索蓝牙设备失败', err);
      }
    });
  },

  stopSearch() {
    if (this.searchCountdown) {
      clearInterval(this.searchCountdown);
      this.searchCountdown = null;
    }

    wx.stopBluetoothDevicesDiscovery({
      success: (res) => {
        this._dlog('停止蓝牙设备发现');
      }
    });
    wx.offBluetoothDeviceFound();
    this.setData({ isSearchingBluetooth: false });
  },

  manualRefreshBluetooth() {
    this.stopSearch();
    wx.closeBluetoothAdapter();
    this.startBluetoothDiscovery();
  },

  connectToBluetooth(e) {
    const deviceId = e.currentTarget.dataset.id;
    const device = this.data.bluetoothDevices.find(d => d.deviceId === deviceId);

    // 如果点击的是已连接的设备，断开连接
    if (this.data.connectedDeviceId === deviceId) {
      this.disconnectDevice(deviceId);
      return;
    }

    // 如果已有连接，先断开旧连接
    if (this.data.isBluetoothConnected && this.data.connectedDevice) {
      this.stopBeepCommand();
      this.stopBluetoothDataListener();
      wx.closeBLEConnection({
        deviceId: this.data.connectedDevice.deviceId,
        success: () => {
          this._dlog('已断开旧连接');
          // 清理所有状态
          this.setData({
            isBluetoothConnected: false,
            connectedDevice: null,
            connectedDeviceId: null,
            showConfirmActivationBtn: false,
            serviceId: '',
            characteristicId: ''
          });
          // 清理全局状态
          app.globalData.isBluetoothConnected = false;
          app.globalData.bleDeviceId = '';
          app.globalData.bleServiceId = '';
          app.globalData.bleWriteCharId = '';
          // 连接新设备
          this._executeBTConnect(device);
        },
        fail: (err) => {
          console.error('[蓝牙激活] 断开旧连接失败', err);
          // 即使断开失败也尝试连接新设备
          this.clearConnectionStates();
          this._executeBTConnect(device);
        }
      });
    } else {
      // 直接连接新设备
      if (device) {
        this._dlog('开始连接蓝牙设备', { name: device.name || device.localName, deviceId: device.deviceId });
        this._executeBTConnect(device);
      }
    }
  },

  /**
   * 断开指定设备连接
   */
  disconnectDevice(deviceId) {
    wx.showLoading({ title: '正在断开...', mask: true });
    wx.closeBLEConnection({
      deviceId,
      success: () => {
        this._dlog('手动断开成功', { deviceId });
        wx.showToast({ title: '连接已断开', icon: 'none' });
        this.clearConnectionStates();
      },
      fail: (err) => {
        console.error('[蓝牙激活] 断开失败', err);
        this.clearConnectionStates();
      },
      complete: () => {
        wx.hideLoading();
      }
    });
  },

  /**
   * 清理所有连接相关的 UI 和数据状态
   */
  clearConnectionStates() {
    this.stopBeepCommand();
    this.stopBluetoothDataListener();

    this.setData({
      isBluetoothConnected: false,
      connectedDevice: null,
      connectedDeviceId: null,
      showConfirmActivationBtn: false,
      serviceId: '',
      characteristicId: '',
      // 重置激活相关的挂起参数
      pendingActivationParams: null
    });

    // 清理全局状态
    app.globalData.isBluetoothConnected = false;
    app.globalData.bleDeviceId = '';
    app.globalData.bleServiceId = '';
    app.globalData.bleWriteCharId = '';
  },

  // ==================== 蓝牙连接功能 ====================

  _executeBTConnect(device) {
    const deviceId = device.deviceId;

    wx.showLoading({ title: '正在初始化蓝牙...', mask: true });

    // 先检查蓝牙状态
    wx.getBluetoothAdapterState({
      success: (res) => {
        this._dlog('蓝牙适配器状态', res);
        if (!res.available) {
          wx.hideLoading();
          wx.showModal({
            title: '手机蓝牙未开启',
            content: '请先在手机设置中开启蓝牙功能后重试',
            showCancel: false,
            confirmText: '知道了'
          });
          return;
        }

        // 蓝牙已开启，继续连接
        this.proceedBLEConnection(deviceId, device);
      },
      fail: (err) => {
        this._dlog('获取蓝牙状态失败，尝试继续', err);
        this.proceedBLEConnection(deviceId, device);
      }
    });
  },

  proceedBLEConnection(deviceId, device) {
    wx.openBluetoothAdapter({
      success: (res) => {
        this._dlog('蓝牙适配器初始化成功');
        this.stopSearch();
        this._startBLEConnection(deviceId, device);
      },
      fail: (err) => {
        console.error('[蓝牙激活] 蓝牙初始化失败', err);
        wx.hideLoading();

        wx.showModal({
          title: '授权提示',
          content: '连接设备需要您的蓝牙权限，请点击“去授权”手动开启或检查手机蓝牙是否打开',
          confirmText: '去授权',
          success: (res) => {
            if (res.confirm) {
              wx.openSetting({
                success: (settingRes) => {
                  if (settingRes.authSetting['scope.bluetooth']) {
                    wx.showToast({ title: '授权成功，请重试', icon: 'none' });
                  } else {
                    wx.showToast({ title: '授权未开启', icon: 'none' });
                  }
                }
              });
            } else {
              wx.showToast({ title: '您取消了授权', icon: 'none' });
            }
          }
        });
      }
    });
  },

  _startBLEConnection(deviceId, device) {
    wx.showLoading({ title: '正在连接设备...', mask: true });

    // 设置连接超时（15秒）
    const connectionTimeout = setTimeout(() => {
      wx.hideLoading();
      wx.closeBLEConnection({ deviceId });

      wx.showModal({
        title: '连接超时',
        content: '未检测到蓝牙信号，请检查：\n1. 设备是否已通电\n2. 设备是否在信号范围内\n3. 设备蓝牙功能是否正常',
        showCancel: true,
        cancelText: '取消',
        confirmText: '重试',
        success: (res) => {
          if (res.confirm) {
            // 用户点击重试
            this._executeBTConnect(device);
          }
        }
      });
    }, 15000);

    wx.createBLEConnection({
      deviceId,
      timeout: 15000, // 设置15秒超时
      success: (res) => {
        clearTimeout(connectionTimeout); // 清除超时计时器
        this._dlog('蓝牙连接成功', { deviceId, name: device && (device.name || device.localName) });

        if (device && device.advertisData) this._dlog('广播包存在', { len: device.advertisData.byteLength });

        this.setData({
          connectedDevice: device,
          connectedDeviceId: deviceId,
          isBluetoothConnected: true
        });

        app.globalData.bleDeviceId = deviceId;
        app.globalData.isBluetoothConnected = true;

        wx.showToast({ title: '连接成功', icon: 'success' });

        this.getBLEServices(deviceId);
      },
      fail: (err) => {
        clearTimeout(connectionTimeout); // 清除超时计时器
        console.error('[蓝牙激活] 蓝牙连接失败', err);
        wx.hideLoading();

        // 根据错误码给出具体提示
        let errorTitle = '连接失败';
        let errorContent = '';

        if (err.errCode === 10003) {
          errorTitle = '连接失败';
          errorContent = '未检测到蓝牙信号，可能原因：\n1. 设备未通电\n2. 设备距离过远\n3. 蓝牙模块异常';
        } else if (err.errCode === 10012) {
          errorTitle = '连接超时';
          errorContent = '连接设备超时，请检查：\n1. 设备是否已通电\n2. 设备是否在附近\n3. 其他设备是否正在连接此设备';
        } else if (err.errCode === 10002) {
          errorTitle = '设备不存在';
          errorContent = '未找到该蓝牙设备，请确认：\n1. 设备是否已通电\n2. 重新搜索设备';
        } else {
          errorContent = `错误代码：${err.errCode}\n未检测到蓝牙信号，请检查设备是否通电`;
        }

        wx.showModal({
          title: errorTitle,
          content: errorContent,
          showCancel: true,
          cancelText: '取消',
          confirmText: '重试',
          success: (res) => {
            if (res.confirm) {
              // 用户点击重试
              this._executeBTConnect(device);
            }
          }
        });
      },
      complete: () => {
        wx.hideLoading();
      }
    });
  },

  getBLEServices(deviceId) {
    wx.getBLEDeviceServices({
      deviceId,
      success: (res) => {
        this._dlog('获取服务列表成功', { count: res.services.length });
        if (res.services.length > 0) {
          const serviceId = res.services[1] ? res.services[1].uuid : res.services[0].uuid;
          this.setData({ serviceId });
          app.globalData.bleServiceId = serviceId;
          this.getBLECharacteristics(deviceId, serviceId);
        }
      }
    });
  },

  getBLECharacteristics(deviceId, serviceId) {
    wx.getBLEDeviceCharacteristics({
      deviceId,
      serviceId,
      success: (res) => {
        this._dlog('获取特征值成功', { count: res.characteristics.length });
        const writeChar = res.characteristics.find(c => c.properties.write);
        if (writeChar) {
          this.setData({ characteristicId: writeChar.uuid });
          app.globalData.bleWriteCharId = writeChar.uuid;
        }

        wx.showToast({
          title: '蓝牙连接成功！',
          icon: 'success'
        });

        this.startBluetoothDataListener();

        // 连接成功后，开始每2秒发送蜂鸣器指令，并显示确认激活按钮
        this.startBeepCommand();
        this.setData({
          showConfirmActivationBtn: true
        });
      }
    });
  },

  startBluetoothDataListener() {
    wx.notifyBLECharacteristicValueChange({
      deviceId: this.data.connectedDevice.deviceId,
      serviceId: this.data.serviceId,
      characteristicId: this.data.characteristicId,
      state: true,
      success: () => {
        this._dlog('开始监听蓝牙数据');
        wx.onBLECharacteristicValueChange((res) => {
          this._dlog('收到蓝牙数据', { byteLength: res.value && res.value.byteLength });
        });
      },
      fail: (err) => {
        console.error('[蓝牙激活] 开启监听失败', err);
      }
    });
  },

  stopBluetoothDataListener() {
    if (this.data.connectedDevice && this.data.serviceId && this.data.characteristicId) {
      wx.notifyBLECharacteristicValueChange({
        deviceId: this.data.connectedDevice.deviceId,
        serviceId: this.data.serviceId,
        characteristicId: this.data.characteristicId,
        state: false
      });
      wx.offBLECharacteristicValueChange();
    }
  },

  // ==================== 蜂鸣器指令功能 ====================

  /**
   * 发送蜂鸣器指令
   * 指令：AA F1 02 13 00 00 36 00 00 00 00 19
   */
  sendBeepCommand() {
    if (!this.data.isBluetoothConnected || !this.data.connectedDevice) {
      return;
    }

    const buffer = new ArrayBuffer(12);
    const dataView = new DataView(buffer);

    // 固定指令：AA F1 02 13 00 00 36 00 00 00 00 19
    dataView.setUint8(0, 0xAA);
    dataView.setUint8(1, 0xF1);
    dataView.setUint8(2, 0x02);
    dataView.setUint8(3, 0x13);
    dataView.setUint8(4, 0x00);
    dataView.setUint8(5, 0x00);
    dataView.setUint8(6, 0x36);
    dataView.setUint8(7, 0x00);
    dataView.setUint8(8, 0x00);
    dataView.setUint8(9, 0x00);
    dataView.setUint8(10, 0x00);
    dataView.setUint8(11, 0x19);

    wx.writeBLECharacteristicValue({
      deviceId: this.data.connectedDevice.deviceId,
      serviceId: this.data.serviceId,
      characteristicId: this.data.characteristicId,
      value: buffer,
      success: () => {
        this._dlog('蜂鸣器指令发送成功');
      },
      fail: (err) => {
        console.error('[蓝牙激活] 蜂鸣器指令发送失败', err);
      }
    });
  },

  /**
   * 开始每1秒发送蜂鸣器指令
   */
  startBeepCommand() {
    this.stopBeepCommand(); // 先停止之前的定时器
    // 立即发送一次
    this.sendBeepCommand();
    // 每1秒发送一次
    this.data.beepCommandTimer = setInterval(() => {
      this.sendBeepCommand();
    }, 1000);
  },

  /**
   * 停止蜂鸣器指令
   */
  stopBeepCommand() {
    if (this.data.beepCommandTimer) {
      clearInterval(this.data.beepCommandTimer);
      this.data.beepCommandTimer = null;
    }
  },

  // ==================== 输入处理 ====================

  /**
   * 校验 SN 码格式：6位数字 + MO + 14位数字，共22位
   * 例：123456MO12345678901234
   */
  _validateSn(sn) {
    if (!sn) return '';
    if (!/^\d{6}MO\d{14}$/.test(sn)) {
      return 'SN格式应为：6位数字+MO+14位数字';
    }
    return '';
  },

  // 输入SN码（实时格式校验）
  onSnInput(e) {
    const val = e.detail.value;
    this.setData({
      activationSn: val,
      snError: this._validateSn(val)
    });
  },

  // 扫描SN码
  onScanSnCode() {
    wx.scanCode({
      success: (res) => {
        this._dlog('扫描成功', res.result);
        const val = res.result;
        this.setData({
          activationSn: val,
          snError: this._validateSn(val)
        });
      },
      fail: (err) => {
        if (!err.errMsg.includes('cancel')) {
          wx.showToast({ title: '扫码失败', icon: 'none' });
        }
      }
    });
  },

  // ==================== 激活相关功能 ====================

  /**
   * 发送激活指令（第一步）
   * 指令：AA F1 02 93 00 00 A9 00 00 00 00 26
   */
  sendActivationCommand(device) {
    const buffer = new ArrayBuffer(12);
    const dataView = new DataView(buffer);

    // 固定指令：AA F1 02 93 00 00 A9 00 00 00 00 26
    dataView.setUint8(0, 0xAA);
    dataView.setUint8(1, 0xF1);
    dataView.setUint8(2, 0x02);
    dataView.setUint8(3, 0x93);
    dataView.setUint8(4, 0x00);
    dataView.setUint8(5, 0x00);
    dataView.setUint8(6, 0xA9);
    dataView.setUint8(7, 0x00);
    dataView.setUint8(8, 0x00);
    dataView.setUint8(9, 0x00);
    dataView.setUint8(10, 0x00);
    dataView.setUint8(11, 0x26);

    let hexStr = "";
    for (let i = 0; i < dataView.byteLength; i++) {
      let b = dataView.getUint8(i).toString(16).toUpperCase();
      hexStr += (b.length === 1 ? "0" + b : b) + " ";
    }
    this._dlog('发送激活指令（第一步）', hexStr);

    return new Promise((resolve, reject) => {
      wx.writeBLECharacteristicValue({
        deviceId: device.deviceId,
        serviceId: this.data.serviceId,
        characteristicId: this.data.characteristicId,
        value: buffer,
        success: () => {
          this._dlog('激活指令发送成功');
          resolve();
        },
        fail: (err) => {
          console.error('[蓝牙激活] 激活指令发送失败', err);
          reject(err);
        }
      });
    });
  },

  /**
   * 发送关机指令（第二步）
   * 指令：AA F1 02 00 00 00 A9 00 00 00 00 B9
   */
  sendShutdownCommand(device) {
    const buffer = new ArrayBuffer(12);
    const dataView = new DataView(buffer);

    // 固定指令：AA F1 02 00 00 00 A9 00 00 00 00 B9
    dataView.setUint8(0, 0xAA);
    dataView.setUint8(1, 0xF1);
    dataView.setUint8(2, 0x02);
    dataView.setUint8(3, 0x00);
    dataView.setUint8(4, 0x00);
    dataView.setUint8(5, 0x00);
    dataView.setUint8(6, 0xA9);
    dataView.setUint8(7, 0x00);
    dataView.setUint8(8, 0x00);
    dataView.setUint8(9, 0x00);
    dataView.setUint8(10, 0x00);
    dataView.setUint8(11, 0xB9);

    let hexStr = "";
    for (let i = 0; i < dataView.byteLength; i++) {
      let b = dataView.getUint8(i).toString(16).toUpperCase();
      hexStr += (b.length === 1 ? "0" + b : b) + " ";
    }
    this._dlog('发送关机指令（第二步）', hexStr);

    return new Promise((resolve, reject) => {
      wx.writeBLECharacteristicValue({
        deviceId: device.deviceId,
        serviceId: this.data.serviceId,
        characteristicId: this.data.characteristicId,
        value: buffer,
        success: () => {
          this._dlog('关机指令发送成功');
          resolve();
        },
        fail: (err) => {
          console.error('[蓝牙激活] 关机指令发送失败', err);
          reject(err);
        }
      });
    });
  },

  /**
   * 等待并接收设备回复
   */
  waitForDeviceReply(timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      let hasReply = false;
      const timer = setTimeout(() => {
        if (!hasReply) {
          this._dwarn('等待设备回复超时');
          reject(new Error('等待设备回复超时'));
        }
      }, timeoutMs);

      const onValueChange = (res) => {
        if (!hasReply) {
          hasReply = true;
          clearTimeout(timer);

          const buffer = res.value;
          const dataView = new DataView(buffer);
          let hexStr = "";
          for (let i = 0; i < dataView.byteLength; i++) {
            let b = dataView.getUint8(i).toString(16).toUpperCase();
            hexStr += (b.length === 1 ? "0" + b : b) + " ";
          }
          this._dlog('收到设备回复', hexStr);

          wx.offBLECharacteristicValueChange(onValueChange);
          resolve(res);
        }
      };

      wx.onBLECharacteristicValueChange(onValueChange);
    });
  },

  /**
   * 确认激活 (触发检查和密码流程)
   */
  async confirmActivation() {
    this._dlog('开始执行激活流程');
    if (!this.data.activationSn) {
      wx.showToast({ title: '请输入设备SN码', icon: 'none' });
      return;
    }
    // 格式校验：6位数字 + MO + 14位数字
    const snErr = this._validateSn(this.data.activationSn);
    if (snErr) {
      this.setData({ snError: snErr });
      wx.showToast({ title: snErr, icon: 'none', duration: 2500 });
      return;
    }

    const device = this.data.connectedDevice;
    if (!device) {
      wx.showToast({ title: '蓝牙连接已断开，请重连', icon: 'none' });
      return;
    }

    this.stopBeepCommand();
    wx.showLoading({ title: '检测激活状态...', mask: true });

    try {
      // 获取定位
      let location;
      try {
        location = await getSafeLocation({ type: 'gcj02' });
      } catch (e) {
        throw new Error('请授权位置信息以便记录激活地点');
      }

      // 1. 检查绑定记录
      this._dlog('检查绑定记录', { sn: this.data.activationSn });
      // 获取真实的 MAC 地址 (适配 iOS/Android)
      const deviceMac = this.getDeviceMac(device);
      const bName = device.name || device.localName || ''; // 获取蓝牙的 name 字段
      this._dlog('设备信息', { bName, deviceMac });

      const checkRes = await deviceApi.checkBluetoothBinding(this.data.activationSn, bName, deviceMac);
      this._dlog('检查记录返回', checkRes);
      wx.hideLoading();

      const params = {
        sn: this.data.activationSn,
        longitude: location.longitude,
        latitude: location.latitude,
        btName: bName, // btName 传入蓝牙 Name 字段
        mac: deviceMac, // 额外传入真实 MAC 地址
        deviceName: bName // 记录设备显示名称
      };

      if (checkRes && (checkRes.code === 0 || checkRes.code === 200)) {
        const data = checkRes.data || {};
        const { hasBinding, isOwner, snCorrect, hasOwnerRecord } = data;

        // 场景 A: 当前用户已绑定过该设备
        // if (hasBinding && isOwner) {
        //   wx.showToast({ title: '该设备您已绑定过', icon: 'none', duration: 3000 });
        //   return;
        // }

        // 定义校验密码并打开弹窗的内部函数

        // 其他异常情况 (如 SN 不正确)
        if (!snCorrect && hasBinding) {
          wx.showToast({ title: '匹配记录SN不一致，请核对', icon: 'none', duration: 2500 });
          return;
        }
        const checkAndShowVerify = async () => {
          wx.showLoading({ title: '查询安全设置...', mask: true });
          const existRes = await deviceApi.checkPasswordExistence(this.data.activationSn, bName, deviceMac);
          wx.hideLoading();

          if (existRes && (existRes.code === 0 || existRes.code === 200)) {
            const pwdData = existRes.data || {};
            const hasNum = !!pwdData.hasNumericPassword;
            const hasGes = !!pwdData.hasGesturePassword;

            if (hasNum || hasGes) {
              this.setData({
                showPasswordModal: true,
                passwordMode: 'verify',
                passwordType: hasGes && !hasNum ? 'gesture' : 'numeric',
                hasBothPasswords: hasNum && hasGes,
                showNumericOption: hasNum,
                showGestureOption: hasGes,
                passwordInput: '',
                gestureActive: {},
                gesturePath: '',
                passwordError: '',
                pendingActivationParams: { ...params, isOwner: 0 } // 需要输入密码的用户设置为非拥有者
              }, () => {
                if (this.data.passwordType === 'gesture') {
                  setTimeout(() => {
                    this.initGestureDots();
                  }, 300);
                }
              });
            } else {
              // 密码不存在，直接激活
              this.executeFinalActivation({ ...params, isOwner: 0 });
            }
          } else {
            throw new Error(existRes ? existRes.msg : '查询密码状态失败');
          }
        };

        // 场景 B: 存在绑定记录但不是本人，且输入 SN 正确
        if (hasBinding && !isOwner && snCorrect) {
          await checkAndShowVerify();
          return;
        }

        // 场景 C: 无绑定记录
        if (!hasBinding) {
          if (hasOwnerRecord) {
            // 该设备已有其他拥有者，进行验证
            await checkAndShowVerify();
          } else {
            // 该设备无任何拥有者，进行设置
            this.setData({
              showPasswordModal: true,
              passwordMode: 'set',
              passwordType: 'numeric',
              hasBothPasswords: true,
              showNumericOption: true,
              showGestureOption: true,
              passwordInput: '',
              gestureActive: {},
              gesturePath: '',
              passwordError: '',
              pendingActivationParams: { ...params, isOwner: 1 } // 设置密码的用户认定为拥有者
            });
          }
          return;
        }



        // 兜底直接激活 (此时 hasBinding 为 false 且无 hasOwnerRecord)
        this.executeFinalActivation(params);
      } else {
        throw new Error(checkRes ? checkRes.msg : '检查状态失败，请重试');
      }
    } catch (error) {
      wx.hideLoading();
      wx.showToast({
        title: error.message || '操作失败',
        icon: 'none',
        duration: 2000
      });
    }
  },

  /**
   * 切换密码类型 (数字/手势)
   */
  switchPasswordType(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({
      passwordType: type,
      passwordInput: '',
      gestureActive: {},
      gestureOrder: {},
      gesturePath: '',
      passwordError: ''
    }, () => {
      if (type === 'gesture') {
        setTimeout(() => {
          this.initGestureDots();
        }, 100);
      }
    });
  },

  /**
   * 初始化手势点坐标
   */
  initGestureDots() {
    const query = wx.createSelectorQuery().in(this);
    query.select('#gestureBoard').boundingClientRect();
    query.selectAll('.gesture-dot-item').boundingClientRect(); // 使用格子容器计算中心，不受 dot-inner 阴影或缩放影响
    query.select('.dot-inner').boundingClientRect();
    query.exec((res) => {
      if (res[0] && res[1] && res[1].length > 0) {
        const board = res[0];
        const dotItems = res[1];
        const sampleDot = res[2] || { width: 40 }; // 兜底

        this.gestureBoard = board;
        this.dotsData = dotItems.map((item, index) => ({
          id: index + 1,
          centerX: item.left + item.width / 2 - board.left,
          centerY: item.top + item.height / 2 - board.top,
          radius: item.width * 0.4 // 提高判定灵敏度，使用格子宽度的40%作为判定半径
        }));
        this._dlog('手势初始化点位完成', { count: this.dotsData.length });
      }
    });
  },

  onGestureTouchStart(e) {
    if (this.data.passwordMode === 'verify' && this.data.gesturePath) {
      this.resetGesture();
    }
    this.processGestureTouch(e.touches[0]);
  },

  onGestureTouchMove(e) {
    this.processGestureTouch(e.touches[0]);
  },

  onGestureTouchEnd() {
    this.drawGesture(null); // 清除最后的浮动线
  },

  processGestureTouch(touch) {
    if (!this.dotsData) return;

    const x = touch.clientX - this.gestureBoard.left;
    const y = touch.clientY - this.gestureBoard.top;

    // 检测是否触碰了某个圆点
    const hitDot = this.dotsData.find(dot => {
      const distance = Math.sqrt(Math.pow(x - dot.centerX, 2) + Math.pow(y - dot.centerY, 2));
      return distance < dot.radius; // 判定范围与实际显示的点大小保持一致
    });

    if (hitDot && !this.data.gestureActive[hitDot.id]) {
      const { gesturePath } = this.data;
      const newPath = gesturePath + hitDot.id;

      this.setData({
        [`gestureActive.${hitDot.id}`]: true,
        gesturePath: newPath,
        passwordError: ''
      });

      // 触感反馈
      wx.vibrateShort({ type: 'light' });
    }

    this.drawGesture({ x, y });
  },

  /**
   * 绘制手势路径
   */
  drawGesture(currentPos) {
    if (!this.dotsData) return;
    const ctx = wx.createCanvasContext('gestureCanvas', this);
    const { gesturePath } = this.data;

    // 清除画布 - 微信 context.draw(false) 默认清空
    if (gesturePath.length === 0 && !currentPos) {
      ctx.draw();
      return;
    }

    if (gesturePath.length > 0) {
      ctx.setStrokeStyle('#1890ff');
      ctx.setLineWidth(3);
      ctx.setLineCap('round');
      ctx.setLineJoin('round');

      ctx.beginPath();
      for (let i = 0; i < gesturePath.length; i++) {
        const dotId = parseInt(gesturePath[i]);
        const dot = this.dotsData[dotId - 1];
        if (i === 0) {
          ctx.moveTo(dot.centerX, dot.centerY);
        } else {
          ctx.lineTo(dot.centerX, dot.centerY);
        }
      }

      if (currentPos) {
        const lastDotId = parseInt(gesturePath[gesturePath.length - 1]);
        const lastDot = this.dotsData[lastDotId - 1];
        ctx.moveTo(lastDot.centerX, lastDot.centerY);
        ctx.lineTo(currentPos.x, currentPos.y);
      }
      ctx.stroke();
    }
    ctx.draw();
  },

  /**
   * 重置手势
   */
  resetGesture() {
    this.setData({
      gestureActive: {},
      gestureOrder: {},
      gesturePath: '',
      passwordError: ''
    });
    this.drawGesture(null);
  },

  /**
   * 提交密码 (设置或验证)
   * 若 set 模式下密码为空，展示弹窗内嵌警告条，避免 wx.showModal 被 catchtouchmove 拦截
   */
  async submitPassword() {
    const { passwordInput, passwordMode, passwordType, gesturePath, pendingActivationParams } = this.data;
    const finalParams = { ...pendingActivationParams };

    if (passwordType === 'numeric') {
      if (passwordInput) {
        if (passwordInput.length < 6 || passwordInput.length > 11) {
          wx.showToast({ title: '密码应为6-11位数字', icon: 'none' });
          return;
        }
        if (!/^\d+$/.test(passwordInput)) {
          wx.showToast({ title: '密码仅支持数字', icon: 'none' });
          return;
        }
      } else if (passwordMode === 'verify') {
        wx.showToast({ title: '请输入连接密码', icon: 'none' });
        return;
      } else if (passwordMode === 'set') {
        // 设置密码为空：展示弹窗内嵌警告条，等待用户在弹窗内二次确认
        this.setData({ showEmptyPwdWarning: true });
        return;
      }
      finalParams.numericPassword = passwordInput;
    } else {
      // 手势模式
      if (!gesturePath && passwordMode === 'verify') {
        wx.showToast({ title: '请绘制手势路径', icon: 'none' });
        return;
      }
      if (!gesturePath && passwordMode === 'set') {
        // 手势设置密码为空：展示弹窗内嵌警告条
        this.setData({ showEmptyPwdWarning: true });
        return;
      }
      if (gesturePath && gesturePath.length < 3) {
        wx.showToast({ title: '手势路径过短', icon: 'none' });
        return;
      }
      // 将 "123" 格式化为 "1-2-3"
      finalParams.gesturePassword = gesturePath.split('').join('-');
    }

    finalParams.passwordType = passwordType;

    // 执行激活逻辑，如果成功则关闭弹窗
    const success = await this.executeFinalActivation(finalParams);
    if (success) {
      this.setData({
        showPasswordModal: false,
        showEmptyPwdWarning: false,
        passwordInput: '',
        gesturePath: '',
        gestureActive: {},
        passwordError: ''
      });
      this.drawGesture(null);
    }
  },

  /**
   * 用户在内嵌警告条中点击「不设置密码」，直接激活
   */
  async confirmSkipPassword() {
    const { passwordType, pendingActivationParams } = this.data;
    const finalParams = { ...pendingActivationParams };
    if (passwordType === 'numeric') {
      finalParams.numericPassword = '';
    } else {
      finalParams.gesturePassword = '';
    }
    finalParams.passwordType = passwordType;
    this.setData({ showEmptyPwdWarning: false });
    const success = await this.executeFinalActivation(finalParams);
    if (success) {
      this.setData({
        showPasswordModal: false,
        passwordInput: '',
        gesturePath: '',
        gestureActive: {},
        passwordError: ''
      });
      this.drawGesture(null);
    }
  },

  /**
   * 用户在内嵌警告条中点击「取消」，关闭警告条，重新设置密码
   */
  cancelSkipPassword() {
    this.setData({ showEmptyPwdWarning: false });
  },

  /**
   * 关闭密码弹窗
   */
  closePasswordModal() {
    this.setData({ showPasswordModal: false, passwordInput: '', passwordError: '' });
  },

  /**
   * 阻止背景滑动
   */
  preventTouchMove() {
    return;
  },

  /**
   * 密码输入处理
   */
  onPasswordInput(e) {
    this.setData({ passwordInput: e.detail.value, passwordError: '' });
  },

  /**
   * 执行最终激活逻辑
   */
  async executeFinalActivation(params) {
    wx.showLoading({ title: '正在激活...', mask: true });

    try {
      const device = this.data.connectedDevice;
      if (!device) {
        throw new Error('蓝牙连接已断开，请重连');
      }

      // 1. 调用后端激活接口
      this._dlog('调用后台激活接口', params);
      const activeRes = this.data.deviceType === 'bms'
        ? await bmsApi.activateBmsBluetooth(params)
        : await deviceApi.activateBluetoothDevice(params);

      if (!activeRes || (activeRes.code !== 0 && activeRes.code !== 200)) {
        throw new Error(activeRes.msg || activeRes.errMsg || '服务器激活失败');
      }

      // 检查具体的业务执行结果
      if (activeRes.data && (activeRes.data.success === false || activeRes.data.success === 'false')) {
        throw new Error('连接失败');
      }

      this._dlog('后台激活完成');

      // 2. 发送蓝牙开机指令
      wx.showLoading({ title: '正在初始化设备...' });
      try {
        await this.sendActivationCommand(device);
      } catch (err) {
        throw new Error('蓝牙开机指令发送失败');
      }

      await new Promise(resolve => setTimeout(resolve, 500));

      // 3. 发送蓝牙解锁指令
      try {
        await this.sendShutdownCommand(device);
      } catch (err) {
        throw new Error('蓝牙解锁指令发送失败');
      }

      await new Promise(resolve => setTimeout(resolve, 500));

      // 4. 保存到本地缓存
      const deviceNumber = params.sn.length >= 4 ? params.sn.slice(-4) : params.sn;
      const now = new Date();
      const activationDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      const bluetoothDevice = {
        id: 'bt_' + device.deviceId,
        name: device.name || device.localName || ('驻车空调' + deviceNumber),
        sn: params.sn,
        imei: device.deviceId,
        deviceId: device.deviceId,
        activationDate: activationDate,
        status: 'active',
        connectionType: 'bluetooth'
      };

      let savedBTDevices = wx.getStorageSync('savedBTDevices') || [];
      const existingIndex = savedBTDevices.findIndex(d => d.deviceId === device.deviceId || d.sn === params.sn);

      if (existingIndex === -1) {
        savedBTDevices.push(bluetoothDevice);
      } else {
        savedBTDevices[existingIndex] = bluetoothDevice;
      }

      wx.setStorageSync('savedBTDevices', savedBTDevices);
      wx.setStorageSync('selectedDeviceImei', bluetoothDevice.sn);

      wx.hideLoading();
      wx.showToast({ title: '激活成功', icon: 'success', duration: 2000 });

      setTimeout(() => {
        app.globalData.isBluetoothConnected = true;
        app.globalData.bleDeviceId = device.deviceId;
        app.globalData.bleServiceId = this.data.serviceId;
        app.globalData.bleWriteCharId = this.data.characteristicId;

        this.setData({ preserveConnection: true });
        wx.switchTab({ url: '/pages/client/remote/remote' });
      }, 2000);

      return true;

    } catch (error) {
      wx.hideLoading();
      // 使用 toast 提示错误，而不是弹窗内的小字
      wx.showToast({
        title: error.message || '激活失败',
        icon: 'none',
        duration: 2000
      });
      return false;
    }
  },

  /**
   * 断开当前连接，返回搜索界面
   */
  disconnectAndReturn() {
    // 停止蜂鸣器指令
    this.stopBeepCommand();

    // 停止搜索
    this.stopSearch();

    // 断开当前蓝牙连接
    if (this.data.isBluetoothConnected && this.data.connectedDevice) {
      this.stopBluetoothDataListener();

      wx.closeBLEConnection({
        deviceId: this.data.connectedDevice.deviceId,
        success: () => {
          this._dlog('已断开蓝牙连接');
          this.setData({
            isBluetoothConnected: false,
            connectedDevice: null,
            connectedDeviceId: null,
            showConfirmActivationBtn: false,
            serviceId: '',
            characteristicId: ''
          });

          // 清理全局蓝牙状态
          app.globalData.isBluetoothConnected = false;
          app.globalData.bleDeviceId = '';
          app.globalData.bleServiceId = '';
          app.globalData.bleWriteCharId = '';

          // 关闭蓝牙适配器，然后重新打开并搜索
          wx.closeBluetoothAdapter({
            success: () => {
              this._dlog('蓝牙适配器已关闭，准备重新搜索');
              // 清空设备列表，准备重新搜索
              this.setData({
                bluetoothDevices: []
              });
              // 延迟一下确保适配器完全关闭
              setTimeout(() => {
                this.startBluetoothDiscovery();
              }, 800);
            },
            fail: (err) => {
              console.error('[蓝牙激活] 关闭蓝牙适配器失败', err);
              // 即使关闭失败也尝试重新搜索
              this.setData({
                bluetoothDevices: []
              });
              setTimeout(() => {
                this.startBluetoothDiscovery();
              }, 500);
            }
          });
        },
        fail: (err) => {
          console.error('[蓝牙激活] 断开连接失败', err);
          // 即使断开失败，也尝试关闭适配器并重新搜索
          wx.closeBluetoothAdapter({
            success: () => {
              this.setData({
                bluetoothDevices: []
              });
              setTimeout(() => {
                this.startBluetoothDiscovery();
              }, 800);
            },
            fail: () => {
              this.setData({
                bluetoothDevices: []
              });
              setTimeout(() => {
                this.startBluetoothDiscovery();
              }, 500);
            }
          });
        }
      });
    } else {
      // 如果没有连接，直接关闭适配器并重新搜索
      wx.closeBluetoothAdapter({
        success: () => {
          this.setData({
            bluetoothDevices: []
          });
          setTimeout(() => {
            this.startBluetoothDiscovery();
          }, 800);
        },
        fail: () => {
          this.setData({
            bluetoothDevices: []
          });
          setTimeout(() => {
            this.startBluetoothDiscovery();
          }, 500);
        }
      });
    }
  },
  /**
   * 适配 iOS 获取 MAC 地址
   * Android 直接返回 deviceId (即 MAC)
   * iOS 情况复杂，通常从 advertisData (广播包) 中解析真实的 MAC
   */
  getDeviceMac(device) {
    const systemInfo = wx.getSystemInfoSync();
    if (systemInfo.platform === 'ios') {
      if (device && device.advertisData) {
        const hex = this.ab2hex(device.advertisData);
        // 大多数此类蓝牙模块将 MAC 地址放在广播包的最后 6 个字节
        if (hex.length >= 12) {
          const mac = hex.slice(-12).toUpperCase().match(/.{1,2}/g).join(':');
          this._dlog('iOS 解析 MAC', mac);
          return mac;
        }
      }
      this._dwarn('iOS 未解析到 MAC，使用 UUID');
      return device.deviceId; // 兜底返回 UUID
    }
    // Android 平台 deviceId 即为 MAC
    return device.deviceId;
  },

  /**
   * ArrayBuffer 转 16 进制字符串工具方法
   */
  ab2hex(buffer) {
    const hexArr = Array.prototype.map.call(
      new Uint8Array(buffer),
      function (bit) {
        return ('00' + bit.toString(16)).slice(-2);
      }
    );
    return hexArr.join('');
  },

  // 播放操作指导视频
  async onPlayGuideVideo() {
    wx.showLoading({ title: '加载中...' });

    try {
      const res = await repairApi.getManualList({
        code: '操作指南',
        title: '蓝牙'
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
});
