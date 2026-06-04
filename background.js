// background.js - Tab Keeper 后台服务（Service Worker）

console.log('[Tab Keeper] Background service started');

// ========== 初始化 ==========
chrome.runtime.onInstalled.addListener((details) => {
  console.log('[Tab Keeper] Extension installed/updated:', details.reason);

  // 初始化设置
  chrome.storage.local.get(['settings'], (result) => {
    if (!result.settings) {
      chrome.storage.local.set({
        settings: {
          showGuideOnFirstUse: true,
          confirmBeforeFreezeAll: true,
          theme: 'auto',
          closeTabOnFreeze: true
        },
        savedTabs: [],
        customGroups: []
      });
    }
  });

  // 创建右键菜单
  createContextMenus();
});

// ========== 启动时数据完整性检查 ==========
chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get(['savedTabs'], (result) => {
    const savedTabs = result.savedTabs;
    if (!Array.isArray(savedTabs)) {
      console.warn('[Tab Keeper] savedTabs is not an array, resetting...');
      chrome.storage.local.set({ savedTabs: [] });
      updateBadge(0);
      return;
    }
    // 过滤掉无效条目（缺少必要字段）
    const valid = savedTabs.filter(t => t && t.id && t.url);
    if (valid.length !== savedTabs.length) {
      console.warn('[Tab Keeper] Found ' + (savedTabs.length - valid.length) + ' invalid entries, cleaned up');
      chrome.storage.local.set({ savedTabs: valid });
      updateBadge(valid.length);
    } else {
      updateBadge(savedTabs.length);
    }
  });
});

// ========== 右键菜单 ==========

function createContextMenus() {
  // 清除现有菜单
  chrome.contextMenus.removeAll(() => {

    // 冻结此标签
    chrome.contextMenus.create({
      id: 'freeze-this-tab',
      title: '冻结此标签',
      contexts: ['page', 'link', 'image', 'video', 'audio']
    });

    // 冻结除此外全部
    chrome.contextMenus.create({
      id: 'freeze-all-except-this',
      title: '冻结除此外全部',
      contexts: ['page', 'link', 'image', 'video', 'audio']
    });

    // 分隔线（separator 不需要 contexts）
    chrome.contextMenus.create({
      id: 'separator-1',
      type: 'separator'
    });

    // 冻结此标签组（仅在标签组上右键时显示）
    chrome.contextMenus.create({
      id: 'freeze-this-group',
      title: '冻结此标签组',
      documentUrlPatterns: ['*://*/*']
    });

  });
}

// 监听右键菜单点击
chrome.contextMenus.onClicked.addListener((info, tab) => {
  console.log('[Tab Keeper] Context menu clicked:', info.menuItemId, tab);

  switch (info.menuItemId) {
    case 'freeze-this-tab':
      freezeTab(tab);
      break;

    case 'freeze-all-except-this':
      freezeAllExceptCurrent(tab);
      break;

    case 'freeze-this-group':
      if (tab.groupId && tab.groupId !== -1) {
        freezeTabGroup(tab.groupId);
      }
      break;
  }
});

// ========== 快捷键命令 ==========

chrome.commands.onCommand.addListener((command) => {
  console.log('[Tab Keeper] Command received:', command);

  switch (command) {
    case 'open-popup':
      // 打开弹窗（需要用户点击图标，这里只是日志）
      console.log('[Tab Keeper] Open popup command triggered');
      break;

    case 'freeze-current':
      freezeCurrentTab();
      break;

    case 'freeze-all':
      freezeAllTabs();
      break;
  }
});

// ========== 核心功能函数 ==========

// 冻结单个标签
async function freezeTab(tab) {
  console.log('[Tab Keeper] Freezing tab:', tab.id, tab.title);

  // 获取已保存的标签
  chrome.storage.local.get(['savedTabs'], (result) => {
    const savedTabs = result.savedTabs || [];

    // 获取标签组信息
    let groupName = null;
    let groupColor = null;

    if (tab.groupId && tab.groupId !== -1 && chrome.tabGroups) {
      chrome.tabGroups.get(tab.groupId, (group) => {
        if (!chrome.runtime.lastError) {
          groupName = group.title;
          groupColor = group.color;
        }

        saveTabAndClose(tab, savedTabs, groupName, groupColor);
      });
    } else {
      saveTabAndClose(tab, savedTabs, null, null);
    }
  });
}

