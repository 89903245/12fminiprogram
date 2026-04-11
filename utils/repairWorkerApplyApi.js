const app = getApp();

/**
 * 提交维修申请并启动流程（或重新提交）
 * @param {Object} data { realName, phone, applyReason, storeName, storeAddress, storeFileIds, licenseFileIds, dealerId, dealerPhone, dealerName }
 */
function submitApply(data) {
  return app.apiRequest('/pro/repairWorkerApply/submit', 'POST', data);
}

/**
 * 获取我的申请分页
 * @param {Object} params { pageNum, pageSize, realName, phone, status, applyCode }
 */
function getApplyList(params = {}) {
  return app.apiRequest('/pro/repairWorkerApply/list', 'GET', params);
}

/**
 * 申请详情
 * @param {String|Number} id 
 */
function getApplyDetail(id) {
  return app.apiRequest(`/pro/repairWorkerApply/${id}`, 'GET');
}

/**
 * 查询退回原因
 * @param {String|Number} applyId 
 */
function getRejectReason(applyId) {
  return app.apiRequest(`/pro/repairWorkerApply/rejectReason/${applyId}`, 'GET');
}

/**
 * 查询当前审核待办任务 (管理员端)
 * @param {String|Number} applyId 
 */
function getAuditTask(applyId) {
  return app.apiRequest(`/pro/repairWorkerApply/auditTask/${applyId}`, 'GET');
}

/**
 * 审核通过 (管理员端)
 * @param {Object} data { applyId, message }
 */
function approveApply(data) {
  return app.apiRequest('/pro/repairWorkerApply/approve', 'POST', data);
}

/**
 * 退回申请 (管理员端)
 * @param {Object} data { applyId, message }
 */
function rejectApply(data) {
  return app.apiRequest('/pro/repairWorkerApply/reject', 'POST', data);
}

/**
 * 删除申请
 * @param {String} ids 多个以逗号分隔
 */
function removeApply(ids) {
  return app.apiRequest(`/pro/repairWorkerApply/${ids}`, 'DELETE');
}

module.exports = {
  submitApply,
  getApplyList,
  getApplyDetail,
  getRejectReason,
  getAuditTask,
  approveApply,
  rejectApply,
  removeApply
};
