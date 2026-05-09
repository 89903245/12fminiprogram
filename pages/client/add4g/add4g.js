const deviceApi = require('../../../utils/deviceApi.js');
const { getActivationAddress } = require('../../../utils/location.js');

Page({
    data: {
        sn: '',
        imei: '',
        isSubmitting: false,
        canSubmit: false,
        snError: '',
        imeiError: ''
    },

    // 调试日志（默认关闭，避免与轮询/状态日志混杂）
    _dbgEnabled() {
        try {
            return !!wx.getStorageSync('DEBUG_DEVICE_LOG');
        } catch (e) {
            return false;
        }
    },
    _dlog(event, payload) {
        if (!this._dbgEnabled()) return;
        if (payload !== undefined) console.log(`[4G激活] ${event}`, payload);
        else console.log(`[4G激活] ${event}`);
    },

    checkCanSubmit() {
        const snRegex = /^\d{6}MO\d{14}$/;
        const imeiRegex = /^\d{15}$/;
        const sn = this.data.sn.trim();
        const imei = this.data.imei.trim();

        const isSnValid = !sn || snRegex.test(sn);
        const isImeiValid = !imei || imeiRegex.test(imei);

        this.setData({
            snError: isSnValid ? '' : '格式错误: 6位数字+MO+14位数字',
            imeiError: isImeiValid ? '' : '格式错误: 15位数字',
            canSubmit: snRegex.test(sn) && imeiRegex.test(imei)
        });
    },

    onSnInput(e) {
        this.setData({ sn: e.detail.value }, () => {
            this.checkCanSubmit();
        });
    },

    onImeiInput(e) {
        this.setData({ imei: e.detail.value }, () => {
            this.checkCanSubmit();
        });
    },

    onScanSn() {
        this.scan('sn');
    },

    onScanImei() {
        this.scan('imei');
    },

    scan(field) {
        wx.scanCode({
            success: (res) => {
                this.setData({ [field]: res.result }, () => {
                    this.checkCanSubmit();
                });
            },
            fail: (err) => {
                if (!err.errMsg.includes('cancel')) {
                    wx.showToast({ title: '扫码失败', icon: 'none' });
                }
            }
        });
    },

    async onConfirm() {
        if (this.data.isSubmitting) return;
        const sn = this.data.sn.trim();
        const imei = this.data.imei.trim();

        // SN 校验：6位数字 + MO + 14位数字
        const snRegex = /^\d{6}MO\d{14}$/;
        // IMEI 校验：15位数字
        const imeiRegex = /^\d{15}$/;

        if (!snRegex.test(sn)) {
            wx.showToast({ title: 'SN码格式错误，应为6位数字+MO+14位数字', icon: 'none', duration: 3000 });
            return;
        }
        if (!imeiRegex.test(imei)) {
            wx.showToast({ title: 'IMEI码格式错误，应为15位数字', icon: 'none', duration: 3000 });
            return;
        }

        this.setData({ isSubmitting: true });
        wx.showLoading({ title: '正在检测设备...' });

        try {
            // 0. 先调用接口/checkcreatetime 根据sn判断create_time是否在2026年2月27日之前
            const checkRes = await deviceApi.checkCreateTime(sn);
            let isOldDevice = false;
            if (checkRes && checkRes.code === 200 && checkRes.data && checkRes.data.createTime) {
                const createTimeStr = checkRes.data.createTime.replace(/-/g, '/');
                const createDate = new Date(createTimeStr);
                const cutoffDate = new Date('2026/02/27 00:00:00');
                if (createDate < cutoffDate) {
                    isOldDevice = true;
                }
            }

            wx.showLoading({ title: '正在绑定...' });

            // 1. 绑定接口
            const bindRes = await deviceApi.bind4GDevice(sn, imei);
            this._dlog('bind4GDevice result', bindRes);

            // 这里的逻辑根据后端返回调整，通常 code 200 为成功
            if (bindRes.code !== 200 && bindRes.code !== 0) {
                throw new Error(bindRes.msg || '绑定失败');
            }

            wx.showLoading({ title: '正在激活...' });

            // 2. 激活接口
            const password = isOldDevice ? '' : imei.substring(imei.length - 6);
            // 强制要求定位：未授权/获取失败则不允许继续绑定
            let addr = null;
            try {
                addr = await getActivationAddress();
            } catch (e) {
                addr = null;
            }

            if (!addr || typeof addr.latitude !== 'number' || typeof addr.longitude !== 'number') {
                wx.hideLoading();
                await new Promise((resolve) => {
                    wx.showModal({
                        title: '需要定位权限',
                        content: '请允许定位权限后再继续绑定/激活设备。',
                        confirmText: '去设置',
                        cancelText: '取消',
                        success: (res) => {
                            if (res.confirm) {
                                wx.openSetting({
                                    success: () => resolve()
                                });
                            } else {
                                resolve();
                            }
                        },
                        fail: () => resolve()
                    });
                });
                throw new Error('请先开启定位权限');
            }

            const location = {
                latitude: addr.latitude,
                longitude: addr.longitude,
                province: addr.province || '',
                city: addr.city || '',
                district: addr.district || '',
                address: addr.address || '',
                accuracyMeters: typeof addr.accuracyMeters === 'number' ? addr.accuracyMeters : undefined
            };

            const activateRes = await deviceApi.activateDevice(sn, password, location);
            this._dlog('activateDevice result', activateRes);

            if (activateRes.code !== 200 && activateRes.code !== 0) {
                throw new Error(activateRes.msg || '激活失败');
            }

            wx.hideLoading();
            wx.showToast({
                title: '操作成功',
                icon: 'success',
                duration: 2000
            });

            // 直接连接刚激活的设备：将其设为当前选中设备
            wx.setStorageSync('selectedDeviceImei', sn);

            // 延迟跳转到主界面
            setTimeout(() => {
                this.goToMain();
            }, 2000);

        } catch (error) {
            console.error('操作失败:', error);
            wx.hideLoading();
            wx.showToast({
                title: error.message || '操作失败',
                icon: 'none'
            });
        } finally {
            this.setData({ isSubmitting: false });
        }
    },

    onBack() {
        this.goToMain();
    },

    goToMain() {
        wx.reLaunch({
            url: '/pages/client/remote/remote'
        });
    }
})
