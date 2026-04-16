const app = getApp();
const FormData = require('./formdata.js');

// 文件上传通用方法 (内部使用)
function uploadFile(api, filePath, name = 'file') {
  return app.apiUpload(api, filePath, name);
}

//上传图片文件
async function uploadImg(path) {
  // 如果 path 是对象（比如由于之前的代码错误传递），尝试从中提取路径
  const filePath = typeof path === 'string' ? path : (path.tempFilePath || path.path);

  if (!filePath) {
    console.error("uploadImg: 无效的路径", path);
    throw new Error("无效的文件路径");
  }

  const res = await uploadFile("/resource/oss/upload", filePath, 'file');
  if (res && (res.code === 0 || res.code === 200) && res.data) {
    return res.data;
  }
  return res.url || (res.data && res.data.url) || res;
}

// Helper to convert object to FormData payload
function sendMultipartRequest(url, data) {
  let formData = new FormData();
  for (let key in data) {
    if (data[key] !== null && data[key] !== undefined) {
      formData.append(key, data[key]);
    }
  }
  let res = formData.getData();
  return app.apiRequest(url, 'POST', res.buffer, res.contentType);
}

//上传安装信息
function uploadInstallForm(formData) {
  return sendMultipartRequest('/pro/installRecord', formData);
}

//获取安装列表
function getInstallList() {
  return app.apiRequest();
}

//上传维修信息
function uploadMaintenanceForm(formData) {
  return app.apiRequest('/pro/repairRecord', 'POST', formData);
}

//获取维修列表
function getRepairList() {
  return app.apiRequest();
}

//用户激活设备
function userBindDevice() {

}

// 提交故障报修 (Client)
function uploadIssueForm(formData) {
  return app.apiRequest('/pro/repairRecord', 'POST', formData);
}

//用户激活设备列表
function userGetDeviceList() {

}

module.exports = {
  uploadInstallForm,
  uploadMaintenanceForm,
  uploadIssueForm,
  uploadImg
};