const app = getApp();
const formAPI = require("../../utils/formAPI.js");
const FormData = require("../../utils/formdata.js");
const noticeApi = require("../../utils/noticeApi.js");

Page({
  data: {
    hasUserInfo: false,
    userInfo: '',
    hasUnreadNotice: false  // 是否有未读通知
  },
  onShow() {
    this.checkLoginStatus();
    this.checkUnreadNotice();
    if (typeof this.getTabBar === 'function' &&
      this.getTabBar()) {
      this.getTabBar().setData({
        selected: 2
      })
    }
  },

  // 检查是否有未读通知（仅对比本地缓存，不发网络请求）
  async checkUnreadNotice() {
    try {
      const notice = await noticeApi.fetchLatestNoticeInfo();
      if (notice && notice.id !== noticeApi.getLastReadId()) {
        this.setData({ hasUnreadNotice: true });
      } else {
        this.setData({ hasUnreadNotice: false });
      }
    } catch (e) {
      // 静默处理
    }
  },

  checkLoginStatus() {
    if (app.globalData.hasUserInfo && app.globalData.userInfo) {
      this.setData({
        hasUserInfo: app.globalData.hasUserInfo,
        userInfo: app.globalData.userInfo
      });
      console.log("缓存登陆信息校验1：hasUserInfo：", this.data.hasUserInfo)
      console.log("缓存登陆信息校验2：usserInfo", this.data.userInfo)
    } else {
      console.log('用户未登录')
    }
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  handleLogout() {
    wx.showModal({
      title: '提示',
      content: '确定要退出登录吗？',
      success: (res) => {
        if (res.confirm) {
          // 清除本地存储的登录信息
          app.logout();
          // 跳转到登录页
          wx.reLaunch({
            url: '/pages/login/login'
          });
        }
      }
    })
  },

  goManual() {
    wx.navigateTo({
      url: '/pages/manual/manual',
    })
  },

  goDevices() {
    wx.navigateTo({
      url: '/pages/client/devices/devices',
    })
    // wx.showToast({
    //   title: '功能开发中！',
    //   icon:'success'
    // })
  },

  goActivateLog() {
    wx.navigateTo({
      url: '/pages/worker/activateLog/activateLog',
    })
  },

  goMyInventory() {
    wx.navigateTo({
      url: '/pages/worker/myInventory/myInventory',
    })
  },

  goIssuesLog() {
    wx.navigateTo({
      url: '/pages/client/issuesLog/issuesLog',
    })
    // wx.showToast({
    //   title: '功能开发中！',
    //   icon:'success'
    // })
  },

  goRepairLog() {
    wx.navigateTo({
      url: '/pages/worker/repairLog/repairLog',
    })
    // wx.showToast({
    //   title: '功能开发中！',
    //   icon:'success'
    // })
  },

  goAddressList() {
    wx.navigateTo({
      url: '/pages/worker/address/list/list',
    })
  },

  goWorker() {
    wx.navigateTo({
      url: '/pages/worker/worker',
    })
    // wx.showToast({
    //   title: '功能开发中！',
    //   icon:'success'
    // })
  },

  goRepair() {
    wx.navigateTo({
      url: '/pages/worker/repair/repair'
    })
    // wx.showToast({
    //   title: '功能开发中！',
    //   icon:'success'
    // })
  },

  goResign() {
    wx.navigateTo({
      url: '/pages/login/resign/resign',
    })
  },

  goDealer() {
    wx.navigateTo({
      url: '/pages/login/dealer/dealer',
    })
  },

  goUpdate() {
    wx.navigateTo({
      url: '/pages/profile/update/update',
    })
  },

  goToWorkerApply() {
    wx.navigateTo({
      url: '/pages/client/repairWorkerApply/list/list',
    })
  },

  // 跳转到最新通知页
  async goNotice() {
    try {
      const notice = await noticeApi.fetchLatestNoticeInfo();
      if (!notice) {
        wx.showToast({ title: '暂无通知', icon: 'none' });
        return;
      }

      noticeApi.markAsRead(notice.id);
      this.setData({ hasUnreadNotice: false });

      if (notice.url) {
        wx.navigateTo({
          url: `/pages/notice/notice?url=${encodeURIComponent(notice.url)}&title=${encodeURIComponent(notice.title || '通知详情')}`
        });
      } else {
        wx.showModal({
          title: notice.title || '系统通知',
          content: notice.summary || '暂无详细内容',
          confirmText: '知道了',
          showCancel: false
        });
      }
    } catch (e) {
      wx.showToast({ title: '获取通知失败', icon: 'none' });
    }
  },

  goReport() {
    wx.makePhoneCall({
      phoneNumber: '400-888-6988',
      fail: (err) => {
        console.error('拨打电话失败：', err);
      }
    });
  },

  goBluetoothActivate() {
    wx.navigateTo({
      url: '/pages/client/activate/bluetooth-connect',
    })
  },

  async goApply() {
    const res = await app.apiRequest('/system/user/applyRepairmanRole', 'POST');
    if (res.data.code === 200) {
      const userInfo = app.globalData.userInfo;
      // userInfo.userRole.push('维修工')
      console.log('接口调用成功:', userInfo)
    }
  },

  async getUserRole() {
    // const result =await app.apiRequest('/system/user/getInfo','GET');
    // const roles = result.data.user.roles
    // const userRole = roles.map(i=>i.roleName)
    console.log('userInfo', this.data.userInfo)
  },

  //接口测试
  async apiTest() {
    wx.chooseMedia({
      count: 2,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      success: async (res) => {
        console.log("选择的图片", res.tempFiles);
        const common = require('../../utils/common.js');
        const newPaths = res.tempFiles.map(file => file.tempFilePath);
        const filteredPaths = await common.filterDuplicateImages(newPaths, []);
        if (filteredPaths.length === 0) return;
        const validFiles = res.tempFiles.filter(item => filteredPaths.includes(item.tempFilePath));

        try {
          wx.showLoading({ title: '上传中...' });
          const results = await this.uploadImages(validFiles);
          console.log("上传成功结果:", results);
          wx.hideLoading();
          wx.showToast({ title: '上传完成' });
        } catch (error) {
          wx.hideLoading();
          wx.showToast({ title: '上传出错', icon: 'error' });
        }
      }
    });
  },

  async uploadImages(imagePaths) {
    console.log("开始上传图片:", imagePaths.map(path => path.tempFilePath));

    // 为每个图片路径创建一个上传 Promise
    const uploadPromises = imagePaths.map(async (path) => {
      try {
        const res = await formAPI.uploadImg(path.tempFilePath || path);
        return res;
      } catch (err) {
        console.error(`图片 ${path.tempFilePath || path} 上传失败`, err);
        throw err;
      }
    });

    try {
      const results = await Promise.all(uploadPromises);
      console.log("所有图片上传成功:", results);
      return results;
    } catch (err) {
      console.error("部分图片上传失败", err);
      throw err;
    }
  },

  //本地身份更改测试
  roleChange() {
    const userInfo = app.globalData.userInfo
    if (userInfo.userRole === '维修工') {
      userInfo.userRole = '普通用户'
    }
    else {
      userInfo.userRole = '维修工'
    }
    app.globalData.userInfo = userInfo
    wx.showLoading({ title: "加载中", mask: true })
    this.onShow();
    setTimeout(() => {
      wx.hideLoading();
    }, 1000);
  }
})
