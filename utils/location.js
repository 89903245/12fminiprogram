/**
 * 定位工具：
 * - 优先精确定位 wx.getLocation（官方标注“不再维护”但仍可用，兼容旧基础库）
 * - 精确定位失败时使用 wx.getFuzzyLocation 兜底（需做基础库版本兼容）
 */

const app = getApp();

function getLocationPromise(options) {
  return new Promise((resolve, reject) => {
    wx.getLocation({
      type: 'wgs84',
      ...options,
      success: resolve,
      fail: reject
    });
  });
}

function getFuzzyLocationPromise(options) {
  return new Promise((resolve, reject) => {
    if (typeof wx.getFuzzyLocation !== 'function') {
      reject(new Error('wx.getFuzzyLocation_not_supported'));
      return;
    }
    wx.getFuzzyLocation({
      type: 'wgs84',
      ...options,
      success: resolve,
      fail: reject
    });
  });
}

/**
 * 获取当前位置（精确优先，模糊兜底）
 * @param {Object} [options]
 * @returns {Promise<{latitude:number, longitude:number, speed?:number, accuracy?:number}>}
 */
async function getSafeLocation(options = {}) {
  try {
    return await getLocationPromise(options);
  } catch (e1) {
    return await getFuzzyLocationPromise(options);
  }
}

/**
 * 获取激活地址信息（方案B）
 * - 先获取经纬度（GCJ-02，精确失败则 fuzzy 兜底）
 * - 若配置了腾讯地图 WebService Key，则做逆地理编码，返回省市区/完整地址
 *
 * Key 获取顺序：
 * 1) wx.getStorageSync('TENCENT_MAP_KEY')
 * 2) getApp().globalData.tencentMapKey
 */
function getTencentMapKey() {
  return wx.getStorageSync('TENCENT_MAP_KEY') || (app && app.globalData && app.globalData.tencentMapKey) || '';
}

function reverseGeocodeByTencent({ latitude, longitude }) {
  const key = getTencentMapKey();
  if (!key) return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    wx.request({
      url: 'https://apis.map.qq.com/ws/geocoder/v1/',
      method: 'GET',
      data: {
        location: `${latitude},${longitude}`,
        key
      },
      success: (res) => {
        const data = res && res.data;
        if (data && data.status === 0 && data.result) {
          resolve(data.result);
          return;
        }
        resolve(null);
      },
      fail: reject
    });
  });
}

/**
 * 返回统一的地址对象（与你项目已有字段命名保持一致）
 * {
 *   latitude, longitude,
 *   province, city, district,
 *   fullAddress, detail
 * }
 */
async function getActivationAddress() {
  const loc = await getSafeLocation({ type: 'gcj02' });
  const latitude = loc.latitude;
  const longitude = loc.longitude;
  const accuracyMeters = typeof loc.accuracy === 'number' ? loc.accuracy : null;

  let province = '';
  let city = '';
  let district = '';
  let fullAddress = '';
  let detail = '';

  try {
    const geo = await reverseGeocodeByTencent({ latitude, longitude });
    if (geo) {
      const comp = geo.address_component || {};
      province = comp.province || '';
      city = comp.city || '';
      district = comp.district || '';
      fullAddress = geo.address || '';

      const formatted = geo.formatted_addresses || {};
      detail =
        formatted.recommend ||
        formatted.rough ||
        [comp.street, comp.street_number].filter(Boolean).join('') ||
        '';
    }
  } catch (e) {
    // 逆地理编码失败不阻塞激活；仅返回经纬度
  }

  return {
    latitude,
    longitude,
    accuracyMeters,
    province,
    city,
    district,
    fullAddress,
    detail,
    // 新接口字段：优先给可读的完整地址，其次给推荐/粗略地址
    address: fullAddress || detail
  };
}

module.exports = {
  getSafeLocation,
  getActivationAddress
};

