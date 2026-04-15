/**
 * 通知系统工具模块
 * 
 * 工作原理：
 *   1. 从静态网站拉取 notice.json（含版本号、标题、摘要、详情页URL）
 *   2. 与本地缓存的 noticeId 比对，判断是否有新通知
 *   3. 有新通知时弹出提示，用户可跳转 WebView 查看完整 HTML
 * 
 * 静态网站 notice.json 格式示例：
 * {
 *   "id": "2026041501",          // 通知唯一ID，更新时修改此值即可触发通知
 *   "level": "normal",           // 通知重要等级：'normal'(普通版本升级，只弹一次) 或 'downtime'(服务器停机，每次进入或操作均弹)
 *   "title": "软件更新通知",
 *   "summary": "v2.1.0 版本已发布，包含重要功能更新和Bug修复。",
 *   "url": "https://your-site.com/notice.html",  // 完整通知页面
 *   "publishTime": "2026-04-15"
 * }
 */

// ===== 配置区域：修改为你的静态网站地址 =====
const NOTICE_JSON_URL = 'https://manual.12f.tech/notice.json';
// ============================================

const CACHE_KEY = 'lastReadNoticeId';
const REQUEST_TIMEOUT = 8000; // 请求超时时间(ms)

/**
 * 尝试将响应数据解析为对象（兼容静态站未设置 Content-Type: application/json 的情况）
 */
function parseNoticeData(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      // 兼容 notice.json 中误写的单行注释（JSON 标准不支持注释）
      const cleaned = raw.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      return JSON.parse(cleaned);
    } catch (_) { /* ignore */ }
  }
  return null;
}

/**
 * 从静态网站拉取最新通知信息
 * @returns {Promise<Object|null>} 通知对象或null
 */
function fetchRemoteNotice() {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      console.warn('[Notice] 通知请求超时');
      resolve(null);
    }, REQUEST_TIMEOUT);

    wx.request({
      url: NOTICE_JSON_URL,
      method: 'GET',
      header: {
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache'
      },
      success: (res) => {
        clearTimeout(timer);
        const notice = parseNoticeData(res.data);
        if (res.statusCode === 200 && notice && notice.id) {
          console.log('[Notice] 获取通知成功:', notice);
          resolve(notice);
        } else {
          console.warn('[Notice] 通知数据格式异常 (statusCode=%s, parsed=%o, raw=%o)',
            res.statusCode, notice, res.data);
          resolve(null);
        }
      },
      fail: (err) => {
        clearTimeout(timer);
        console.warn('[Notice] 获取通知失败（网络问题，忽略）:', err);
        resolve(null);
      }
    });
  });
}

/**
 * 获取本地已读通知ID
 * @returns {string|null}
 */
function getLastReadId() {
  return wx.getStorageSync(CACHE_KEY) || null;
}

/**
 * 将通知ID标记为已读
 * @param {string} noticeId
 */
function markAsRead(noticeId) {
  wx.setStorageSync(CACHE_KEY, noticeId);
  console.log('[Notice] 已标记为已读:', noticeId);
}

/**
 * 展示通知弹窗
 * @param {Object} notice - 通知对象
 * @param {Function} onViewDetail - 用户点击"查看详情"的回调
 */
function showNoticeModal(notice, onViewDetail) {
  const isDowntime = notice.level === 'downtime';
  
  wx.showModal({
    title: notice.title || '系统通知',
    content: notice.summary || '有新的通知消息，请查看详情。',
    confirmText: '查看详情',
    cancelText: '知道了',
    showCancel: !isDowntime,
    success: (res) => {
      // 弹窗确实展示了，现在才标记为已读（停机公告不标记，每次都弹）
      if (!isDowntime) {
        markAsRead(notice.id);
      }
      if (res.confirm && typeof onViewDetail === 'function') {
        onViewDetail(notice);
      } else if (res.cancel) {
        console.log('[Notice] 用户点击知道了');
      }
    }
  });
}

/**
 * 检查并展示通知（主入口）
 * 在 app.js 的 onLaunch 中调用此方法
 * 
 * @param {Object} options
 * @param {boolean} [options.force=false] - 是否强制展示（忽略已读状态，用于调试）
 * @returns {Promise<Object|null>} 返回通知对象
 */
async function checkAndShowNotice(options = {}) {
  try {
    const notice = await fetchRemoteNotice();
    if (!notice) return null;

    const lastReadId = getLastReadId();
    const isDowntime = notice.level === 'downtime';
    
    // 如果是停机公告，总是视为新通知，每次进入都展示
    // 如果是普通更新公告，只需比对已读 ID
    const hasNewNotice = options.force || isDowntime || (notice.id !== lastReadId);

    if (!hasNewNotice) {
      console.log('[Notice] 通知已读，无新通知');
      return notice;
    }

    console.log('[Notice] 检测到新通知:', notice.id, '上次已读:', lastReadId, '等级:', notice.level);

    // 如果调用方明确指定 `onlyDowntime` 且当前不是停机公告，直接返回，不触发弹窗和标为已读
    if (!isDowntime && options.onlyDowntime) {
      return notice;
    }

    // markAsRead 移至 showNoticeModal 的 success 回调中，
    // 确保弹窗真正展示后才标记已读，避免弹窗被吞导致通知丢失

    const delay = (options.delay != null) ? options.delay : 1500;
    setTimeout(() => {
      showNoticeModal(notice, (n) => {
        if (n.url) {
          wx.navigateTo({
            url: `/pages/notice/notice?url=${encodeURIComponent(n.url)}&title=${encodeURIComponent(n.title || '通知详情')}`
          });
        }
      });
    }, delay);

    return notice;
  } catch (err) {
    // 通知系统不应影响主业务，所有异常静默处理
    console.error('[Notice] 通知系统异常（已忽略）:', err);
    return null;
  }
}

module.exports = {
  checkAndShowNotice,
  fetchLatestNoticeInfo: fetchRemoteNotice,  // 为 profile 页备用
  markAsRead,
  getLastReadId,
  NOTICE_JSON_URL
};