// 保存标签数据并关闭
function saveTabAndClose(tab, savedTabs, groupName, groupColor) {
  const newTab = {
    id: generateId(),
    originalTabId: tab.id,
    title: tab.title || '',
    url: tab.url || '',
    faviconUrl: tab.favIconUrl || null,
    groupId: tab.groupId || -1,
    groupName: groupName,
    groupColor: groupColor,
    customGroupId: null,
    customGroupName: null,
    frozenAt: new Date().toISOString(),
    order: savedTabs.length
  };

  savedTabs.push(newTab);

  chrome.storage.local.set({ savedTabs }, () => {
    if (chrome.runtime.lastError) {
      console.error('[Tab Keeper] Failed to save tab:', chrome.runtime.lastError);
      return; // 保存失败，不关闭标签
    }
    console.log('[Tab Keeper] Tab saved:', newTab.title);

    // 保存成功后才关闭标签
    chrome.storage.local.get(['settings'], (result) => {
      const settings = result.settings || { closeTabOnFreeze: true };

      if (settings.closeTabOnFreeze) {
        chrome.tabs.remove(tab.id, () => {
          if (!chrome.runtime.lastError) {
            console.log('[Tab Keeper] Tab closed:', tab.id);
          }
        });
      }
    });

    // 更新 Badge
    updateBadge(savedTabs.length);
  });
}

// 冻结除当前标签外的所有标签
async function freezeAllExceptCurrent(currentTab) {
  console.log('[Tab Keeper] Freezing all except current tab:', currentTab.id);

  chrome.tabs.query({ currentWindow: true }, (tabs) => {
    const tabsToFreeze = tabs.filter(tab => tab.id !== currentTab.id);

    console.log(`[Tab Keeper] Will freeze ${tabsToFreeze.length} tabs`);

    // 批量冻结
    freezeTabsBatch(tabsToFreeze);
  });
}

// 冻结当前标签（快捷键）
async function freezeCurrentTab() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      freezeTab(tabs[0]);
    }
  });
}

// 冻结全部标签（快捷键）
async function freezeAllTabs() {
  chrome.tabs.query({ currentWindow: true }, (tabs) => {
    console.log(`[Tab Keeper] Freezing all ${tabs.length} tabs`);
    freezeTabsBatch(tabs);
  });
}

