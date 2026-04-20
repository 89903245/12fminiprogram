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

/**
 * 查询维修手册列表
 */
function getRepairManualList(params = {}) {
    return app.apiRequest('/pro/repairManual/list', 'GET', params);
}

/**
 * 查询故障代码为「操作手册」的维修手册列表
 */
function getManualList(params = {}) {
    return app.apiRequest('/pro/repairManual/manualList', 'GET', params);
}

/**
 * 获取维修手册详细信息
 */
function getRepairManualDetail(id) {
    return app.apiRequest(`/pro/repairManual/${id}`, 'GET');
}

/**
 * 新增维修手册
 */
function addRepairManual(data) {
    return app.apiRequest('/pro/repairManual', 'POST', data);
}

/**
 * 修改维修手册
 */
function updateRepairManual(data) {
    return app.apiRequest('/pro/repairManual', 'PUT', data);
}

/**
 * 删除维修手册
 */
function deleteRepairManual(ids) {
    return app.apiRequest(`/pro/repairManual/${ids}`, 'DELETE');
}

/**
 * 更新维修手册状态
 */
function updateRepairManualStatus(id, status) {
    return app.apiRequest(`/pro/repairManual/status/${id}?status=${status}`, 'PUT');
}

/**
 * 获取可用升级包列表
 */
function getOtaPackageList(_target = 'MB') {
    // 新版：后端聚合查询已启用的 OTA 包文件（biz_type=ota_package、file_status=1、del_flag=0）
    // 兼容旧页面字段：返回数组项包含 fileUrl / version / packageName

    const parseVersion = (vo) => {
        const candidates = [
            vo && vo.version,
            vo && vo.fileName
        ].filter(Boolean);

        for (const str of candidates) {
            const m = String(str).match(/v?(\d+\.\d+\.\d+(?:\.\d+)?)/i);
            if (m) return m[1];
        }
        return '';
    };

    return app.apiRequest('/pro/otaPackage/enabledFiles', 'GET').then((res) => {
        if (!res || (res.code !== 200 && res.code !== 0)) return res;

        const list = Array.isArray(res.data) ? res.data : [];
        const mapped = list
            .filter((vo) => vo && vo.downloadUrl)
            .map((vo) => ({
                ossId: vo.ossId,
                fileName: vo.fileName,
                downloadUrl: vo.downloadUrl,

                // 兼容旧升级页使用字段
                fileUrl: vo.downloadUrl,
                packageName: vo.fileName,
                version: parseVersion(vo)
            }));

        return {
            ...res,
            data: mapped,
            rows: mapped,
            total: mapped.length
        };
    });
}

module.exports = {
    addRepairRecord,
    updateRepairRecord,
    getRepairRecordList,
    getRepairRecordDetail,
    getRepairRecordByRecordId,
    deleteRepairRecord,
    getRepairManualList,
    getManualList,
    getRepairManualDetail,
    addRepairManual,
    updateRepairManual,
    deleteRepairManual,
    updateRepairManualStatus,
    getOtaPackageList
};
