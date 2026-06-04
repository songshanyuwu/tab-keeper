// settings.js - Tab Keeper 设置页面逻辑

// ========== DOM 元素 ==========
const closeTabToggle = document.getElementById('close-tab-toggle');
const confirmFreezeToggle = document.getElementById('confirm-freeze-toggle');
const themeSelect = document.getElementById('theme-select');
const shortcutOpenBtn = document.getElementById('shortcut-open-btn');
const shortcutFreezeBtn = document.getElementById('shortcut-freeze-btn');
const shortcutAllBtn = document.getElementById('shortcut-all-btn');
const exportBtn = document.getElementById('export-btn');
const importBtn = document.getElementById('import-btn');
const clearAllBtn = document.getElementById('clear-all-btn');
const backBtn = document.getElementById('back-btn');
const dataStatsEl = document.getElementById('data-stats');
const shortcutOpenDesc = document.getElementById('shortcut-open-desc');
const shortcutFreezeDesc = document.getElementById('shortcut-freeze-desc');
const shortcutAllDesc = document.getElementById('shortcut-all-desc');

// ========== 初始化 ==========
document.addEventListener('DOMContentLoaded', async () => {
  console.log('[Tab Keeper] Settings page opened');
  await loadSettings();
  await loadDataStats();
  loadShortcuts();
  bindEvents();
});

// ========== 设置加载 ==========
async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['settings'], (result) => {
      const settings = result.settings || {
        showGuideOnFirstUse: true,
        confirmBeforeFreezeAll: true,
        theme: 'auto',
        closeTabOnFreeze: true
      };
      closeTabToggle.checked = settings.closeTabOnFreeze;
      confirmFreezeToggle.checked = settings.confirmBeforeFreezeAll;
      themeSelect.value = settings.theme || 'auto';
      resolve();
    });
  });
}

// ========== 数据统计 ==========
async function loadDataStats() {
  const data = await new Promise(r => chrome.storage.local.get(['savedTabs', 'customGroups'], r));
  const tabs = data.savedTabs || [];
  const groups = data.customGroups || [];

  // 统计分组
  const groupNames = new Set();
  tabs.forEach(t => { if (t.groupName) groupNames.add(t.groupName); });
  const ungrouped = tabs.length - [...tabs].filter(t => t.groupName).length;

  dataStatsEl.textContent =
    `已保存 ${tabs.length} 个标签，${groupNames.size} 个分组` +
    (ungrouped > 0 ? `，${ungrouped} 个未分组` : '') +
    `，${groups.length} 个自定义分组`;
}

// ========== 事件绑定 ==========
function bindEvents() {
  backBtn.addEventListener('click', () => window.close());

  closeTabToggle.addEventListener('change', async (e) => {
    await updateSetting('closeTabOnFreeze', e.target.checked);
    showToast('设置已保存');
  });

  confirmFreezeToggle.addEventListener('change', async (e) => {
    await updateSetting('confirmBeforeFreezeAll', e.target.checked);
    showToast('设置已保存');
  });

  themeSelect.addEventListener('change', async (e) => {
    await updateSetting('theme', e.target.value);
    applyTheme(e.target.value);
    showToast('主题设置已保存');
  });

  // 快捷键按钮 → 跳转浏览器快捷键设置
  [shortcutOpenBtn, shortcutFreezeBtn, shortcutAllBtn].forEach(btn => {
    btn.addEventListener('click', () => {
      chrome.tabs.create({ url: 'edge://extensions/shortcuts' });
    });
  });

  // 导出
  exportBtn.addEventListener('click', () => exportData());

  // 导入
  importBtn.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      if (e.target.files[0]) importData(e.target.files[0]);
    };
    input.click();
  });

  // 清空
  clearAllBtn.addEventListener('click', async () => {
    if (confirm('确定要清空所有已保存的标签吗？此操作不可恢复！')) {
      await clearAllData();
      await loadDataStats();
      showToast('已清空所有数据');
    }
  });
}

