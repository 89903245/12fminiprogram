// pages/update/update.js
const app = getApp();

Page({

  /**
   * 页面的初始数据
   */
  data: {
    devices: [],
    deviceIndex: 0,
    currentDevice: null,
    isChecking: false,
    updateProgress: 0,
    showProgress: false,
    isBluetoothMode: false, // 标记当前是否为蓝牙模式
    btStatus: '未连接', // 蓝牙连接状态

    // OTA 升级相关
    totalPackets: 0,
    currentPacketIndex: 0,
    upgradeFileBuffer: null,
    isUpgrading: false,
    upgradePackets: []
  },

  // 版本查询监听器注册标记
  versionListenerRegistered: false,
  // 版本查询是否已执行标记
  versionQueryExecuted: false,

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    // 首先检查蓝牙连接状态
    this.checkBluetoothConnection();
  },

  /**
   * 页面显示时检查连接状态
   */
  onShow() {
    // 检查蓝牙连接状态
    const isConnected = app.globalData.isBluetoothConnected && app.globalData.bleDeviceId;
    if (!isConnected) {
      // 如果连接断开，返回上一页
      wx.showModal({
        title: '连接已断开',
        content: '蓝牙连接已断开，请重新连接设备',
        showCancel: false,
        confirmText: '确定',
        success: () => {
          wx.navigateBack();
        }
      });
      return;
    }
    
    // 只检查连接状态，不重复查询版本信息
  },

  onUnload() {
    // 页面卸载时停止监听
    this.stopUpdateListener();
    
    // 清理版本查询相关资源
    if (this.versionQueryTimeout) {
      clearTimeout(this.versionQueryTimeout);
      this.versionQueryTimeout = null;
    }
    
    // 移除版本查询数据监听器
    if (this.versionDataListener) {
      wx.offBLECharacteristicValueChange(this.versionDataListener);
      this.versionDataListener = null;
      this.versionListenerRegistered = false;
      console.log('[版本查询] 版本查询监听器已移除');
    }
    
    // 停止蓝牙连接状态监听
    if (this.bleConnectionStateListener) {
      wx.offBLEConnectionStateChange(this.bleConnectionStateListener);
      this.bleConnectionStateListener = null;
    }
    
    // 停止蓝牙搜索（如果正在搜索）
    try {
      wx.stopBluetoothDevicesDiscovery();
      wx.offBluetoothDeviceFound();
    } catch (e) {
      console.log('[版本查询] 清理蓝牙搜索资源时出错:', e);
    }
    
    // 注意：不主动断开蓝牙连接，保持长连接状态
    console.log('[固件升级] 页面卸载，保持蓝牙连接');
  },

  /**
   * 检查蓝牙连接状态
   */
  checkBluetoothConnection() {
    const isConnected = app.globalData.isBluetoothConnected;
    const bleDeviceId = app.globalData.bleDeviceId;
    
    if (!isConnected || !bleDeviceId) {
      // 蓝牙未连接，返回上一页
      wx.showModal({
        title: '提示',
        content: '请先连接蓝牙设备后再进入固件升级界面',
        showCancel: false,
        confirmText: '确定',
        success: () => {
          wx.navigateBack();
        }
      });
      return;
    }
    
    // 蓝牙已连接，加载设备信息并开始监听连接状态
    this.loadCachedDevices();
    this.startBluetoothConnectionMonitor();
    
    // 页面加载后自动查询版本信息
    setTimeout(() => {
      this.queryVersionInfo();
    }, 500);
  },

  /**
   * 启动蓝牙连接状态监听
   */
  startBluetoothConnectionMonitor() {
    // 监听蓝牙连接状态变化
    this.bleConnectionStateListener = (res) => {
      console.log('[固件升级] 蓝牙连接状态变化:', res);
      if (!res.connected) {
        // 连接断开
        app.globalData.isBluetoothConnected = false;
        app.globalData.bleDeviceId = '';
        
        wx.showModal({
          title: '连接已断开',
          content: '蓝牙连接已断开，请重新连接设备',
          showCancel: false,
          confirmText: '确定',
          success: () => {
            // 返回上一页
            wx.navigateBack();
          }
        });
      }
    };
    
    wx.onBLEConnectionStateChange(this.bleConnectionStateListener);
    console.log('[固件升级] 已启动蓝牙连接状态监听');
  },

  /**
   * 从缓存加载设备列表
   */
  loadCachedDevices() {
    const myProductsList = wx.getStorageSync('myProductsList') || [];
    const savedBTDevices = wx.getStorageSync('savedBTDevices') || [];
    const currentBleDeviceId = app.globalData.bleDeviceId;

    // 优先查找当前连接的蓝牙设备
    // 从缓存中读取之前保存的版本信息
    const versionCache = wx.getStorageSync('deviceVersionCache') || {};
    
    const combinedList = [...myProductsList, ...savedBTDevices].map(device => {
      const deviceKey = device.deviceId || device.sn || device.imei;
      const cachedVersion = versionCache[deviceKey];
      
      return {
        ...device,
        name: device.name || (device.connectionType === 'bluetooth' ? '蓝牙设备' : '4G设备'),
        sn: device.sn || device.imei || '未知序列号',
        // 优先使用缓存中的版本信息，其次使用设备信息中的版本，最后使用默认值
        hwVersion: cachedVersion?.hwVersion || device.hwVersion || 'V1.0.0',
        swVersion: cachedVersion?.swVersion || device.swVersion || 'V2.1.0'
      };
    });

    // 只显示蓝牙设备，并且优先显示当前连接的设备
    const bluetoothDevices = combinedList.filter(device => device.connectionType === 'bluetooth');
    
    if (bluetoothDevices.length > 0) {
      // 查找当前连接的设备
      let currentDevice = bluetoothDevices.find(device => device.deviceId === currentBleDeviceId);
      
      // 如果找不到当前连接的设备，使用第一个蓝牙设备
      if (!currentDevice) {
        currentDevice = bluetoothDevices[0];
      }
      
      const deviceIndex = bluetoothDevices.findIndex(device => device.deviceId === currentDevice.deviceId);
      
      this.setData({
        devices: bluetoothDevices,
        currentDevice: currentDevice,
        deviceIndex: deviceIndex >= 0 ? deviceIndex : 0,
        isBluetoothMode: true,
        btStatus: '已连接'
      });
    } else {
      // 如果没有蓝牙设备，返回上一页
      wx.showModal({
        title: '提示',
        content: '未找到已连接的蓝牙设备',
        showCancel: false,
        confirmText: '确定',
        success: () => {
          wx.navigateBack();
        }
      });
    }
  },

  /**
   * 设备切换
   */
  onDeviceChange(e) {
    const index = e.detail.value;
    const device = this.data.devices[index];
    this.setData({
      deviceIndex: index,
      currentDevice: device,
      isBluetoothMode: device.connectionType === 'bluetooth'
    });

    if (device.connectionType === 'bluetooth') {
      this.getBluetoothVersion(device);
    }
  },

  /**
   * 查询版本信息（自动调用，只执行一次）
   */
  queryVersionInfo() {
    // 如果已经查询过，不再重复查询
    if (this.versionQueryExecuted) {
      console.log('[版本查询] 版本信息已查询过，跳过重复查询');
      return;
    }

    const device = this.data.currentDevice;
    if (!device) {
      console.log('[版本查询] 无设备信息，跳过查询');
      return;
    }

    // 只对蓝牙设备进行查询
    if (device.connectionType !== 'bluetooth') {
      console.log('[版本查询] 非蓝牙设备，跳过查询');
      return;
    }

    // 检查蓝牙连接状态（进入界面时应该已经连接）
    const isActuallyConnected = app.globalData.isBluetoothConnected && 
                                 app.globalData.bleDeviceId === device.deviceId;

    if (!isActuallyConnected) {
      console.warn('[版本查询] 蓝牙未连接，无法查询版本');
      this.setData({ btStatus: '连接已断开' });
      wx.showModal({
        title: '连接已断开',
        content: '蓝牙连接已断开，请重新连接设备',
        showCancel: false,
        confirmText: '确定',
        success: () => {
          wx.navigateBack();
        }
      });
      return;
    }

    // 标记已执行查询
    this.versionQueryExecuted = true;
    console.log('[版本查询] 开始查询设备版本信息...');
    this.setData({ btStatus: '正在查询版本...' });

    // 确保服务和特征值已获取
    if (!app.globalData.bleServiceId || !app.globalData.bleWriteCharId) {
      // 如果服务和特征值未获取，需要重新获取
      this.getBLEServicesForQuery(device.deviceId);
    } else {
      // 已连接，确保监听器已注册后再发送查询指令
      this.setData({ btStatus: '已连接' });
      // 确保监听器已注册（如果还没有注册）
      if (!this.versionListenerRegistered) {
        this.versionDataListener = (res) => {
          console.log('[版本查询] 收到蓝牙数据，准备处理版本查询回复');
          // 处理版本查询回复
          this.handleVersionResponse(res.value);
        };
        wx.onBLECharacteristicValueChange(this.versionDataListener);
        this.versionListenerRegistered = true;
        console.log('[版本查询] 版本查询监听器已注册（在发送查询前）');
      }
      // 延迟一下确保监听器就绪
      setTimeout(() => {
        this.sendVersionQueryCommand();
      }, 100);
    }
  },

  /**
   * 连接蓝牙并查询版本
   */
  connectAndQueryVersion() {
    const device = this.data.currentDevice;
    if (!device || !device.deviceId) {
      wx.showModal({
        title: '提示',
        content: '请先选择蓝牙设备',
        showCancel: false
      });
      return;
    }

    // 检查手机蓝牙是否开启
    wx.getBluetoothAdapterState({
      success: (res) => {
        if (!res.available) {
          wx.showModal({
            title: '提示',
            content: '请打开蓝牙',
            showCancel: false,
            confirmText: '知道了'
          });
          this.setData({ btStatus: '蓝牙未开启' });
          return;
        }

        // 蓝牙已开启，尝试连接
        this.initBluetoothAndConnect(device);
      },
      fail: (err) => {
        console.error('[版本查询] 获取蓝牙状态失败:', err);
        // 尝试初始化蓝牙适配器
        this.initBluetoothAndConnect(device);
      }
    });
  },

  /**
   * 初始化蓝牙适配器并连接设备
   */
  initBluetoothAndConnect(device) {
    wx.openBluetoothAdapter({
      success: () => {
        console.log('[版本查询] 蓝牙适配器初始化成功');
        // 检查设备是否已连接
        if (app.globalData.isBluetoothConnected && app.globalData.bleDeviceId === device.deviceId) {
          // 已连接，直接查询
          this.sendVersionQueryCommand();
        } else {
          // 需要搜索并连接
          this.searchAndConnectDevice(device);
        }
      },
      fail: (err) => {
        console.error('[版本查询] 蓝牙初始化失败:', err);
        if (err.errCode === 10001) {
          wx.showModal({
            title: '提示',
            content: '请打开蓝牙',
            showCancel: false,
            confirmText: '知道了'
          });
          this.setData({ btStatus: '蓝牙未开启' });
        } else {
          wx.showModal({
            title: '连接失败',
            content: '蓝牙初始化失败，请重试',
            showCancel: false
          });
          this.setData({ btStatus: '连接失败' });
        }
      }
    });
  },

  /**
   * 搜索并连接设备
   */
  searchAndConnectDevice(device) {
    const targetDeviceId = device.deviceId;
    this.setData({ btStatus: '正在搜索设备...' });

    // 开始搜索蓝牙设备
    wx.startBluetoothDevicesDiscovery({
      allowDuplicatesKey: false,
      success: () => {
        console.log('[版本查询] 开始搜索蓝牙设备');
        let foundDevice = false;
        const searchTimeout = setTimeout(() => {
          if (!foundDevice) {
            wx.stopBluetoothDevicesDiscovery();
            wx.showModal({
              title: '提示',
              content: '未找到设备，请确保设备已开启并靠近手机',
              showCancel: false
            });
            this.setData({ btStatus: '未找到设备' });
          }
        }, 10000); // 10秒超时

        wx.onBluetoothDeviceFound((res) => {
          const found = res.devices.find(d => d.deviceId === targetDeviceId);
          if (found && !foundDevice) {
            foundDevice = true;
            clearTimeout(searchTimeout);
            wx.stopBluetoothDevicesDiscovery();
            console.log('[版本查询] 找到目标设备，开始连接');
            this.connectToDevice(found);
          }
        });
      },
      fail: (err) => {
        console.error('[版本查询] 搜索设备失败:', err);
        wx.showModal({
          title: '搜索失败',
          content: '无法搜索蓝牙设备，请检查蓝牙是否开启',
          showCancel: false
        });
        this.setData({ btStatus: '搜索失败' });
      }
    });
  },

  /**
   * 连接到设备
   */
  connectToDevice(device) {
    this.setData({ btStatus: '正在连接...' });
    
    wx.createBLEConnection({
      deviceId: device.deviceId,
      timeout: 15000,
      success: () => {
        console.log('[版本查询] 蓝牙连接成功');
        app.globalData.bleDeviceId = device.deviceId;
        app.globalData.isBluetoothConnected = true;
        this.setData({ btStatus: '已连接' });
        
        // 获取服务和特征值
        this.getBLEServicesForQuery(device.deviceId);
      },
      fail: (err) => {
        console.error('[版本查询] 连接失败:', err);
        wx.showModal({
          title: '连接失败',
          content: '无法连接到设备，请重试',
          showCancel: false
        });
        this.setData({ btStatus: '连接失败' });
      }
    });
  },

  /**
   * 获取BLE服务（用于查询版本）
   */
  getBLEServicesForQuery(deviceId) {
    wx.getBLEDeviceServices({
      deviceId,
      success: (res) => {
        if (res.services.length > 0) {
          const serviceId = res.services[1] ? res.services[1].uuid : res.services[0].uuid;
          app.globalData.bleServiceId = serviceId;
          this.getBLECharacteristicsForQuery(deviceId, serviceId);
        }
      },
      fail: (err) => {
        console.error('[版本查询] 获取服务失败:', err);
        this.setData({ btStatus: '获取服务失败' });
      }
    });
  },

  /**
   * 获取BLE特征值（用于查询版本）
   */
  getBLECharacteristicsForQuery(deviceId, serviceId) {
    wx.getBLEDeviceCharacteristics({
      deviceId,
      serviceId,
      success: (res) => {
        const writeChar = res.characteristics.find(c => c.properties.write);
        if (writeChar) {
          app.globalData.bleWriteCharId = writeChar.uuid;
          
          // 开启通知以接收数据
          const notifyChar = res.characteristics.find(c => c.properties.notify || c.properties.indicate);
          if (notifyChar) {
            app.globalData.bleNotifyCharId = notifyChar.uuid;
            wx.notifyBLECharacteristicValueChange({
              deviceId,
              serviceId,
              characteristicId: notifyChar.uuid,
              state: true,
              success: () => {
                console.log('[版本查询] 通知已开启');
                // 注册版本查询监听器（确保能接收到数据）
                // 注意：wx.onBLECharacteristicValueChange 是全局监听器，多个页面注册都会收到数据
                // 但首页的 parseBluetoothData 已经识别版本查询回复并跳过处理，所以这里能正常接收
                if (!this.versionListenerRegistered) {
                  this.versionDataListener = (res) => {
                    console.log('[版本查询] 收到蓝牙数据，准备处理版本查询回复');
                    // 处理版本查询回复
                    this.handleVersionResponse(res.value);
                  };
                  wx.onBLECharacteristicValueChange(this.versionDataListener);
                  this.versionListenerRegistered = true;
                  console.log('[版本查询] 版本查询监听器已注册');
                }
                // 发送查询指令
                this.sendVersionQueryCommand();
              },
              fail: (err) => {
                console.error('[版本查询] 开启通知失败:', err);
                // 即使通知失败也尝试发送查询指令
                this.sendVersionQueryCommand();
              }
            });
          } else {
            // 没有通知特征值，直接发送查询指令
            this.sendVersionQueryCommand();
          }
        } else {
          console.error('[版本查询] 未找到可写特征值');
          this.setData({ btStatus: '设备不支持' });
        }
      },
      fail: (err) => {
        console.error('[版本查询] 获取特征值失败:', err);
        this.setData({ btStatus: '获取特征值失败' });
      }
    });
  },

  /**
   * 发送版本查询指令
   * 指令：AA F1 05 00 00 00 00 00 00 00 00 5F
   */
  sendVersionQueryCommand() {
    const device = this.data.currentDevice;
    if (!device || !device.deviceId) {
      console.error('[版本查询] 设备信息缺失');
      return;
    }

    const deviceId = device.deviceId;
    const serviceId = app.globalData.bleServiceId || wx.getStorageSync('bleServiceId') || '0000FF00-0000-1000-8000-00805F9B34FB';
    const characteristicId = app.globalData.bleWriteCharId || wx.getStorageSync('bleWriteCharId') || '0000FF01-0000-1000-8000-00805F9B34FB';

    // 构建查询指令：AA F1 05 00 00 00 00 00 00 00 00 5F
    const buffer = new ArrayBuffer(12);
    const dataView = new DataView(buffer);
    dataView.setUint8(0, 0xAA);
    dataView.setUint8(1, 0xF1);
    dataView.setUint8(2, 0x05);
    dataView.setUint8(3, 0x00);
    dataView.setUint8(4, 0x00);
    dataView.setUint8(5, 0x00);
    dataView.setUint8(6, 0x00);
    dataView.setUint8(7, 0x00);
    dataView.setUint8(8, 0x00);
    dataView.setUint8(9, 0x00);
    dataView.setUint8(10, 0x00);
    dataView.setUint8(11, 0x5F);

    console.log('[版本查询] 发送查询指令: AA F1 05 00 00 00 00 00 00 00 00 5F');

    wx.writeBLECharacteristicValue({
      deviceId,
      serviceId,
      characteristicId,
      value: buffer,
      success: () => {
        console.log('[版本查询] 查询指令发送成功');
        this.setData({ btStatus: '已发送查询，等待回复...' });
        // 设置超时，如果5秒内没有收到回复，提示超时
        this.versionQueryTimeout = setTimeout(() => {
          console.warn('[版本查询] 等待回复超时');
          this.setData({ btStatus: '查询超时' });
        }, 5000);
      },
      fail: (err) => {
        console.error('[版本查询] 发送查询指令失败:', err);
        this.setData({ btStatus: '发送失败' });
        wx.showToast({
          title: '查询失败',
          icon: 'none'
        });
      }
    });
  },

  /**
   * 处理版本查询返回数据
   * 返回格式：55 3D 05 [PCB版本] [软件版本] ...
   */
  handleVersionResponse(buffer) {
    console.log('[版本查询] handleVersionResponse 被调用，buffer长度:', buffer ? buffer.byteLength : 0);
    
    if (!buffer || buffer.byteLength < 6) {
      console.log('[版本查询] buffer无效或长度不足');
      return;
    }

    const view = new DataView(buffer);
    
    // 打印接收到的数据用于调试
    let hexStr = "";
    for (let i = 0; i < Math.min(view.byteLength, 12); i++) {
      let b = view.getUint8(i).toString(16).toUpperCase();
      hexStr += (b.length === 1 ? "0" + b : b) + " ";
    }
    console.log('[版本查询] 接收到的数据:', hexStr);
    
    // 检查帧头：55 3D
    if (view.getUint8(0) !== 0x55 || view.getUint8(1) !== 0x3D) {
      console.log('[版本查询] 帧头不匹配，不是版本查询回复');
      return; // 不是版本查询的回复
    }

    // 检查命令码：0x05
    if (view.getUint8(2) !== 0x05) {
      console.log('[版本查询] 命令码不匹配，不是版本查询回复');
      return;
    }
    
    console.log('[版本查询] 确认是版本查询回复，开始解析');

    // 清除超时定时器
    if (this.versionQueryTimeout) {
      clearTimeout(this.versionQueryTimeout);
      this.versionQueryTimeout = null;
    }

    // 解析版本号
    // 字节3：PCB版本号（硬件版本）
    // 字节5：软件版本号（注意：是字节5，不是字节4）
    // 解析规则：将16进制转成10进制，百位数是主版本号，十位数是次版本号，个位数是修订版本号
    // 例如：0x64(100) -> V1.0.0, 0x67(103) -> V1.0.3
    const pcbVersionRaw = view.getUint8(3);
    const swVersionRaw = view.getUint8(5); // 注意：是字节5

    // 解析版本号：将16进制值转成10进制，然后分解为百位、十位、个位
    const parseVersion = (hexValue) => {
      // 将16进制值转为10进制
      const decimalValue = hexValue;
      
      // 提取百位、十位、个位
      const major = Math.floor(decimalValue / 100);      // 百位数（主版本号）
      const minor = Math.floor((decimalValue % 100) / 10); // 十位数（次版本号）
      const patch = decimalValue % 10;                  // 个位数（修订版本号）
      
      return { major, minor, patch };
    };

    const pcbVersion = parseVersion(pcbVersionRaw);
    const swVersion = parseVersion(swVersionRaw);

    console.log('[版本查询] 收到版本信息 - PCB版本原始值(16进制):', '0x' + pcbVersionRaw.toString(16).toUpperCase(), '十进制:', pcbVersionRaw, '解析后:', `V${pcbVersion.major}.${pcbVersion.minor}.${pcbVersion.patch}`);
    console.log('[版本查询] 软件版本原始值(16进制):', '0x' + swVersionRaw.toString(16).toUpperCase(), '十进制:', swVersionRaw, '解析后:', `V${swVersion.major}.${swVersion.minor}.${swVersion.patch}`);

    // 格式化版本号：V1.0.0格式
    const formattedPcbVersion = `V${pcbVersion.major}.${pcbVersion.minor}.${pcbVersion.patch}`;
    const formattedSwVersion = `V${swVersion.major}.${swVersion.minor}.${swVersion.patch}`;

    // 更新设备信息
    const currentDevice = { ...this.data.currentDevice };
    currentDevice.hwVersion = formattedPcbVersion;
    currentDevice.swVersion = formattedSwVersion;

    this.setData({
      currentDevice,
      btStatus: '查询成功'
    });

    // 保存版本信息到本地存储，以便下次进入时显示
    this.saveVersionInfoToCache(currentDevice);
    
    // 同时保存到版本缓存中（按设备ID或SN作为key）
    this.saveVersionToVersionCache(currentDevice, formattedPcbVersion, formattedSwVersion);

    console.log('[版本查询] 版本信息已更新 - 硬件版本:', formattedPcbVersion, '软件版本:', formattedSwVersion);
  },

  /**
   * 保存版本信息到本地存储
   */
  saveVersionInfoToCache(device) {
    if (!device || !device.deviceId) {
      return;
    }

    try {
      // 更新 savedBTDevices 中的版本信息
      const savedBTDevices = wx.getStorageSync('savedBTDevices') || [];
      const deviceIndex = savedBTDevices.findIndex(d => d.deviceId === device.deviceId);
      
      if (deviceIndex >= 0) {
        // 更新已存在的设备版本信息
        savedBTDevices[deviceIndex].hwVersion = device.hwVersion;
        savedBTDevices[deviceIndex].swVersion = device.swVersion;
        wx.setStorageSync('savedBTDevices', savedBTDevices);
        console.log('[版本查询] 版本信息已保存到 savedBTDevices - 硬件版本:', device.hwVersion, '软件版本:', device.swVersion);
      } else {
        // 如果设备不在缓存中，尝试添加到 myProductsList
        const myProductsList = wx.getStorageSync('myProductsList') || [];
        const productIndex = myProductsList.findIndex(d => d.deviceId === device.deviceId || d.sn === device.sn);
        
        if (productIndex >= 0) {
          myProductsList[productIndex].hwVersion = device.hwVersion;
          myProductsList[productIndex].swVersion = device.swVersion;
          wx.setStorageSync('myProductsList', myProductsList);
          console.log('[版本查询] 版本信息已保存到 myProductsList');
        }
      }
    } catch (err) {
      console.error('[版本查询] 保存版本信息到缓存失败:', err);
    }
  },

  /**
   * 保存版本信息到版本缓存（专门用于版本信息缓存）
   */
  saveVersionToVersionCache(device, hwVersion, swVersion) {
    if (!device) {
      return;
    }

    try {
      const deviceKey = device.deviceId || device.sn || device.imei;
      if (!deviceKey) {
        return;
      }

      const versionCache = wx.getStorageSync('deviceVersionCache') || {};
      versionCache[deviceKey] = {
        hwVersion: hwVersion,
        swVersion: swVersion,
        updateTime: Date.now()
      };
      wx.setStorageSync('deviceVersionCache', versionCache);
      console.log('[版本查询] 版本信息已保存到版本缓存 - 设备:', deviceKey, '硬件版本:', hwVersion, '软件版本:', swVersion);
    } catch (err) {
      console.error('[版本查询] 保存版本信息到版本缓存失败:', err);
    }
  },

  /**
   * 获取蓝牙设备版本号（保留原方法，用于兼容）
   */
  getBluetoothVersion(device) {
    // 不再自动查询，版本信息只在页面加载时查询一次
    // 如果需要手动刷新版本信息，可以在这里调用 queryVersionInfo()
    console.log('[版本查询] getBluetoothVersion 被调用，但不执行查询（已查询过）');
  },

  /**
   * 检查版本更新 (4G模式)
   */
  onAutoUpdate() {
    if (this.data.isBluetoothMode) {
      wx.showModal({
        title: '提示',
        content: '当前为蓝牙连接设备，请使用“手动升级”功能。',
        showCancel: false
      });
      return;
    }
    this.setData({ isChecking: true });
    // TODO: 调用后端接口查询 4G 设备版本
    setTimeout(() => {
      this.setData({ isChecking: false });
      wx.showModal({
        title: '云端发现新版本',
        content: '检测到 V2.6.0 可用。\n是否开始远程升级？',
        confirmText: '开始升级',
        success: (res) => {
          if (res.confirm) {
            this.startSimulatedUpgrade('cloud');
          }
        }
      });
    }, 1500);
  },

  /**
   * 手动升级入口 (蓝牙直连升级)
   */
  onManualUpdate() {
    console.log('--- onManualUpdate Triggered ---');
    console.log('Current isBluetoothMode status:', this.data.isBluetoothMode);

    // 兼容可能存在的非布尔值情况
    const isBT = !!this.data.isBluetoothMode;

    if (!isBT) {
      console.log('Device is NOT in Bluetooth mode. Showing warning modal.');
      wx.showModal({
        title: '操作提示',
        content: '手动升级主要用于蓝牙OTA。当前设备为4G连接，请使用“自动检查并升级”。',
        showCancel: false,
        success: (res) => {
          console.log('4G Warning modal callback:', res);
        },
        fail: (err) => {
          console.error('4G Warning modal call failed:', err);
        }
      });
      return;
    }

    console.log('Device IS in Bluetooth mode. Showing confirmation modal.');
    // 使用 setTimeout 确保在下一帧执行，避免可能的 UI 冲突
    setTimeout(() => {
      wx.showModal({
        title: '升级前确认',
        content: '手动升级需要通过蓝牙连接设备。请确保蓝牙已开启并靠近设备。',
        confirmText: '选择文件',
        cancelText: '取消',
        success: (res) => {
          console.log('BT Confirm modal callback:', res);
          if (res.confirm) {
            console.log('User confirmed. Launching file picker...');
            this.chooseUpgradeFile();
          } else {
            console.log('User cancelled manual update.');
          }
        },
        fail: (err) => {
          console.error('BT Confirm modal call failed:', err);
        }
      });
    }, 100);
  },

  /**
   * 从聊天记录选择升级包
   */
  chooseUpgradeFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['bin'], // 严格限制 .bin 文件
      success: (res) => {
        const file = res.tempFiles[0];
        if (!file.name.toLowerCase().endsWith('.bin')) {
          wx.showToast({ title: '请选择正确的 .bin 格式固件', icon: 'none' });
          return;
        }

        // 读取文件内容
        const fs = wx.getFileSystemManager();
        console.log(`[OTA] 准备读取文件: ${file.path}, 大小: ${file.size} bytes`);
        fs.readFile({
          filePath: file.path,
          success: (readRes) => {
            console.log(`[OTA] 文件读取成功, ArrayBuffer长度: ${readRes.data.byteLength}`);
            wx.showModal({
              title: '确认升级',
              content: `已加载固件：${file.name}\n大小：${(file.size / 1024).toFixed(2)} KB\n确认开始向设备推送？`,
              success: (confirmRes) => {
                if (confirmRes.confirm) {
                  this.prepareUpgradePackets(readRes.data);
                }
              }
            });
          },
          fail: (err) => {
            console.error('文件读取失败', err);
            wx.showToast({ title: '文件内容读取失败', icon: 'none' });
          }
        });
      },
      fail: (err) => {
        console.log('用户取消文件选择', err);
      }
    });
  },

  /**
   * 准备升级数据包
   */
  prepareUpgradePackets(arrayBuffer) {
    const data = new Uint8Array(arrayBuffer);
    const packetSize = 128; // 每包128字节
    const totalPackets = Math.ceil(data.length / packetSize);
    const packets = [];

    console.log(`[OTA] 开始分包组帧: 总长度=${data.length}, 每包大小=${packetSize}, 总包数=${totalPackets}`);

    for (let i = 0; i < totalPackets; i++) {
      const start = i * packetSize;
      const end = Math.min(start + packetSize, data.length);
      const chunk = new Uint8Array(packetSize);
      chunk.set(data.slice(start, end));

      // 构建完整帧 140 字节
      const buffer = new ArrayBuffer(140);
      const view = new DataView(buffer);

      // 帧头
      view.setUint8(0, 0xAA);
      view.setUint8(1, 0x55);
      // 总数 (小端)
      view.setUint16(2, totalPackets, true);
      // 序号 (小端)
      view.setUint16(4, i + 1, true);
      // 长度 (小端) 0x80 = 128
      view.setUint16(6, packetSize, true);
      // 数据
      for (let j = 0; j < packetSize; j++) {
        view.setUint8(8 + j, chunk[j]);
      }
      // 计算校验
      const checkData = new Uint8Array(buffer, 2, 134);
      const crc = this.calculateCRC16(checkData);
      view.setUint16(136, crc, true);
      // 帧尾
      view.setUint8(138, 0xCC);
      view.setUint8(139, 0x33);

      packets.push(buffer);

      // 仅打印前两包和最后一包的调试信息，避免日志过载
      if (i === 0 || i === totalPackets - 1) {
        let hex = Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join(' ');
        console.log(`[OTA] 帧构造完成 - 序号:${i + 1}/${totalPackets}, 长度:${buffer.byteLength}, HEX前10位:${hex.substring(0, 29)}...`);
      }
    }

    console.log(`[OTA] 所有数据包就绪: 共计 ${packets.length} 个 140字节帧`);

    this.setData({
      upgradePackets: packets,
      totalPackets: totalPackets,
      currentPacketIndex: 0,
      isUpgrading: true,
      showProgress: true,
      updateProgress: 0
    });

    this.startBluetoothUpdate();
  },

  /**
   * 开始蓝牙升级流程
   */
  startBluetoothUpdate() {
    // 监听设备回复
    this.initUpdateListener();

    // 发送第一包
    this.sendSinglePacket(0);
  },

  /**
   * 发送单包数据
   */
  sendSinglePacket(index) {
    const packet = this.data.upgradePackets[index];
    const device = this.data.currentDevice;

    if (!device || !device.deviceId) {
      this.cancelUpgrade('找不到选中的蓝牙设备信息');
      return;
    }

    // 优先使用全局存储的已发现 ID，如果没有则 fallback 到缓存或默认值
    const serviceId = app.globalData.bleServiceId || wx.getStorageSync('bleServiceId') || '0000FF00-0000-1000-8000-00805F9B34FB';
    const characteristicId = app.globalData.bleWriteCharId || wx.getStorageSync('bleWriteCharId') || '0000FF01-0000-1000-8000-00805F9B34FB';

    console.log(`[OTA] 使用通道: Device=${device.deviceId}, Service=${serviceId}, Char=${characteristicId}`);

    console.log(`[OTA] 准备发送 -> 第 ${index + 1} 包, 目标设备: ${device.deviceId}`);

    wx.writeBLECharacteristicValue({
      deviceId: device.deviceId,
      serviceId: serviceId,
      characteristicId: characteristicId,
      value: packet,
      success: (res) => {
        console.log(`[OTA] 发送成功 - 第 ${index + 1} 包交付给蓝牙栈`);
      },
      fail: (err) => {
        console.error(`[OTA] 发送失败 - 第 ${index + 1} 包报错:`, err);
        this.cancelUpgrade('数据写失败，请检查蓝牙连接');
      }
    });
  },

  /**
   * 初始化升级监听器
   */
  initUpdateListener() {
    wx.onBLECharacteristicValueChange((res) => {
      this.handleBluetoothResponse(res.value);
    });
  },

  stopUpdateListener() {
    // 官方没有 offBLECharacteristicValueChange，通常在 onUnload 统一处理
  },

  /**
   * 处理蓝牙回复数据
   */
  handleBluetoothResponse(buffer) {
    if (!this.data.isUpgrading) return;

    const view = new DataView(buffer);

    // 校验回复帧头 5A A5
    if (view.getUint8(0) !== 0x5A || view.getUint8(1) !== 0xA5) {
      console.warn('收到非标准回复帧');
      return;
    }

    // 序号 L/H
    const index = view.getUint16(4, true);
    // 状态位
    const status = view.getUint8(6);

    console.log(`[OTA] 收到回复: 对应序号=${index}, 状态码=${status} (${status === 1 ? '成功' : '失败'})`);

    if (status === 1) {
      // 成功，发送下一包
      console.log(`设备确认收到第 ${index} 包`);
      const nextIndex = this.data.currentPacketIndex + 1;

      if (nextIndex < this.data.totalPackets) {
        this.setData({
          currentPacketIndex: nextIndex,
          updateProgress: Math.floor((nextIndex / this.data.totalPackets) * 100)
        });
        this.sendSinglePacket(nextIndex);
      } else {
        // 全部完成
        this.setData({ updateProgress: 100 });
        this.finishUpgrade();
      }
    } else {
      // 失败
      this.cancelUpgrade(`设备在接收第 ${index} 包时报错，请重试`);
    }
  },

  /**
   * 用户点击取消升级
   */
  onUserCancelUpgrade() {
    wx.showModal({
      title: '温馨提示',
      content: '确定要中止当次升级过程吗？',
      confirmText: '确定中止',
      confirmColor: '#ff4d4f',
      success: (res) => {
        if (res.confirm) {
          console.log('[OTA] 用户手动中止了升级流程');
          this.cancelUpgrade('用户已手动取消升级');
        }
      }
    });
  },

  /**
   * 终止升级
   */
  cancelUpgrade(reason) {
    this.setData({
      isUpgrading: false,
      showProgress: false
    });
    wx.showModal({
      title: '升级中断',
      content: reason,
      showCancel: false
    });
  },

  /**
   * CRC16 校验逻辑 (Modbus/Common standard)
   */
  calculateCRC16(uint8Array) {
    let crc = 0xFFFF;
    for (let i = 0; i < uint8Array.length; i++) {
      crc ^= uint8Array[i];
      for (let j = 0; j < 8; j++) {
        if ((crc & 0x0001) !== 0) {
          crc = (crc >> 1) ^ 0xA001;
        } else {
          crc = crc >> 1;
        }
      }
    }
    return crc;
  },

  /**
   * 模拟的升级过程 (用于4G模式或离线演示)
   */
  startSimulatedUpgrade(type) {
    this.setData({
      showProgress: true,
      updateProgress: 0
    });
    const timer = setInterval(() => {
      let step = type === 'bluetooth' ? 3 : 5;
      let progress = this.data.updateProgress + Math.floor(Math.random() * step) + 2;
      if (progress >= 100) {
        progress = 100;
        clearInterval(timer);
        this.finishUpgrade();
      }
      this.setData({ updateProgress: progress });
    }, 500);
  },

  finishUpgrade() {
    setTimeout(() => {
      this.setData({
        showProgress: false,
        isUpgrading: false
      });
      wx.showToast({
        title: '升级完成',
        icon: 'success'
      });

      const currentDevice = this.data.currentDevice;
      currentDevice.swVersion = 'V2.6.0 (最新)';
      this.setData({ currentDevice });
    }, 500);
  }
})