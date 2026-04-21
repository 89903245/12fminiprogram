const app = getApp();
var timer = require("../../../utils/wxTimer")
const deviceApi = require("../../../utils/deviceApi");
const repairApi = require("../../../utils/repairApi");
const { FAULT_CODES } = require("../../../utils/faultCodes");

let overTimeCount = 0;
Page({
  data: {
    userInfo: '',
    hasUserInfo: '',
    token: null,
    clientid: null,
    userLocation: null, // 用户位置信息
    myProducts: [], // 产品用户：已激活产品列表
    session_key: '', //微信登陆凭证
    deviceData: null,
    lastUpdateTime: '',
    openid: '', //用户唯一标识
    showDropdown: false, // 下拉菜单显示状态
    showDeviceModal: false, // 设备选择弹窗显示状态

    // Remote Control Data (Moved from remote.js)
    deviceList: [],
    selectedDeviceIndex: -1,
    selectedDevice: null,
    deviceStatus: {
      ps: 0,         // 开关状态 0:关, 1:开
      temp: 0,     // 设定温度 50-400 (对应5-40度)
      fm: 8,         // 风扇模式 0:通风, 1:睡眠, 2:制冷, 3:强劲, (4:自动, 5:制热, 6:除湿)
      fs: 0,         // 风扇转速 1-5档
      fl: 0,         // 氛围灯 0:关, 1:开
      light: 0,      // 照明灯 0:关, 1:开
      lock: 0,       // 锁定 0:关, 1:开
      sxbf: 0,       // 上下摆风 0:关, 1:开
      zybf: 0,       // 左右摆风 0:关, 1:开
      fu: 0,         // 负离子 0:关, 1:开
      timer: 0,      // 定时 0-480 (对应0-8小时)
      bv: 0,         // 电瓶电压
      it: 0,         // 进风温度
      ot: 0,         // 出风温度
      err: 0,        // 故障代码
      online: false,
      signalStrength: 0,
      clock: false,   // 内部标记是否有定时
      timerDisplay: '00:00'
    },
    offlineDeviceStatus: {
      ps: 0,         // 开关状态 0:关, 1:开
      temp: 0,     // 设定温度 50-400 (对应5-40度)
      fm: 8,         // 风扇模式 0:通风, 1:睡眠, 2:制冷, 3:强劲, (4:自动, 5:制热, 6:除湿)
      fs: 0,         // 风扇转速 1-5档
      fl: 0,         // 氛围灯 0:关, 1:开
      light: 0,      // 照明灯 0:关, 1:开
      lock: 0,       // 锁定 0:关, 1:开
      sxbf: 0,       // 上下摆风 0:关, 1:开
      zybf: 0,       // 左右摆风 0:关, 1:开
      fu: 0,         // 负离子 0:关, 1:开
      timer: 0,      // 定时 0-480 (对应0-8小时)
      bv: 0,         // 电瓶电压
      it: 0,         // 进风温度
      ot: 0,         // 出风温度
      err: 0,        // 故障代码
      online: false,
      signalStrength: 0,
      clock: false   // 内部标记是否有定时
    },

    wxTimerList: [],
    // 定时弹窗相关
    showTimerModal: false,
    timerMinutes: 60, // 初始为 60 分钟
    // 定时刷新的状态
    showRefreshNotify: false,
    formattedTimer: '1 小时',

    // 蓝牙相关状态
    showBluetoothModal: false,
    isSearchingBluetooth: false,
    bluetoothDevices: [],
    bluetoothSearchTimer: 30,
    boundBluetoothDeviceIds: [], // 用户已绑定的蓝牙设备MAC地址（deviceId）列表
    connectedDevice: null, // 当前连接的蓝牙设备
    isBluetoothConnected: false,
    serviceId: '', // 蓝牙服务ID
    characteristicId: '', // 蓝牙特征值ID
    showAddDeviceDropdown: false, // 添加设备下拉菜单显示状态
    showModeDropdown: false, // 模式选择下拉菜单
    showSwingDropdown: false, // 摆风选择下拉菜单
    showFunctionDropdown: false, // 功能选择下拉菜单


    //错误信息
    errMsg: '',

    // 故障警告
    showFaultAlert: false, // 是否显示故障警告
    currentFaultInfo: null, // 当前故障信息

    isQuickSearch: false, // 快速搜索标志位
  },

  // ======== 调试日志（默认关闭，避免控制台刷屏）========
  _dbgEnabled() {
    try {
      return !!wx.getStorageSync('DEBUG_DEVICE_LOG');
    } catch (e) {
      return false;
    }
  },
  _dlog(scope, event, payload) {
    if (!this._dbgEnabled()) return;
    const prefix = `[${scope}] ${event}`;
    if (payload !== undefined) console.log(prefix, payload);
    else console.log(prefix);
  },
  _dwarn(scope, event, payload) {
    if (!this._dbgEnabled()) return;
    const prefix = `[${scope}] ${event}`;
    if (payload !== undefined) console.warn(prefix, payload);
    else console.warn(prefix);
  },
  onLoad() {
    //关闭加载弹窗
    setTimeout(() => {
      wx.hideLoading()
    }, 1500)

    // 初始化属性锁定器与指令队列
    this._propLocks = {};
    this._cmdQueue = [];
    this._isProcessingQueue = false;
    this._refreshMode = 'STOPPED';
    this._statusFailCount = 0; // 初始化连续失败计数器
    this._dlog('HOME', 'onLoad init done');
  },

  // 锁定某个属性，防止自动刷新在短时间内覆盖 UI
  lockProperty(prop) {
    if (!this._propLocks) this._propLocks = {};
    this._propLocks[prop] = Date.now();
    this._dlog('LOCK', 'lockProperty', { prop });
  },

  // 检查属性是否处于锁定状态 (3.5秒内)
  isPropertyLocked(prop) {
    if (!this._propLocks) return false;
    const lockTime = this._propLocks[prop];
    if (!lockTime) return false;
    const isLocked = (Date.now() - lockTime) < 3500;
    if (!isLocked) {
      delete this._propLocks[prop]; // 过期自动清除
    }
    return isLocked;
  },

  //下拉刷新事件
  onPullDownRefresh: function () {
    this.onShow();
  },

  onShow() {
    this.isPageActive = true;
    this.UserInfoStorageCheck();

    // 尝试从全局同步蓝牙连接状态（如刚从激活页面返回时）
    // 仅在当前页面尚未处于蓝牙连接态、且全局有已连接蓝牙设备时才同步
    if (app.globalData.isBluetoothConnected && app.globalData.bleDeviceId && !this.data.isBluetoothConnected) {
      const bleId = app.globalData.bleDeviceId;
      // 验证该蓝牙设备是否仍存在于设备列表中（可能已被删除）
      const existsInList = this.data.deviceList.some(d => d.deviceId === bleId);
      if (existsInList) {
        this._dlog('BT', 'sync global connected');
        this.setData({
          isBluetoothConnected: true,
          connectedDevice: { deviceId: bleId },
          serviceId: app.globalData.bleServiceId,
          characteristicId: app.globalData.bleWriteCharId,
          'deviceStatus.online': true,
          'deviceStatus.signalStrength': 31
        }, () => {
          this.startBluetoothDataListener();
          setTimeout(() => {
            this.getDeviceStatusByBluetooth();
          }, 500);
        });
      } else {
        this._dlog('BT', 'global connected missing in list, clear');
        app.globalData.isBluetoothConnected = false;
        app.globalData.bleDeviceId = '';
        app.globalData.bleServiceId = '';
        app.globalData.bleWriteCharId = '';
      }
    }

    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }

    this.loadUserData().then(() => {
      // 页面显示时，执行一次同步并在空闲时启动轮询
      if (this.isPageActive) {
        this.initPolling(); // 初始化
        this.loadDeviceStatus(true); // 立即同步一次
        this.startIdlePolling(); // 启动3s轮询
      }
    });

    this._dlog('HOME', 'onShow done');
    this.setData({
      showRefreshNotify: false
    })
    setTimeout(() => { wx.hideLoading(); }, 1500);
    wx.stopPullDownRefresh();
  },

  /**
   * 入口提示动画：短时间展开所有菜单后收回
   */
  triggerEntranceAnimation() {
    // 延迟一点点触发，等待页面渲染稳定
    setTimeout(() => {
      this.setData({
        showModeDropdown: true,
        showSwingDropdown: true,
        showFunctionDropdown: true,
        showAddDeviceDropdown: true
      });

      // 1.5秒后自动收回
      setTimeout(() => {
        this.setData({
          showModeDropdown: false,
          showSwingDropdown: false,
          showFunctionDropdown: false,
          showAddDeviceDropdown: false
        });
      }, 1500);
    }, 500);
  },

  onHide() {
    this.isPageActive = false;
    this.stopAllPolling();
    console.log('onHide()事件触发，已清除所有定时器');
  },

  onUnload() {
    this.isPageActive = false;
    this.stopAllPolling();
    console.log('onUnload()事件触发，已清除所有定时器和连接');
  },

  //缓存登陆信息检查
  UserInfoStorageCheck() {
    console.log('加载页面')
    if (app.globalData.hasUserInfo && app.globalData.userInfo) {
      this.setData({
        hasUserInfo: app.globalData.hasUserInfo,
        userInfo: app.globalData.userInfo
      });
      console.log("缓存登陆信息校验1：hasUserInfo：", this.data.hasUserInfo)
      console.log("缓存登陆信息校验2：usserInfo", this.data.userInfo)
    } else {
      console.log('用户未登录')
    }
  },

  // 跳转登录
  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  // 加载用户专属数据
  async loadUserData() {
    const userInfo = this.data.userInfo
    const hasUserInfo = this.data.hasUserInfo
    if (userInfo && hasUserInfo) {
      console.log('加载已激活产品')

      // 一次接口调用，同时获取4G设备和蓝牙设备
      let result = null;
      try {
        result = await deviceApi.getUserActiveDevice();
        if (!this.handleApiResult(result)) {
          result = null;
        }
      } catch (e) {
        console.error('[设备列表] 接口请求失败:', e);
      }

      // 1. 解析 4G 设备列表
      const myProductsList = this.formatActivateProduct(result);

      // 2. 解析蓝牙设备列表
      // btActivelist / btActiveList 可能在 result 顶层，也可能在 result.data 内部
      const btRaw = (result && result.btActivelist)
        ? result.btActivelist
        : (result && result.btActiveList)
          ? result.btActiveList
          : (result && result.data && result.data.btActivelist)
            ? result.data.btActivelist
            : (result && result.data && result.data.btActiveList)
              ? result.data.btActiveList
              : [];
      const bluetoothDevicesList = this.formatBluetoothDevices(btRaw);
      // console.log('[设备列表] 蓝牙设备列表:', bluetoothDevicesList);
      console.log('[设备列表] 接口完整返回结构:', JSON.stringify(result));

      // 3. 合并列表1 (4G设备在前，蓝牙设备在后)
      const combinedList = [...myProductsList, ...bluetoothDevicesList];

      this.setData({
        myProducts: myProductsList,
        deviceList: combinedList
      })

      wx.setStorageSync('myProductsList', myProductsList)

      // 更新设备列表 (用于下拉菜单和遥控)
      if (combinedList.length > 0) {
        const savedsn = wx.getStorageSync('selectedDeviceImei');
        console.log('保存的设备选中信息', savedsn)
        let selectedIndex = -1;
        if (savedsn) {
          selectedIndex = combinedList.findIndex(d => d.sn === savedsn || d.imei === savedsn);
        }

        // 如果没找到之前的设备，默认选第一个
        if (selectedIndex === -1) {
          selectedIndex = 0;
          wx.setStorageSync('selectedDeviceImei', combinedList[0].sn || combinedList[0].imei);
        }

        this.setData({
          selectedDeviceIndex: selectedIndex,
          selectedDevice: combinedList[selectedIndex],
        });

        // 加载设备状态
        await this.loadDeviceStatus();
      } else {
        // 设备列表为空，彻底清空所有遥控器状态
        this.stopAllPolling();
        if (this.timerInstance) {
          this.timerInstance.stop();
          this.timerInstance = null;
        }
        this.setData({
          deviceList: [],
          selectedDeviceIndex: -1,
          selectedDevice: null,
          deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
          deviceOnline: false,
          showFaultAlert: false,
          currentFaultInfo: null,
          showFaultManualOverlay: false,
          showRefreshNotify: false,
          isQuickSearch: false
        });
        wx.removeStorageSync('selectedDeviceImei');
      }
    }
  },

  //加载用户已激活产品（apiData 为 loadUserData 传入的接口返回结果）
  formatActivateProduct(apiData) {
    try {
      if (!apiData) {
        console.warn('[设备列表] 接口数据为空');
        return [];
      }

      // 兼容多种常见项目层结构：
      // 情况1: result.data 本身是数组
      // 情况2: result.data 是对象， data 数组在 result.data.activeList / result.data.list / result.data.records
      let list = null;
      if (apiData.data && Array.isArray(apiData.data.bindings)) {
        list = apiData.data.bindings;
      } else if (Array.isArray(apiData.data)) {
        list = apiData.data;
      } else if (apiData.data && Array.isArray(apiData.data.activeList)) {
        list = apiData.data.activeList;
      } else if (apiData.data && Array.isArray(apiData.data.list)) {
        list = apiData.data.list;
      } else if (apiData.data && Array.isArray(apiData.data.records)) {
        list = apiData.data.records;
      }

      if (!list) {
        console.warn('[设备列表] 未找到 4G 设备数组，实际 data 内容:', JSON.stringify(apiData.data));
        return [];
      }

      return list.map((item, index) => ({
        id: index + 1,
        name: item.modelName || (item.sn ? '驻车空调' + item.sn.slice(-4) : '模块设备'),
        modelName: item.modelName || (item.sn ? '驻车空调' + item.sn.slice(-4) : '驻车空调'),
        sn: item.sn,
        imei: item.imei,
        activationDate: this.formatTime(item.bindTime) || '--',
        warrantyDate: this.formatTime(item.expireTime) || '--',
        image: item.finishImages && item.finishImages.length > 0 ? item.finishImages[0] : '',
        status: 'active',
        connectionType: '4g',
        signalStrength: 0
      }));
    } catch (error) {
      console.error('[设备列表] 解析 4G 设备列表失败:', error);
      return [];
    }
  },

  // 格式化蓝牙设备列表（来自接口返回的 btActiveList）
  formatBluetoothDevices(btActiveList) {
    try {
      if (!btActiveList || btActiveList.length === 0) {
        console.log('[设备列表] 接口返回的蓝牙设备列表为空');
        return [];
      }

      // 获取本地缓存的蓝牙设备信息，用于恢复 iOS 的 UUID
      const savedBTDevices = wx.getStorageSync('savedBTDevices') || [];

      return btActiveList.map((item, index) => {
        // 优先从本地缓存寻找匹配的设备（通过 SN 匹配）
        const cachedDevice = savedBTDevices.find(d => d.sn === item.sn);

        // 如果有缓存且缓存中有有效的 deviceId，则使用缓存的 deviceId
        // 主要是为了解决 iOS 下 MAC 地址无法作为 deviceId 的问题
        const effectiveDeviceId = (cachedDevice && cachedDevice.deviceId) ? cachedDevice.deviceId : (item.mac || item.btName || '');

        return {
          id: `bt_${index}`,
          name: item.deviceName || item.btName || ('蓝牙设备' + (index + 1)),
          modelName: item.deviceName || item.btName || '蓝牙设备',
          sn: item.sn || '',
          btName: item.btName || '',
          mac: item.mac || '',
          deviceId: effectiveDeviceId, // 蓝牙连接用标识
          activationDate: this.formatTime(item.createTime) || '--',
          status: 'active',
          connectionType: 'bluetooth',
          signalStrength: 0,
          online: false
        };
      });
    } catch (error) {
      console.error('[设备列表] 解析蓝牙设备列表失败:', error);
      return [];
    }
  },

  // 头像加载错误处理
  onAvatarError(e) {
    console.log('头像加载失败，使用默认头像', e);
    this.setData({
      'userInfo.avatarUrl': ''
    });
  },

  //时间数据格式化
  formatTime(time) {
    if (!time) return '';
    const date = new Date(time);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  },

  // 切换下拉菜单显示状态
  toggleDropdown() {

    this.setData({
      showDropdown: !this.data.showDropdown,
      showDeviceModal: false, // 互斥显示
      showAddDeviceDropdown: false,
      showModeDropdown: false,
      showSwingDropdown: false,
      showFunctionDropdown: false
    });
  },

  // 切换添加设备下拉菜单
  toggleAddDeviceDropdown() {

    this.setData({
      showAddDeviceDropdown: !this.data.showAddDeviceDropdown,
      showDropdown: false,
      showDeviceModal: false,
      showModeDropdown: false,
      showSwingDropdown: false,
      showFunctionDropdown: false
    });
  },

  // 关闭所有下拉菜单 (点击外部时触发)
  closeAllDropdowns() {
    // 
    // 检查是否有任意菜单开启
    if (this.data.showDropdown || this.data.showDeviceModal || this.data.showAddDeviceDropdown ||
      this.data.showModeDropdown || this.data.showSwingDropdown || this.data.showFunctionDropdown) {
      this.setData({
        showDropdown: false,
        showDeviceModal: false,
        showAddDeviceDropdown: false,
        showModeDropdown: false,
        showSwingDropdown: false,
        showFunctionDropdown: false
      });
    }
  },

  // 空操作，仅用于阻止冒泡
  noOp() { },

  //产品激活事件
  onActivateProduct() {
    this.setData({
      showAddDeviceDropdown: false
    });

    if (!wx.getStorageSync('hasUserInfo')) {
      // 未登录，存储目标页面后跳转登录
      wx.showModal({
        title: '未登录',
        content: '4G远程遥控需要检测用户信息 \r\n点击确定跳转登录界面',
        success(res) {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/login/login' });
          }
        }
      })
      return;
    }
    console.log("设备激活")
    wx.navigateTo({ url: '/pages/client/activate/activate' });
  },

  //开启蓝牙连接（仅搜索已绑定的蓝牙设备）
  blueToothfunc() {
    wx.vibrateShort({ type: 'light' });
    this.setData({
      showAddDeviceDropdown: false
    });

    if (!wx.getStorageSync('hasUserInfo')) {
      // 未登录，存储目标页面后跳转登录
      wx.showModal({
        title: '未登录',
        content: '蓝牙连接需要检测用户信息 \r\n点击确定跳转登录界面',
        success(res) {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/login/login' });
          }
        }
      })
      return;
    }

    wx.navigateTo({
      url: "/pages/client/activate/bluetooth-connect"
    })
  },


  // --- Remote Control Methods (Moved from remote.js) ---

  // 切换设备选择弹窗
  toggleDeviceModal() {
    // 
    this.setData({
      showDeviceModal: !this.data.showDeviceModal,
      showDropdown: false, // 互斥显示
      showAddDeviceDropdown: false,
      showModeDropdown: false,
      showSwingDropdown: false,
      showFunctionDropdown: false
    });
  },

  // 选择设备
  onSelectDevice(e) {
    const index = e.currentTarget.dataset.index;
    const device = this.data.deviceList[index];

    // 情况 A: 点击的是蓝牙设备
    if (device.connectionType === 'bluetooth') {
      // 如果点击的是当前已连接的蓝牙设备，执行断开
      if (this.data.isBluetoothConnected && this.data.connectedDevice && this.data.connectedDevice.deviceId === device.deviceId) {
        console.log('[设备列表] 点击已连接蓝牙设备 -> 触发断开');
        this._disconnectBluetoothManual();
        this.setData({ showDeviceModal: false });
      } else {
        // 如果点击的是未连接的，或者是另一个蓝牙设备
        console.log('[设备列表] 点击未连接蓝牙设备 -> 触发连接');
        this._executeBTConnect(device);
      }
      return;
    }

    // 情况 B: 点击的是4G设备
    if (device.connectionType === '4g') {
      // 如果点击的是当前选中的4G设备
      if (this.data.selectedDeviceIndex === index) {
        // 如果是在线状态，执行“断开”（停止刷新）
        if (this.data.deviceStatus.online) {
          console.log('[设备列表] 点击活跃4G设备 -> 停止实时刷新');
          this.stopAllPolling();
          this.setData({
            'deviceStatus.online': false,
            showRefreshNotify: true
          });
          wx.showToast({ title: '已断连', icon: 'none' });
        } else {
          // 如果是离线状态，重新开启轮询
          console.log('[设备列表] 点击离线4G设备 -> 尝试重连刷新');
          this.initPolling();
          wx.showLoading({ title: '正在连接...', mask: true });
          this.loadDeviceStatus(true).then(isConnected => {
            wx.hideLoading();
            if (isConnected) {
              wx.showToast({ title: '连接成功', icon: 'success' });
            } else {
              wx.showModal({ title: '连接失败', content: '设备离线，请检查设备是否通电', showCancel: false });
              this.setData({
                deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
                deviceOnline: false
              });
            }
          }).catch(() => {
            wx.hideLoading();
            wx.showModal({ title: '连接失败', content: '系统连接异常，请重试', showCancel: false });
            this.setData({
              deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
              deviceOnline: false
            });
          });
          this.startIdlePolling();
        }
        this.setData({ showDeviceModal: false });
        return;
      }

      // 如果点击的是另一个4G设备，正常执行切换
      this.stopAllPolling();
      // 如果当前是蓝牙连接状态，需要先断开蓝牙连接
      if (this.data.isBluetoothConnected && this.data.connectedDevice) {
        console.log('[设备切换] 从蓝牙切换到4G，断开蓝牙连接');
        this._disconnectBluetoothManual();
      }

      this.setData({
        selectedDeviceIndex: index,
        selectedDevice: device,
        showDeviceModal: false,
        deviceStatus: { ...this.data.offlineDeviceStatus },
        deviceOnline: false
      });
      wx.setStorageSync('selectedDeviceImei', device.sn || device.imei);

      // 切换设备后对新设备继续轮询
      this.initPolling();
      wx.showLoading({ title: '切换并连接...', mask: true });
      this.loadDeviceStatus(true, this._dataVersion).then(isConnected => {
        wx.hideLoading();
        if (isConnected) {
          wx.showToast({ title: `已连接至 ${device.sn || '新设备'}`, icon: 'success' });
        } else {
          wx.showModal({ title: '连接失败', content: '设备离线，请检查设备是否通电', showCancel: false });
          this.setData({
            deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
            deviceOnline: false
          });
        }
      }).catch(() => {
        wx.hideLoading();
        wx.showModal({ title: '连接失败', content: '系统连接异常，请重试', showCancel: false });
        this.setData({
          deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
          deviceOnline: false
        });
      });
      this.startIdlePolling();
    }
  },

  /**
   * 手动断开蓝牙连接并清理状态
   */
  _disconnectBluetoothManual() {
    if (!this.data.connectedDevice) return;

    this.stopBluetoothDataListener();
    wx.closeBLEConnection({
      deviceId: this.data.connectedDevice.deviceId,
      success: () => {
        console.log('[蓝牙] 手动断开成功');
        wx.showToast({ title: '连接已断开', icon: 'none' });
      },
      fail: (err) => {
        console.error('[蓝牙] 手动断开失败', err);
      }
    });

    // 清空状态
    this.setData({
      isBluetoothConnected: false,
      connectedDevice: null,
      serviceId: '',
      characteristicId: '',
      'deviceStatus.online': false,
      deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
      deviceOnline: false
    });

    // 同步清除全局状态
    app.globalData.isBluetoothConnected = false;
    app.globalData.bleDeviceId = '';
    app.globalData.bleServiceId = '';
    app.globalData.bleWriteCharId = '';
  },

  // 取消配对/删除设备
  onUnpairDevice(e) {
    const index = e.currentTarget.dataset.index;
    const device = e.currentTarget.dataset.item;

    const deviceLabel = device.name || device.sn || '该设备';
    const confirmContent = device.connectionType === 'bluetooth'
      ? `确定要移除蓝牙设备【${deviceLabel}】吗？\n\n移除后该设备将无法使用智能遥控功能，需重新绑定才能恢复。`
      : `确定要解绑4G设备【${deviceLabel}】吗？\n\n解绑后该设备将无法使用智能遥控功能，需重新绑定才能恢复。`;

    wx.showModal({
      title: '确认移除设备',
      content: confirmContent,
      confirmText: '确认移除',
      confirmColor: '#e74c3c',
      success: async (res) => {
        if (res.confirm) {
          // 无论设备类型，先停止轮询和定时器，清除故障弹窗
          this.stopAllPolling();
          if (this.timerInstance) {
            this.timerInstance.stop();
            this.timerInstance = null;
          }
          this.setData({
            showFaultAlert: false,
            currentFaultInfo: null,
            showFaultManualOverlay: false
          });

          if (device.connectionType === 'bluetooth') {
            // 1. 尝试关闭蓝牙连接
            wx.closeBLEConnection({
              deviceId: device.deviceId,
              success: () => console.log("断开蓝牙连接成功"),
              fail: (err) => console.error("断开蓝牙连接失败", err)
            });

            // 清空本地蓝牙连接状态并关闭监听
            if (this.data.isBluetoothConnected && this.data.connectedDevice && this.data.connectedDevice.deviceId === device.deviceId) {
              this.stopBluetoothDataListener();
              this.setData({
                isBluetoothConnected: false,
                connectedDevice: null,
                serviceId: '',
                characteristicId: '',
                bluetoothDevice: ''
              });

              app.globalData.isBluetoothConnected = false;
              app.globalData.bleDeviceId = '';
              app.globalData.bleServiceId = '';
              app.globalData.bleWriteCharId = '';
            }

            // 2. 调用后端接口删除激活记录
            try {
              const btName = device.btName || device.name || '';
              if (btName) {
                const deleteRes = await deviceApi.deleteBluetoothActive(btName);
                console.log('[蓝牙删除] 服务端删除结果:', deleteRes);
              }
            } catch (deleteErr) {
              console.warn('[蓝牙删除] 服务端删除失败，继续本地移除:', deleteErr);
            }

            // 3. 从本地存储中移除该蓝牙设备
            let savedBTDevices = wx.getStorageSync('savedBTDevices') || [];
            savedBTDevices = savedBTDevices.filter(d => d.deviceId !== device.deviceId);
            wx.setStorageSync('savedBTDevices', savedBTDevices);

            wx.showToast({ title: '已移除蓝牙设备', icon: 'none' });
          } else {
            // 4G设备，尝试调用解绑接口
            try {
              const res = await deviceApi.unbind4GDevice(device.sn)
              if (!this.handleApiResult(res)) return;
              if (res && res.code == 200) {
                wx.showToast({ title: '解绑成功', icon: 'success' });
              } else {
                const confirmRes = await new Promise(resolve => {
                  wx.showModal({
                    title: '解绑失败',
                    content: res.msg || '无法从服务器解绑，是否仅在本地移除？',
                    success: resolve
                  });
                });
                if (!confirmRes.confirm) return;
              }
            } catch (error) {
              console.error('解绑失败', error);
            }
          }
          // 统一：删除完成后重新加载用户数据（loadUserData 会处理列表为空时的状态重置）
          await this.loadUserData();
        }
      }
    });
  },

  // 移除设备（仅操作本地列表和选中状态，不触发网络请求）
  removeDeviceFromList(index) {
    let deviceList = this.data.deviceList;
    if (!deviceList || deviceList.length <= index) return;

    const removedDevice = deviceList[index];
    deviceList.splice(index, 1);

    if (removedDevice && removedDevice.connectionType === 'bluetooth') {
      console.log('移除蓝牙设备:', removedDevice.name);
    }

    let selectedDeviceIndex = this.data.selectedDeviceIndex;
    let selectedDevice = this.data.selectedDevice;

    if (selectedDeviceIndex === index) {
      if (deviceList.length > 0) {
        selectedDeviceIndex = 0;
        selectedDevice = deviceList[0];
        wx.setStorageSync('selectedDeviceImei', selectedDevice.sn || selectedDevice.imei);
      } else {
        selectedDeviceIndex = -1;
        selectedDevice = null;
        wx.removeStorageSync('selectedDeviceImei');
      }
    } else if (selectedDeviceIndex > index) {
      selectedDeviceIndex--;
    }

    const updateData = { deviceList, selectedDeviceIndex, selectedDevice };

    if (deviceList.length === 0) {
      updateData.deviceStatus = { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' };
      updateData.deviceOnline = false;
      updateData.showFaultAlert = false;
      updateData.currentFaultInfo = null;
      updateData.showFaultManualOverlay = false;
      updateData.showRefreshNotify = false;
      updateData.isQuickSearch = false;
    }

    this.setData(updateData);
  },

  //定时
  async timerTest() {
    wx.vibrateShort({ type: 'light' });

    // Check if device is powered on
    if (!this.checkPower()) {
      this.setData({
        'deviceStatus.clock': false
      })
      return
    };

    // If timer is already running (clock is true and timer > 0)
    if (this.data.deviceStatus.clock && this.data.deviceStatus.timer > 0) {
      wx.showModal({
        title: '取消定时',
        content: `当前定时剩余 ${this.formatTimer(this.data.deviceStatus.timer)}，确定要取消吗？`,
        success: (res) => {
          if (res.confirm) {
            this.confirmTimer(0); // Cancel timer by setting to 0
          }
        }
      });
      return;
    }

    // Open timer setting modal
    this.setData({
      showTimerModal: true,
      timerMinutes: this.data.deviceStatus.timer > 0 ? this.data.deviceStatus.timer : 30, // Default to current or 30
      formattedTimer: this.formatTimer(this.data.deviceStatus.timer > 0 ? this.data.deviceStatus.timer : 30)
    });
  },

  // 增减定时（步长 30 分钟），限制在 30 - 480
  changeTimer(e) {
    wx.vibrateShort({ type: 'light' });
    const delta = parseInt(e.currentTarget.dataset.delta, 10) || 0;
    let m = this.data.timerMinutes + delta;
    if (m < 30) m = 30; // Minimum 30 mins for setting
    if (m > 480) m = 480;

    this.setData({
      timerMinutes: m,
      formattedTimer: this.formatTimer(m)
    });

  },

  closeTimerModal() {

    this.setData({ showTimerModal: false });
  },

  async confirmTimer(minutesOverride) {

    // Use override if provided (e.g., 0 for cancel), otherwise use selected minutes
    const minutes = (typeof minutesOverride === 'number') ? minutesOverride : this.data.timerMinutes;

    // 格式化为 HH:mm:ss 供 wxTimer 使用
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const formattedHMS = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;

    // 停止之前的计时器（如果存在）
    if (this.timerInstance) {
      this.timerInstance.stop();
      this.timerInstance = null;
    }

    // 先清除 UI 展示，防止旧数据闪烁
    let wxTimerList = this.data.wxTimerList;
    delete wxTimerList['timerBtn'];
    this.setData({ wxTimerList });

    // 初始化计时器 (仅当设定时间大于0时)
    if (minutes > 0) {
      // NOTE: Since the device handles the timer countdown, we might not need a local wxTimer for accurate countdown unless we want to simulate it locally. 
      // Relying on device status updates (via auto-refresh) is safer to keep in sync.
      // However, keeping existing logic for now if user wants local countdown feel.

      const timerInstance = new timer({
        beginTime: formattedHMS,
        name: 'timerBtn',
        complete: () => {
          wx.showToast({ title: '定时结束', icon: 'none' });
          // 清理状态
          let list = this.data.wxTimerList;
          delete list['timerBtn'];
          this.setData({
            wxTimerList: list,
            'deviceStatus.clock': false,
            'deviceStatus.timer': 0,
            'deviceStatus.timerDisplay': '00:00'
          });
          this.timerInstance = null;
        }
      });

      timerInstance.start(this);
      this.timerInstance = timerInstance;
    } else {
      this.timerInstance = null;
    }

    this.setData({
      showTimerModal: false,
      'deviceStatus.clock': minutes > 0,
      'deviceStatus.timer': minutes,
      'deviceStatus.timerDisplay': this._formatTimerDisplay(minutes)
    });
    this.bufferCommand('setTimer', minutes);

    const toastTitle = minutes > 0 ? `已设置定时 ${this.formatTimer(minutes)}` : '定时已取消';
    wx.showToast({ title: toastTitle, icon: 'none' });
  },

  formatTimer(mins) {
    if (mins <= 0) return '0 分钟';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} 分钟`;
    if (m === 0) return `${h} 小时`;
    return `${h} 小时 ${m} 分钟`;
  },

  // 格式化为 小时:分钟 格式
  _formatTimerDisplay(mins) {
    if (!mins || mins <= 0) return '00:00';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  },

  // 返回基础小时数（1 - 8 小时）字符串
  formatBaseHours(mins) {
    let h = Math.ceil((mins || 0) / 60);
    if (h < 1) h = 1;
    if (h > 8) h = 8;
    return `${h} 小时`;
  },

  // 加载设备状态返回处理 (支持版本控制中断)
  async loadDeviceStatus(force = false, expectedVersion) {
    // 检查版本号：如果当前全局版本号已经大于请求时的版本号，说明有新SET指令插入，直接丢弃本次GET结果
    const currentVersion = this._dataVersion || 0;
    if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
      this._dlog('POLL', `GET drop outdated request (req v${expectedVersion} < curr v${currentVersion})`);
      return;
    }

    if (this._isLoadingStatus) return;
    this._isLoadingStatus = true;

    try {
      const device = this.data.selectedDevice;
      if (!device) {
        this._dlog('STATUS', 'no selectedDevice, stop polling');
        this.stopAllPolling();
        return;
      }
      if (device.connectionType === 'bluetooth') {
        if (this.data.isBluetoothConnected) {
          // this.getDeviceStatusByBluetooth();
          this.stopAllPolling();
          this.setData({
            'deviceStatus.online': true,
            'deviceStatus.signalStrength': device.signalStrength || 31
          });
        } else {
          this._dlog('BT', 'not connected, skip status load');
        }
        return
      } else {
        const sn = device.sn;
        const requestSn = sn; // 记录本次请求的设备，防止切换设备后旧响应覆盖当前界面
        this._dlog('4G', 'GET device status', { sn, force, expectedVersion: expectedVersion ?? null });
        const res = await deviceApi.getDevicePropertyDetail(sn);
        if (!this.handleApiResult(res)) return;
        // 若已切换到其他设备，丢弃本响应，避免旧数据覆盖当前设备的离线状态
        if (!this.data.selectedDevice || this.data.selectedDevice.sn !== requestSn) {
          this._dlog('POLL', 'GET response dropped (device switched)', { requestSn, current: this.data.selectedDevice && this.data.selectedDevice.sn });
          return;
        }
        if (res.code === 200) {
          // 二次检查版本号：防止在 API 请求期间产生的新指令被旧数据覆盖
          const postRequestVersion = this._dataVersion || 0;
          if (expectedVersion !== undefined && expectedVersion !== postRequestVersion) {
            this._dlog('POLL', `GET response dropped (version advanced to v${postRequestVersion} > req v${expectedVersion})`);
            return;
          }

          this._statusFailCount = 0; // 成功则重置失败计数
          overTimeCount = 0;
          const props = res.data.properties;
          const signal = res.data.csq;
          //如果是强制通过指令后更新，或者过了不更新期，则同步远程状态
          if (force || !this.lastCommandTime || Date.now() - this.lastCommandTime > 2000) {
            // ... (keep existing filtering logic if needed, or just simplified below)

            // 过滤掉当前正在锁定的属性，防止 UI 回跳
            const filteredProps = {};
            if (props) {
              Object.keys(props).forEach(key => {
                if (!this.isPropertyLocked(key)) {
                  filteredProps[key] = props[key];
                }
              });
            }

            this.setData({
              deviceStatus: {
                ...this.data.deviceStatus,
                ...filteredProps,
                online: true,
                signalStrength: signal || 0,
                clock: props.timer > 0,
                timerDisplay: this._formatTimerDisplay(props.timer !== undefined ? props.timer : this.data.deviceStatus.timer)
              },
              deviceOnline: true,
              isQuickSearch: true
            });

            // 设备在线，尝试启动空闲轮询 (如果尚未启动)
            this.startIdlePolling();
          }
          return true; // 新增：返回成功标志
        }
        else if (res.code === 500) {
          this._statusFailCount = (this._statusFailCount || 0) + 1;
          this._dwarn('POLL', `GET failed (${this._statusFailCount}/3)`, { msg: res.msg });

          // 一旦接口返回设备离线，立即用新对象更新为离线、数据为空，保证界面刷新
          if (res.msg === '获取属性失败:设备不在线') {
            this.setData({
              deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
              deviceOnline: false
            });
          }

          // 只有连续失败3次才彻底停止轮询并提示
          if (this._statusFailCount >= 3) {
            if (res.msg === '获取属性失败:设备不在线') {
              wx.showModal({ title: '连接中断', content: '设备已离线，请检查设备是否通电', showCancel: false });
            }
            
            this.setData({
              deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
              deviceOnline: false
            });

            this.stopAllPolling();
            // 只有设备在线时才显示下拉刷新提示
            if (this.data.deviceStatus && this.data.deviceStatus.online) {
              this.setData({ showRefreshNotify: true });
            }
          } else {
            // 失败次数未达上限，静默处理，等待下一个轮询周期重试
            this._dlog('POLL', 'transient failure, will retry next tick', { force });
            // 如果是 FINAL_GET 失败了，确保依然能恢复 IDLE 轮询
            if (force) { this.startIdlePolling(); }
          }
        }
      }
      return false; // 新增：返回失败标志
    } catch (error) {
      console.error('加载设备状态失败:', error);
      this.setData({
        deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
        deviceOnline: false
      });
      return false; // 新增：返回失败标志
    } finally {
      this._isLoadingStatus = false;
      this.checkFaultStatus(this.data.deviceStatus);
    }
  },

  // --- 双模式智能轮询核心系统 ---

  // 初始化轮询状态
  initPolling() {
    if (this._dataVersion === undefined) this._dataVersion = 0;
    this._cmdQueue = [];
    this._isProcessingQueue = false;
    this.stopAllPolling();
  },

  // 停止所有轮询和计时
  stopAllPolling() {
    if (this._pollTimer) clearInterval(this._pollTimer);
    if (this._debounceTimer) clearTimeout(this._debounceTimer);
    if (this._longPressDelay) clearTimeout(this._longPressDelay); // Clear long press timers too
    if (this._longPressTimer) clearInterval(this._longPressTimer); // Clear long press timers too
    if (this._idleTimeout) clearTimeout(this._idleTimeout); // Clear inactivity timer
    this._pollTimer = null;
    this._debounceTimer = null;
    this._longPressDelay = null;
    this._longPressTimer = null;
    this._idleTimeout = null;
    this._dlog('POLL', 'stopAllPolling');
  },

  // 开启空闲轮询 (默认模式: 每3s执行一次GET)
  startIdlePolling() {
    if (this._pollTimer) return; // 避免重复开启
    // 检查基本条件
    const { userInfo, hasUserInfo, selectedDevice, deviceStatus } = this.data;
    if (!userInfo || !hasUserInfo || !selectedDevice || !this.isPageActive) return;

    // 关键逻辑：如果不在线，禁止启动轮询
    if (!deviceStatus.online) {
      this._dlog('POLL', 'skip startIdlePolling (offline)');
      return;
    }

    this._dlog('POLL', 'startIdlePolling (3s)');
    this.resetInactivityTimer(); // 启动/重置 5分钟超时计时器

    this._pollTimer = setInterval(() => {
      if (this.isPageActive) {
        // 二次检查在线状态
        if (!this.data.deviceStatus.online) {
          this.stopAllPolling();
          return;
        }

        const hasIdleGet = this._cmdQueue.some(t => t.type === 'IDLE_GET');
        if (!hasIdleGet) {
          this._enqueueTask({ type: 'IDLE_GET' });
        }
      }
    }, 3 * 1000);
  },

  // 重置空闲计时器 (5分钟无操作则停止刷新)
  resetInactivityTimer() {
    if (this._idleTimeout) clearTimeout(this._idleTimeout);
    this._idleTimeout = setTimeout(() => {
      this._dlog('POLL', 'inactive 5min -> stop');
      this.stopAllPolling();
      // 只有设备在线时才设置状态，但不进行任何界面提示
      if (this.data.deviceStatus && this.data.deviceStatus.online) {
        this.setData({
          showRefreshNotify: false
        });
      }
    }, 5 * 60 * 1000);
  },



  // 统一任务队列入队
  _enqueueTask(task) {
    if (!this._cmdQueue) this._cmdQueue = [];
    this._cmdQueue.push(task);
    if (!this._isProcessingQueue) {
      this._processNextInQueue();
    }
  },

  // 队列处理器
  async _processNextInQueue() {
    if (this._cmdQueue.length === 0) {
      this._isProcessingQueue = false;
      // 如果队列为空，且没有防抖计时器在运行，则尝试恢复空闲轮询
      if (!this._debounceTimer && !this._pollTimer && this.isPageActive && this.data.deviceStatus.online) {
        this._dlog('QUEUE', 'drained -> resume idle polling');
        this.startIdlePolling();
      }
      return;
    }

    this._isProcessingQueue = true;
    const task = this._cmdQueue.shift();

    try {
      if (task.type === 'SET') {
        this._dlog('QUEUE', 'SET', { action: task.action, value: task.value });
        await this.sendControlCommand(task.action, task.value);
      } else if (task.type === 'IDLE_GET' || task.type === 'FINAL_GET') {
        // --- 核心优化：指令插队拦截 ---
        // 如果当前是 GET 任务，但队列中出现了新的 SET 任务，则立即放弃本次 GET，优先处理 SET
        const hasPendingSet = this._cmdQueue.some(t => t.type === 'SET');
        if (hasPendingSet) {
          this._dwarn('QUEUE', `skip ${task.type} due to pending SET`);
          return;
        }

        this._dlog('QUEUE', task.type, { version: this._dataVersion || 0 });
        const isFinal = task.type === 'FINAL_GET';

        // --- 核心优化：非阻塞执行 ---
        // 关键点：不再 await 这个 GET 请求，允许它在后台慢慢等待网络返回。
        // 这样即便 GET 超时卡住 60s，下方的 finally 也会立即触发 setTimeout 执行队列里的下一个 SET 系列。
        this.loadDeviceStatus(isFinal, this._dataVersion).then(() => {
          if (isFinal) this._dlog('POLL', 'FINAL_GET completed');
        });
      }
    } catch (e) {
      console.error('[Queue] 执行异常:', e);
    } finally {
      // 断开栈，立即寻找下一个任务
      setTimeout(() => {
        this._processNextInQueue();
      }, 0);
    }
  },

  // --- UI 控制处理器 ---

  async togglePower() {
    wx.vibrateShort({ type: 'light' });
    const device = this.data.selectedDevice;
    const status = this.data.deviceStatus;

    if (!device || !status.online) {
      wx.showModal({ title: '操作失败', content: '设备不在线，请检查设备是否通电', showCancel: false });
      return;
    }

    const nextPs = status.ps === 1 ? 0 : 1;
    this.setData({ 'deviceStatus.ps': nextPs });
    wx.showToast({ title: nextPs ? '正在开机...' : '正在关机...', icon: 'loading' }, 1 * 1000);
    this.bufferCommand('setPower', nextPs);
  },



  increaseWindSpeed(isLongPress = false) {
    if (!this.checkPower()) return;
    if (!isLongPress) wx.vibrateShort({ type: 'medium' });
    let speed = this.data.deviceStatus.fs || 1;
    if (speed < 5) {
      speed++;
      this.data.deviceStatus.fs = speed; // 同步更新以便连续点击读到新值
      this.setData({ 'deviceStatus.fs': speed });
      this.showWindSpeedToast(speed);
      this.bufferCommand('setWindSpeed', speed);
    } else {
      if (!isLongPress) this.showControlToast('风速已到最大值');
    }
  },

  decreaseWindSpeed(isLongPress = false) {
    if (!this.checkPower()) return;
    if (!isLongPress) wx.vibrateShort({ type: 'medium' });
    let speed = this.data.deviceStatus.fs || 1;
    if (speed > 1) {
      speed--;
      this.data.deviceStatus.fs = speed; // 同步更新以便连续点击读到新值
      this.setData({ 'deviceStatus.fs': speed });
      this.showWindSpeedToast(speed);
      this.bufferCommand('setWindSpeed', speed);
    } else {
      if (!isLongPress) this.showControlToast('风速已到最小值');
    }
  },

  // 显示风速提示
  showWindSpeedToast(speed) {
    wx.showToast({
      title: `风速 ${speed} 档`,
      icon: 'none',
      duration: 500, // Short duration
      mask: false
    });
  },

  increaseTemperature(isLongPress = false) {
    if (!this.checkPower()) return;
    if (!isLongPress) wx.vibrateShort({ type: 'medium' });
    let temp = Math.floor((this.data.deviceStatus.temp || 250) / 10);
    if (temp < 32) {
      temp++;
      this.data.deviceStatus.temp = temp * 10; // 同步更新
      this.setData({ 'deviceStatus.temp': temp * 10 });
      this.bufferCommand('setTemperature', temp);
    } else {
      if (!isLongPress) this.showControlToast('温度已到最大值');
    }
  },

  decreaseTemperature(isLongPress = false) {
    if (!this.checkPower()) return;
    if (!isLongPress) wx.vibrateShort({ type: 'medium' });
    let temp = Math.floor((this.data.deviceStatus.temp || 250) / 10);
    if (temp > 5) {
      temp--;
      this.data.deviceStatus.temp = temp * 10; // 同步更新
      this.setData({ 'deviceStatus.temp': temp * 10 });
      this.bufferCommand('setTemperature', temp);
    } else {
      if (!isLongPress) this.showControlToast('温度已到最小值');
    }
  },

  // 长按控制
  onControlStart(e) {
    const action = e.currentTarget.dataset.action;
    if (!this[action]) return;

    // 清除上一次可能的残留定时器（防止响应重叠）
    if (this._longPressDelay) clearTimeout(this._longPressDelay);
    if (this._longPressTimer) clearInterval(this._longPressTimer);

    this.isLongPressing = true;
    this[action](false);

    this._longPressDelay = setTimeout(() => {
      this._longPressTimer = setInterval(() => {
        this[action](true);
      }, 150);
    }, 500);
  },

  onControlEnd() {
    this.isLongPressing = false;
    if (this._longPressDelay) clearTimeout(this._longPressDelay);
    if (this._longPressTimer) clearInterval(this._longPressTimer);
  },

  // 弹出菜单切换逻辑
  toggleModeDropdown() {
    this.setData({
      showModeDropdown: !this.data.showModeDropdown,
      showSwingDropdown: false,
      showFunctionDropdown: false,
      showAddDeviceDropdown: false,
      showDeviceModal: false
    });
  },

  toggleSwingDropdown() {
    this.setData({
      showSwingDropdown: !this.data.showSwingDropdown,
      showModeDropdown: false,
      showFunctionDropdown: false,
      showAddDeviceDropdown: false,
      showDeviceModal: false
    });
  },

  toggleFunctionDropdown() {
    this.setData({
      showFunctionDropdown: !this.data.showFunctionDropdown,
      showModeDropdown: false,
      showSwingDropdown: false,
      showAddDeviceDropdown: false,
      showDeviceModal: false
    });
  },

  // 模式与摆风切换
  selectMode(e) {
    const mode = parseInt(e.currentTarget.dataset.mode, 10);
    if (isNaN(mode) || !this.checkPower()) return;

    wx.vibrateShort({ type: 'light' });
    this.data.deviceStatus.fm = mode; // 同步更新本地副本
    this.setData({ 'deviceStatus.fm': mode, showModeDropdown: false });

    const modeName = { 0: '通风', 1: '睡眠', 2: '制冷', 3: '强劲', 4: '自动', 5: '制热' }[mode] || '自动';
    this.showControlToast(`${modeName}模式`);
    this.bufferCommand('setMode', mode);
  },

  selectSwing(e) {
    const type = e.currentTarget.dataset.type;
    if (!this.checkPower()) return;

    wx.vibrateShort({ type: 'light' });
    if (type === 'ud') {
      const next = this.data.deviceStatus.sxbf === 1 ? 0 : 1;
      this.setData({ 'deviceStatus.sxbf': next });
      this.showControlToast(next ? '开启上下摆风' : '关闭上下摆风');
      this.bufferCommand('setSwingUpDown', next);
    } else if (type === 'lr') {
      const next = this.data.deviceStatus.zybf === 1 ? 0 : 1;
      this.setData({ 'deviceStatus.zybf': next });
      this.showControlToast(next ? '开启左右摆风' : '关闭左右摆风');
      this.bufferCommand('setSwingLeftRight', next);
    }
  },

  selectFunction(e) {
    const func = e.currentTarget.dataset.func;
    const s = this.data.deviceStatus;
    if (!s.online) return;

    wx.vibrateShort({ type: 'light' });
    if (func === 'off') {
      this.data.deviceStatus.light = 0;
      this.data.deviceStatus.fl = 0;
      this.data.deviceStatus.fu = 0;
      this.setData({ 'deviceStatus.light': 0, 'deviceStatus.fl': 0, 'deviceStatus.fu': 0 });
      this.showControlToast('关闭所有额外功能');
    } else {
      const val = s[func] === 1 ? 0 : 1;
      this.data.deviceStatus[func] = val; // 同步更新本地副本
      this.setData({ [`deviceStatus.${func}`]: val });
      const names = { 'light': '照明', 'fl': '氛围灯', 'fu': '负离子' };
      this.showControlToast((names[func] || '功能') + (val ? '开启' : '关闭'));
    }
    this.bufferCommand('setLighting', true);
  },

  // 中断逻辑：收到SET指令
  bufferCommand(action, value) {
    this._dlog('QUEUE', 'bufferCommand SET received', { action, value });
    this.resetInactivityTimer(); // 用户操作，重置5分钟计时

    // 1. 版本号自增 (核心：任何正在进行的GET请求回来后对比版本号，不一致则丢弃)
    this._dataVersion = (this._dataVersion || 0) + 1;

    // 2. 立即停止空闲轮询并尝试清除挂起提示（自动唤醒）
    if (this.data.showRefreshNotify) {
      this._dlog('POLL', 'user action -> wake up link');
      this.setData({ showRefreshNotify: false });
      this._statusFailCount = 0; // 重置错误计数
    }

    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }

    // 3. 重置防抖计时器 (每次新SET到来都重置)
    if (this._debounceTimer) clearTimeout(this._debounceTimer);

    // 4. 属性锁定 (保持界面稳定)
    const actionToProp = {
      'setPower': ['ps'], 'setTemperature': ['temp'], 'setWindSpeed': ['fs'],
      'setMode': ['fm'], 'setLighting': ['light', 'fl', 'fu'],
      'setSwingUpDown': ['sxbf'], 'setSwingLeftRight': ['zybf'], 'setTimer': ['timer']
    };
    if (actionToProp[action]) actionToProp[action].forEach(p => this.lockProperty(p));

    // 5. 指令发送消抖 (针对温度、风速、摆风、灯光等连续操作)
    const debounceActions = ['setTemperature', 'setWindSpeed', 'setSwingUpDown', 'setSwingLeftRight', 'setLighting'];
    if (debounceActions.includes(action)) {
      if (!this._cmdDebounceTimers) this._cmdDebounceTimers = {};

      // 核心策略：将温度和风速进行任务归并 (捆绑发送)
      let debounceKey = action;
      if (action === 'setTemperature' || action === 'setWindSpeed') {
        debounceKey = 'setAirControl';
      }

      // 清除旧计时器
      if (this._cmdDebounceTimers[debounceKey]) {
        clearTimeout(this._cmdDebounceTimers[debounceKey]);
      }

      // 设置新计时器 (250ms 后执行入队)
      this._cmdDebounceTimers[debounceKey] = setTimeout(() => {
        this._executeEnqueue(debounceKey, value);
        delete this._cmdDebounceTimers[debounceKey];
      }, 250);

      this._dlog('DEBOUNCE', 'merged', { from: action, action: debounceKey, value });
    } else {
      // 非消抖指令直接执行
      this._executeEnqueue(action, value);
    }

    // 6. 开启/重置 1.5s 防抖计时器 -> 执行最终验证 -> 恢复轮询
    this._debounceTimer = setTimeout(() => {
      this._dlog('QUEUE', 'debounce settled -> enqueue FINAL_GET');
      this._enqueueTask({ type: 'FINAL_GET' });
    }, 1500);
  },

  // 内部方法：执行实际入队
  _executeEnqueue(action, value) {
    // 检查队列中是否已有相同action的SET指令，如果有则更新其value，否则添加
    const existingSetIndex = this._cmdQueue.findIndex(t => t.type === 'SET' && t.action === action);
    if (existingSetIndex > -1) {
      this._cmdQueue[existingSetIndex].value = value;
      this._dlog('QUEUE', 'overwrite pending SET', { action, value });

      // 如果队列处理器已停止但队列不为空，重新唤醒 (Safety Check)
      if (!this._isProcessingQueue && this._cmdQueue.length > 0) {
        this._dwarn('QUEUE', 'processor inactive, resume');
        this._processNextInQueue();
      }
    } else {
      this._enqueueTask({ type: 'SET', action, value });
    }
  },

  // 实际发送指令到 API
  async sendControlCommand(action, value) {
    const device = this.data.selectedDevice;
    if (!device || !this.data.deviceStatus.online) return;

    // 更新最后指令执行时间，用于 loadDeviceStatus 的不更新期判断
    this.lastCommandTime = Date.now();
    let property = {};
    const s = this.data.deviceStatus;
    switch (action) {
      case 'setPower': property.ps = value; break;
      case 'setAirControl':
        // 核心优化：同时下发温度和风速，实现属性打捆
        property.temp = s.temp;
        property.fs = s.fs;
        break;
      case 'setTemperature': property.temp = value * 10; break;
      case 'setWindSpeed': property.fs = value; break;
      case 'setMode': property.fm = value; break;
      case 'setLighting': property.light = s.light; property.fl = s.fl; property.fu = s.fu; break;
      case 'setSwingUpDown': property.sxbf = value; break;
      case 'setSwingLeftRight': property.zybf = value; break;
      case 'setTimer': property.timer = value; break;
    }

    // 根据当前设备连接类型发送指令
    try {
      if (device.connectionType === 'bluetooth') {
        if (this.data.isBluetoothConnected) {
          action === 'setTimer' ? this.sendBluetoothCommandTimer() : this.sendBluetoothCommand(s);
        } else {
          wx.showToast({ title: '蓝牙未连接', icon: 'none' });
        }
      } else {
        // 默认为 4G 发送
        const res = await deviceApi.setDeviceDesiredProperty(device.sn, property);
        if (res && res.code !== 200) wx.showToast({ title: res.msg || '操作失败', icon: 'none' });
      }
    } catch (err) {
      console.error('[Remote] 指令发送系统故障:', err);
    }
  },

  // 辅助函数：检查电源状态
  checkPower() {
    if (this.data.deviceStatus.ps !== 1) {
      wx.showToast({ title: '请先开机', icon: 'error' });
      return false;
    }
    return true;
  },

  // 辅助函数：显示控制反馈
  showControlToast(title) {
    wx.showToast({
      title: title,
      icon: 'none',
      duration: 1000
    });
  },

  // 检查故障状态
  async checkFaultStatus(newStatus) {
    const errCode = parseInt(newStatus.err) || 0;
    const lastErrCode = this.data.currentFaultInfo ? this.data.currentFaultInfo.errCode : 0;

    if (errCode > 0) {
      // 当发生新故障时（与上一次不同）才触发弹窗与动作，防止重复执行
      if (errCode === lastErrCode) {
        return;
      }

      let faultInfo = null;
      let errorCodeStr = `E${errCode}`;
      if (errCode === 11) errorCodeStr = 'EF';
      if (errCode === 12) errorCodeStr = 'HU';

      // 1. 优先尝试从云端查询故障代码手册
      try {
        const res = await repairApi.getRepairManualList({
          faultCode: errorCodeStr,
          type: 1 // 假设这是故障代码的类型，或者不加
        });
        
        if (res.code === 200 && res.data && res.data.length > 0) {
          // 找第一条匹配记录
          const cloudRecord = res.data[0];
          console.log('[Fault] 云端获取故障代码成功:', cloudRecord);
          // 适配云端返回的结构，并兼容本地所需的字段
          faultInfo = {
            code: cloudRecord.faultCode || errorCodeStr,
            title: cloudRecord.faultName || '未知故障',
            cause: cloudRecord.faultCause || '',
            solutions: cloudRecord.solution ? cloudRecord.solution.split('\n') : ['请联系售后'],
            videoUrl: cloudRecord.videoUrl || '',
            // 假设云端未返回优先级时，默认设为2。
            // 如果云端有定义级别，可替换为 cloudRecord.priority
            priority: cloudRecord.priority || 2 
          };
        }
      } catch (e) {
        console.error('[Fault] 云端查询故障代码失败，降级使用本地配置:', e);
      }

      // 2. 如果云端查询失败或未找到，兜底使用本地 FAULT_CODES
      if (!faultInfo) {
        faultInfo = FAULT_CODES[errCode];
        if (!faultInfo) {
           const foundKey = Object.keys(FAULT_CODES).find(k => 
             (errCode === 11 && FAULT_CODES[k].code === 'EF') || 
             (errCode === 12 && FAULT_CODES[k].code === 'HU')
           );
           if (foundKey) faultInfo = FAULT_CODES[foundKey];
        }
      }

      if (faultInfo) {
        const priority = faultInfo.priority || 2; // 默认轻微
        
        console.log(`[Fault] 检测到故障 ${faultInfo.code}:`, faultInfo.title, '优先级:', priority);
        wx.vibrateLong();

        this.setData({
          showFaultAlert: true,
          showFaultManualOverlay: true,
          currentFaultInfo: {
            ...faultInfo,
            errCode: errCode,
            priority: priority
          }
        });
      } else {
        // 未知故障代码
        console.warn(`[Fault] 未知故障代码: E${errCode}`);
        wx.vibrateLong();
        
        this.setData({
          showFaultAlert: true,
          showFaultManualOverlay: true,
          currentFaultInfo: {
            code: errorCodeStr,
            title: '未知故障',
            cause: '设备报告了一个未知的故障代码',
            solutions: ['请联系售后服务', '查看设备使用手册'],
            errCode: errCode,
            priority: 2
          }
        });
      }
    } else {
      // 无故障，清除之前记录的警告
      if (this.data.showFaultAlert || lastErrCode > 0) {
        console.log('[Fault] 故障已清除');
        this.setData({
          showFaultAlert: false,
          currentFaultInfo: null
        });
      }
    }
  },

  // 关闭故障警告
  closeFaultAlert() {
    this.setData({
      showFaultAlert: false
    });
  },

  // 显示当前故障的手册弹窗
  showFaultManual() {
    if (this.data.deviceStatus.err > 0 && this.data.currentFaultInfo) {
      wx.vibrateShort({ type: 'light' });
      this.setData({ showFaultManualOverlay: true });
    }
  },

  // 关闭当前故障的手册弹窗
  closeFaultManual() {
    this.setData({ showFaultManualOverlay: false });
  },

  // 跳转到维修手册
  goToManual() {
    wx.navigateTo({
      url: '/pages/manual/manual'
    });
  },

  // --- 蓝牙搜索与连接逻辑 ---

  async startBluetoothDiscovery() {
    if (this.data.isSearchingBluetooth) return;

    this.setData({
      isSearchingBluetooth: true,
      bluetoothSearchTimer: 30,
      bluetoothDevices: []
    });

    // 先检查手机蓝牙是否开启
    wx.getBluetoothAdapterState({
      success: (res) => {
        console.log('[蓝牙连接] 蓝牙适配器状态:', res);
        if (!res.available) {
          wx.showModal({
            title: '手机蓝牙未开启',
            content: '请先在手机设置中开启蓝牙功能',
            showCancel: false,
            confirmText: '知道了'
          });
          this.setData({
            isSearchingBluetooth: false,
            showBluetoothModal: false
          });
          return;
        }

        // 蓝牙已开启，直接搜索附近以颐尔福空调为前缀的蓝牙设备
        this.openAdapterAndSearch();
      },
      fail: (err) => {
        console.log('[蓝牙连接] 获取蓝牙状态失败，尝试继续:', err);
        this.openAdapterAndSearch();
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

  // 开启蓝牙适配器并搜索附近以颐尔福空调为前缀的蓝牙设备
  openAdapterAndSearch() {
    wx.openBluetoothAdapter({
      success: (res) => {
        console.log('蓝牙模块初始化成功');
        this.startSearch();
      },
      fail: (err) => {
        console.error('蓝牙初始化失败', err);
        this.setData({ isSearchingBluetooth: false, showBluetoothModal: false });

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

  // 搜索附近所有以颐尔福空调为前缀的蓝牙设备
  startSearch() {
    function filterFunc(d) {
      if ((d.name || d.localName) && d.name !== '未知设备') {
        const deviceName = (d.name || d.localName || '');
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
        console.log('开始搜索蓝牙设备（以颐尔福空调为前缀）');
        // 监听发现新设备
        wx.onBluetoothDeviceFound((res) => {
          const newDevices = res.devices.filter(filterFunc);
          if (newDevices.length > 0) {
            let list = this.data.bluetoothDevices;
            newDevices.forEach(device => {
              if (!list.find(d => d.deviceId === device.deviceId)) {
                console.log("发现设备:", device);
                // 保存RSSI信号强度
                device.rssi = device.RSSI || 0;
                list.push(device);
              } else {
                // 更新已存在设备的RSSI
                const existingIndex = list.findIndex(d => d.deviceId === device.deviceId);
                if (existingIndex !== -1) {
                  list[existingIndex].rssi = device.RSSI || list[existingIndex].rssi || 0;
                }
              }
            });
            // 按信号强度排序
            list.sort((a, b) => (b.rssi || 0) - (a.rssi || 0));
            this.setData({ bluetoothDevices: list });
          }
        });
      },
      fail: (err) => {
        console.error('搜索蓝牙设备失败', err);
      }
    });
  },

  //停止搜索蓝牙
  stopSearch() {
    if (this.searchCountdown) {
      clearInterval(this.searchCountdown);
      this.searchCountdown = null;
    }

    wx.stopBluetoothDevicesDiscovery({
      success: (res) => {
        console.log("停止蓝牙设备发现")
      }
    });
    wx.offBluetoothDeviceFound({
      success: (res) => {
        console.log("关闭蓝牙设备发现监听")
      }
    });
    this.setData({ isSearchingBluetooth: false });
  },

  //手动刷新蓝牙
  manualRefreshBluetooth() {
    this.stopSearch();
    wx.closeBluetoothAdapter();
    this.startBluetoothDiscovery();
  },

  //关闭蓝牙模式
  closeBluetoothModal() {
    this.stopSearch();
    wx.closeBluetoothAdapter();
    this.setData({ showBluetoothModal: false });
  },

  //连接蓝牙 (触发自搜索列表)
  connectToBluetooth(e) {
    const deviceId = e.currentTarget.dataset.id;
    const device = this.data.bluetoothDevices.find(d => d.deviceId === deviceId);
    this.stopSearch();

    if (device) {
      console.log('开始连接蓝牙设备', deviceId)
      this._executeBTConnect(device);
    }
  },

  // 核心蓝牙连接执行逻辑
  _executeBTConnect(device) {
    const deviceId = device.deviceId;

    // 检查deviceId是否存在且格式正确
    if (!deviceId || typeof deviceId !== 'string' || deviceId.trim() === '') {
      console.error('[蓝牙连接] 设备缺少有效的 deviceId 或格式非法:', device);
      wx.showToast({
        title: '蓝牙标识无效，请尝试重新搜索',
        icon: 'none',
        duration: 2500
      });
      return;
    }
    console.log('[蓝牙连接] 准备连接设备:', device.name, 'DeviceId:', deviceId);

    // 如果已经在连接中且是同一个设备，不再重复操作
    if (this.data.isBluetoothConnected && this.data.connectedDevice && this.data.connectedDevice.deviceId === deviceId) {
      this.setData({
        selectedDevice: this.data.deviceList.find(d => d.displayName === device.displayName || d.deviceId === deviceId),
        showBluetoothModal: false,
        showDeviceModal: false
      });
      wx.showToast({ title: '已连接', icon: 'none' });
      return;
    }

    // 如果之前连接的是其他蓝牙设备，先断开旧连接
    if (this.data.isBluetoothConnected && this.data.connectedDevice && this.data.connectedDevice.deviceId !== deviceId) {
      console.log('[蓝牙连接] 切换蓝牙设备，断开旧连接');
      this.stopBluetoothDataListener();
      wx.closeBLEConnection({
        deviceId: this.data.connectedDevice.deviceId,
        success: () => {
          console.log('[蓝牙连接] 旧连接已断开');
        },
        fail: (err) => {
          console.error('[蓝牙连接] 断开旧连接失败', err);
        }
      });
      this.setData({
        isBluetoothConnected: false,
        connectedDevice: null,
        serviceId: '',
        characteristicId: ''
      });
      app.globalData.isBluetoothConnected = false;
      app.globalData.bleDeviceId = '';
    }

    wx.showLoading({ title: '正在初始化蓝牙...', mask: true });

    // 先检查蓝牙状态
    wx.getBluetoothAdapterState({
      success: (res) => {
        console.log('[蓝牙连接] 蓝牙适配器状态:', res);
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

        // 如果蓝牙已开启并可用，停止搜索并直接连接
        this.stopSearch();
        this._startBLEConnection(deviceId, device);
      },
      fail: (err) => {
        console.log('[蓝牙连接] 获取蓝牙状态失败，尝试初始化:', err);
        this.proceedBLEConnectionFromIndex(deviceId, device);
      }
    });
  },

  proceedBLEConnectionFromIndex(deviceId, device) {
    // 必须首先初始化蓝牙适配器，否则会报 "not init" 错误
    wx.openBluetoothAdapter({
      success: (res) => {
        console.log('蓝牙适配器初始化成功');
        this.stopSearch(); // 停止可能的搜索
        this._startBLEConnection(deviceId, device);
      },
      fail: (err) => {
        console.error('蓝牙初始化失败', err);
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

  // 内部方法：执行实际的蓝牙连接
  _startBLEConnection(deviceId, device) {
    console.log('[蓝牙连接] 执行 wx.createBLEConnection, deviceId:', deviceId);
    wx.showLoading({ title: '正在连接设备...', mask: true });

    // 设置连接超时（15秒）
    const connectionTimeout = setTimeout(() => {
      wx.hideLoading();
      wx.closeBLEConnection({ deviceId });

      this.setData({
        deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
        deviceOnline: false,
        isBluetoothConnected: false
      });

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
        console.log('蓝牙连接成功', res);

        // 构建蓝牙设备元数据对象
        const bluetoothDevice = {
          id: 'bt_' + deviceId,
          name: device.name || device.localName || '蓝牙设备',
          sn: device.sn || device.name || device.localName || '蓝牙设备',
          imei: deviceId,
          deviceId: deviceId,
          activationDate: device.activationDate || '--',
          warrantyDate: device.warrantyDate || '--',
          image: device.image || '',
          status: 'active',
          online: true,
          connectionType: 'bluetooth',
          signalStrength: 31
        };

        // 更新本地列表状态
        let deviceList = this.data.deviceList || [];
        const existingIndex = deviceList.findIndex(d => d.deviceId === deviceId);
        if (existingIndex === -1) {
          deviceList.push(bluetoothDevice);
        } else {
          deviceList[existingIndex] = bluetoothDevice;
        }

        const newSelectedIndex = deviceList.findIndex(d => d.deviceId === deviceId);

        this.setData({
          connectedDevice: device,
          isBluetoothConnected: true,
          showBluetoothModal: false,
          showDeviceModal: false,
          deviceList: deviceList,
          selectedDeviceIndex: newSelectedIndex,
          selectedDevice: bluetoothDevice,
          'deviceStatus.online': true,
          isQuickSearch: true
        });

        // 更新全局蓝牙状态
        app.globalData.bleDeviceId = deviceId;
        app.globalData.isBluetoothConnected = true;

        // 持久化保存（保留本地存储作为缓存）
        let savedBTDevices = wx.getStorageSync('savedBTDevices') || [];
        const btIndex = savedBTDevices.findIndex(d => d.deviceId === deviceId);
        if (btIndex === -1) {
          savedBTDevices.push(bluetoothDevice);
        } else {
          savedBTDevices[btIndex] = bluetoothDevice;
        }
        wx.setStorageSync('savedBTDevices', savedBTDevices);
        wx.setStorageSync('selectedDeviceImei', bluetoothDevice.sn);

        wx.showToast({ title: '连接成功', icon: 'success' });

        // 获取服务并开始监听
        this.getBLEServices(deviceId)

      },
      fail: (err) => {
        clearTimeout(connectionTimeout); // 清除超时计时器
        console.error('蓝牙连接失败', err);
        wx.hideLoading();

        this.setData({
          deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
          deviceOnline: false,
          isBluetoothConnected: false
        });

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
        } else if (err.errCode === 10006) {
          errorTitle = '连接已断开';
          errorContent = '蓝牙连接意外断开，请重试';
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

  //获取服务id
  getBLEServices(deviceId) {
    wx.getBLEDeviceServices({
      deviceId,
      success: (res) => {
        console.log('获取服务列表成功', res.services);
        if (res.services.length > 0) {
          const serviceId = res.services[1] ? res.services[1].uuid : res.services[0].uuid;
          this.setData({ serviceId });
          app.globalData.bleServiceId = serviceId; // 同步到全局
          this.getBLECharacteristics(deviceId, serviceId);
        }
      }
    });
  },

  //获取特征id
  getBLECharacteristics(deviceId, serviceId) {
    wx.getBLEDeviceCharacteristics({
      deviceId,
      serviceId,
      success: (res) => {
        console.log('获取特征值成功', res.characteristics);
        const writeChar = res.characteristics.find(c => c.properties.write);
        if (writeChar) {
          this.setData({ characteristicId: writeChar.uuid });
          app.globalData.bleWriteCharId = writeChar.uuid; // 同步到全局
        }
        wx.showToast({
          title: '蓝牙连接成功！',
          icon: 'success'
        })
        // 连接成功开始监听蓝牙信息
        this.startBluetoothDataListener();

        // 延迟发送状态查询指令，确保监听已就绪
        setTimeout(() => {
          this.getDeviceStatusByBluetooth();
        }, 500);
      }
    });
  },

  // ==================== 蓝牙通信完整实现 ====================
  // 基于绿色图协议（集控中心发送到显示屏）

  /**
   * 构建并发送蓝牙控制指令
   * @param {Object} finalData - 包含action和value的指令对象
   */
  sendBluetoothCommand(finalData) {
    if (!this.data.isBluetoothConnected) return;

    // 26° 制冷模式 3档风速 默认开机指令 (如果不含头，7字节数据)
    // 原始: [0xAA, 0x39, 0x02, 0xB2, 0x1A, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]
    // 数据部分从 index 3 开始: B2 1A 00 00 00 00 00
    // B2 = 1011 0010 (开机, 制冷(3), 风速3(2))
    const deviceStatus = finalData;
    console.log('发送蓝牙指令的状态：', deviceStatus)
    const buffer = new ArrayBuffer(12);
    const dataView = new DataView(buffer);
    let data = [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];

    // 帧头 发送蓝牙指令
    dataView.setUint8(0, 0xAA);
    dataView.setUint8(1, 0xF1);
    dataView.setUint8(2, 0x02);

    //Byte 3 开机 模式 风速
    if (deviceStatus.ps === 1) {
      data[0] = 0x80 | ((deviceStatus.fm + 1) << 4) | (Math.max(0, deviceStatus.fs));
    } else {
      data[0] = 0x00
    }

    //byte 4 照明 扫风 负离子 0.5度标志
    if (deviceStatus.light === 1) { data[1] |= 0x01 };
    if (deviceStatus.fu === 1) { data[1] |= 0x08 };
    if (deviceStatus.sxbf === 1) { data[1] |= 0x10 };
    if (deviceStatus.zybf === 1) { data[1] |= 0x20 };

    // Byte 5: Temp Mapping
    let realTemp = Math.floor(deviceStatus.temp / 10);
    let encodedTemp = 0;
    if (realTemp >= 15 && realTemp <= 32) {
      encodedTemp = realTemp - 15;
    } else if (realTemp >= 5 && realTemp <= 14) {
      encodedTemp = realTemp + 25;
    } else {
      // 默认兜底：限制在 5-32 范围内并按逻辑转换
      if (realTemp < 5) encodedTemp = 30;
      else if (realTemp > 32) encodedTemp = 17;
    }
    data[2] = encodedTemp;

    //byte 6: 锁定状态 不做操作
    data[3] = deviceStatus.lock

    //byte 7 :氛围灯 1-255随机 0关闭
    if (deviceStatus.fl === 1) data[4] |= Math.floor(Math.random() * 254) + 1

    // Byte 8-10: 保留

    // 填充数据到 DataView
    for (let i = 0; i < 8; i++) {
      dataView.setUint8(3 + i, data[i]);
    }

    // 计算校验位 (逻辑和取低8位，再取反)
    let sum = 0;
    for (let i = 0; i < 11; i++) {
      sum += dataView.getUint8(i);
    }
    let checksum = (~(sum & 0xFF)) & 0xFF;
    dataView.setUint8(11, checksum);

    // 格式化指令为16进制字符串以便打印
    let hexStr = "";
    for (let i = 0; i < dataView.byteLength; i++) {
      let b = dataView.getUint8(i).toString(16).toUpperCase();
      hexStr += (b.length === 1 ? "0" + b : b) + " ";
    }
    console.log('[蓝牙指令] 发送16进制:', hexStr);
    // 发送
    wx.writeBLECharacteristicValue({
      deviceId: this.data.connectedDevice.deviceId,
      serviceId: this.data.serviceId,
      characteristicId: this.data.characteristicId,
      value: buffer,
      success: (res) => {
        console.log('[蓝牙发送] 指令发送成功');
        console.log('指令发送返回信息', res)
        // 保存最后一次发送的指令（完整buffer转数组保存）
        // 转换 ArrayBuffer 为数组
        const sentBytes = [];
        for (let i = 0; i < 12; i++) sentBytes.push(dataView.getUint8(i));
        // wx.setStorageSync('lastCommand', sentBytes);
      },
      fail: (err) => {
        console.error('[蓝牙发送] 指令发送失败', err);
        if (err.errCode === 10006) {
          this.setData({ isBluetoothConnected: false });
          wx.showToast({ title: '蓝牙连接已断开', icon: 'none' });
        }
      }
    });
  },

  //发送定时指令
  sendBluetoothCommandTimer() {
    const deviceStatus = this.data.deviceStatus;
    const buffer = new ArrayBuffer(12);
    const dataView = new DataView(buffer);

    // 帧头
    dataView.setUint8(0, 0xAA);
    dataView.setUint8(1, 0xF1);
    // 修改为 0x03 指令格式
    dataView.setUint8(2, 0x03);

    let timerData = [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
    // timer[0]和timer[1]代表定时的时间，取值范围从1-480
    // 根据用户最新修改：timerData[1]放高位，timerData[0]放低位
    timerData[1] = (deviceStatus.timer >> 8) & 0xFF;
    timerData[0] = deviceStatus.timer & 0xFF;

    for (let i = 0; i < 8; i++) {
      dataView.setUint8(3 + i, timerData[i]);
    }

    // 计算校验位 (逻辑和取低8位，再取反)
    let sum = 0;
    for (let i = 0; i < 11; i++) {
      sum += dataView.getUint8(i);
    }
    let checksum = (~(sum & 0xFF)) & 0xFF;
    dataView.setUint8(11, checksum);

    let hexStr = "";
    for (let i = 0; i < dataView.byteLength; i++) {
      let b = dataView.getUint8(i).toString(16).toUpperCase();
      hexStr += (b.length === 1 ? "0" + b : b) + " ";
    }
    console.log('[蓝牙指令] 发送定时16进制:', hexStr);

    wx.writeBLECharacteristicValue({
      deviceId: this.data.connectedDevice.deviceId,
      serviceId: this.data.serviceId,
      characteristicId: this.data.characteristicId,
      value: buffer,
      success: (res) => {
        console.log('[蓝牙发送] 定时指令发送成功');
        console.log('指令发送返回信息', res)
      },
      fail: (err) => {
        console.error('[蓝牙发送] 定时指令发送失败', err);
        if (err.errCode === 10006) {
          this.setData({ isBluetoothConnected: false });
          wx.showToast({ title: '蓝牙连接已断开', icon: 'none' });
        }
      }
    });
  },

  //蓝牙查询设备状态
  getDeviceStatusByBluetooth() {
    if (!this.data.isBluetoothConnected) return;

    const buffer = new ArrayBuffer(12);
    const dataView = new DataView(buffer);
    let data = [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];

    dataView.setUint8(0, 0xAA);
    dataView.setUint8(1, 0xF1);
    dataView.setUint8(2, 0x01);

    for (let i = 0; i < 9; i++) {
      dataView.setUint8(3 + i, data[i]);
    }
    let sum = 0;
    for (let i = 0; i < 11; i++) {
      sum += dataView.getUint8(i);
    }
    let checksum = (~(sum & 0xFF)) & 0xFF;
    dataView.setUint8(11, checksum);

    wx.writeBLECharacteristicValue({
      deviceId: this.data.connectedDevice.deviceId,
      serviceId: this.data.serviceId,
      characteristicId: this.data.characteristicId,
      value: buffer,
      success: (res) => {
        console.log('[蓝牙发送] 查询指令发送成功');
        // 保存最后一次发送的指令（完整buffer转数组保存）
        const sentBytes = [];
        for (let i = 0; i < 12; i++) sentBytes.push(dataView.getUint8(i));
        // wx.setStorageSync('lastCommand', sentBytes);
      },
      fail: (err) => {
        console.error('[蓝牙发送] 指令发送失败', err);
        if (err.errCode === 10006) {
          this.setData({ isBluetoothConnected: false });
          wx.showToast({ title: '蓝牙连接已断开', icon: 'none' });
        }
      }
    });
  },

  /**
  * 解析蓝牙接收到的数据（基于橙色图协议 - 显示屏发送到集控中心）
  * @param {ArrayBuffer} buffer - 接收到的数据包
  */
  parseBluetoothData(buffer) {
    const dataView = new DataView(buffer);

    let hexStr = "";
    for (let i = 0; i < dataView.byteLength; i++) {
      let b = dataView.getUint8(i).toString(16).toUpperCase();
      hexStr += (b.length === 1 ? "0" + b : b) + " ";
    }
    console.log('[蓝牙指令] 接收16进制:', hexStr);

    // 验证帧头
    if (dataView.getUint8(0) !== 0x55 || dataView.getUint8(1) !== 0x3D) {
      console.warn('[蓝牙接收] 无效的帧头');
      return null;
    }

    // 验证固定字节
    if (dataView.getUint8(2) !== 0x01) {
      console.warn('[蓝牙接收] 无效的固定字节');
      return null;
    }

    const parsedData = {};

    // 字节#3: 开关机标志位
    const byte3 = dataView.getUint8(3);
    parsedData.powerOn = (byte3 & 0x80) !== 0; // bit7

    // bit6-4: 模式
    const modeValue = (byte3 >> 4) & 0x07;
    // const modeNames = ['通风', '睡眠', '制冷', '强劲', '自动', '制热', '除湿'];
    // const modeKeys = ['1', '2', '3', '4', '5', '6', '7'];
    parsedData.mode = modeValue - 1;

    // bit3-0: 风速
    parsedData.windSpeed = (byte3 & 0x0F);

    //byte 4:功能标志位
    const byte4 = dataView.getUint8(4);
    //bite 0:照明
    parsedData.ligth = (byte4 & 0x01) !== 0;
    //bite 1:新风（备用
    //bite 2:换气（备用
    //bite 3:负离子
    parsedData.fu = (byte4 & 0x08) !== 0;
    //bite 4:上下扫风
    parsedData.sxbf = (byte4 & 0x10) !== 0;
    //bite 5:左右扫风
    parsedData.zybf = (byte4 & 0x20) !== 0;
    //bite 6:0.5度标志，如果为1，返回的温度+0.5度
    parsedData.halfTemp = (byte4 & 0x40) !== 0;

    //byte 5:进风温度
    const byte5 = dataView.getUint8(5);
    let formatByte5 = byte5;
    parsedData.it = formatByte5;

    //byte 6:出风温度
    const byte6 = dataView.getUint8(6);
    parsedData.ot = byte6;

    //byte 7 - 8:电瓶电压
    const byte7 = dataView.getUint8(7);
    const byte8 = dataView.getUint8(8);
    parsedData.voltage = (byte8 * 256 + byte7);

    //byte 9 - 10:定时剩余时间 单位分钟
    const byte9 = dataView.getUint8(9);
    const byte10 = dataView.getUint8(10);
    parsedData.remainingTime = (byte9 + byte10 * 256);

    //byte 11:锁定状态
    const byte11 = dataView.getUint8(11);
    parsedData.lock = byte11;

    //byte 12:故障代码1
    const byte12 = dataView.getUint8(12);
    const fault1Value = {
      '0': 'none',
      '2': 'E2',
      '3': 'E3',
      '4': 'E4',
      '6': 'E6',
      '7': 'E7',
      '8': 'E8',
      '9': 'E9',
      '10': 'E10'
    }
    // if (!fault1Value[byte12]) {
    //   parsedData.err1 = fault1Value[0];
    // } else {
    //   parsedData.err1 = fault1Value[byte12];
    // }
    parsedData.err1 = byte12

    //byte 13:故障代码2
    const byte13 = dataView.getUint8(13);
    const fault2Value = {
      '1': 'E1/LU',
      '2': 'FJ/EF',
      '3': 'HU'
    }
    // if (!fault2Value[byte13]) {
    //   parsedData.err2 = '';
    // } else {
    //   parsedData.err2 = fault2Value[byte13];
    // }
    if (parsedData.err2 > 1) {
      parsedData.err2 = byte13 + 9;
    } else {
      parsedData.err2 = byte13;
    }

    const errCode = parsedData.err2 ? parsedData.err2 : parsedData.err1;

    //byte 14:设定温度
    const byte14 = dataView.getUint8(14);
    if (byte14 < 17) {
      parsedData.setTemp = byte14 + 15;
    }
    else if (byte14 > 29) {
      parsedData.setTemp = byte14 - 25;
    }

    //byte 15:氛围灯
    const byte15 = dataView.getUint8(15);
    parsedData.fl = byte15;

    // 打印解析结果
    console.log('[蓝牙接收] 解析数据:', parsedData);

    // 逻辑：如果是最近刚发送过指令（1.5秒内），则跳过本次设备上报的数据同步
    // 防止指令执行中设备返回旧状态导致 UI 抖动
    // if (this.lastCommandTime && (Date.now() - this.lastCommandTime < 1500)) {
    //   console.log('[蓝牙接收] 近期有指令发送，跳过本次状态同步以防抖动');
    //   return;
    // }

    // 构造待更新的数据，并检查属性锁定
    const updatePayload = {};
    const bluetoothMap = {
      'ps': parsedData.powerOn ? 1 : 0,
      'fm': parsedData.mode,
      'fs': parsedData.windSpeed,
      'temp': parsedData.setTemp * 10,
      'sxbf': parsedData.sxbf ? 1 : 0,
      'zybf': parsedData.zybf ? 1 : 0,
      'light': parsedData.ligth ? 1 : 0,
      'fl': parsedData.fl,
      'fu': parsedData.fu ? 1 : 0,
      'it': parsedData.it,
      'ot': parsedData.ot,
      'bv': parsedData.voltage,
      'err': errCode,
      'lock': parsedData.lock,
      'timer': parsedData.remainingTime,
      'signalStrength': this.data.selectedDevice ? (this.data.selectedDevice.signalStrength || 31) : 31
    };

    Object.keys(bluetoothMap).forEach(key => {
      if (!this.isPropertyLocked(key)) {
        updatePayload[`deviceStatus.${key}`] = bluetoothMap[key];
      } else {
        console.log(`[Bluetooth/Lock] 正在跳过锁定属性: ${key}`);
      }
    });

    // 总是更新的非锁定状态
    updatePayload['deviceStatus.online'] = true;
    updatePayload['deviceStatus.timerDisplay'] = this._formatTimerDisplay(parsedData.remainingTime);

    this.setData(updatePayload);
    console.log('蓝牙返回信息解析结果', this.data.deviceStatus)
    // 检查故障状态
    this.checkFaultStatus(this.data.deviceStatus);
  },

  /**
  * 启动蓝牙数据监听
  */
  startBluetoothDataListener() {
    if (!this.data.isBluetoothConnected) return;

    wx.onBLECharacteristicValueChange((res) => {
      console.log('[蓝牙接收] 收到数据:', res);
      this.parseBluetoothData(res.value);
    });

    // 启用notify
    wx.notifyBLECharacteristicValueChange({
      deviceId: this.data.connectedDevice.deviceId,
      serviceId: this.data.serviceId,
      characteristicId: this.data.characteristicId,
      state: true,
      success: () => {
        console.log('[蓝牙接收] 数据监听已启动');
      },
      fail: (err) => {
        console.error('[蓝牙接收] 启动监听失败', err);
      }
    });

    wx.onBLEConnectionStateChange((res) => {
      console.log(`device ${res.deviceId} state has changed, connected: ${res.connected}`)
      if (!res.connected) {
        app.globalData.isBluetoothConnected = false;
        app.globalData.bleDeviceId = '';
        app.globalData.bleServiceId = '';
        app.globalData.bleWriteCharId = '';

        this.stopBluetoothDataListener();

        wx.showModal({
          title: '连接异常',
          content: '蓝牙连接已断开',
          showCancel: false
        });

        this.setData({
          isBluetoothConnected: false,
          connectedDevice: null,
          'deviceStatus.online': false,
          deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
          deviceOnline: false
        });
      }
    })
  },

  /**
   * 停止蓝牙数据监听
   */
  stopBluetoothDataListener() {
    console.log('正在关闭蓝牙监听...');

    // 取消特征值变化监听
    wx.offBLECharacteristicValueChange();
    // 取消连接状态变化监听
    wx.offBLEConnectionStateChange();

    if (this.data.connectedDevice && this.data.serviceId && this.data.characteristicId) {
      // 停止notify
      wx.notifyBLECharacteristicValueChange({
        deviceId: this.data.connectedDevice.deviceId,
        serviceId: this.data.serviceId,
        characteristicId: this.data.characteristicId,
        state: false,
        success: () => {
          console.log('[蓝牙接收] 数据监听已停止');
        },
        fail: (err) => {
          console.error('[蓝牙接收] 停止监听失败', err);
        }
      });
    }
  },

  /**
   * 统一重置所有设备相关状态（用于删除设备、设备列表清空、登出等场景）
   */
  resetDeviceState() {
    this.stopAllPolling();

    if (this.timerInstance) {
      this.timerInstance.stop();
      this.timerInstance = null;
    }

    let wxTimerList = this.data.wxTimerList;
    delete wxTimerList['timerBtn'];

    if (this._cmdDebounceTimers) {
      Object.keys(this._cmdDebounceTimers).forEach(key => {
        clearTimeout(this._cmdDebounceTimers[key]);
      });
      this._cmdDebounceTimers = {};
    }

    this._cmdQueue = [];
    this._isProcessingQueue = false;
    this._propLocks = {};
    this._statusFailCount = 0;

    this.setData({
      deviceList: [],
      selectedDeviceIndex: -1,
      selectedDevice: null,
      deviceStatus: { ...this.data.offlineDeviceStatus, timerDisplay: '00:00' },
      deviceOnline: false,
      isBluetoothConnected: false,
      connectedDevice: null,
      serviceId: '',
      characteristicId: '',
      showFaultAlert: false,
      currentFaultInfo: null,
      showFaultManualOverlay: false,
      showRefreshNotify: false,
      errMsg: '',
      wxTimerList,
      showTimerModal: false,
      showBluetoothModal: false,
      showDropdown: false,
      showDeviceModal: false,
      showAddDeviceDropdown: false,
      showModeDropdown: false,
      showSwingDropdown: false,
      showFunctionDropdown: false,
      isQuickSearch: false
    });

    app.globalData.isBluetoothConnected = false;
    app.globalData.bleDeviceId = '';
    app.globalData.bleServiceId = '';
    app.globalData.bleWriteCharId = '';
  },

  onLogout() {
    this.stopBluetoothDataListener();
    if (this.data.connectedDevice) {
      wx.closeBLEConnection({
        deviceId: this.data.connectedDevice.deviceId,
        fail: () => {}
      });
    }
    this.resetDeviceState();
  },

  // 统一处理 API 返回结果，校验登录态
  handleApiResult(res) {
    if (res && res.code === 401) {
      wx.stopPullDownRefresh();
      // 清除可能的轮询
      this.stopAutoRefresh();

      wx.showModal({
        title: '提醒',
        content: '登录信息已过期，请重新登录',
        showCancel: false,
        success: (modalRes) => {
          if (modalRes.confirm) {
            this.onGoLogin();
          }
        }
      });
      return false;
    }
    return true;
  }
});
