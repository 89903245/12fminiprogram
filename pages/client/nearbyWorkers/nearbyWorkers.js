const repairWorkerApi = require('../../../utils/repairWorkerApi');
const locationUtil = require('../../../utils/location');

function normalizeWorkersResponse(res) {
  const data = res && (res.data !== undefined ? res.data : res);
  if (!data) return [];

  if (Array.isArray(data)) return data;
  if (Array.isArray(data.list)) return data.list;
  if (Array.isArray(data.rows)) return data.rows;
  if (Array.isArray(data.records)) return data.records;
  if (data.data) {
    if (Array.isArray(data.data)) return data.data;
    if (Array.isArray(data.data.list)) return data.data.list;
    if (Array.isArray(data.data.rows)) return data.data.rows;
    if (Array.isArray(data.data.records)) return data.data.records;
  }
  return [];
}

function safeNum(v) {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function formatDistanceKm(v) {
  const n = safeNum(v);
  if (n === null) return null;
  return Number(n.toFixed(2));
}

function isInRegion(latitude, longitude, region) {
  if (!region) return true;
  const lat = safeNum(latitude);
  const lng = safeNum(longitude);
  if (lat === null || lng === null) return false;

  const sw = region.southwest || {};
  const ne = region.northeast || {};
  const swLat = safeNum(sw.latitude);
  const swLng = safeNum(sw.longitude);
  const neLat = safeNum(ne.latitude);
  const neLng = safeNum(ne.longitude);
  if (swLat === null || swLng === null || neLat === null || neLng === null) return true;

  return lat >= swLat && lat <= neLat && lng >= swLng && lng <= neLng;
}

function formatChooseLocationAddress(res) {
  const name = (res && res.name) || '';
  const addr = (res && res.address) || '';
  if (name && addr) return `${name} · ${addr}`;
  return name || addr || '已选择位置';
}

function isLocationPlaceholderText(text) {
  if (!text) return true;
  return (
    text.includes('点击选择') ||
    text.includes('当前位置') ||
    text.includes('定位') ||
    text.includes('经纬度')
  );
}

Page({
  data: {
    loading: false,
    locationText: '点击选择当前位置',
    locationHint: '可手动选择位置后查询附近维修工',
    myLocation: null,

    workers: [],

    // 需求：最多查询 30km 范围
    radiusKm: 30,

    mapCenter: { latitude: 0, longitude: 0 },
    mapScale: 12,
    calloutMinScale: 13,
    markers: [],
    markerIndex: {},
    _lastRegion: null
  },

  onLoad() {
    this._mapCtx = null;
    this.refreshNearby();
  },

  ensureMapContext() {
    if (!this._mapCtx && typeof wx.createMapContext === 'function') {
      this._mapCtx = wx.createMapContext('mainMap', this);
    }
    return this._mapCtx;
  },

  onRecenter() {
    const my = this.data.myLocation;
    const latitude = my ? safeNum(my.latitude) : null;
    const longitude = my ? safeNum(my.longitude) : null;
    if (latitude === null || longitude === null) return;

    // 与选点/进入页一致：以当前查询位置（myLocation）为地图中心，避免依赖 includePoints 与仅首次回正
    this.setData(
      {
        mapCenter: { latitude, longitude }
      },
      () => this.updateVisibleMarkers()
    );
  },

  onChooseLocation() {
    wx.chooseLocation({
      success: (res) => {
        const latitude = safeNum(res && res.latitude);
        const longitude = safeNum(res && res.longitude);
        if (latitude === null || longitude === null) {
          wx.showToast({ title: '位置选择失败', icon: 'none' });
          return;
        }

        this.setData({
          myLocation: { latitude, longitude },
          mapCenter: { latitude, longitude }
        });

        const displayAddress = formatChooseLocationAddress(res);

        this.setData({
          locationText: displayAddress,
          locationHint: '点击可重新选择位置'
        });

        this.refreshNearby({ latitude, longitude });
      },
      fail: (err) => {
        const msg = (err && err.errMsg) || '';
        if (msg.includes('auth') || msg.includes('authorize') || msg.includes('scope.userLocation') || msg.includes('chooseLocation')) {
          wx.showModal({
            title: '需要定位权限',
            content: '请在设置中开启定位权限，用于选择当前位置并查找附近维修工。',
            confirmText: '去设置',
            success: (r) => {
              if (r.confirm) wx.openSetting({});
            }
          });
        }
      }
    });
  },

  async refreshNearby(options = {}) {
    if (this.data.loading) return;
    this.setData({ loading: true, workers: [] });

    try {
      let latitude = safeNum(options.latitude);
      let longitude = safeNum(options.longitude);

      if (options.useLast && this.data.myLocation) {
        latitude = safeNum(this.data.myLocation.latitude);
        longitude = safeNum(this.data.myLocation.longitude);
      }

      if (latitude === null || longitude === null) {
        const loc = await locationUtil.getSafeLocation({ type: 'gcj02' });
        latitude = safeNum(loc && loc.latitude);
        longitude = safeNum(loc && loc.longitude);
      }

      if (latitude === null || longitude === null) {
        throw new Error('invalid_location');
      }

      this.setData({
        myLocation: { latitude, longitude },
        mapCenter: { latitude, longitude }
      });

      // 自动定位场景：用腾讯逆地理（若未配置 key，则不会解析出文本地址，但不影响附近维修工查询）
      if (isLocationPlaceholderText(this.data.locationText)) {
        try {
          const act = await locationUtil.getActivationAddress();
          const addr = act && (act.fullAddress || act.address || act.detail);
          if (addr) {
            this.setData({
              locationText: addr,
              locationHint: '点击可重新选择位置'
            });
          }
        } catch (e) {
          // ignore
        }
      }

      const radiusKm = Math.min(30, Math.max(0.1, safeNum(this.data.radiusKm) || 30));
      const res = await repairWorkerApi.getNearbyWorkers({
        longitude,
        latitude,
        radiusKm
      });

      if (res && res.code === 401) {
        // app.apiRequest 会触发无感鉴权，这里按既有规范让页面保持空即可
        this.setData({ workers: [] });
        return;
      }

      const list = normalizeWorkersResponse(res);
      const mapped = list.map((it) => {
        const lat = safeNum(it.latitude);
        const lng = safeNum(it.longitude);
        return {
          ...it,
          latitude: lat,
          longitude: lng,
          distanceKm: formatDistanceKm(it.distanceKm),
          __key: String(it.addressId || '') || `${String(it.workerId || '')}_${String(it.fullAddress || it.detail || '')}`
        };
      });

      const built = this.buildMarkers({ my: { latitude, longitude }, workers: mapped, region: null });
      this.setData({
        workers: mapped,
        markers: built.markers,
        markerIndex: built.markerIndex
      }, () => {
        // 地图已通过 mapCenter/latitude 绑定以当前地址为中心；此处只按视窗刷新可见标记
        this.updateVisibleMarkers();
      });
    } catch (err) {
      const msg = (err && err.errMsg) || (err && err.message) || '';

      if (msg.includes('auth') || msg.includes('authorize') || msg.includes('scope.userLocation')) {
        wx.showModal({
          title: '需要定位权限',
          content: '请在设置中开启定位权限，用于查找附近维修工并打开地图导航。',
          confirmText: '去设置',
          success: (r) => {
            if (r.confirm) wx.openSetting({});
          }
        });
      } else {
        wx.showToast({ title: '获取附近维修工失败', icon: 'none' });
      }

      this.setData({ workers: [] });
    } finally {
      this.setData({ loading: false });
    }
  },

  buildMarkers({ my, workers, region }) {
    const markers = [];
    const markerIndex = {};

    const showWorkerCallout = (safeNum(this.data.mapScale) || 12) >= (safeNum(this.data.calloutMinScale) || 15);

    // iconPath 对 svg 的支持存在机型/基础库差异，失败时会自动降级为默认红点标记（不影响功能）
    // 1) 用户位置：使用默认图标（不传 iconPath）
    if (my && safeNum(my.latitude) !== null && safeNum(my.longitude) !== null) {
      const USER_MARKER_ID = 1;
      markers.push({
        id: USER_MARKER_ID,
        latitude: my.latitude,
        longitude: my.longitude,
        zIndex: 999, // 置顶显示
        anchor: { x: 0.5, y: 1 },
        callout: {
          content: '我的位置',
          display: 'ALWAYS',
          padding: 8,
          borderRadius: 8
        }
      });
      markerIndex[String(USER_MARKER_ID)] = { type: 'user' };
    }

    let nextId = 2;
    const workerW = 28;
    const workerH = 28;
    (workers || []).forEach((it) => {
      if (it.latitude === null || it.longitude === null) return;
      // 只展示当前窗口范围内的维修工信息
      if (!isInRegion(it.latitude, it.longitude, region)) return;
      const id = nextId++;

      const title = it.storeName || it.realName || '维修工';
      const storeLine = it.storeName ? `店名：${it.storeName}` : title;
      const phoneLine = it.phone ? `电话：${it.phone}` : '';
      const distLine = (it.distanceKm !== null && it.distanceKm !== undefined) ? `距离：${it.distanceKm}km` : '';
      const calloutLines = [storeLine, phoneLine, distLine].filter(Boolean);

      markers.push({
        id,
        latitude: it.latitude,
        longitude: it.longitude,
        iconPath: '/images/icons/location-red.svg',
        width: workerW,
        height: workerH,
        zIndex: 10,
        anchor: { x: 0.5, y: 1 },
        ...(showWorkerCallout
          ? {
            callout: {
              content: calloutLines.join('\n'),
              display: 'ALWAYS',
              padding: 8,
              borderRadius: 8
            }
          }
          : {})
      });

      markerIndex[String(id)] = { type: 'worker', item: it };
    });

    return { markers, markerIndex };
  },

  updateVisibleMarkers() {
    const ctx = this.ensureMapContext();
    if (!ctx || typeof ctx.getRegion !== 'function') {
      // 无法获取视窗边界时，退化为展示全部
      const built = this.buildMarkers({ my: this.data.myLocation, workers: this.data.workers, region: null });
      this.setData({ markers: built.markers, markerIndex: built.markerIndex });
      return;
    }

    ctx.getRegion({
      success: (r) => {
        const region = r && r;
        this.setData({ _lastRegion: region });
        const built = this.buildMarkers({ my: this.data.myLocation, workers: this.data.workers, region });
        this.setData({ markers: built.markers, markerIndex: built.markerIndex });
      }
    });
  },

  onRegionChange(e) {
    // 视野变化结束：官方字段在 e.detail（e.type 为事件名 regionchange，不能用来判断 begin/end）
    const detail = (e && e.detail) || {};
    if (detail.type !== 'end') return;

    const causedBy = detail.causedBy;
    const isUserMove =
      causedBy === 'drag' ||
      causedBy === 'scale' ||
      causedBy === 'gesture';

    if (!isUserMove) {
      // 由 setData 触发的视野更新（causedBy 多为 update）：不再改 mapCenter，避免与拖动后的视野“抢中心”
      return;
    }

    const scale = typeof detail.scale === 'number' ? detail.scale : this.data.mapScale;
    const cl = detail.centerLocation;
    let lat = cl && safeNum(cl.latitude);
    let lng = cl && safeNum(cl.longitude);

    const applyCenterThenRefresh = () => {
      if (lat === null || lng === null) {
        this.updateVisibleMarkers();
        return;
      }
      this.setData(
        {
          mapCenter: { latitude: lat, longitude: lng },
          mapScale: scale
        },
        () => this.updateVisibleMarkers()
      );
    };

    if (lat !== null && lng !== null) {
      applyCenterThenRefresh();
      return;
    }

    const ctx = this.ensureMapContext();
    if (!ctx || typeof ctx.getCenterLocation !== 'function') {
      this.updateVisibleMarkers();
      return;
    }
    ctx.getCenterLocation({
      success: (res) => {
        lat = safeNum(res && res.latitude);
        lng = safeNum(res && res.longitude);
        applyCenterThenRefresh();
      },
      fail: () => this.updateVisibleMarkers()
    });
  },

  onMarkerTap(e) {
    const markerId = String(e && e.markerId);
    const info = this.data.markerIndex && this.data.markerIndex[markerId];
    if (!info || info.type !== 'worker') return;

    const item = info.item || {};
    const latitude = safeNum(item.latitude);
    const longitude = safeNum(item.longitude);
    const destination = item.fullAddress || item.detail || item.storeName || item.realName || '目的地';

    if (latitude === null || longitude === null) {
      wx.showToast({ title: '该地址缺少坐标，无法打开地图', icon: 'none' });
      return;
    }

    wx.showActionSheet({
      itemList: ['腾讯地图', '高德地图'],
      success: (res) => {
        if (res.tapIndex === 0) {
          this.openMapApp({ latitude, longitude, destination, preferApplication: 'tencent' });
        } else if (res.tapIndex === 1) {
          this.openMapApp({ latitude, longitude, destination, preferApplication: 'amap' });
        }
      }
    });
  },

  openMapApp({ latitude, longitude, destination, preferApplication }) {
    const openByOpenLocation = () => {
      wx.openLocation({
        latitude,
        longitude,
        name: destination,
        address: destination,
        scale: 16,
        fail: () => wx.showToast({ title: '打开地图失败', icon: 'none' })
      });
    };

    // 基础库 2.14.0+
    if (typeof wx.createMapContext !== 'function') {
      openByOpenLocation();
      return;
    }

    const ctx = this.ensureMapContext();

    if (!ctx || typeof ctx.openMapApp !== 'function') {
      openByOpenLocation();
      return;
    }

    ctx.openMapApp({
      latitude,
      longitude,
      destination,
      preferApplication,
      fail: () => openByOpenLocation()
    });
  }
});

