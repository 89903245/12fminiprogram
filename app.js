// app.js
// 修改此处切换环境 (生产: 'https://api.12f.tech', 测试: 'http://192.168.20.8:8080')
const BASE_URL = 'http://192.168.20.8:8080';

// 通知系统
const noticeApi = require('./utils/noticeApi');

App({
  globalData: {
    userInfo: '',
    hasUserInfo: false,
    baseUrl: BASE_URL,
    // 鉴权并发控制：避免401风暴 & 重复刷新
    _authRefreshingPromise: null,
    _authRefreshing: false,
    // token 续期定时器
    _tokenRefreshTimer: null,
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

  onShow() {
    // 小程序回到前台时，重新校准一次续期调度（避免后台计时器被挂起导致错过）
    this.scheduleTokenRefresh();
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
      // 读取缓存后立即安排一次“到期前续期”
      this.scheduleTokenRefresh();
      wx.reLaunch({ url: '/pages/index/index', })
    } else {
      console.log('缓存无用户信息')
      this.clearTokenRefreshTimer();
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
  async apiRequest(api, method = 'GET', data = {}, contentType = 'application/json', _internal = {}) {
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
            // 无感登录：只对同一个请求重试一次，避免死循环
            if (_internal && _internal._retried) {
              this.handleAuthError();
              resolve({
                code: 401,
                msg: '登录失效',
                errMsg: '登录失效',
                statusCode: 401
              });
              return;
            }

            this.ensureAuth()
              .then(() => {
                // 刷新成功后，重放原请求（禁用再次无感，避免循环）
                return this.apiRequest(api, method, data, contentType, { _retried: true });
              })
              .then(resolve)
              .catch(() => {
                this.handleAuthError();
                resolve({
                  code: 401,
                  msg: '登录失效',
                  errMsg: '登录失效',
                  statusCode: 401
                });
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
  async apiUpload(api, filePath, name = 'file', formData = {}, _internal = {}) {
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
            if (_internal && _internal._retried) {
              this.handleAuthError();
              resolve({
                code: 401,
                msg: '登录失效',
                errMsg: '登录失效',
                statusCode: 401
              });
              return;
            }

            this.ensureAuth()
              .then(() => this.apiUpload(api, filePath, name, formData, { _retried: true }))
              .then(resolve)
              .catch(() => {
                this.handleAuthError();
                resolve({
                  code: 401,
                  msg: '登录失效',
                  errMsg: '登录失效',
                  statusCode: 401
                });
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

  /**
   * 统一无感鉴权入口：
   * - 多个请求同时遇到401，只触发一次鉴权，其他等待同一个Promise
   * - 优先调用 /xcx/token/refresh 续期（token 值不变，空 body）
   * - 若续期失败（未登录/失效），则尝试“静默重登”（仅 wx.login + /auth/login，不携带 phoneCode）
   */
  ensureAuth() {
    if (this.globalData._authRefreshingPromise) return this.globalData._authRefreshingPromise;

    const doEnsure = async () => {
      // 防御：没有任何登录痕迹，直接失败（走 handleAuthError）
      const hasToken = !!wx.getStorageSync('token');
      const hasClientId = !!wx.getStorageSync('clientid');
      if (!hasToken || !hasClientId) {
        throw new Error('no_login_state');
      }

      // 1) 小程序续期接口：token 值不变（空 body）
      const refreshed = await this._tryRefreshToken();
      if (refreshed) return true;

      // 2) 静默重登：尝试不依赖 phoneCode（后端若支持“已绑定手机号后仅用 xcxCode 登录”，即可无感）
      const reloginOk = await this._trySilentRelogin();
      if (reloginOk) return true;

      throw new Error('auth_refresh_failed');
    };

    this.globalData._authRefreshingPromise = Promise.resolve()
      .then(doEnsure)
      .finally(() => {
        this.globalData._authRefreshingPromise = null;
      });

    return this.globalData._authRefreshingPromise;
  },

  _wxLoginCode() {
    return new Promise((resolve, reject) => {
      wx.login({
        success: (res) => resolve(res && res.code),
        fail: reject
      });
    });
  },

  _tryRefreshToken() {
    const baseURL = BASE_URL;
    return new Promise((resolve) => {
      wx.request({
        url: baseURL + '/xcx/token/refresh',
        method: 'POST',
        data: {},
        header: {
          'Authorization': wx.getStorageSync("token"),
          'clientid': wx.getStorageSync("clientid"),
          'Content-Type': 'application/json'
        },
        success: (res) => {
          const ok = res && res.statusCode === 200 && res.data && res.data.code === 200 && res.data.data;
          if (!ok) return resolve(false);

          // 文档说明：续期不更换 token 值；这里做兼容，如果后端仍返回 access_token，则保持一致写回
          const accessToken = res.data.data.access_token;
          if (accessToken) {
            wx.setStorageSync('token', 'Bearer ' + accessToken);
            this.globalData.token = 'Bearer ' + accessToken;
          }

          // 保存过期时间（秒）与本地到期时间戳，供需要时展示/调度
          const expireIn = res.data.data.expire_in;
          if (typeof expireIn === 'number' && expireIn > 0) {
            wx.setStorageSync('tokenExpireIn', expireIn);
            wx.setStorageSync('tokenExpireAt', Date.now() + expireIn * 1000);
          }

          resolve(true);
        },
        fail: () => resolve(false)
      });
    });
  },

  async _trySilentRelogin() {
    try {
      const code = await this._wxLoginCode();
      if (!code) return false;

      // 尽量复用现有登录参数
      const config = require('./config.js');
      const payload = {
        clientId: config.clientId,
        grantType: config.grantType,
        xcxCode: code,
        appid: config.appid,
        tenantId: config.tenantId,
        brand: config.brand
        // phoneCode: 不带（无感前提）
      };

      const baseURL = BASE_URL;
      const res = await new Promise((resolve) => {
        wx.request({
          url: baseURL + '/auth/login',
          method: 'POST',
          data: payload,
          header: {
            'Authorization': wx.getStorageSync("token"),
            'clientid': wx.getStorageSync("clientid"),
            'Content-Type': 'application/json'
          },
          success: (r) => resolve(r && r.data),
          fail: () => resolve(null)
        });
      });

      if (res && res.code === 200 && res.data && res.data.access_token) {
        wx.setStorageSync('token', 'Bearer ' + res.data.access_token);
        this.globalData.token = 'Bearer ' + res.data.access_token;
        if (res.data.refresh_token) wx.setStorageSync('refreshToken', res.data.refresh_token);
        return true;
      }
      return false;
    } catch (e) {
      return false;
    }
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

  clearTokenRefreshTimer() {
    if (this.globalData._tokenRefreshTimer) {
      clearTimeout(this.globalData._tokenRefreshTimer);
      this.globalData._tokenRefreshTimer = null;
    }
  },

  /**
   * 根据本地保存的过期时间，提前调用无感续期接口刷新有效期
   * - 依赖 storage: tokenExpireAt/tokenExpireIn（登录或 refresh 接口成功后写入）
   * - 默认提前 5 分钟刷新，避免临界点请求抖动
   */
  scheduleTokenRefresh() {
    try {
      this.clearTokenRefreshTimer();

      const token = wx.getStorageSync('token');
      const clientid = wx.getStorageSync('clientid');
      if (!token || !clientid) return;

      const expireAt = wx.getStorageSync('tokenExpireAt');
      if (!expireAt || typeof expireAt !== 'number') return;

      const advanceMs = 5 * 60 * 1000; // 提前5分钟
      const now = Date.now();
      const fireInMs = Math.max(0, expireAt - advanceMs - now);

      this.globalData._tokenRefreshTimer = setTimeout(() => {
        // 只做“续期”，不弹窗；失败由后续真实请求触发 401 再走 ensureAuth
        this._tryRefreshToken().then((ok) => {
          if (ok) {
            // 刷新成功后，重新调度下一次
            this.scheduleTokenRefresh();
          } else {
            // 刷新失败：不打扰用户，等真正接口返回401再处理
            this.scheduleTokenRefresh(); // 仍然尝试根据旧expireAt再次排程（若已过期则立即触发一次）
          }
        });
      }, fireInMs);
    } catch (e) {
      // ignore
    }
  },

  // 清除用户缓存
  clearUserCache() {
    wx.removeStorageSync('userInfo');
    wx.removeStorageSync('hasUserInfo');
    wx.removeStorageSync('token');
    wx.removeStorageSync('clientid');
    wx.removeStorageSync('tokenExpireIn');
    wx.removeStorageSync('tokenExpireAt');
    this.globalData.userInfo = '';
    this.globalData.hasUserInfo = false;
    this.globalData.token = '';
    this.globalData.clientid = '';
    this.clearTokenRefreshTimer();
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
