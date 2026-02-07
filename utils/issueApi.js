const app = getApp();

/**
 * 新增故障报修记录
 * @param {Object} data 
 * {
 *   sn: string,
 *   contactPhone: string,
 *   faultPhenomenon: string,
 *   ossImageUrl: string
 * }
 */
function addFaultReport(data) {
    return app.apiRequest('/pro/faultReport', 'POST', data);
}

/**
 * 查询故障报修记录列表
 * @param {Object} params 
 * {
 *   pageNum: number,
 *   pageSize: number,
 *   sn: string,
 *   processStatus: string
 * }
 */
function getFaultReportList(params) {
    return app.apiRequest('/pro/faultReport/list', 'GET', params);
}

/**
 * 获取故障报修记录详细信息
 * @param {Number|String} id 
 */
function getFaultReportDetail(id) {
    return app.apiRequest(`/pro/faultReport/${id}`, 'GET');
}

/**
 * 根据 reportId 获取故障报修记录详细信息
 * @param {String} reportId 
 */
function getFaultReportByReportId(reportId) {
    return app.apiRequest(`/pro/faultReport/reportId/${reportId}`, 'GET');
}

/**
 * 查询我提交的故障报修记录列表
 * @param {Object} params 
 * {
 *   pageNum: number,
 *   pageSize: number,
 *   sn: string,
 *   processStatus: string
 * }
 */
function getMyFaultReportList(params) {
    return app.apiRequest('/pro/faultReport/my', 'GET', params);
}

module.exports = {
    addFaultReport,
    getFaultReportList,
    getMyFaultReportList,
    getFaultReportDetail,
    getFaultReportByReportId
};
