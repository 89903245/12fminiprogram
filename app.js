// app.js
// 修改此处切换环境 (生产: 'https://api.12f.tech', 测试: 'http://192.168.20.8:8080')
const BASE_URL = 'http://192.168.20.8:8080';

// 通知系统
const noticeApi = require('./utils/noticeApi');

App({
  globalData: {
    userInfo: '',
    hasUserInfo: false,
    // 全局蓝牙状态
    bleDeviceId: '',
    bleServiceId: '',
    bleWriteCharId: '',
    isBluetoothConnected: false
  },

  onLaunch() {
    console.log('App启动');

    // 获取系统信息
    this.getSystemInfo();

    this.getUser();

    this.getUpdate();

    // 检查系统通知（延迟3s，等待页面渲染完成再弹窗）
    setTimeout(() => {
      noticeApi.checkAndShowNotice();
    }, 3000);
  },

  /**
   * 手动触发通知检查（可在「我的」页面放一个入口调用）
   * 用法：getApp().checkNotice()
   */
  checkNotice() {
    noticeApi.checkAndShowNotice({ force: false });
  },

  getUpdate() {
    const updateManager = wx.getUpdateManager();
    updateManager.onCheckForUpdate(function (res) {
      console.log("检查版本更新。。。")
      // 请求完新版本信息的回调
      console.log(res.hasUpdate)
    })

    updateManager.onUpdateReady(function () {
      wx.showModal({
        title: '更新提示',
        content: '新版本已经准备好，是否重启应用？',
        success: function (res) {
          if (res.confirm) {
            // 新的版本已经下载好，调用 applyUpdate 应用新版本并重启
            updateManager.applyUpdate()
          }
        }
      })
    })

    updateManager.onUpdateFailed(function () {
      // 新版本下载失败
    })

  },


  //通过缓存获取用户信息
  getUser() {
    console.log('检查缓存用户信息')
    this.globalData.hasUserInfo = wx.getStorageSync('hasUserInfo')
    this.globalData.userInfo = wx.getStorageSync('userInfo')
    this.globalData.clientid = wx.getStorageSync('clientid')
    this.globalData.token = wx.getStorageSync('token')

    console.log("缓存登陆信息校验1：hasUserInfo:", this.globalData.hasUserInfo)
    console.log("缓存登陆信息校验2：userInfo:", this.globalData.userInfo)

    if (this.globalData.hasUserInfo && this.globalData.userInfo && this.globalData.clientid && this.globalData.token) {
      console.log('缓存存在用户信息，直接登陆')
      wx.reLaunch({ url: '/pages/index/index', })
    } else {
      console.log('缓存无用户信息')
    }
  },

  // 初始化云开发（停止使用云开发
  initCloud() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      return;
    }
  },

  //api通用方法，登陆单独使用request请求，修改测试环境注意
  async apiRequest(api, method = 'GET', data = {}, contentType = 'application/json') {
    return new Promise((resolve, reject) => {
      const baseURL = BASE_URL;
      wx.request({
        url: baseURL + api,
        method: method,
        data: data,
        header: {
          'Authorization': wx.getStorageSync("token"),
          'clientid': wx.getStorageSync("clientid"),
          'Content-Type': contentType
        },
        success: (res) => {
          // 检查接口返回的业务码或HTTP状态码
          if (res.statusCode === 401 || (res.data && res.data.code === 401)) {
            this.handleAuthError();
            resolve({
              errMsg: '登录失效',
              statusCode: 401
            });
            return;
          }

          if (res.statusCode === 200) {
            console.log("调用api成功", baseURL + api)
            console.log("调用结果", res.data)
            resolve(res.data);
          }
          else {
            resolve({
              errMsg: '接口调用失败',
              statusCode: res.statusCode
            })
          }
        },
        fail: (err) => {
          console.error("api_fail", err)

          // 弹出连接失败提示
          wx.showModal({
            title: '连接失败',
            content: '连接服务器失败，请检查网络或联系客服',
            showCancel: false,
            confirmText: '确定'
          });

          reject({
            errMsg: err.errMsg || '网络请求失败',
            statusCode: -1
          });
        }
      })
    })
  },

  // api上传文件通用方法
  async apiUpload(api, filePath, name = 'file', formData = {}) {
    return new Promise((resolve, reject) => {
      const baseURL = BASE_URL;
      wx.uploadFile({
        url: baseURL + api,
        filePath: filePath,
        name: name,
        formData: formData,
        header: {
          'Authorization': wx.getStorageSync("token"),
          'clientid': wx.getStorageSync("clientid")
        },
        success: (res) => {
          let data = res.data;
          try {
            data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
          } catch (e) {
            console.warn("解析上传结果失败", e);
          }

          if (res.statusCode === 401 || (data && data.code === 401)) {
            this.handleAuthError();
            resolve({
              errMsg: '登录失效',
              statusCode: 401
            });
            return;
          }

          if (res.statusCode === 200) {
            console.log("调用api上传成功", baseURL + api);
            console.log("调用结果", data);
            resolve(data);
          } else {
            resolve({
              errMsg: '接口调用上传失败',
              statusCode: res.statusCode
            });
          }
        },
        fail: (err) => {
          console.error("api_upload_fail", err);
          wx.showModal({
            title: '上传失败',
            content: '上传文件失败，请检查网络或联系客服',
            showCancel: false,
            confirmText: '确定'
          });
          reject({
            errMsg: err.errMsg || '网络请求失败',
            statusCode: -1
          });
        }
      });
    });
  },

  // 处理登录失效
  handleAuthError() {
    if (this.globalData.isShowingLoginModal) return;
    this.globalData.isShowingLoginModal = true;

    wx.showModal({
      title: '登录失效',
      content: '您的登录信息已过期，请重新登录。',
      confirmText: '去登录',
      cancelText: '取消',
      success: (res) => {
        if (res.confirm) {
          wx.reLaunch({
            url: '/pages/login/login'
          });
        } else if (res.cancel) {
          // 取消后清除本地用户信息缓存
          this.clearUserCache();
        }
      },
      complete: () => {
        this.globalData.isShowingLoginModal = false;
      }
    });
  },

  // 清除用户缓存
  clearUserCache() {
    wx.removeStorageSync('userInfo');
    wx.removeStorageSync('hasUserInfo');
    wx.removeStorageSync('token');
    wx.removeStorageSync('clientid');
    this.globalData.userInfo = '';
    this.globalData.hasUserInfo = false;
    this.globalData.token = '';
    this.globalData.clientid = '';
    console.log('用户缓存已清除');
  },

  // 获取系统信息
  getSystemInfo() {
    try {
      // 兼容处理：优先使用旧API，新API可能在某些环境下不稳定
      wx.getSystemInfo({
        success: (res) => {
          this.globalData.systemInfo = res;
          console.log('系统信息获取成功:', res);
        },
        fail: (err) => {
          console.error('获取系统信息失败:', err);
          // 设置默认值，避免后续代码报错
          this.globalData.systemInfo = {
            platform: 'unknown',
            model: 'unknown',
            system: 'unknown'
          };
        }
      });
    } catch (error) {
      console.error('获取系统信息异常:', error);
      // 设置默认值
      this.globalData.systemInfo = {
        platform: 'unknown',
        model: 'unknown',
        system: 'unknown'
      };
    }
  },

  // 退出登录
  logout() {
    // 清除本地缓存和全局状态
    this.clearUserCache();

    // 额外清除业务缓存
    wx.removeStorageSync('myProductsList');
    wx.removeStorageSync('selectedDeviceImei');

    // 显示提示
    wx.showToast({
      title: '已退出登录',
      icon: 'success',
      duration: 1500
    });
    console.log("用户已退出")

    setTimeout(() => {
      wx.navigateBack();
    }, 1500);
  }
});
