// pages/client/activate/bluetooth-connect.js
const app = getApp();

Page({
  data: {
    // 激活相关参数
    activationSn: '',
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
    showConfirmActivationBtn: false
  },

  onLoad() {
    console.log('[蓝牙激活] 页面加载');
    
    // 从全局变量读取激活参数
    const activationParams = app.globalData.activationParams;
    if (activationParams && activationParams.activationMode) {
      console.log('[蓝牙激活] 读取激活参数:', activationParams);
      this.setData({
        activationSn: activationParams.sn || '',
        activationLocation: {
          latitude: parseFloat(activationParams.latitude) || 0,
          longitude: parseFloat(activationParams.longitude) || 0
        }
      });
      
      // 清除全局变量
      app.globalData.activationParams = null;
      
      // 自动开始搜索蓝牙设备
      setTimeout(() => {
        this.startBluetoothDiscovery();
      }, 500);
    } else {
      console.error('[蓝牙激活] 未找到激活参数，返回上一页');
      wx.showToast({
        title: '参数错误',
        icon: 'none'
      });
      setTimeout(() => {
        wx.navigateBack();
      }, 1500);
    }
  },

  onUnload() {
    // 页面卸载时清理蓝牙资源
    this.stopSearch();
    this.stopBeepCommand(); // 停止蜂鸣器指令
    if (this.data.isBluetoothConnected && this.data.connectedDevice) {
      this.stopBluetoothDataListener();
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
        console.log('[蓝牙激活] 蓝牙适配器状态:', res);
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
        console.log('[蓝牙激活] 获取蓝牙状态失败，尝试初始化:', err);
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
        console.log('[蓝牙激活] 蓝牙模块初始化成功');
        this.startSearch();
      },
      fail: (err) => {
        console.error('[蓝牙激活] 蓝牙初始化失败', err);
        let errorMsg = '请开启手机蓝牙';
        
        if (err.errCode === 10001) {
          errorMsg = '手机蓝牙未开启，请在设置中打开蓝牙';
        } else if (err.errCode === 10002) {
          errorMsg = '没有找到指定设备';
        } else if (err.errCode === 10003) {
          errorMsg = '连接失败';
        } else if (err.errCode === 10004) {
          errorMsg = '没有找到指定服务';
        } else if (err.errCode === 10005) {
          errorMsg = '没有找到指定特征值';
        } else if (err.errCode === 10006) {
          errorMsg = '当前连接已断开';
        } else if (err.errCode === 10007) {
          errorMsg = '当前特征值不支持此操作';
        } else if (err.errCode === 10008) {
          errorMsg = '其余所有系统上报的异常';
        } else if (err.errCode === 10009) {
          errorMsg = 'Android 系统特有，系统版本低于 4.3 不支持BLE';
        }
        
        wx.showModal({
          title: '蓝牙初始化失败',
          content: errorMsg,
          showCancel: false,
          confirmText: '知道了'
        });
        this.setData({ isSearchingBluetooth: false });
      }
    });
  },

  startSearch() {
    function filterFunc(d) {
      if ((d.name || d.localName) && d.name !== '未知设备') {
        const deviceName = (d.name || d.localName || '').toUpperCase();
        if (deviceName.includes('颐尔福空调_')) {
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
        console.log('[蓝牙激活] 开始搜索蓝牙设备');
        wx.onBluetoothDeviceFound((res) => {
          const newDevices = res.devices.filter(filterFunc);
          if (newDevices.length > 0) {
            let list = this.data.bluetoothDevices;
            newDevices.forEach(device => {
              const existingIndex = list.findIndex(d => d.deviceId === device.deviceId);
              if (existingIndex === -1) {
                console.log("[蓝牙激活] 发现设备:", device);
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
        console.log("[蓝牙激活] 停止蓝牙设备发现");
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
    
    // 如果点击的是已连接的设备，不重复连接
    if (this.data.connectedDeviceId === deviceId) {
      return;
    }
    
    // 如果已有连接，先断开旧连接
    if (this.data.isBluetoothConnected && this.data.connectedDevice) {
      this.stopBeepCommand();
      this.stopBluetoothDataListener();
      wx.closeBLEConnection({
        deviceId: this.data.connectedDevice.deviceId,
        success: () => {
          console.log('[蓝牙激活] 已断开旧连接');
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
          this.setData({
            isBluetoothConnected: false,
            connectedDevice: null,
            connectedDeviceId: null,
            showConfirmActivationBtn: false
          });
          this._executeBTConnect(device);
        }
      });
    } else {
      // 直接连接新设备
      if (device) {
        console.log('[蓝牙激活] 开始连接蓝牙设备');
        this._executeBTConnect(device);
      }
    }
  },

  // ==================== 蓝牙连接功能 ====================

  _executeBTConnect(device) {
    const deviceId = device.deviceId;

    wx.showLoading({ title: '正在初始化蓝牙...', mask: true });

    // 先检查蓝牙状态
    wx.getBluetoothAdapterState({
      success: (res) => {
        console.log('[蓝牙激活] 蓝牙适配器状态:', res);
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
        console.log('[蓝牙激活] 获取蓝牙状态失败，尝试初始化:', err);
        this.proceedBLEConnection(deviceId, device);
      }
    });
  },

  proceedBLEConnection(deviceId, device) {
    wx.openBluetoothAdapter({
      success: (res) => {
        console.log('[蓝牙激活] 蓝牙适配器初始化成功');
        this.stopSearch();
        this._startBLEConnection(deviceId, device);
      },
      fail: (err) => {
        console.error('[蓝牙激活] 蓝牙初始化失败', err);
        wx.hideLoading();
        
        let errorMsg = '蓝牙初始化失败';
        if (err.errCode === 10001) {
          errorMsg = '手机蓝牙未开启，请在设置中打开蓝牙后重试';
        } else if (err.errCode === 10009) {
          errorMsg = '当前手机系统版本过低，不支持蓝牙功能（需要Android 4.3以上）';
        }
        
        wx.showModal({
          title: '无法连接',
          content: errorMsg,
          showCancel: false,
          confirmText: '知道了'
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
        console.log('[蓝牙激活] 蓝牙连接成功', res);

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
        console.log('[蓝牙激活] 获取服务列表成功', res.services);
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
        console.log('[蓝牙激活] 获取特征值成功', res.characteristics);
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
        console.log('[蓝牙激活] 开始监听蓝牙数据');
        wx.onBLECharacteristicValueChange((res) => {
          console.log('[蓝牙激活] 收到蓝牙数据:', res.value);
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
        console.log('[蓝牙激活] 蜂鸣器指令发送成功');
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
    console.log('[蓝牙激活] 发送激活指令（第一步）:', hexStr);
    
    return new Promise((resolve, reject) => {
      wx.writeBLECharacteristicValue({
        deviceId: device.deviceId,
        serviceId: this.data.serviceId,
        characteristicId: this.data.characteristicId,
        value: buffer,
        success: () => {
          console.log('[蓝牙激活] 激活指令发送成功');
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
    console.log('[蓝牙激活] 发送关机指令（第二步）:', hexStr);
    
    return new Promise((resolve, reject) => {
      wx.writeBLECharacteristicValue({
        deviceId: device.deviceId,
        serviceId: this.data.serviceId,
        characteristicId: this.data.characteristicId,
        value: buffer,
        success: () => {
          console.log('[蓝牙激活] 关机指令发送成功');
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
          console.warn('[蓝牙激活] 等待设备回复超时');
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
          console.log('[蓝牙激活] 收到设备回复:', hexStr);
          
          wx.offBLECharacteristicValueChange(onValueChange);
          resolve(res);
        }
      };

      wx.onBLECharacteristicValueChange(onValueChange);
    });
  },

  /**
   * 确认激活
   */
  async confirmActivation() {
    // 1. 立即停止蜂鸣器指令
    this.stopBeepCommand();
    
    wx.showLoading({ title: '正在激活...' });
    
    try {
      const device = this.data.connectedDevice;
      if (!device) {
        throw new Error('设备信息丢失');
      }

      // 2. 先调用API上传SN码和MAC地址（deviceId）到数据库
      const macAddress = device.deviceId; // MAC地址就是deviceId
      console.log('[蓝牙激活] 步骤1: 上传激活信息到服务器');
      wx.showLoading({ title: '正在保存激活信息...' });
      const uploadResult = await this.uploadActivationInfo(macAddress);
      
      // 3. 确认数据库写入成功后才下发激活指令
      if (!uploadResult || (uploadResult.code !== 200 && uploadResult.code !== 0)) {
        throw new Error(uploadResult?.msg || '激活信息保存失败，请重试');
      }
      
      console.log('[蓝牙激活] 数据库写入成功，开始下发激活指令');
      
      // 4. 发送开机指令（第一步）
      console.log('[蓝牙激活] 步骤2: 发送开机指令');
      wx.showLoading({ title: '正在激活设备...' });
      await this.sendActivationCommand(device);
      
      // 等待一小段时间
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // 5. 发送解锁指令（第二步）
      console.log('[蓝牙激活] 步骤3: 发送解锁指令');
      await this.sendShutdownCommand(device);
      
      // 等待一小段时间确保指令执行
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // 6. 保存蓝牙设备到设备列表
      console.log('[蓝牙激活] 步骤4: 保存设备到设备列表');
      const deviceNumber = this.data.activationSn.length >= 4 
        ? this.data.activationSn.slice(-4) 
        : this.data.activationSn.slice(-this.data.activationSn.length);
      
      const now = new Date();
      const activationDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      
      const bluetoothDevice = {
        id: 'bt_' + device.deviceId,
        name: '驻车空调' + deviceNumber,
        sn: this.data.activationSn,
        imei: device.deviceId,
        deviceId: device.deviceId,
        activationDate: activationDate,
        warrantyDate: '--',
        image: '',
        status: 'active',
        online: false,
        connectionType: 'bluetooth',
        signalStrength: 0
      };

      // 保存到本地Storage
      let savedBTDevices = wx.getStorageSync('savedBTDevices') || [];
      const existingIndex = savedBTDevices.findIndex(d => d.deviceId === device.deviceId || d.sn === this.data.activationSn);
      
      if (existingIndex === -1) {
        savedBTDevices.push(bluetoothDevice);
        console.log('[蓝牙激活] 新设备已添加到设备列表:', bluetoothDevice);
      } else {
        savedBTDevices[existingIndex] = bluetoothDevice;
        console.log('[蓝牙激活] 设备信息已更新:', bluetoothDevice);
      }
      
      wx.setStorageSync('savedBTDevices', savedBTDevices);
      wx.setStorageSync('selectedDeviceImei', bluetoothDevice.sn);
      console.log('[蓝牙激活] 设备列表已保存到Storage');
      
      // 7. 激活完成
      wx.hideLoading();
      wx.showToast({
        title: '激活成功',
        icon: 'success',
        duration: 2000
      });
      
      // 延迟返回主界面
      setTimeout(() => {
        // 清理蓝牙连接
        this.stopBluetoothDataListener();
        if (this.data.connectedDevice) {
          wx.closeBLEConnection({
            deviceId: this.data.connectedDevice.deviceId
          });
        }
        wx.closeBluetoothAdapter();
        
        // 返回主界面（设备列表页面）
        wx.switchTab({
          url: '/pages/client/index/index'
        });
      }, 2000);
      
    } catch (error) {
      wx.hideLoading();
      console.error('[蓝牙激活] 激活失败:', error);
      wx.showToast({
        title: error.message || '激活失败，请重试',
        icon: 'none',
        duration: 3000
      });
    }
  },

  /**
   * 上传激活信息到服务器（SN绑定BT）
   * @param {string} macAddress - MAC地址（deviceId）
   */
  async uploadActivationInfo(macAddress) {
    try {
      const result = await app.apiRequest('/pro/bindSnBt', 'POST', {
        sn: this.data.activationSn,
        btName: macAddress // 上传MAC地址而不是蓝牙名称
      });
      console.log('[蓝牙激活] 上传激活信息结果:', result);
      return result;
    } catch (error) {
      console.error('[蓝牙激活] 上传激活信息失败:', error);
      throw error;
    }
  },

  /**
   * 查询当前用户已绑定的蓝牙设备列表（预留接口，暂不使用）
   * 接口：GET /pro/bindSnBt/listByUserId
   * 不传userId参数则查询当前登录用户的数据
   * 返回格式：{code:0, msg:"string", data:[{id, bsbId, sn, btName, userId, status, createTime, updateTime}]}
   */
  async getBoundBluetoothDevices() {
    try {
      // TODO: 如需使用此接口，取消注释并调用实际接口
      // const result = await app.apiRequest('/pro/bindSnBt/listByUserId', 'GET', {});
      // console.log('[蓝牙激活] 查询已绑定蓝牙设备结果:', result);
      // return result;
      
      // 临时返回空数组
      return { code: 200, data: [] };
    } catch (error) {
      console.error('[蓝牙激活] 查询已绑定蓝牙设备失败:', error);
      return { code: 500, data: [] };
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
          console.log('[蓝牙激活] 已断开蓝牙连接');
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
              console.log('[蓝牙激活] 蓝牙适配器已关闭，准备重新搜索');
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
  }
});
