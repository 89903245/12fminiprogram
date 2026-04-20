# 接口对齐报告

## 变更摘要
- **本次对齐的接口范围**：`POST /pro/banding/bind`（用户绑定设备，带地址信息）
- **核心改动点**：
  - 请求体从 `{ sn, password }` 升级为 `{ sn, password?, location? }`
  - 激活页在绑定时尽量采集定位并上送；定位失败/用户拒绝则不传 `location`
  - `password` 为空时不再传空字符串，改为不传（兼容“老设备可不传”）
- **兼容性策略**：不改动鉴权/请求封装；保留旧字段命名（`fullAddress/detail`）同时新增 `address/accuracyMeters`

## 接口对齐明细
### [POST] /pro/banding/bind
- **文档要求**：
  - `Content-Type: application/json`
  - Body:
    - `sn` (required, string)
    - `password` (optional, string)
    - `location` (optional, object)
      - `latitude/longitude` (optional, number)
      - `province/city/district` (optional, string)
      - `address` (optional, string)
      - `accuracyMeters` (optional, number)
- **现状问题**：
  - 仅上送 `{ sn, password }`，缺少地址信息
  - 老设备场景会传 `password: ''`（无法体现“可不传”）
- **本次修改**：
  - 激活页绑定时尝试调用定位与逆地理，组装 `location` 对象并随请求上送
  - `password` 为空时不写入请求体
- **兼容性**：
  - 若无法定位或用户拒绝授权，绑定请求仍可仅传 `sn/password` 完成
  - 保留 `utils/location.js` 原返回字段，同时新增 `address/accuracyMeters`
- **验证方式**：
  - 真机/开发者工具：激活设备触发绑定，观察请求 body 是否包含 `location`
  - 拒绝定位授权：确认前端会阻断绑定流程并提示去设置开启定位

## 影响范围
- **公共层**：
  - `utils/location.js`：补齐 `accuracyMeters`、新增 `address`
  - `utils/deviceApi.js`：`activateDevice` 支持可选 `location`
- **页面/模块**：
  - `pages/client/activate/activate.js`：绑定请求体升级，新增按需定位上送逻辑

## 测试与验证
- **运行命令**：未在本次改动中执行命令行测试（小程序以手动预览/真机验证为主）
- **结果**：待你在联调环境抓包确认后端落库字段（`remark` 审计 JSON）是否按约定生成

## 遇到的问题（需要确认/阻塞项）
- **问题 1：定位字段命名**
  - **现象**：`utils/location.js` 现有返回里同时存在 `fullAddress/detail`，新接口使用 `address`
  - **处理**：本次新增 `address` 字段并保留旧字段，避免影响存量逻辑
- **问题 2：省市区来源**
  - **现象**：当前逆地理使用腾讯地图 WebService Key（若未配置 key，将只上送经纬度/accuracy）
  - **建议处理**：如需稳定的省市区/地址文本，请配置 `TENCENT_MAP_KEY`（或改为走你们后端的逆地理接口）

# 接口对齐报告

## 变更摘要
- **本次对齐的接口范围**：蓝牙升级界面“查询可用升级包”接口
- **核心改动点**：将旧的升级包查询接口由 `/pro/otaPackage/listByUpgradeTarget` 切换为 **`GET /pro/otaPackage/enabledFiles`**
- **兼容性策略**：在 `utils/repairApi.js` 内做响应与字段映射，保持页面仍可使用 `fileUrl`、`version`、`packageName` 等字段，尽量不改业务页面逻辑

## 接口对齐明细
### [GET] `/pro/otaPackage/enabledFiles`
- **文档要求**：
  - 后端筛选：`biz_type = 'ota_package'`、`file_status = 1`、`del_flag = '0'`
  - 排序：按 `create_time` 倒序（由后端保证）
  - 成功响应：`{ code: 200, msg, data: OtaEnabledPackageFileVo[] }`
  - `OtaEnabledPackageFileVo` 字段：`ossId`、`fileName`、`downloadUrl`
- **现状问题**：
  - 小程序旧逻辑通过 `/pro/otaPackage/listByUpgradeTarget?upgradeTarget=MB` 获取升级包，与新版后端聚合接口不一致
- **本次修改**：
  - `utils/repairApi.js` 中 `getOtaPackageList()` 改为请求 `GET /pro/otaPackage/enabledFiles`
  - 对返回 `data` 做本地映射，输出数组项包含：
    - `fileUrl`：映射自 `downloadUrl`（保持升级页 `wx.downloadFile` 逻辑不变）
    - `packageName`：映射自 `fileName`（用于 `update.wxml` 展示）
    - `version`：优先从 `fileName` 中用正则提取（例如 `firmware_v1.2.3.zip` -> `1.2.3`）
  - 为兼容旧页面取数习惯，返回体同时提供 `data` 与 `rows`（内容一致）
- **兼容性**：
  - `code` 同时兼容 `200` 与 `0`（与项目内其它接口判断习惯一致）
  - `getOtaPackageList(target)` 仍保留 `target` 形参以避免调用方签名变更；当前接口文档未定义该参数，因此 **暂不向后端传参**（若后续需要按目标机型拆分，建议后端补充 query 并再对齐）
- **验证方式**：
  - 打开 `pages/profile/update/update` 页面，确认升级包列表展示 `fileName`，并能继续下载 `downloadUrl` 映射后的 `fileUrl` 走 OTA 流程

### [WXML] `pages/profile/update/update.wxml`
- **本次修改**：`wx:key` 从 `id` 调整为 `ossId`，避免列表项缺少稳定 key

## 影响范围
- **公共层**：`utils/repairApi.js`
- **页面/模块**：`pages/profile/update/update.js`、`pages/profile/update/update.wxml`

## 测试与验证
- **运行命令**：未新增脚本/依赖；本次为前端逻辑改造
- **结果**：已通过静态检查（无新增 lint 报错）

## 遇到的问题（需要确认/阻塞项）
- 问题 1：旧调用 `getOtaPackageList('MB')` 的 `MB` 语义在新接口中如何表达
  - 现象：新接口文档未给出可选 query（例如按产品/渠道/机型过滤）
  - 当前处理：保留函数签名，但 **不向 `/pro/otaPackage/enabledFiles` 传参**；依赖后端在 `enabledFiles` 中返回“当前业务应展示的启用包”
  - 需要补充的信息：若仍需要按 `MB` 等维度过滤，请明确 query 参数名与取值约定
  - 建议处理：后端增加可选过滤参数后，再把 `target` 透传为 query