// ========== 加载实际快捷键 ==========
function loadShortcuts() {
  try {
    chrome.commands.getAll((commands) => {
      if (chrome.runtime.lastError || !commands) return;
      commands.forEach(cmd => {
        const shortcut = cmd.shortcut || '未设置';
        switch (cmd.name) {
          case 'open-popup':
            if (shortcutOpenDesc) shortcutOpenDesc.textContent = '当前快捷键：' + shortcut;
            break;
          case 'freeze-current':
            if (shortcutFreezeDesc) shortcutFreezeDesc.textContent = '当前快捷键：' + shortcut;
            break;
          case 'freeze-all':
            if (shortcutAllDesc) shortcutAllDesc.textContent = '当前快捷键：' + shortcut;
            break;
        }
      });
    });
  } catch (e) {
    // commands API 不可用时显示默认值
    if (shortcutOpenDesc) shortcutOpenDesc.textContent = '当前快捷键：Alt+T';
    if (shortcutFreezeDesc) shortcutFreezeDesc.textContent = '当前快捷键：Alt+Shift+F';
    if (shortcutAllDesc) shortcutAllDesc.textContent = '当前快捷键：Alt+Shift+A';
  }
}

// ========== 设置更新 ==========
async function updateSetting(key, value) {
  return new Promise((resolve) => {
    chrome.storage.local.get(['settings'], (result) => {
      const settings = result.settings || {};
      settings[key] = value;
      chrome.storage.local.set({ settings }, resolve);
    });
  });
}

// ========== 主题 ==========
function applyTheme(theme) {
  if (theme === 'auto') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', theme);
  }
}

// ========== 数据管理 ==========

async function clearAllData() {
  return new Promise((resolve) => {
    chrome.storage.local.set({ savedTabs: [], customGroups: [] }, resolve);
  });
}

// ========== 导出数据 ==========
async function exportData() {
  const data = await new Promise(r => chrome.storage.local.get(['savedTabs', 'customGroups', 'settings'], r));

  const exportPayload = {
    _meta: {
      app: 'Tab Keeper',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      count: (data.savedTabs || []).length
    },
    savedTabs: data.savedTabs || [],
    customGroups: data.customGroups || [],
    settings: data.settings || {}
  };

  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'tab-keeper-' + new Date().toISOString().split('T')[0] + '.json';
  a.click();
  URL.revokeObjectURL(url);

  showToast('已导出 ' + exportPayload._meta.count + ' 个标签');
}

// ========== 导入数据（支持合并/替换 + 重复检测）==========
async function importData(file) {
  const reader = new FileReader();

  reader.onload = async (e) => {
    try {
      const data = JSON.parse(e.target.result);

      // 基础校验
      if (!data.savedTabs || !Array.isArray(data.savedTabs)) {
        showToast('无效的备份文件：缺少 savedTabs 字段');
        return;
      }

      const importCount = data.savedTabs.length;
      const mode = confirm(
        '导入数据\n\n' +
        '文件包含 ' + importCount + ' 个标签' +
        (data.customGroups ? '，' + data.customGroups.length + ' 个自定义分组' : '') +
        '\n\n点击「确定」= 合并（保留现有 + 添加新标签，自动跳过重复）\n' +
        '点击「取消」= 替换（清空现有数据，使用导入文件）'
      ) ? 'merge' : 'replace';

      // 二次确认替换
      if (mode === 'replace') {
        if (!confirm('⚠️ 替换模式将清空当前所有数据，确定继续吗？')) return;
      }

      const existing = await new Promise(r => chrome.storage.local.get(['savedTabs', 'customGroups'], r));
      const existingUrls = new Set((existing.savedTabs || []).map(t => t.url));

      let result;
      if (mode === 'replace') {
        result = {
          savedTabs: data.savedTabs,
          customGroups: data.customGroups || []
        };
      } else {
        // 合并：跳过重复 URL
        const newTabs = data.savedTabs.filter(t => !existingUrls.has(t.url));
        const duplicates = importCount - newTabs.length;
        result = {
          savedTabs: [...(existing.savedTabs || []), ...newTabs],
          customGroups: [...(existing.customGroups || []), ...(data.customGroups || [])]
        };

        // 更新顺序编号
        result.savedTabs.forEach((t, i) => { t.order = i; });

        showToast(
          '导入完成：新增 ' + newTabs.length + ' 个' +
          (duplicates > 0 ? '，跳过 ' + duplicates + ' 个重复' : '')
        );
      }

      await new Promise(r => chrome.storage.local.set(result, r));
      await loadDataStats();

      if (mode === 'replace') {
        showToast('已替换为 ' + result.savedTabs.length + ' 个标签');
      }
    } catch (err) {
      console.error('[Tab Keeper] Import error:', err);
      showToast('导入失败：' + (err.message || '文件格式错误'));
    }
  };

  reader.readAsText(file);
}

// ========== Toast ==========
function showToast(message) {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2500);
}

console.log('[Tab Keeper] Settings page initialized');
