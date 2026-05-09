// pages/client/lithium/location/location.js
// 锂电"我的位置"页：在地图上同时展示设备 LBS/GPS 位置和我的当前位置
const bmsApi = require('../../../../utils/bmsApi');
const locationUtil = require('../../../../utils/location');

function safeNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function pick(obj, ...keys) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return undefined;
}

// 简化版 Haversine（米）
function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function fmtDistance(meters) {
  if (!Number.isFinite(meters)) return '--';
  if (meters < 1000) return Math.round(meters) + ' m';
  return (meters / 1000).toFixed(2) + ' km';
}

Page({
  data: {
    sn: '',
    name: '锂电池',
    loading: true,
    refreshing: false,

    // 设备位置（优先 GPS，其次 LBS）
    deviceLocation: null,        // { latitude, longitude, source: 'gps'|'lbs', timeText }
    deviceLbs: null,             // { latitude, longitude, timeText }
    deviceGps: null,             // { latitude, longitude, timeText }

    // 我的位置
    myLocation: null,            // { latitude, longitude }

    // 地图
    mapCenter: { latitude: 0, longitude: 0 },
    mapScale: 14,
    markers: [],
    polyline: [],
    distanceText: '--',

    // 状态
    hasDeviceLocation: false,
    locateMyError: ''
  },

  onLoad(options) {
    const sn = options.sn || '';
    const name = options.name ? decodeURIComponent(options.name) : '锂电池';
    this.setData({ sn, name });
    this.refreshAll();
  },

  onPullDownRefresh() {
    this.refreshAll().finally(() => wx.stopPullDownRefresh());
  },

  ensureMapContext() {
    if (!this._mapCtx && typeof wx.createMapContext === 'function') {
      this._mapCtx = wx.createMapContext('lithiumLocationMap', this);
    }
    return this._mapCtx;
  },

  async refreshAll() {
    if (this.data.refreshing) return;
    this.setData({ refreshing: true });
    try {
      // 并行：设备位置 + 我的位置
      await Promise.all([this.loadDeviceLocation(), this.loadMyLocation()]);
      this.computeMapState();
    } finally {
      this.setData({ refreshing: false, loading: false });
    }
  },

  async loadDeviceLocation() {
    if (!this.data.sn) return;
    try {
      const res = await bmsApi.getBmsCacheDetail(this.data.sn);
      if (!res || res.code !== 200 || !res.data) {
        return;
      }
      const inner = res.data || {};
      const r = inner.result || inner.data || inner || {};

      const fmtTime = (ts) => {
        if (ts === null || ts === undefined || ts === '') return '';
        if (typeof ts === 'string' && /-/.test(ts) && !/^\d+$/.test(ts.trim())) return ts;
        const num = typeof ts === 'number' ? ts : Number(ts);
        if (!num || isNaN(num)) return String(ts);
        const d = new Date(num);
        if (isNaN(d.getTime())) return String(ts);
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      };

      const lbsLat = safeNum(pick(r, 'lbsLat', 'lbs_lat'));
      const lbsLng = safeNum(pick(r, 'lbsLng', 'lbs_lng'));
      const gpsLat = safeNum(pick(r, 'gpsLat', 'gps_lat'));
      const gpsLng = safeNum(pick(r, 'gpsLng', 'gps_lng'));
      const lbsTime = fmtTime(pick(r, 'lbsTime', 'lbs_time'));
      const gpsTime = fmtTime(pick(r, 'gpsTime', 'gps_time'));

      const deviceLbs = (lbsLat !== null && lbsLng !== null)
        ? { latitude: lbsLat, longitude: lbsLng, timeText: lbsTime || '--' }
        : null;
      const deviceGps = (gpsLat !== null && gpsLng !== null)
        ? { latitude: gpsLat, longitude: gpsLng, timeText: gpsTime || '--' }
        : null;

      const deviceLocation = deviceGps
        ? { ...deviceGps, source: 'gps' }
        : (deviceLbs ? { ...deviceLbs, source: 'lbs' } : null);

      this.setData({
        deviceLbs,
        deviceGps,
        deviceLocation,
        hasDeviceLocation: !!deviceLocation
      });
    } catch (e) {
      console.warn('[锂电位置] 拉取设备位置失败:', e);
    }
  },

  async loadMyLocation() {
    try {
      // gcj02：与小程序 <map> 默认坐标系一致
      const loc = await locationUtil.getSafeLocation({ type: 'gcj02' });
      const lat = safeNum(loc && loc.latitude);
      const lng = safeNum(loc && loc.longitude);
      if (lat !== null && lng !== null) {
        this.setData({ myLocation: { latitude: lat, longitude: lng }, locateMyError: '' });
      }
    } catch (err) {
      const msg = (err && err.errMsg) || (err && err.message) || '';
      const reason = msg.includes('auth') || msg.includes('scope.userLocation')
        ? '未授权定位权限'
        : '定位失败';
      this.setData({ locateMyError: reason });
    }
  },

  computeMapState() {
    const { deviceLocation, myLocation } = this.data;
    const markers = [];
    const polyline = [];

    if (deviceLocation) {
      markers.push({
        id: 1,
        latitude: deviceLocation.latitude,
        longitude: deviceLocation.longitude,
        iconPath: '/images/icons/location-red.svg',
        width: 32,
        height: 32,
        anchor: { x: 0.5, y: 1 },
        zIndex: 100,
        callout: {
          content: `${this.data.name}\n${deviceLocation.source === 'gps' ? 'GPS' : '基站'} · ${deviceLocation.timeText || ''}`,
          display: 'ALWAYS',
          padding: 8,
          borderRadius: 8,
          textAlign: 'center',
          color: '#1f2937',
          bgColor: '#ffffff',
          fontSize: 12
        }
      });
    }

    if (myLocation) {
      markers.push({
        id: 2,
        latitude: myLocation.latitude,
        longitude: myLocation.longitude,
        zIndex: 99,
        anchor: { x: 0.5, y: 1 },
        callout: {
          content: '我的位置',
          display: 'ALWAYS',
          padding: 8,
          borderRadius: 8,
          color: '#ffffff',
          bgColor: '#10b981',
          fontSize: 12
        }
      });
    }

    let mapCenter = { latitude: 0, longitude: 0 };
    let mapScale = 14;
    let distanceText = '--';

    if (deviceLocation && myLocation) {
      // 中点
      mapCenter = {
        latitude: (deviceLocation.latitude + myLocation.latitude) / 2,
        longitude: (deviceLocation.longitude + myLocation.longitude) / 2
      };
      const meters = haversineMeters(
        deviceLocation.latitude, deviceLocation.longitude,
        myLocation.latitude, myLocation.longitude
      );
      distanceText = fmtDistance(meters);
      // 简单按距离推导 scale
      if (meters < 500) mapScale = 16;
      else if (meters < 2000) mapScale = 14;
      else if (meters < 10000) mapScale = 12;
      else if (meters < 50000) mapScale = 10;
      else mapScale = 8;

      polyline.push({
        points: [
          { latitude: deviceLocation.latitude, longitude: deviceLocation.longitude },
          { latitude: myLocation.latitude, longitude: myLocation.longitude }
        ],
        color: '#10b98180',
        width: 4,
        dottedLine: true
      });
    } else if (deviceLocation) {
      mapCenter = { latitude: deviceLocation.latitude, longitude: deviceLocation.longitude };
      mapScale = 15;
    } else if (myLocation) {
      mapCenter = { latitude: myLocation.latitude, longitude: myLocation.longitude };
      mapScale = 15;
    }

    this.setData({
      markers,
      polyline,
      mapCenter,
      mapScale,
      distanceText
    });
  },

  // 重新定位
  onRecenterMy() {
    if (!this.data.myLocation) {
      wx.showToast({ title: this.data.locateMyError || '获取位置中...', icon: 'none' });
      return;
    }
    this.setData({ mapCenter: this.data.myLocation, mapScale: 16 });
  },

  onRecenterDevice() {
    if (!this.data.deviceLocation) {
      wx.showToast({ title: '设备暂无位置数据', icon: 'none' });
      return;
    }
    this.setData({ mapCenter: this.data.deviceLocation, mapScale: 16 });
  },

  // 切换显示 GPS / LBS
  switchToGps() {
    if (!this.data.deviceGps) {
      wx.showToast({ title: '该设备无 GPS 数据', icon: 'none' });
      return;
    }
    this.setData({
      deviceLocation: { ...this.data.deviceGps, source: 'gps' }
    }, () => this.computeMapState());
  },

  switchToLbs() {
    if (!this.data.deviceLbs) {
      wx.showToast({ title: '该设备无基站位置数据', icon: 'none' });
      return;
    }
    this.setData({
      deviceLocation: { ...this.data.deviceLbs, source: 'lbs' }
    }, () => this.computeMapState());
  },

  // 调用系统地图导航
  onNavigateToDevice() {
    const dev = this.data.deviceLocation;
    if (!dev) {
      wx.showToast({ title: '设备暂无位置数据', icon: 'none' });
      return;
    }
    wx.openLocation({
      latitude: dev.latitude,
      longitude: dev.longitude,
      name: this.data.name,
      address: `${dev.source === 'gps' ? 'GPS定位' : '基站定位'} · 上报时间 ${dev.timeText}`,
      scale: 16,
      fail: () => wx.showToast({ title: '打开地图失败', icon: 'none' })
    });
  },

  onRefresh() {
    wx.vibrateShort({ type: 'light' });
    this.refreshAll();
  }
});
