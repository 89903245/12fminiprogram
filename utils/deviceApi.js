// utils/deviceApi.js
const app = getApp();

/**
 * 获取设备信息
 */
function getDeviceInfo(deviceName) {
    return app.apiRequest(`/onenet/device/info/${deviceName}`, 'GET');
}

/**
 * 递归将对象的所有 key 转换为小写
 */
function toLowerKeys(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(toLowerKeys);
    return Object.keys(obj).reduce((acc, key) => {
        acc[key.toLowerCase()] = toLowerKeys(obj[key]);
        return acc;
    }, {});
}

/**
 * 获取设备最新属性
 */
async function getDevicePropertyDetail(deviceName, params = null) {
    const data = params ? { params: params } : {};
    const res = await app.apiRequest(`/onenet/device/property-detail/${deviceName}`, 'POST', data);
    return toLowerKeys(res);
}

/**
 * 设置设备期望属性
 */
function setDeviceDesiredProperty(deviceName, deviceProperty) {
    return app.apiRequest(`/onenet/device/set-desired-property/${deviceName}`, 'POST', deviceProperty);
}

/**
 * 绑定4G模块设备
 */
function bind4GDevice(sn, imei) {
    return app.apiRequest('/pro/banding', 'POST', { sn, imei });
}

/**
 * 激活设备
 */
function activateDevice(sn, password, location) {
    const body = { sn };
    if (password) body.password = password;
    if (location) body.location = location;
    return app.apiRequest('/pro/banding/bind', 'POST', body);
}

/**
 * 获取用户绑定设备信息
 */
function getUserActiveDevice() {
    return app.apiRequest('/pro/banding/my', 'GET');
}

/**
 * 解绑设备
 */
function unbind4GDevice(sn) {
    return app.apiRequest(`/pro/banding/unbind/bySn?sn=${sn}`, 'POST');
}

/**
 * 检查蓝牙设备绑定记录
 */
function checkBluetoothBinding(sn, btName, mac) {
    let url = `/pro/btActive/isFirstBinding?sn=${sn}&btName=${encodeURIComponent(btName || '')}`;
    if (mac) url += `&mac=${encodeURIComponent(mac)}`;
    return app.apiRequest(url, 'GET');
}

/**
 * 查询设备密码是否存在 (及类型)
 */
function checkPasswordExistence(sn, btName, mac) {
    let url = `/pro/btActive/passwordType?sn=${sn}&btName=${encodeURIComponent(btName || '')}`;
    if (mac) url += `&mac=${encodeURIComponent(mac)}`;
    return app.apiRequest(url, 'GET');
}

/**
 * 蓝牙激活接口
 */
function activateBluetoothDevice(params) {
    const { sn, longitude, latitude, btName, mac, numericPassword, gesturePassword, isOwner } = params;
    let url = `/pro/btActive/activate?sn=${sn}&longitude=${longitude}&latitude=${latitude}&btName=${encodeURIComponent(btName || '')}`;
    if (mac) {
        url += `&mac=${encodeURIComponent(mac)}`;
    }
    if (numericPassword) {
        url += `&numericPassword=${numericPassword}`;
    }
    if (gesturePassword) {
        url += `&gesturePassword=${gesturePassword}`;
    }
    if (isOwner !== undefined && isOwner !== null) {
        url += `&isOwner=${isOwner}`;
    }
    return app.apiRequest(url, 'POST');
}

/**
 * 检查设备创建时间
 */
function checkCreateTime(sn) {
    return app.apiRequest('/pro/banding/checkcreatetime', 'GET', { sn });
}

/**
 * 根据当前登录用户信息和蓝牙名称删除激活记录
 * DELETE /pro/btActive/byUserAndBtName
 */
function deleteBluetoothActive(btName) {
    return app.apiRequest(`/pro/btActive/byUserAndBtName?btName=${encodeURIComponent(btName)}`, 'DELETE');
}

module.exports = {
    getDeviceInfo,
    getDevicePropertyDetail,
    setDeviceDesiredProperty,
    getUserActiveDevice,
    bind4GDevice,
    activateDevice,
    activateBluetoothDevice,
    checkBluetoothBinding,
    checkPasswordExistence,
    checkCreateTime,
    unbind4GDevice,
    deleteBluetoothActive
};
