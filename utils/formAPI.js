const app = getApp();
const FormData = require('./formdata.js');

// 文件上传通用方法 (内部使用)
function uploadFile(api, filePath, name = 'file') {
  return new Promise((resolve, reject) => {
    const baseURL = "https://api.12f.tech"
    // const baseURL = 'http://192.168.20.8:8080'
    wx.uploadFile({
      url: baseURL + api,
      filePath: filePath,
      name: name,
      header: {
        'Authorization': wx.getStorageSync("token"),
        'clientid': wx.getStorageSync("clientid")
      },
      success: (res) => {
        if (res.statusCode === 200) {
          let data = res.data;
          try {
            data = JSON.parse(res.data);
          } catch (e) {
            console.warn("解析上传结果失败", e);
          }
          console.log("上传成功", baseURL + api, data);
          resolve(data);
        } else if (res.statusCode === 401) {
          if (app && app.handleAuthError) {
            app.handleAuthError();
          }
          resolve({
            errMsg: '登录失效',
            statusCode: 401
          });
        } else {
          resolve({
            errMsg: '上传失败',
            statusCode: res.statusCode
          });
        }
      },
      fail: (err) => {
        console.error("上传失败", err);
        wx.showModal({
          title: '上传失败',
          content: '连接服务器失败，请检查网络',
          showCancel: false
        });
        reject(err);
      }
    });
  });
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