const app = getApp();

/**
 * 地址类参数接口（经纬度/省市区/详细地址等）
 *
 * 约定：
 * - 统一通过 app.apiRequest 调用后端
 * - 返回值保持与其他接口一致：{ code, msg, data, ... }
 */

function normalizeNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * 规范化地址参数，避免出现字符串经纬度/空字符串
 * @param {Object} payload
 */
function normalizeAddressPayload(payload = {}) {
  const longitude = normalizeNumber(payload.longitude);
  const latitude = normalizeNumber(payload.latitude);

  return {
    // 经纬度（统一为 number|null）
    longitude,
    latitude,

    // 地址文本类（统一为 string）
    province: payload.province || '',
    city: payload.city || '',
    district: payload.district || '',
    detail: payload.detail || '',
    fullAddress: payload.fullAddress || '',

    // 可选：业务标签/默认地址等
    addressTag: payload.addressTag || '',
    isDefault: payload.isDefault != null ? String(payload.isDefault) : '0',

    // 可选：来源与扩展信息（比如 chooseLocation 的 name/address）
    source: payload.source || '',
    raw: payload.raw || null
  };
}

/**
 * 提交“地址类参数”到后端（专用接收接口）
 *
 * 建议后端新增：POST /pro/addressParams/collect
 * Body: { longitude, latitude, province, city, district, detail, fullAddress, ... }
 */
function collectAddressParams(payload) {
  return app.apiRequest('/pro/addressParams/collect', 'POST', normalizeAddressPayload(payload));
}

/**
 * 经纬度反查地址信息（返回省市区/结构化地址等）
 *
 * 建议后端新增：GET /pro/addressParams/reverseGeocode
 * Query: { longitude, latitude }
 *
 * 返回示例（由后端定义）：
 * { code:200, data:{ province, city, district, detail, fullAddress, adcode, ... } }
 */
function reverseGeocode(params) {
  const longitude = normalizeNumber(params && params.longitude);
  const latitude = normalizeNumber(params && params.latitude);
  return app.apiRequest('/pro/addressParams/reverseGeocode', 'GET', { longitude, latitude });
}

module.exports = {
  normalizeAddressPayload,
  collectAddressParams,
  reverseGeocode
};

