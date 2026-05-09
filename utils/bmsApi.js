// utils/bmsApi.js
// 动力电池（锂电 / BMS）接口封装
// ----------------------------------------------------------
// 后端基础路径 /pro/battery/*（参考 pro_battery_api.md）
// 控制接口 action 名称参考 qdbattery 第三方文档（认证接口.docx）
// 蓝牙暂未提供，所有蓝牙相关方法保留为 stub。
// ----------------------------------------------------------

const app = getApp();

/**
 * qdbattery 第三方平台 action 常量。
 * 后端 /pro/battery/control 会原样透传 action 字段。
 */
const BMS_ACTIONS = {
  FORCE_START:        'forceStart',
  HEATING:            'heating',
  CANCEL_HEATING:     'cancelHeating',
  POWER_OFF:          'powerOff',          // 进入休眠 / 关机
  POWER_ON:           'powerOn',           // 取消休眠 / 开机
  APPOINT_HOT:        'appointHot',        // 预约加热（带 appointTime + cancel）
  SMART_CHG_OPEN:     'smartchgOpen',      // 打开智能充电
  SMART_CHG_CLOSE:    'smartchgClose',     // 关闭智能充电
  BMS_LOCK:           'bmsLock',           // 锁电/解锁，需 lockType
  OVERDUE_BMS_LOCK:   'overdueBmsLock',    // 逾期断电/恢复，需 lockType
  FORCE_OPEN:         'forceOpen',         // 打开强制 MOS
  FORCE_CLOSE:        'forceClose',        // 关闭强制 MOS
  CHG_MOS_OPEN:       'schgmosOpen',       // 打开充电 MOS
  CHG_MOS_CLOSE:      'schgmosClose',      // 关闭充电 MOS
  DSG_MOS_OPEN:       'dsgmosOpen',        // 打开放电 MOS
  DSG_MOS_CLOSE:      'dsgmosClose'        // 关闭放电 MOS
};

// =========================================================
// 1. 列表 / 绑定 / 解绑
// =========================================================

/**
 * 获取当前用户已绑定的锂电列表
 * GET /pro/battery/my
 * Response.data: ProBatteryBandingVo[]（仅 bindStatus=1）
 */
function getUserBmsDevice() {
  return app.apiRequest('/pro/battery/my', 'GET');
}

/**
 * 绑定锂电设备
 * POST /pro/battery/bind
 * @param {string} sn 设备 SN（必填）
 * @param {object} [extra] 可选车辆/备注信息
 *   { vehiclePlate, vehicleVin, vehicleModel, remark }
 */
function bindBmsDevice(sn, extra = {}) {
  const body = { sn };
  if (extra.vehiclePlate) body.vehiclePlate = extra.vehiclePlate;
  if (extra.vehicleVin)   body.vehicleVin   = extra.vehicleVin;
  if (extra.vehicleModel) body.vehicleModel = extra.vehicleModel;
  if (extra.remark)       body.remark       = extra.remark;
  return app.apiRequest('/pro/battery/bind', 'POST', body);
}

/**
 * 解绑锂电设备
 * POST /pro/battery/unbind?sn=xxx
 */
function unbindBmsDevice(sn) {
  return app.apiRequest(`/pro/battery/unbind?sn=${encodeURIComponent(sn)}`, 'POST');
}

// =========================================================
// 2. 设备详情（实时 / DB）
// =========================================================

/**
 * 实时缓存详情（推荐用于控制页轮询）
 * GET /pro/battery/detail/cache?sn=xxx
 * 返回内层为第三方 userInfo 接口数据（snake_case）
 */
function getBmsCacheDetail(sn) {
  return app.apiRequest(`/pro/battery/detail/cache?sn=${encodeURIComponent(sn)}`, 'GET');
}

/**
 * 数据库快照详情
 * GET /pro/battery/detail/db?sn=xxx
 * 返回内层为第三方 SigBmsInfo 接口数据（camelCase）
 */
function getBmsDbDetail(sn) {
  return app.apiRequest(`/pro/battery/detail/db?sn=${encodeURIComponent(sn)}`, 'GET');
}

/**
 * 兼容旧调用：默认拉缓存（实时）
 */
function getBmsInfo(sn) {
  return getBmsCacheDetail(sn);
}

// =========================================================
// 3. 远程控制
// =========================================================

/**
 * 通用控制：POST /pro/battery/control
 * @param {string} sn
 * @param {string} action  qdbattery 平台 action 名
 * @param {object} [extra] 可选附加字段（appointTime / cancel / lockType）
 */
function sendBmsCommand(sn, action, extra = {}) {
  const body = { sn, action };
  if (extra.appointTime !== undefined) body.appointTime = extra.appointTime;
  if (extra.cancel      !== undefined) body.cancel      = extra.cancel;
  if (extra.lockType    !== undefined) body.lockType    = extra.lockType;
  return app.apiRequest('/pro/battery/control', 'POST', body);
}

