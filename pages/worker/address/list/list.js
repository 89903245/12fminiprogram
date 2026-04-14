const app = getApp();
const repairWorkerApi = require('../../../../utils/repairWorkerApi.js');

Page({
  data: {
    workerId: null,
    addressList: [],
    loading: true
  },

  onLoad(options) {
    this.initData();
  },

  onShow() {
    if (this.data.workerId) {
      this.fetchAddressList();
    }
  },

  /**
   * 初始化数据，获取维修工ID
   */
  async initData() {
    try {
      const userInfo = app.globalData.userInfo;
      if (!userInfo || !userInfo.userId) {
        wx.showToast({
          title: '用户信息不存在',
          icon: 'none'
        });
        return;
      }

      // 根据用户ID查询维修工档案
      const res = await repairWorkerApi.getWorkerByUser(userInfo.userId);
      if (res.code === 200 && res.data) {
        this.setData({
          workerId: res.data.workerId
        });
        this.fetchAddressList();
      } else {
        wx.showModal({
          title: '提示',
          content: '未找到您的维修工档案，请确认已通过申请',
          showCancel: false,
          success: () => {
            wx.navigateBack();
          }
        });
      }
    } catch (error) {
      console.error('初始化失败:', error);
      wx.showToast({
        title: '数据初始化失败',
        icon: 'none'
      });
    }
  },

  /**
   * 刷新地址列表
   */
  async fetchAddressList() {
    if (!this.data.workerId) return;

    this.setData({ loading: true });
    try {
      const res = await repairWorkerApi.getAddressList(this.data.workerId);
      if (res.code === 200) {
        this.setData({
          addressList: res.data || [],
          loading: false
        });
      } else {
        this.setData({ loading: false });
        wx.showToast({
          title: res.msg || '获取地址失败',
          icon: 'none'
        });
      }
    } catch (error) {
      this.setData({ loading: false });
      console.error('获取列表失败:', error);
    }
  },

  /**
   * 点击新增
   */
  onAdd() {
    if (!this.data.workerId) return;
    wx.navigateTo({
      url: `/pages/worker/address/edit/edit?workerId=${this.data.workerId}`
    });
  },

  /**
   * 点击编辑
   */
  onEdit(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({
      url: `/pages/worker/address/edit/edit?addressId=${id}`
    });
  },

  /**
   * 点击删除
   */
  onDelete(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除提示',
      content: '确定要删除该门店地址吗？',
      confirmColor: '#fa5151',
      success: async (res) => {
        if (res.confirm) {
          try {
            const delRes = await repairWorkerApi.removeAddress(id);
            if (delRes.code === 200) {
              wx.showToast({
                title: '删除成功',
                icon: 'success'
              });
              this.fetchAddressList();
            } else {
              wx.showToast({
                title: delRes.msg || '删除失败',
                icon: 'none'
              });
            }
          } catch (error) {
            console.error('删除请求失败:', error);
          }
        }
      }
    });
  },

  /**
   * 在地图上查看
   */
  onViewOnMap(e) {
    const item = e.currentTarget.dataset.item;
    if (!item.latitude || !item.longitude) return;

    wx.openLocation({
      latitude: Number(item.latitude),
      longitude: Number(item.longitude),
      name: item.addressTag || '服务网点',
      address: item.fullAddress
    });
  }
});
