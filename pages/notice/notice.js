// pages/notice/notice.js
const noticeApi = require('../../utils/noticeApi');

Page({
  data: {
    url: '',
    title: '通知详情',
    isLoading: true,
    loadError: false,
  },

  onLoad(options) {
    const url = decodeURIComponent(options.url || '');
    const title = decodeURIComponent(options.title || '通知详情');

    if (!url) {
      this.setData({ loadError: true, isLoading: false });
      console.error('[Notice Page] 未传入通知URL');
      return;
    }

    wx.setNavigationBarTitle({ title });
    this.setData({ url, title });
  },

  // WebView 加载完成
  onWebViewLoad() {
    this.setData({ isLoading: false, loadError: false });
  },

  // WebView 加载失败
  onWebViewError(e) {
    console.error('[Notice Page] WebView 加载失败:', e.detail);
    this.setData({ isLoading: false, loadError: true });
  },

  // 重试加载
  handleRetry() {
    const url = this.data.url;
    // 短暂清空URL再恢复，强制WebView刷新
    this.setData({ url: '', isLoading: true, loadError: false });
    setTimeout(() => {
      this.setData({ url });
    }, 300);
  },

  // 用浏览器打开（备用方案）
  handleOpenInBrowser() {
    wx.setClipboardData({
      data: this.data.url,
      success: () => {
        wx.showToast({ title: '链接已复制', icon: 'success' });
      }
    });
  }
});
