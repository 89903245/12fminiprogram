const app = getApp();

/**
 * 新增维修记录
 */
function addRepairRecord(data) {
    return app.apiRequest('/pro/repairRecord', 'POST', data);
}

/**
 * 修改维修记录
 */
function updateRepairRecord(data) {
    return app.apiRequest('/pro/repairRecord', 'PUT', data);
}

/**
 * 查询维修记录列表
 */
function getRepairRecordList(params = {}) {
    return app.apiRequest('/pro/repairRecord/list', 'GET', params);
}

/**
 * 获取维修记录详细信息（根据主键）
 */
function getRepairRecordDetail(id) {
    return app.apiRequest(`/pro/repairRecord/${id}`, 'GET');
}

/**
 * 根据 recordId 获取维修记录详细信息
 */
function getRepairRecordByRecordId(recordId) {
    return app.apiRequest(`/pro/repairRecord/recordId/${recordId}`, 'GET');
}

/**
 * 删除维修记录
 */
function deleteRepairRecord(ids) {
    return app.apiRequest(`/pro/repairRecord/${ids}`, 'DELETE');
}

module.exports = {
    addRepairRecord,
    updateRepairRecord,
    getRepairRecordList,
    getRepairRecordDetail,
    getRepairRecordByRecordId,
    deleteRepairRecord
};
