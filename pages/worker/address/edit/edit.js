const app = getApp();
const repairWorkerApi = require('../../../../utils/repairWorkerApi.js');

function parseCnRegionFromAddress(address = '') {
  const text = String(address || '').trim();
  if (!text) return null;

  const municipalities = ['北京市', '天津市', '上海市', '重庆市'];
  const sar = ['香港特别行政区', '澳门特别行政区'];

  for (const p of sar) {
    if (text.startsWith(p)) {
      const rest = text.slice(p.length);
      const dMatch = rest.match(/^(.*?(区|县))/);
      return { province: p, city: p, district: dMatch ? dMatch[1] : '' };
    }
  }

  for (const m of municipalities) {
    if (text.startsWith(m)) {
      const rest = text.slice(m.length);
      const dMatch = rest.match(/^(.*?(区|县))/);
      return { province: m, city: m, district: dMatch ? dMatch[1] : '' };
    }
  }

  const pMatch = text.match(/^(.*?(省|自治区))/);
  const province = pMatch ? pMatch[1] : '';
  const afterProvince = province ? text.slice(province.length) : text;

  const cMatch = afterProvince.match(/^(.*?(市|自治州|地区|盟))/);
  const city = cMatch ? cMatch[1] : '';
  const afterCity = city ? afterProvince.slice(city.length) : afterProvince;

  const dMatch = afterCity.match(/^(.*?(区|县|旗))/);
  const district = dMatch ? dMatch[1] : '';

  if (!province && !city && !district) return null;
  return { province, city, district };
}

function isBlank(v) {
  return v === null || v === undefined || String(v).trim() === '';
}

function normalizePhone(v) {
  return String(v || '').trim().replace(/\s+/g, '');
}

function isCnMobile(v) {
  return /^1\d{10}$/.test(v);
}

function isLandline(v) {
  // 简单座机：区号可选，7-8位号码，可带分机
  return /^(0\d{2,3}-?)?\d{7,8}(-\d{1,6})?$/.test(v);
}

