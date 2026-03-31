const app = getApp();

/**
 * 提交维修申请并启动流程
 * @param {Object} data { realName, phone, applyReason }
 */
function submitApply(data) {
  return app.apiRequest('/pro/repairWorkerApply/submit', 'POST', data);
}

/**
 * 获取我的申请分页
 * @param {Object} params { pageNum, pageSize, ... }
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

module.exports = {
  submitApply,
  getApplyList,
  getApplyDetail
};
