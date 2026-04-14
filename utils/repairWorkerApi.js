const app = getApp();

/**
 * 维修工档案接口
 */

/**
 * 根据用户ID获取维修工详情
 * @param {string|number} userId 
 */
function getWorkerByUser(userId) {
  return app.apiRequest(`/pro/repairWorker/byUser/${userId}`, 'GET');
}

/**
 * 修改维修工信息
 * @param {Object} data { workerId, workerStatus, phone, storeName, storeAddress }
 */
function updateWorker(data) {
  return app.apiRequest('/pro/repairWorker', 'PUT', data);
}

/**
 * 维修工地址接口
 */

/**
 * 查询维修工的所有地址
 * @param {string|number} workerId 
 */
function getAddressList(workerId) {
  return app.apiRequest(`/pro/repairWorkerAddress/list/${workerId}`, 'GET');
}

/**
 * 地址详情
 * @param {string|number} addressId 
 */
function getAddressDetail(addressId) {
  return app.apiRequest(`/pro/repairWorkerAddress/${addressId}`, 'GET');
}

/**
 * 新增地址
 * @param {Object} data { workerId, detail, province, city, district, fullAddress, longitude, latitude, addressTag, isDefault }
 */
function addAddress(data) {
  return app.apiRequest('/pro/repairWorkerAddress', 'POST', data);
}

/**
 * 修改地址
 * @param {Object} data { addressId, detail, province, city, district, fullAddress, longitude, latitude, addressTag, isDefault }
 */
function updateAddress(data) {
  return app.apiRequest('/pro/repairWorkerAddress', 'PUT', data);
}

/**
 * 删除地址
 * @param {string|number} addressId 
 */
function removeAddress(addressId) {
  return app.apiRequest(`/pro/repairWorkerAddress/${addressId}`, 'DELETE');
}

/**
 * 附近维修工查询
 * @param {Object} params { longitude, latitude, radiusKm, pageNum, pageSize }
 */
function getNearbyWorkers(params) {
  return app.apiRequest('/pro/repairWorkerAddress/nearby', 'GET', params);
}

module.exports = {
  getWorkerByUser,
  updateWorker,
  getAddressList,
  getAddressDetail,
  addAddress,
  updateAddress,
  removeAddress,
  getNearbyWorkers
};