function composeDetailFromChooseLocation(res) {
  const name = String((res && res.name) || '').trim();
  const address = String((res && res.address) || '').trim();

  if (!name && !address) return '';
  if (name && !address) return name;
  if (!name && address) return address;

  // 去重：name 已包含 address（或 address 已包含 name）时不重复拼接
  if (name.includes(address)) return name;
  if (address.includes(name)) return address;

  return `${address}${name} `;
}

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
      isDefault: '0',
      contactName: '',
      contactPhone: '',
      remark: '',
      businessHours: [
        { start: '', end: '' }
      ]
    },
    validationErrors: {},
    loading: false,
    _saved: false,
    _lastOverlapWarnAt: 0
  },

  onLoad(options) {
    if (options.addressId) {
      this.setData({ addressId: options.addressId });
      wx.setNavigationBarTitle({ title: '编辑门店详情' });
      this.fetchDetail();
    } else if (options.workerId) {
      this.setData({ workerId: options.workerId });
      wx.setNavigationBarTitle({ title: '新增门店地址' });
      this.restoreDraftIfAny();
    }
  },

  onHide() {
    this.persistDraft();
  },

  onUnload() {
    this.persistDraft();
  },

  getDraftKey() {
    const workerId = this.data.workerId || 'unknown';
    const id = this.data.addressId || 'new';
    return `workerAddressDraft:${workerId}:${id}`;
  },

  restoreDraftIfAny() {
    try {
      const key = this.getDraftKey();
      const draft = wx.getStorageSync(key);
      if (!draft || !draft.formData) return;
      this.setData({
        region: draft.region || this.data.region,
        formData: { ...this.data.formData, ...draft.formData }
      });
    } catch (e) {
      // ignore
    }
  },

  persistDraft() {
    if (this.data._saved) return;
    if (!this.data.workerId) return;
    try {
      const key = this.getDraftKey();
      wx.setStorageSync(key, {
        ts: Date.now(),
        region: this.data.region,
        formData: this.data.formData
      });
    } catch (e) {
      // ignore
    }
  },

  clearDraft() {
    try {
      wx.removeStorageSync(this.getDraftKey());
    } catch (e) {
      // ignore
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
            isDefault: data.isDefault || '0',
            contactName: data.contactName || '',
            contactPhone: data.contactPhone || '',
            remark: data.remark || '',
            businessHours: Array.isArray(data.businessHours) && data.businessHours.length
              ? data.businessHours.map((x) => ({ start: x.start || '', end: x.end || '' }))
              : [{ start: '', end: '' }]
          }
        });
        // 编辑态也允许恢复草稿（但不强制覆盖后端回显）
        this.restoreDraftIfAny();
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
    this.validateField('region');
  },

  /**
   * 选择地理位置 (地图选点)
   */
  onChooseLocation() {
    wx.chooseLocation({
      success: async (res) => {
        console.log('选择位置结果:', res);

        // chooseLocation 已返回地址信息（名称/详细地址/经纬度），无需再做逆地理
        const parsed = parseCnRegionFromAddress(res.address || '');
        let province = (parsed && parsed.province) || '';
        let city = (parsed && parsed.city) || '';
        let district = (parsed && parsed.district) || '';

        // 直辖市等场景：city 兜底
        if (province && !city) city = province;

        // 仅当能解析出完整省市区时，回填 picker
        const nextRegion = province && city && district ? [province, city, district] : this.data.region;

        // 优先保留用户已填的 detail，其次用 chooseLocation 的 address/name
        const nextDetail =
          String(this.data.formData.detail || '').trim() ||
          composeDetailFromChooseLocation(res) ||
          '';

        this.setData({
          'formData.latitude': res.latitude,
          'formData.longitude': res.longitude,
          region: nextRegion,
          'formData.province': province || this.data.formData.province,
          'formData.city': city || this.data.formData.city,
          'formData.district': district || this.data.formData.district,
          'formData.detail': nextDetail
        });

        this.validateField('location');
        this.validateField('region');
        this.validateField('detail');

      },
      fail: (err) => {
        if (err.errMsg.indexOf('cancel') === -1) {
          wx.showToast({ title: '选点失败', icon: 'none' });
        }
      }
    });
  },

  /**
   * 输入更新（统一入口）
   */
  onInput(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.detail && (e.detail.value != null ? e.detail.value : e.detail);
    if (!field) return;
    this.setData({ [`formData.${field}`]: value });

    if (field === 'detail') this.validateField('detail');
    if (field === 'addressTag') this.validateField('addressTag');
    if (field === 'contactName') this.validateField('contactName');
    if (field === 'contactPhone') this.validateField('contactPhone');
    if (field === 'remark') this.validateField('remark');
  },

  onBusinessHourChange(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const side = e.currentTarget.dataset.side; // start|end
    const value = e.detail && e.detail.value;
    if (!Number.isFinite(idx) || !side) return;

    const list = (this.data.formData.businessHours || []).map((x) => ({ ...x }));
    if (!list[idx]) return;
    list[idx][side] = value;
    this.setData({ 'formData.businessHours': list });
    this.validateField('businessHours');

    // 选完时间后立即做一次重叠检查并提示（避免用户忽略红字）
    const overlap = this.hasBusinessHoursOverlap();
    if (overlap) {
      const now = Date.now();
      if (now - (this.data._lastOverlapWarnAt || 0) > 1500) {
        this.setData({ _lastOverlapWarnAt: now });
        wx.showToast({ title: '营业时间段存在重叠，请调整', icon: 'none' });
      }
    }
  },

  onAddBusinessHour() {
    const list = (this.data.formData.businessHours || []).map((x) => ({ ...x }));
    list.push({ start: '', end: '' });
    this.setData({ 'formData.businessHours': list });
  },

  onRemoveBusinessHour(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const list = (this.data.formData.businessHours || []).map((x) => ({ ...x }));
    if (!Number.isFinite(idx) || !list[idx]) return;
    list.splice(idx, 1);
    if (list.length === 0) list.push({ start: '', end: '' });
    this.setData({ 'formData.businessHours': list });
    this.validateField('businessHours');
  },

  clearFieldError(field) {
    const next = { ...(this.data.validationErrors || {}) };
    delete next[field];
    this.setData({ validationErrors: next });
  },

  setFieldError(field, msg) {
    this.setData({ [`validationErrors.${field}`]: msg });
  },

  validateField(scope) {
    const fd = this.data.formData || {};

    if (scope === 'region') {
      if (isBlank(fd.province) || isBlank(fd.city) || isBlank(fd.district)) {
        this.setFieldError('region', '请选择完整的省/市/区');
      } else {
        this.clearFieldError('region');
      }
      return;
    }

    if (scope === 'detail') {
      const v = String(fd.detail || '').trim();
      if (v.length < 5 || v.length > 80) {
        this.setFieldError('detail', '详细地址需 5~80 个字符');
      } else if (!/[A-Za-z0-9\u4e00-\u9fa5]/.test(v)) {
        // 允许中文/英文/数字；仅当完全没有“有效字符”时判定为纯特殊符号
        this.setFieldError('detail', '详细地址不允许仅包含特殊符号');
      } else {
        this.clearFieldError('detail');
      }
      return;
    }

    if (scope === 'location') {
      if (isBlank(fd.latitude) || isBlank(fd.longitude)) {
        this.setFieldError('location', '请先选择地理坐标');
      } else {
        this.clearFieldError('location');
      }
      return;
    }

    if (scope === 'contactName') {
      const v = String(fd.contactName || '').trim();
      if (v && (v.length < 2 || v.length > 20)) {
        this.setFieldError('contactName', '联系人需 2~20 个字符');
      } else if (v && /^\d/.test(v)) {
        this.setFieldError('contactName', '联系人不允许数字开头');
      } else {
        this.clearFieldError('contactName');
      }
      return;
    }

    if (scope === 'contactPhone') {
      const v = normalizePhone(fd.contactPhone);
      if (v && !(isCnMobile(v) || isLandline(v))) {
        this.setFieldError('contactPhone', '请输入正确的手机号或固定电话');
      } else {
        this.clearFieldError('contactPhone');
      }
      return;
    }

    if (scope === 'businessHours') {
      const list = Array.isArray(fd.businessHours) ? fd.businessHours : [];
      const normalized = list
        .filter((x) => x)
        .map((x) => ({ start: String(x.start || '').trim(), end: String(x.end || '').trim() }));

      // 允许全空（不设置营业时间）
      const anyFilled = normalized.some((x) => x.start || x.end);
      if (!anyFilled) {
        this.clearFieldError('businessHours');
        return;
      }

      for (let i = 0; i < normalized.length; i++) {
        const { start, end } = normalized[i];
        if ((start && !end) || (!start && end)) {
          this.setFieldError('businessHours', '每个时间段需同时选择开始/结束时间');
          return;
        }
        if (start && end && start >= end) {
          this.setFieldError('businessHours', '时间段开始需早于结束');
          return;
        }
      }

      // 重叠校验（仅校验完整段）
      const filled = normalized
        .map((x, i) => ({ ...x, i }))
        .filter((x) => x.start && x.end)
        .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));

      for (let i = 1; i < filled.length; i++) {
        const prev = filled[i - 1];
        const cur = filled[i];
        if (cur.start < prev.end) {
          this.setFieldError('businessHours', '营业时间段不允许重叠');
          return;
        }
      }

      this.clearFieldError('businessHours');
      return;
    }
  },

  hasBusinessHoursOverlap() {
    const fd = this.data.formData || {};
    const list = Array.isArray(fd.businessHours) ? fd.businessHours : [];
    const filled = list
      .filter((x) => x && x.start && x.end)
      .map((x) => ({ start: String(x.start).trim(), end: String(x.end).trim() }))
      .filter((x) => x.start && x.end)
      .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));

    for (let i = 1; i < filled.length; i++) {
      if (filled[i].start < filled[i - 1].end) return true;
    }
    return false;
  },

  validateAll() {
    this.validateField('region');
    this.validateField('detail');
    this.validateField('location');
    this.validateField('contactName');
    this.validateField('contactPhone');
    this.validateField('businessHours');

    const errs = this.data.validationErrors || {};
    return Object.keys(errs).length === 0;
  },

  async checkDefaultConflict() {
    const workerId = this.data.workerId;
    if (!workerId) return null;

    try {
      const res = await repairWorkerApi.getAddressList(workerId);
      if (res.code !== 200) return null;
      const list = res.data || [];
      const currentId = this.data.addressId;
      return (
        list.find((x) => String(x.isDefault) === '1' && String(x.addressId) !== String(currentId)) ||
        null
      );
    } catch (e) {
      return null;
    }
  },

  async handleDefaultToggle(nextChecked) {
    if (!nextChecked) {
      this.setData({ 'formData.isDefault': '0' });
      return;
    }

    const conflict = await this.checkDefaultConflict();
    if (!conflict) {
      this.setData({ 'formData.isDefault': '1' });
      return;
    }

    wx.showModal({
      title: '覆盖默认门店',
      content: `当前已有默认门店：${conflict.addressTag || conflict.storeName || conflict.fullAddress || '（未命名）'}。继续将覆盖为新的默认门店。是否继续？`,
      confirmText: '继续',
      confirmColor: '#1677ff',
      cancelText: '取消',
      success: (r) => {
        if (r.confirm) {
          this.setData({ 'formData.isDefault': '1' });
        } else {
          this.setData({ 'formData.isDefault': '0' });
        }
      }
    });
  },

  /**
   * 默认状态切换
   */
  onDefaultChange(e) {
    this.handleDefaultToggle(!!(e && e.detail && e.detail.value));
  },

  /**
   * 提交保存
   */
  async onSubmit() {
    const fd = this.data.formData;

    if (!this.validateAll()) {
      return wx.showToast({ title: '请先修正表单错误', icon: 'none' });
    }

    const fullAddress = [fd.province, fd.city, fd.district, fd.detail].filter(Boolean).join('');

    const payload = {
      ...fd,
      workerId: this.data.workerId,
      fullAddress,
      contactPhone: normalizePhone(fd.contactPhone)
    };

    // 兼容后端：仅传完整时间段；若后端不支持数组，可改为 JSON.stringify
    payload.businessHours = (Array.isArray(fd.businessHours) ? fd.businessHours : [])
      .map((x) => ({ start: String(x.start || '').trim(), end: String(x.end || '').trim() }))
      .filter((x) => x.start && x.end);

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
        this.setData({ _saved: true });
        this.clearDraft();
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
