// pages/update/update.js
const app = getApp();
const repairApi = require('../../../utils/repairApi');

Page({
  data: {
    devices: [],
    deviceIndex: 0,
    currentDevice: null,
    btStatus: '未连接',

    otaPackages: [],
    selectedPackageIndex: -1,

    // OTA 升级控制
    updateProgress: 0,
    showProgress: false,
    isUpgrading: false,
    upgradePackets: [],
    totalPackets: 0,
    currentPacketIndex: 0
  },

  onLoad(options) {
    this.loadCachedDevices();
    this.fetchOtaPackages();
  },

  /**
   * 获取可用升级包
   */
  async fetchOtaPackages() {
    try {
      const res = await repairApi.getOtaPackageList('MB');
      // 适配 code 0 或 200
      if (res && (res.code === 0 || res.code === 200)) {
        const list = res.data || res.rows || [];
        // 兜底过滤：必须有下载地址
        const cleaned = (Array.isArray(list) ? list : []).filter(p => p && (p.fileUrl || p.downloadUrl || p.url));
        this.setData({ otaPackages: cleaned });
      }
    } catch (err) {
      console.error('获取升级包失败', err);
    }
  },

  /**
   * 只加载蓝牙设备
   */
  loadCachedDevices() {
    const savedBTDevices = wx.getStorageSync('savedBTDevices') || [];
    // 也从 myProductsList 中筛选蓝牙设备
    const myProductsList = (wx.getStorageSync('myProductsList') || []).filter(d => d.connectionType === 'bluetooth');

    const combinedList = [...myProductsList, ...savedBTDevices].map(device => {
      return {
        ...device,
        name: device.name || '蓝牙设备',
        sn: device.sn || device.imei || '未知序列号',
        swVersion: device.swVersion || 'V1.0.0'
      };
    });

    if (combinedList.length > 0) {
      const initialDevice = combinedList[0];
      this.setData({
        devices: combinedList,
        currentDevice: initialDevice,
        deviceIndex: 0
      });
      this.checkBTConnection(initialDevice);
    } else {
      this.setData({
        devices: [],
        currentDevice: null,
        btStatus: '无可用蓝牙设备'
      });
    }
  },

  checkBTConnection(device) {
    const isActuallyConnected = app.globalData.isBluetoothConnected && app.globalData.bleDeviceId === device.deviceId;
    this.setData({
      btStatus: isActuallyConnected ? '已连接' : '未连接'
    });
  },

  onDeviceChange(e) {
    const index = e.detail.value;
    const device = this.data.devices[index];
    this.setData({
      deviceIndex: index,
      currentDevice: device
    });
    this.checkBTConnection(device);
  },

  onPackageSelect(e) {
    this.setData({
      selectedPackageIndex: e.currentTarget.dataset.index
    });
  },

  /**
   * 开始升级流程：下载 -> 读取 -> 分包 -> 推送
   */
  async onStartUpgrade() {
    const { currentDevice, otaPackages, selectedPackageIndex, btStatus } = this.data;

    if (btStatus !== '已连接') {
      wx.showModal({
        title: '提示',
        content: '请先在首页连接该蓝牙设备',
        showCancel: false
      });
      return;
    }

    const pkg = otaPackages[selectedPackageIndex];
    if (!pkg || !pkg.fileUrl) {
      wx.showToast({ title: '升级包地址无效', icon: 'none' });
      return;
    }

    this.setData({ isUpgrading: true });
    wx.showLoading({ title: '正在下载固件...' });

    try {
      // 1. 下载文件
      const downloadRes = await this.downloadFile(pkg.fileUrl);

      // 2. 读取文件
      const fs = wx.getFileSystemManager();
      fs.readFile({
        filePath: downloadRes.tempFilePath,
        success: (readRes) => {
          wx.hideLoading();
          // 3. 准备分包
          this.prepareUpgradePackets(readRes.data);
        },
        fail: (err) => {
          throw new Error('读取固件失败');
        }
      });
    } catch (err) {
      console.error(err);
      wx.hideLoading();
      this.setData({ isUpgrading: false });
      wx.showModal({ title: '升级失败', content: err.message || '下载升级包失败', showCancel: false });
    }
  },

  downloadFile(url) {
    return new Promise((resolve, reject) => {
      wx.downloadFile({
        url: url,
        success: resolve,
        fail: reject
      });
    });
  },

  prepareUpgradePackets(arrayBuffer) {
    const data = new Uint8Array(arrayBuffer);
    const packetSize = 128; // 每包128字节
    const totalPackets = Math.ceil(data.length / packetSize);
    const packets = [];

    for (let i = 0; i < totalPackets; i++) {
      const start = i * packetSize;
      const end = Math.min(start + packetSize, data.length);
      const chunk = new Uint8Array(packetSize);
      chunk.set(data.slice(start, end));

      const buffer = new ArrayBuffer(140);
      const view = new DataView(buffer);
      view.setUint8(0, 0xAA);
      view.setUint8(1, 0x55);
      view.setUint16(2, totalPackets, true);
      view.setUint16(4, i + 1, true);
      view.setUint16(6, packetSize, true);
      for (let j = 0; j < packetSize; j++) {
        view.setUint8(8 + j, chunk[j]);
      }
      const checkData = new Uint8Array(buffer, 2, 134);
      const crc = this.calculateCRC16(checkData);
      view.setUint16(136, crc, true);
      view.setUint8(138, 0xCC);
      view.setUint8(139, 0x33);

      packets.push(buffer);
    }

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

  startBluetoothUpdate() {
    wx.onBLECharacteristicValueChange((res) => {
      this.handleBluetoothResponse(res.value);
    });
    this.sendSinglePacket(0);
  },

  sendSinglePacket(index) {
    const packet = this.data.upgradePackets[index];
    const device = this.data.currentDevice;

    const serviceId = app.globalData.bleServiceId || '0000FF00-0000-1000-8000-00805F9B34FB';
    const characteristicId = app.globalData.bleWriteCharId || '0000FF01-0000-1000-8000-00805F9B34FB';

    wx.writeBLECharacteristicValue({
      deviceId: device.deviceId,
      serviceId: serviceId,
      characteristicId: characteristicId,
      value: packet,
      success: () => {
        console.log(`[OTA] 已发送第 ${index + 1} 包`);
      },
      fail: (err) => {
        this.cancelUpgrade('蓝牙写入失败，请检查连接');
      }
    });
  },

  handleBluetoothResponse(buffer) {
    if (!this.data.isUpgrading) return;
    const view = new DataView(buffer);
    if (view.getUint8(0) !== 0x5A || view.getUint8(1) !== 0xA5) return;

    const index = view.getUint16(4, true);
    const status = view.getUint8(6);

    if (status === 1) {
      const nextIndex = this.data.currentPacketIndex + 1;
      if (nextIndex < this.data.totalPackets) {
        this.setData({
          currentPacketIndex: nextIndex,
          updateProgress: Math.floor((nextIndex / this.data.totalPackets) * 100)
        });
        this.sendSinglePacket(nextIndex);
      } else {
        this.setData({ updateProgress: 100 });
        this.finishUpgrade();
      }
    } else {
      this.cancelUpgrade(`设备接收第 ${index} 包失败`);
    }
  },

  onUserCancelUpgrade() {
    wx.showModal({
      title: '中止升级',
      content: '确定要停止升级吗？',
      success: (res) => {
        if (res.confirm) this.cancelUpgrade('用户中止升级');
      }
    });
  },

  cancelUpgrade(reason) {
    this.setData({ isUpgrading: false, showProgress: false });
    wx.showModal({ title: '升级失败', content: reason, showCancel: false });
  },

  finishUpgrade() {
    setTimeout(() => {
      this.setData({ showProgress: false, isUpgrading: false });
      wx.showToast({ title: '升级完成', icon: 'success' });
      const currentDevice = this.data.currentDevice;
      currentDevice.swVersion = this.data.otaPackages[this.data.selectedPackageIndex].version + '(最新)';
      this.setData({ currentDevice });
    }, 500);
  },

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
  }
})