// 批量冻结标签
async function freezeTabsBatch(tabs) {
  chrome.storage.local.get(['savedTabs', 'settings'], (result) => {
    let savedTabs = result.savedTabs || [];
    const settings = result.settings || { closeTabOnFreeze: true };
    const tabIdsToClose = [];

    // 先收集所有涉及的分组信息
    const groupInfoMap = {};
    tabs.forEach(tab => {
      if (tab.groupId && tab.groupId !== -1) {
        if (!groupInfoMap[tab.groupId]) {
          groupInfoMap[tab.groupId] = null; // 占位，稍后填充
        }
      }
    });

    const groupIds = Object.keys(groupInfoMap).map(Number);

    // 如果有没有分组信息的标签，直接处理
    const noGroupTabs = tabs.filter(tab => !tab.groupId || tab.groupId === -1);
    const hasGroupTabs = tabs.filter(tab => tab.groupId && tab.groupId !== -1);

    // 处理无分组标签
    noGroupTabs.forEach(tab => {
      const newTab = {
        id: generateId(),
        originalTabId: tab.id,
        title: tab.title || '',
        url: tab.url || '',
        faviconUrl: tab.favIconUrl || null,
        groupId: -1,
        groupName: null,
        groupColor: null,
        customGroupId: null,
        customGroupName: null,
        frozenAt: new Date().toISOString(),
        order: savedTabs.length
      };
      savedTabs.push(newTab);
      tabIdsToClose.push(tab.id);
    });

    // 处理有分组的标签：先获取分组信息
    if (hasGroupTabs.length > 0) {
      // 按 groupId 分组
      const tabsByGroup = {};
      hasGroupTabs.forEach(tab => {
        const gid = tab.groupId;
        if (!tabsByGroup[gid]) tabsByGroup[gid] = [];
        tabsByGroup[gid].push(tab);
      });

      const groupPromises = Object.keys(tabsByGroup).map(gid => {
        return new Promise((resolve) => {
          chrome.tabGroups.get(parseInt(gid), (group) => {
            if (chrome.runtime.lastError || !group) {
              // 获取分组失败，当作无分组处理
              tabsByGroup[gid].forEach(tab => {
                const newTab = {
                  id: generateId(),
                  originalTabId: tab.id,
                  title: tab.title || '',
                  url: tab.url || '',
                  faviconUrl: tab.favIconUrl || null,
                  groupId: -1,
                  groupName: null,
                  groupColor: null,
                  customGroupId: null,
                  customGroupName: null,
                  frozenAt: new Date().toISOString(),
                  order: savedTabs.length
                };
                savedTabs.push(newTab);
                tabIdsToClose.push(tab.id);
              });
              resolve();
              return;
            }

            // 该分组下所有标签都保存相同的 groupName/groupColor
            tabsByGroup[gid].forEach(tab => {
              const newTab = {
                id: generateId(),
                originalTabId: tab.id,
                title: tab.title || '',
                url: tab.url || '',
                faviconUrl: tab.favIconUrl || null,
                groupId: group.id,
                groupName: group.title || '',
                groupColor: group.color || 'grey',
                customGroupId: null,
                customGroupName: null,
                frozenAt: new Date().toISOString(),
                order: savedTabs.length
              };
              savedTabs.push(newTab);
              tabIdsToClose.push(tab.id);
            });
            resolve();
          });
        });
      });

      Promise.all(groupPromises).then(() => {
        chrome.storage.local.set({ savedTabs }, () => {
          if (chrome.runtime.lastError) {
            console.error('[Tab Keeper] Batch save failed:', chrome.runtime.lastError);
            return; // 保存失败，不关闭标签
          }
          console.log(`[Tab Keeper] Saved ${tabs.length} tabs`);
          // 保存成功后才关闭标签
          if (settings.closeTabOnFreeze && tabIdsToClose.length > 0) {
            chrome.tabs.remove(tabIdsToClose, () => {
              if (!chrome.runtime.lastError) {
                console.log(`[Tab Keeper] Closed ${tabIdsToClose.length} tabs`);
              }
            });
          }
          updateBadge(savedTabs.length);
        });
      });
    } else {
      // 只有无分组标签
      chrome.storage.local.set({ savedTabs }, () => {
        if (chrome.runtime.lastError) {
          console.error('[Tab Keeper] Batch save failed:', chrome.runtime.lastError);
          return;
        }
        console.log(`[Tab Keeper] Saved ${noGroupTabs.length} tabs`);
        if (settings.closeTabOnFreeze && tabIdsToClose.length > 0) {
          chrome.tabs.remove(tabIdsToClose, () => {
            if (!chrome.runtime.lastError) {
              console.log(`[Tab Keeper] Closed ${tabIdsToClose.length} tabs`);
            }
          });
        }
        updateBadge(savedTabs.length);
      });
    }
  });
}

// 冻结标签组
async function freezeTabGroup(groupId) {
  console.log('[Tab Keeper] Freezing tab group:', groupId);

  chrome.tabGroups.get(groupId, (group) => {
    if (chrome.runtime.lastError) {
      console.error('[Tab Keeper] Failed to get group:', chrome.runtime.lastError);
      return;
    }

    // 获取组内的所有标签
    chrome.tabs.query({ currentWindow: true, groupId: groupId }, (tabs) => {
      console.log(`[Tab Keeper] Group "${group.title}" has ${tabs.length} tabs`);
      freezeTabsBatch(tabs);
    });
  });
}

// ========== 工具栏图标状态 ==========

// 更新 Badge
function updateBadge(count) {
  if (count > 0) {
    chrome.action.setBadgeText({ text: count.toString() });
    chrome.action.setBadgeBackgroundColor({ color: '#4285f4' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

// 监听标签变化，更新 Badge
chrome.tabs.onRemoved.addListener(() => {
  chrome.storage.local.get(['savedTabs'], (result) => {
    const savedTabs = result.savedTabs || [];
    updateBadge(savedTabs.length);
  });
});

// ========== 工具函数 ==========

// 生成唯一 ID
function generateId() {
  return 'tab-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 11);
}

// ========== 监听来自 popup 的消息 ==========

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('[Tab Keeper] Message received:', message);

  if (message.action === 'update-badge') {
    chrome.storage.local.get(['savedTabs'], (result) => {
      const savedTabs = result.savedTabs || [];
      updateBadge(savedTabs.length);
      sendResponse({ success: true });
    });
    return true; // 异步响应
  }
});

console.log('[Tab Keeper] Background service initialized');