// 便捷封装
const bmsForceStart      = (sn) => sendBmsCommand(sn, BMS_ACTIONS.FORCE_START);
const bmsHeat            = (sn) => sendBmsCommand(sn, BMS_ACTIONS.HEATING);
const bmsCancelHeat      = (sn) => sendBmsCommand(sn, BMS_ACTIONS.CANCEL_HEATING);
const bmsSleep           = (sn) => sendBmsCommand(sn, BMS_ACTIONS.POWER_OFF);
const bmsCancelSleep     = (sn) => sendBmsCommand(sn, BMS_ACTIONS.POWER_ON);
const bmsSmartChargeOn   = (sn) => sendBmsCommand(sn, BMS_ACTIONS.SMART_CHG_OPEN);
const bmsSmartChargeOff  = (sn) => sendBmsCommand(sn, BMS_ACTIONS.SMART_CHG_CLOSE);

/**
 * 预约加热 / 取消预约加热
 * @param {string} sn
 * @param {object} params { appointTime: 'YYYY-MM-DD HH:mm:ss', cancel?: 0|1 }
 */
function bmsBookHeat(sn, params = {}) {
  const cancel = (params.cancel === undefined || params.cancel === null) ? 0 : params.cancel;
  return sendBmsCommand(sn, BMS_ACTIONS.APPOINT_HOT, {
    appointTime: params.appointTime,
    cancel
  });
}

const bmsCancelBookHeat = (sn, appointTime) => bmsBookHeat(sn, { appointTime, cancel: 1 });

// 锁电 / 解锁
const bmsLock   = (sn) => sendBmsCommand(sn, BMS_ACTIONS.BMS_LOCK,         { lockType: 1 });
const bmsUnlock = (sn) => sendBmsCommand(sn, BMS_ACTIONS.BMS_LOCK,         { lockType: 0 });

// =========================================================
// 4. 日志查询（按 SN 维度）
// =========================================================

/**
 * 指定设备的"绑定/解绑"操作记录
 * GET /pro/battery/banding-log/sn?sn=xxx&pageNum=&pageSize=
 * 返回: TableDataInfo<ProBatteryBandingLogVo> { total, rows[], code, msg }
 */
function getBmsBindingLogBySn(sn, params = {}) {
  const pageNum = params.pageNum || 1;
  const pageSize = params.pageSize || 20;
  return app.apiRequest(
    `/pro/battery/banding-log/sn?sn=${encodeURIComponent(sn)}&pageNum=${pageNum}&pageSize=${pageSize}`,
    'GET'
  );
}

/**
 * 指定设备的"指令记录"（pro_battery_api_log，仅控制类调用）
 * GET /pro/battery/command-log/sn?sn=xxx&pageNum=&pageSize=
 * 返回: TableDataInfo<ProBatteryApiLogVo> { total, rows[], code, msg }
 */
function getBmsCommandLogBySn(sn, params = {}) {
  const pageNum = params.pageNum || 1;
  const pageSize = params.pageSize || 20;
  return app.apiRequest(
    `/pro/battery/command-log/sn?sn=${encodeURIComponent(sn)}&pageNum=${pageNum}&pageSize=${pageSize}`,
    'GET'
  );
}

// 兼容旧函数名（已废弃，逐步替换为按 SN 的版本）
function getBmsBindingLogList(params = {}) { return getBmsBindingLogBySn(params.sn || '', params); }
function getBmsApiLogList(params = {})     { return getBmsCommandLogBySn(params.sn || '', params); }

// =========================================================
// 5. 蓝牙（待后端提供，先 stub）
// =========================================================

function activateBmsBluetooth() {
  return Promise.resolve({ code: 500, msg: '锂电蓝牙激活后端尚未提供' });
}
function deleteBmsBluetoothActive() {
  return Promise.resolve({ code: 200 });
}

module.exports = {
  BMS_ACTIONS,
  // 列表 / 绑定
  getUserBmsDevice,
  bindBmsDevice,
  unbindBmsDevice,
  // 详情
  getBmsInfo,
  getBmsCacheDetail,
  getBmsDbDetail,
  // 控制
  sendBmsCommand,
  bmsForceStart,
  bmsHeat,
  bmsCancelHeat,
  bmsSleep,
  bmsCancelSleep,
  bmsSmartChargeOn,
  bmsSmartChargeOff,
  bmsBookHeat,
  bmsCancelBookHeat,
  bmsLock,
  bmsUnlock,
  // 日志（按 SN）
  getBmsBindingLogBySn,
  getBmsCommandLogBySn,
  // 旧别名（兼容）
  getBmsBindingLogList,
  getBmsApiLogList,
  // 蓝牙 stub
  activateBmsBluetooth,
  deleteBmsBluetoothActive
};
