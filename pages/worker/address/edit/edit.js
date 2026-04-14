const app = getApp();
const repairWorkerApi = require('../../../../utils/repairWorkerApi.js');

Page({
  data: {
    addressId: null,
    workerId: null,
    region: [],
    formData: {
      province: '',
      city: '',
      district: '',
      detail: '',
      latitude: '',
      longitude: '',
      addressTag: '',
      isDefault: '0'
    },
    loading: false
  },

  onLoad(options) {
    if (options.addressId) {
      this.setData({ addressId: options.addressId });
      wx.setNavigationBarTitle({ title: '编辑门店详情' });
      this.fetchDetail();
    } else if (options.workerId) {
      this.setData({ workerId: options.workerId });
      wx.setNavigationBarTitle({ title: '新增门店地址' });
    }
  },

  /**
   * 获取详情用于回显
   */
  async fetchDetail() {
    try {
      wx.showLoading({ title: '加载中' });
      const res = await repairWorkerApi.getAddressDetail(this.data.addressId);
      wx.hideLoading();
      
      if (res.code === 200 && res.data) {
        const data = res.data;
        this.setData({
          workerId: data.workerId,
          region: [data.province, data.city, data.district],
          formData: {
            province: data.province,
            city: data.city,
            district: data.district,
            detail: data.detail,
            latitude: data.latitude,
            longitude: data.longitude,
            addressTag: data.addressTag || '',
            isDefault: data.isDefault || '0'
          }
        });
      }
    } catch (error) {
      wx.hideLoading();
      console.error('获取详情失败:', error);
    }
  },

  /**
   * 选择地区
   */
  onRegionChange(e) {
    const value = e.detail.value;
    this.setData({
      region: value,
      'formData.province': value[0],
      'formData.city': value[1],
      'formData.district': value[2]
    });
  },

  /**
   * 选择地理位置 (地图选点)
   */
  onChooseLocation() {
    wx.chooseLocation({
      success: (res) => {
        console.log('选择位置结果:', res);
        // 如果用户没选地区，尝试从地址中简单解析（可选，或者让用户手动选）
        // 这里主要更新经纬度，detail 如果为空则用 name 填充
        this.setData({
          'formData.latitude': res.latitude,
          'formData.longitude': res.longitude,
          'formData.detail': this.data.formData.detail || res.name || res.address
        });
        
        // 可选：如果 res.address 包含省市区，可以尝试自动匹配 region (这里略过复杂正则)
      },
      fail: (err) => {
        if (err.errMsg.indexOf('cancel') === -1) {
          wx.showToast({ title: '选点失败', icon: 'none' });
        }
      }
    });
  },

  /**
   * 默认状态切换
   */
  onDefaultChange(e) {
    this.setData({
      'formData.isDefault': e.detail.value ? '1' : '0'
    });
  },

  /**
   * 提交保存
   */
  async onSubmit(e) {
    const { detail, addressTag } = e.detail.value;
    const { province, city, district, latitude, longitude, isDefault } = this.data.formData;

    // 简单校验
    if (!province) {
      return wx.showToast({ title: '请选择所在地区', icon: 'none' });
    }
    if (!detail) {
      return wx.showToast({ title: '请填写详细地址', icon: 'none' });
    }
    if (!latitude || !longitude) {
      return wx.showToast({ title: '请点击顶部选择地理坐标', icon: 'none' });
    }

    const payload = {
      ...this.data.formData,
      detail,
      addressTag,
      workerId: this.data.workerId
    };

    if (this.data.addressId) {
      payload.addressId = this.data.addressId;
    }

    try {
      wx.showLoading({ title: '保存中', mask: true });
      const res = this.data.addressId 
        ? await repairWorkerApi.updateAddress(payload)
        : await repairWorkerApi.addAddress(payload);
      wx.hideLoading();

      if (res.code === 200) {
        wx.showToast({ title: '保存成功', icon: 'success' });
        setTimeout(() => {
          wx.navigateBack();
        }, 1500);
      } else {
        wx.showToast({ title: res.msg || '保存失败', icon: 'none' });
      }
    } catch (error) {
      wx.hideLoading();
      console.error('提交失败:', error);
      wx.showToast({ title: '网络请求失败', icon: 'none' });
    }
  }
});
