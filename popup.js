// popup.js - Tab Keeper 弹窗交互逻辑

// ========= 全局状态 =========
let currentTabs = [];
let savedTabs   = [];
let settings = {};
let selectedTabIds = new Set();
let searchQuery = '';  // 搜索关键词
let dragSourceId = null;  // 拖拽源标签 ID

// ========= DOM 元素引用 =========
let currentView, savedView, settingsView, currentTabList, savedTabList;
let currentCount, savedCount;
let selectAllBtn, invertSelectBtn, freezeSelectedBtn, freezeAllBtn;
let restoreAllBtn, settingsBtn, clearAllBtn;
let toastEl, guideOverlay, dontShowGuide, closeGuideBtn, tabBtns;
let savedSearchInput, savedSearchClear;
let collapseAllBtn, expandAllBtn;
let savedCollapseAllBtn, savedExpandAllBtn;
let headerEl, tabSwitcherEl, currentActionBar, savedActionBar;

// 记录进入设置前的视图状态
let viewBeforeSettings = 'current';

// ========= 初始化 =========
document.addEventListener('DOMContentLoaded', async () => {
  console.log('[Tab Keeper] Popup opening...');

  initDOMElements();

  try { await loadSettings(); } catch (e) { console.error('[Tab Keeper] loadSettings failed:', e); }

  try { await loadCurrentTabs(); } catch (e) { console.error('[Tab Keeper] loadCurrentTabs failed:', e); }
  try { await loadSavedTabs(); } catch (e) { console.error('[Tab Keeper] loadSavedTabs failed:', e); }

  try { checkGuide(); } catch (e) { console.error('[Tab Keeper] checkGuide failed:', e); }

  bindEvents();

  console.log('[Tab Keeper] Popup initialized');
});

function initDOMElements() {
  currentView   = document.getElementById('current-view');
  savedView    = document.getElementById('saved-view');
  settingsView = document.getElementById('settings-view');
  currentTabList = document.getElementById('current-tab-list');
  savedTabList  = document.getElementById('saved-tab-list');
  currentCount   = document.getElementById('current-count');
  savedCount    = document.getElementById('saved-count');
  selectAllBtn      = document.getElementById('select-all-btn');
  invertSelectBtn  = document.getElementById('invert-select-btn');
  freezeSelectedBtn = document.getElementById('freeze-selected-btn');
  freezeAllBtn      = document.getElementById('freeze-all-btn');
  restoreAllBtn     = document.getElementById('restore-all-btn');
  settingsBtn       = document.getElementById('settings-btn');
  clearAllBtn       = document.getElementById('clear-all-btn');
  toastEl           = document.getElementById('toast');
  guideOverlay      = document.getElementById('guide-overlay');
  dontShowGuide     = document.getElementById('dont-show-guide');
  closeGuideBtn     = document.getElementById('close-guide-btn');
  tabBtns           = document.querySelectorAll('.tab-btn');
  savedSearchInput  = document.getElementById('saved-search-input');
  savedSearchClear  = document.getElementById('saved-search-clear');
  collapseAllBtn    = document.getElementById('collapse-all-groups-btn');
  expandAllBtn      = document.getElementById('expand-all-groups-btn');
  savedCollapseAllBtn = document.getElementById('saved-collapse-all-btn');
  savedExpandAllBtn   = document.getElementById('saved-expand-all-btn');
  headerEl          = document.querySelector('.header');
  tabSwitcherEl     = document.querySelector('.tab-switcher');
  currentActionBar  = document.getElementById('current-action-bar');
  savedActionBar    = document.getElementById('saved-action-bar');
}

// ========= 加载设置 =========
async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['settings'], (result) => {
      settings = result.settings || { closeTabOnFreeze: true, theme: 'light', language: 'zh' };
      applyTheme(settings.theme);
      resolve();
    });
  });
}

// ========= 加载当前标签 =========
async function loadCurrentTabs() {
  return new Promise((resolve) => {
    chrome.tabs.query({ currentWindow: true }, async (tabs) => {
      currentTabs = tabs.filter(tab => !tab.url.startsWith('chrome://') && !tab.url.startsWith('edge://'));

      // 获取标签分组信息（tabGroups API 单独返回，需手动合并）
      try {
        const groups = await new Promise(r => chrome.tabGroups.query({ windowId: tabs[0]?.windowId }, r));
        const groupMap = {};
        groups.forEach(g => { groupMap[g.id] = { title: g.title, color: g.color }; });
        currentTabs.forEach(tab => {
          if (tab.groupId !== undefined && tab.groupId !== -1 && groupMap[tab.groupId]) {
            tab.groupName = groupMap[tab.groupId].title;
            tab.groupColor = groupMap[tab.groupId].color;
          }
        });
      } catch (e) {
        // tabGroups API 不可用时忽略
      }

      renderCurrentTabs();
      updateCurrentCount();
      resolve();
    });
  });
}

// ========= 加载已保存标签 =========
async function loadSavedTabs() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['savedTabs'], (result) => {
      savedTabs = result.savedTabs || [];
      renderSavedTabs();
      updateSavedCount();
      updateBadge(savedTabs.length);
      resolve();
    });
  });
}

// ========= 渲染当前标签列表（保持浏览器原始顺序，按分组缩进） =========
function renderCurrentTabs() {
  if (!currentTabList) return;
  currentTabList.innerHTML = '';

  if (currentTabs.length === 0) {
    currentTabList.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">📭</div>
        <div class="empty-state-text">暂无打开的标签页</div>
      </div>
    `;
    return;
  }

  // 按原始顺序遍历，遇到新分组时插入分组头
  let lastGroupKey = null;
  const groupKeyOf = t => (t.groupName || null) + '::' + (t.groupColor || '');

  currentTabs.forEach(tab => {
    const key = groupKeyOf(tab);

    // 分组切换时，关闭上一个 group-items
    if (lastGroupKey && key !== lastGroupKey) {
      closeGroupItems(currentTabList);
    }

    // 新分组（或从未分组→有分组/有分组→从未分组），插入分组头
    if (key !== lastGroupKey) {
      if (tab.groupName) {
        currentTabList.appendChild(createGroupHeader(tab.groupName, tab.groupColor, true));
      } else if (lastGroupKey !== null) {
        // 从有分组回到未分组，插入"未分组"头
        currentTabList.appendChild(createGroupHeader(null, null, false));
      }
      // 创建 group-items 容器
      const items = document.createElement('div');
      items.className = 'group-items active';
      currentTabList.appendChild(items);
    }

    // 把标签追加到当前 group-items
    const items = currentTabList.querySelector('.group-items.active');
    if (items) items.appendChild(createCurrentTabItem(tab));

    lastGroupKey = key;
  });

  // 关闭最后一个 group-items
  closeGroupItems(currentTabList);
  updateFreezeButton();

  // 有分组时显示收起/展开按钮
  const hasGroups = currentTabs.some(t => t.groupName);
  if (collapseAllBtn) collapseAllBtn.style.display = hasGroups ? '' : 'none';
  if (expandAllBtn) expandAllBtn.style.display = hasGroups ? '' : 'none';
}

// 关闭当前 active 的 group-items（移除 .active 标记）
function closeGroupItems(container) {
  const active = container.querySelector('.group-items.active');
  if (active) active.classList.remove('active');
}

// 创建分组头部（带组级选择框 + 折叠/展开）
function createGroupHeader(groupName, groupColor, showColor) {
  const header = document.createElement('div');
  header.className = 'group-header';
  // 标记是否为真实分组（用于收起全部时跳过未分组）
  header.dataset.group = showColor && groupName ? 'true' : 'false';

  // 组级全选复选框
  const groupCheckbox = document.createElement('input');
  groupCheckbox.type = 'checkbox';
  groupCheckbox.className = 'group-checkbox';

  const toggle = document.createElement('span');
  toggle.className = 'group-toggle';
  toggle.textContent = '▼';

  if (showColor && groupColor) {
    const colorDot = document.createElement('span');
    colorDot.className = 'group-color-dot';
    const colorMap = {
      grey: '#80868b', blue: '#1a73e8', red: '#d93025',
      yellow: '#f9ab00', green: '#1e8e3e', cyan: '#12a4af',
      orange: '#f4511e', pink: '#e91e63', purple: '#9334e6'
    };
    colorDot.style.background = colorMap[groupColor] || groupColor;
    header.appendChild(groupCheckbox);
    header.appendChild(toggle);
    header.appendChild(colorDot);
  } else {
    header.appendChild(groupCheckbox);
    header.appendChild(toggle);
  }

  const name = document.createElement('span');
  name.className = 'group-name';
  name.textContent = groupName || '未分组';
  header.appendChild(name);

  // 组级全选/取消
  groupCheckbox.addEventListener('change', () => {
    const items = header.nextElementSibling;
    if (!items) return;
    const checkboxes = items.querySelectorAll('.tab-checkbox');
    checkboxes.forEach(cb => {
      cb.checked = groupCheckbox.checked;
      const tabItem = cb.closest('.tab-item');
      const tabId = Number(tabItem?.dataset.tabId);
      if (groupCheckbox.checked) {
        selectedTabIds.add(tabId);
      } else {
        selectedTabIds.delete(tabId);
      }
    });
    updateFreezeButton();
  });

  // 点击折叠/展开（排除 checkbox 区域）
  header.addEventListener('click', (e) => {
    if (e.target === groupCheckbox) return;
    const items = header.nextElementSibling;
    if (!items) return;
    header.classList.toggle('collapsed');
    items.classList.toggle('collapsed');
    toggle.textContent = header.classList.contains('collapsed') ? '▶' : '▼';
  });

  return header;
}

// 创建当前标签项
function createCurrentTabItem(tab) {
  const item = document.createElement('div');
  item.className = 'tab-item current-tab-item';
  item.dataset.tabId = tab.id;

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'tab-checkbox';
  checkbox.checked = selectedTabIds.has(tab.id);
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) {
      selectedTabIds.add(tab.id);
    } else {
      selectedTabIds.delete(tab.id);
    }
    updateFreezeButton();
  });

  const favicon = document.createElement('img');
  favicon.className = 'tab-favicon';
  favicon.src = tab.favIconUrl || 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="%23ccc"/></svg>';
  favicon.onerror = () => { favicon.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="%23ccc"/></svg>'; };

  const info = document.createElement('div');
  info.className = 'tab-info';

  const title = document.createElement('div');
  title.className = 'tab-title';
  title.textContent = tab.title || tab.url || '无标题';
  title.title = tab.title || tab.url || '';

  const url = document.createElement('div');
  url.className = 'tab-url';
  url.textContent = tab.url || '';
  url.title = tab.url || '';

  info.appendChild(title);
  info.appendChild(url);

  item.appendChild(checkbox);
  item.appendChild(favicon);
  item.appendChild(info);

  // 点击整行选中
  item.addEventListener('click', (e) => {
    if (e.target.type === 'checkbox') return;
    checkbox.checked = !checkbox.checked;
    checkbox.dispatchEvent(new Event('change'));
    item.classList.toggle('selected', checkbox.checked);
  });

  return item;
}

// ========= 渲染已保存标签列表（支持搜索过滤） =========
function renderSavedTabs() {
  if (!savedTabList) return;
  savedTabList.innerHTML = '';

  if (savedTabs.length === 0) {
    savedTabList.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🧊</div>
        <div class="empty-state-text">暂无已冻结的标签</div>
        <div class="empty-state-hint">选中标签后点击"冻结选中"</div>
      </div>
    `;
    return;
  }

  const query = searchQuery.toLowerCase().trim();

  // 按分组组织
  const grouped = organizeSavedTabs();

  // 渲染每个分组
  let totalVisible = 0;
  Object.entries(grouped).forEach(([groupName, tabs]) => {
    // 搜索过滤
    const filtered = query
      ? tabs.filter(t => (t.title || '').toLowerCase().includes(query) || (t.url || '').toLowerCase().includes(query))
      : tabs;

    if (query && filtered.length === 0) return; // 该组无匹配项，跳过
    totalVisible += filtered.length;

    const section = createSavedGroupSection(groupName, filtered, query);
    savedTabList.appendChild(section);
  });

  // 搜索无结果
  if (query && totalVisible === 0) {
    savedTabList.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🔍</div>
        <div class="empty-state-text">未找到匹配的标签</div>
        <div class="empty-state-hint">试试其他关键词</div>
      </div>
    `;
  }

  // 更新操作栏按钮状态
  updateRestoreAllButton();
}

// 组织已保存标签（按分组）
function organizeSavedTabs() {
  const grouped = {};

  savedTabs.forEach(tab => {
    const group = tab.customGroupName || tab.groupName || '未分组';
    if (!grouped[group]) {
      grouped[group] = [];
    }
    grouped[group].push(tab);
  });

  return grouped;
}

// 创建已保存标签的分组区域（带恢复组 + 删除组按钮，支持搜索高亮）
function createSavedGroupSection(groupName, tabs, query) {
  const section = document.createElement('div');
  section.className = 'saved-group-section';
  section.dataset.groupName = groupName;

  // 分组头部
  const header = document.createElement('div');
  header.className = 'saved-group-header';

  const toggle = document.createElement('span');
  toggle.className = 'group-toggle';
  toggle.textContent = '▼';

  const name = document.createElement('span');
  name.className = 'group-name';
  name.textContent = groupName;

  const count = document.createElement('span');
  count.className = 'group-count';
  count.textContent = '(' + tabs.length + ')';

  // 恢复整个组按钮
  const restoreGroupBtn = document.createElement('button');
  restoreGroupBtn.className = 'delete-group-btn';
  restoreGroupBtn.style.color = 'var(--accent-color)';
  restoreGroupBtn.style.borderColor = 'var(--accent-color)';
  restoreGroupBtn.textContent = '恢复组';
  restoreGroupBtn.title = '恢复该分组的所有标签';
  restoreGroupBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    restoreGroup(tabs);
  });

  // 删除组按钮
  const deleteGroupBtn = document.createElement('button');
  deleteGroupBtn.className = 'delete-group-btn';
  deleteGroupBtn.textContent = '删除组';
  deleteGroupBtn.title = '删除该分组的所有标签';
  deleteGroupBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (confirm('确定删除"' + groupName + '"分组的所有标签吗？')) {
      deleteGroup(groupName);
    }
  });

  header.appendChild(toggle);
  header.appendChild(name);
  header.appendChild(count);
  header.appendChild(restoreGroupBtn);
  header.appendChild(deleteGroupBtn);

  // 标签列表容器
  const items = document.createElement('div');
  items.className = 'saved-group-items';

  // 点击折叠/展开
  header.addEventListener('click', (e) => {
    if (e.target === restoreGroupBtn || e.target === deleteGroupBtn) return;
    header.classList.toggle('collapsed');
    items.classList.toggle('collapsed');
    toggle.textContent = header.classList.contains('collapsed') ? '▶' : '▼';
  });

  // 渲染该分组下的标签
  tabs.forEach(tab => {
    const item = createSavedTabItem(tab, query);
    items.appendChild(item);
  });

  section.appendChild(header);
  section.appendChild(items);

  return section;
}

// 创建已保存标签项（支持搜索高亮 + 拖拽排序）
function createSavedTabItem(tab, query) {
  const item = document.createElement('div');
  item.className = 'tab-item saved-tab-item';
  item.dataset.tabId = tab.id;
  item.draggable = true;

  const favicon = document.createElement('img');
  favicon.className = 'tab-favicon';
  favicon.src = tab.faviconUrl || 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="%23ccc"/></svg>';
  favicon.onerror = () => { favicon.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="%23ccc"/></svg>'; };

  const info = document.createElement('div');
  info.className = 'tab-info';

  const title = document.createElement('div');
  title.className = 'tab-title';
  title.textContent = tab.title || tab.url || '无标题';
  title.title = tab.title || tab.url || '';

  const url = document.createElement('div');
  url.className = 'tab-url';
  url.textContent = tab.url || '';
  url.title = tab.url || '';

  // 搜索高亮
  if (query) {
    title.innerHTML = highlightText(tab.title || tab.url || '无标题', query);
    url.innerHTML = highlightText(tab.url || '', query);
  }

  info.appendChild(title);
  info.appendChild(url);

  const actions = document.createElement('div');
  actions.className = 'tab-actions';

  const restoreBtn = document.createElement('button');
  restoreBtn.className = 'tab-action-btn restore-btn';
  restoreBtn.textContent = '恢复';
  restoreBtn.title = '恢复此标签';
  restoreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    restoreTab(tab);
  });

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'tab-action-btn delete-btn';
  deleteBtn.textContent = '删除';
  deleteBtn.title = '删除此标签';
  deleteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    deleteTab(tab.id);
  });

  actions.appendChild(restoreBtn);
  actions.appendChild(deleteBtn);

  item.appendChild(favicon);
  item.appendChild(info);
  item.appendChild(actions);

  // 拖拽事件
  item.addEventListener('dragstart', (e) => {
    dragSourceId = tab.id;
    item.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', tab.id);
  });
  item.addEventListener('dragend', () => {
    item.classList.remove('dragging');
    dragSourceId = null;
    // 清除所有 drag-over
    document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
  });
  item.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    // 清除其他元素的 drag-over
    document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
    item.classList.add('drag-over');
  });
  item.addEventListener('dragleave', () => {
    item.classList.remove('drag-over');
  });
  item.addEventListener('drop', (e) => {
    e.preventDefault();
    item.classList.remove('drag-over');
    if (!dragSourceId || dragSourceId === tab.id) return;
    reorderSavedTab(dragSourceId, tab.id);
  });

  return item;
}

// 搜索高亮工具函数
function highlightText(text, query) {
  if (!query || !text) return escapeHtml(text || '');
  const escaped = escapeHtml(text);
  const escapedQuery = escapeHtml(query);
  const regex = new RegExp('(' + escapedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
  return escaped.replace(regex, '<mark class="search-highlight">$1</mark>');
}

// HTML 转义
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// 拖拽排序：移动标签到新位置
function reorderSavedTab(sourceId, targetId) {
  const sourceIdx = savedTabs.findIndex(t => t.id === sourceId);
  const targetIdx = savedTabs.findIndex(t => t.id === targetId);
  if (sourceIdx === -1 || targetIdx === -1) return;

  const [moved] = savedTabs.splice(sourceIdx, 1);
  savedTabs.splice(targetIdx, 0, moved);

  // 更新顺序编号
  savedTabs.forEach((t, i) => { t.order = i; });

  chrome.storage.local.set({ savedTabs }, () => {
    renderSavedTabs();
    showToast('已调整顺序');
  });
}

// ========= 恢复单个标签（恢复到原分组） =========
async function restoreTab(tab) {
  console.log('[Tab Keeper] Restore tab:', tab.title, 'groupId=' + tab.groupId + ', groupName=' + tab.groupName);

  if (tab.groupName) {
    // 有分组信息，恢复到该分组
    chrome.tabGroups.query({}, (groups) => {
      const existingGroup = groups.find(g => g.title === tab.groupName);
      if (existingGroup) {
        // 已有同名分组，直接加入
        chrome.tabs.create({ url: tab.url, active: false }, (newTab) => {
          chrome.tabs.group({ tabIds: [newTab.id], groupId: existingGroup.id });
        });
      } else {
        // 创建新分组
        chrome.tabs.create({ url: tab.url, active: false }, (newTab) => {
          chrome.tabs.group({ tabIds: [newTab.id] }, (newGroupId) => {
            if (chrome.runtime.lastError) return;
            chrome.tabGroups.update(newGroupId, {
              title: tab.groupName,
              color: tab.groupColor || 'blue'
            });
          });
        });
      }
    });
  } else {
    // 无分组，直接打开
    chrome.tabs.create({ url: tab.url, active: false });
  }

  // 从已保存列表中删除
  deleteTab(tab.id, false);
  showToast('已恢复：' + (tab.title || tab.url));
}

// ========= 恢复整个分组 =========
async function restoreGroup(tabs) {
  if (!tabs || tabs.length === 0) return;

  const groupName = tabs[0].groupName || '恢复的分组';
  const groupColor = tabs[0].groupColor || 'blue';

  chrome.tabGroups.query({}, (groups) => {
    const existingGroup = groups.find(g => g.title === groupName);
    let targetGroupId = existingGroup ? existingGroup.id : null;

    tabs.forEach((tab, index) => {
      setTimeout(() => {
        chrome.tabs.create({ url: tab.url, active: false }, (newTab) => {
          if (targetGroupId === null) {
            // 创建新分组
            chrome.tabs.group({ tabIds: [newTab.id] }, (newGroupId) => {
              if (chrome.runtime.lastError) return;
              targetGroupId = newGroupId;
              chrome.tabGroups.update(newGroupId, {
                title: groupName,
                color: groupColor
              });
            });
          } else {
            chrome.tabs.group({ tabIds: [newTab.id], groupId: targetGroupId });
          }
        });
      }, index * 100);
    });

    // 删除组内所有标签
    tabs.forEach(tab => deleteTab(tab.id, false));
    showToast('已恢复分组"' + groupName + '"（' + tabs.length + '个标签）');
  });
}

// ========= 删除标签 =========
function deleteTab(tabId, showToastMsg = true) {
  savedTabs = savedTabs.filter(t => t.id !== tabId);
  chrome.storage.local.set({ savedTabs }, () => {
    renderSavedTabs();
    updateSavedCount();
    updateBadge(savedTabs.length);
    if (showToastMsg) showToast('已删除');
  });
}

// ========= 删除整个分组 =========
function deleteGroup(groupName) {
  savedTabs = savedTabs.filter(t => {
    const group = t.customGroupName || t.groupName || '未分组';
    return group !== groupName;
  });
  chrome.storage.local.set({ savedTabs }, () => {
    renderSavedTabs();
    updateSavedCount();
    updateBadge(savedTabs.length);
    showToast('已删除分组"' + groupName + '"');
  });
}

// ========= 检测标签页是否有未保存的表单 =========
async function checkUnsavedForms(tabIds) {
  const formScript = `(() => {
    const forms = document.querySelectorAll('form');
    for (const form of forms) {
      for (const el of form.elements) {
        if (el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'textarea' || el.type === 'email' || el.type === 'password' || el.type === 'number' || el.type === 'search' || el.type === 'url') && el.value !== el.defaultValue) return true;
        if (el.tagName === 'TEXTAREA' && el.value !== el.defaultValue) return true;
        if (el.tagName === 'SELECT' && el.selectedIndex !== el.defaultSelected) return true;
        if ((el.type === 'checkbox' || el.type === 'radio') && el.checked !== el.defaultChecked) return true;
      }
    }
    // 也检测非 form 包裹的 input（很多现代网页的 input 不在 form 里）
    const inputs = document.querySelectorAll('input[type="text"], input[type="email"], input[type="password"], input[type="number"], input[type="search"], input[type="url"], textarea');
    for (const el of inputs) {
      if (el.value && el.value.trim().length > 0 && el.closest('form') === null) {
        // 只要有内容且不在 form 中，就可能未保存
        return true;
      }
    }
    return false;
  })()`;

  const tabsWithForms = [];
  for (const tabId of tabIds) {
    try {
      const results = await new Promise((resolve) => {
        chrome.scripting.executeScript({
          target: { tabId },
          func: () => {
            const forms = document.querySelectorAll('form');
            for (const form of forms) {
              for (const el of form.elements) {
                if (el.tagName === 'INPUT' && ['text','textarea','email','password','number','search','url'].includes(el.type) && el.value !== el.defaultValue) return true;
                if (el.tagName === 'TEXTAREA' && el.value !== el.defaultValue) return true;
                if (el.tagName === 'SELECT' && el.selectedIndex !== el.defaultSelected) return true;
                if ((el.type === 'checkbox' || el.type === 'radio') && el.checked !== el.defaultChecked) return true;
              }
            }
            const inputs = document.querySelectorAll('input[type="text"], input[type="email"], input[type="password"], input[type="number"], textarea');
            for (const el of inputs) {
              if (el.value && el.value.trim().length > 0 && el.closest('form') === null) return true;
            }
            return false;
          }
        }, (results) => {
          if (chrome.runtime.lastError || !results) { resolve(false); return; }
          resolve(results[0]?.result || false);
        });
      });
      if (results) tabsWithForms.push(tabId);
    } catch (e) {
      // 无法注入（如 chrome:// 页面），跳过
    }
  }
  return tabsWithForms;
}

// ========= 冻结选中标签 =========
async function freezeSelectedTabs() {
  const tabsToFreeze = currentTabs.filter(tab => selectedTabIds.has(tab.id));

  if (tabsToFreeze.length === 0) {
    showToast('请先选择要冻结的标签');
    return;
  }

  console.log('[Tab Keeper] Freezing ' + tabsToFreeze.length + ' tabs...');

  try {
    // 检测未保存表单
    const tabIds = tabsToFreeze.map(t => t.id);
    const unsavedTabs = await checkUnsavedForms(tabIds);
    if (unsavedTabs.length > 0) {
      const unsavedNames = unsavedTabs.map(id => {
        const tab = tabsToFreeze.find(t => t.id === id);
        return tab ? (tab.title || tab.url).substring(0, 30) : id;
      });
      if (!confirm(
        '⚠️ 检测到 ' + unsavedTabs.length + ' 个标签页有未保存的表单内容：\n\n' +
        unsavedNames.map(n => '  • ' + n).join('\n') +
        '\n\n继续冻结可能导致数据丢失，确定继续吗？'
      )) {
        showToast('已取消冻结');
        return;
      }
    }

    const settingsResult = await new Promise((resolve) => {
      chrome.storage.local.get(['settings'], resolve);
    });
    const currentSettings = settingsResult.settings || settings || { closeTabOnFreeze: true };

    const newSavedTabs = tabsToFreeze.map(tab => ({
      id: generateId(),
      originalTabId: tab.id,
      title: tab.title || '',
      url: tab.url || '',
      faviconUrl: tab.favIconUrl || null,
      groupId: tab.groupId || -1,
      groupName: tab.groupName || null,
      groupColor: tab.groupColor || null,
      customGroupId: null,
      customGroupName: null,
      frozenAt: new Date().toISOString(),
      order: savedTabs.length
    }));

    savedTabs.push(...newSavedTabs);

    await new Promise((resolve, reject) => {
      chrome.storage.local.set({ savedTabs }, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve();
        }
      });
    });

    if (currentSettings.closeTabOnFreeze) {
      const tabIds = tabsToFreeze.map(tab => tab.id);
      await new Promise((resolve) => {
        chrome.tabs.remove(tabIds, () => {
          console.log('[Tab Keeper] Closed ' + tabIds.length + ' tabs');
          resolve();
        });
      });
    }

    selectedTabIds.clear();
    await loadCurrentTabs();
    await loadSavedTabs();
    updateFreezeButton();
    updateBadge(savedTabs.length);

    showToast('已冻结 ' + tabsToFreeze.length + ' 个标签');
  } catch (err) {
    console.error('[Tab Keeper] Freeze error:', err);
    showToast('冻结失败：' + (err.message || '未知错误'));
  }
}

// ========= 冻结全部标签 =========
async function freezeAllTabs() {
  const allTabIds = currentTabs.map(tab => tab.id);
  selectedTabIds.clear();
  allTabIds.forEach(id => selectedTabIds.add(id));
  await freezeSelectedTabs();
}

// ========= 恢复全部标签 =========
async function restoreAllTabs() {
  if (savedTabs.length === 0) {
    showToast('暂无已冻结的标签');
    return;
  }

  // 根据数量决定确认文案
  const count = savedTabs.length;
  let confirmMsg = '⚠️ 恢复全部标签\n\n将恢复所有 ' + count + ' 个已冻结标签，浏览器将打开 ' + count + ' 个新标签页。';
  if (count > 10) {
    confirmMsg += '\n\n⚠️ 标签数量较多（' + count + ' 个），全部恢复可能导致浏览器卡顿甚至卡死，建议按分组逐个恢复。';
  }
  confirmMsg += '\n\n确定继续吗？';

  if (!confirm(confirmMsg)) return;

  if (count > 10) {
    if (!confirm('⚠️ 二次确认：确实要一次性恢复全部 ' + count + ' 个标签吗？\n\n这可能导致浏览器响应缓慢。')) return;
  }

  const groupMap = {};
  savedTabs.forEach(tab => {
    const group = tab.groupName || '__nogroup__';
    if (!groupMap[group]) groupMap[group] = [];
    groupMap[group].push(tab);
  });

  Object.entries(groupMap).forEach(([groupName, tabs]) => {
    restoreGroup(tabs);
  });
}

// 更新全部恢复按钮状态
function updateRestoreAllButton() {
  if (restoreAllBtn) {
    restoreAllBtn.disabled = savedTabs.length === 0;
  }
}

// ========= 生成唯一 ID =========
function generateId() {
  return 'tab-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 11);
}

// ========= 更新计数 =========
function updateCurrentCount() {
  if (currentCount) currentCount.textContent = currentTabs.length;
}

function updateSavedCount() {
  if (savedCount) savedCount.textContent = savedTabs.length;
}

function updateBadge(count) {
  if (count > 0) {
    chrome.action.setBadgeText({ text: count.toString() });
    chrome.action.setBadgeBackgroundColor({ color: '#1a73e8' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

function updateFreezeButton() {
  if (freezeSelectedBtn) {
    const count = selectedTabIds.size;
    freezeSelectedBtn.disabled = count === 0;
    freezeSelectedBtn.textContent = '冻结选中 (' + count + ')';
  }
}

// ========= 切换视图 =========
function switchView(view) {
  if (!currentView || !savedView) return;

  // 隐藏设置视图
  if (settingsView) settingsView.classList.remove('active');
  // 恢复 header + tab-switcher
  if (headerEl) headerEl.style.display = '';
  if (tabSwitcherEl) tabSwitcherEl.style.display = '';

  if (view === 'current') {
    currentView.classList.add('active');
    savedView.classList.remove('active');
    if (currentActionBar) currentActionBar.style.display = 'flex';
    if (savedActionBar) savedActionBar.style.display = 'none';
    tabBtns[0].classList.add('active');
    tabBtns[1].classList.remove('active');
  } else {
    savedView.classList.add('active');
    currentView.classList.remove('active');
    if (currentActionBar) currentActionBar.style.display = 'none';
    if (savedActionBar) savedActionBar.style.display = 'flex';
    tabBtns[1].classList.add('active');
    tabBtns[0].classList.remove('active');
  }
}

// 打开设置视图（嵌入弹窗，不跳转）
function openSettingsView() {
  viewBeforeSettings = currentView.classList.contains('active') ? 'current' : 'saved';
  currentView.classList.remove('active');
  savedView.classList.remove('active');
  if (settingsView) settingsView.classList.add('active');
  // 隐藏 header + tab-switcher + 所有 action-bar
  if (headerEl) headerEl.style.display = 'none';
  if (tabSwitcherEl) tabSwitcherEl.style.display = 'none';
  if (currentActionBar) currentActionBar.style.display = 'none';
  if (savedActionBar) savedActionBar.style.display = 'none';
  // 加载设置数据
  loadSettingsView();
}

// 关闭设置视图，返回之前的视图
function closeSettingsView() {
  if (settingsView) settingsView.classList.remove('active');
  if (headerEl) headerEl.style.display = '';
  if (tabSwitcherEl) tabSwitcherEl.style.display = '';
  switchView(viewBeforeSettings);
}

// ========= 应用主题 =========
function applyTheme(theme) {
  if (theme === 'dark') {
    document.body.classList.add('dark');
  } else if (theme === 'auto') {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      document.body.classList.add('dark');
    }
  } else {
    document.body.classList.remove('dark');
  }
}

// ========= Toast 提示 =========
function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('show');
  setTimeout(() => {
    toastEl.classList.remove('show');
  }, 2000);
}

// ========= 引导流程 =========
function checkGuide() {
  chrome.storage.local.get(['hideGuide'], (result) => {
    if (!result.hideGuide && guideOverlay) {
      guideOverlay.classList.add('show');
    }
  });
}

// ========= 绑定事件 =========
function bindEvents() {
  console.log('[Tab Keeper] Binding events...');

  // 标签切换
  if (tabBtns && tabBtns.length >= 2) {
    tabBtns[0].addEventListener('click', () => switchView('current'));
    tabBtns[1].addEventListener('click', () => switchView('saved'));
  }

  // 全选
  if (selectAllBtn) {
    selectAllBtn.addEventListener('click', () => {
      currentTabs.forEach(tab => selectedTabIds.add(tab.id));
      renderCurrentTabs();
    });
  }

  // 反选
  if (invertSelectBtn) {
    invertSelectBtn.addEventListener('click', () => {
      currentTabs.forEach(tab => {
        if (selectedTabIds.has(tab.id)) {
          selectedTabIds.delete(tab.id);
        } else {
          selectedTabIds.add(tab.id);
        }
      });
      renderCurrentTabs();
    });
  }

  // 冻结选中
  if (freezeSelectedBtn) {
    freezeSelectedBtn.addEventListener('click', () => {
      freezeSelectedTabs();
    });
  }

  // 冻结全部
  if (freezeAllBtn) {
    freezeAllBtn.addEventListener('click', () => {
      if (!confirm('⚠️ 冻结全部标签\n\n将保存并关闭所有 ' + currentTabs.length + ' 个标签页，浏览器标签栏将被清空。\n\n确定继续吗？')) return;
      freezeAllTabs();
    });
  }

  // 恢复全部
  if (restoreAllBtn) {
    restoreAllBtn.addEventListener('click', () => {
      restoreAllTabs();
    });
  }

  // 已保存视图：收起/展开所有分组
  if (savedCollapseAllBtn) {
    savedCollapseAllBtn.addEventListener('click', () => {
      savedTabList.querySelectorAll('.saved-group-header').forEach(h => {
        h.classList.add('collapsed');
        const toggle = h.querySelector('.group-toggle');
        if (toggle) toggle.textContent = '▶';
      });
      savedTabList.querySelectorAll('.saved-group-items').forEach(items => {
        items.classList.add('collapsed');
      });
    });
  }
  if (savedExpandAllBtn) {
    savedExpandAllBtn.addEventListener('click', () => {
      savedTabList.querySelectorAll('.saved-group-header').forEach(h => {
        h.classList.remove('collapsed');
        const toggle = h.querySelector('.group-toggle');
        if (toggle) toggle.textContent = '▼';
      });
      savedTabList.querySelectorAll('.saved-group-items').forEach(items => {
        items.classList.remove('collapsed');
      });
    });
  }

  // 设置 → 在弹窗内打开设置视图
  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => openSettingsView());
  }

  // 设置返回按钮
  const settingsBackBtn = document.getElementById('settings-back-btn');
  if (settingsBackBtn) {
    settingsBackBtn.addEventListener('click', () => closeSettingsView());
  }

  // 清空全部（二次确认）
  if (clearAllBtn) {
    clearAllBtn.addEventListener('click', () => {
      const count = savedTabs.length;
      if (count === 0) { showToast('没有需要清空的数据'); return; }
      if (!confirm('确定清空所有已冻结的 ' + count + ' 个标签吗？')) return;
      if (!confirm('⚠️ 二次确认：此操作不可恢复，确定要清空吗？')) return;
      savedTabs = [];
      chrome.storage.local.set({ savedTabs }, () => {
        renderSavedTabs();
        updateSavedCount();
        updateBadge(0);
        showToast('已清空所有标签');
      });
    });
  }

  // 引导关闭
  if (closeGuideBtn && guideOverlay) {
    closeGuideBtn.addEventListener('click', () => {
      guideOverlay.classList.remove('show');
      if (dontShowGuide && dontShowGuide.checked) {
        chrome.storage.local.set({ hideGuide: true });
      }
    });
  }

  // 收起/展开所有分组（仅收起有分组名的，未分组始终显示）
  if (collapseAllBtn) {
    collapseAllBtn.addEventListener('click', () => {
      currentTabList.querySelectorAll('.group-header[data-group="true"]').forEach(h => {
        h.classList.add('collapsed');
        const toggle = h.querySelector('.group-toggle');
        if (toggle) toggle.textContent = '▶';
      });
      // 对应的 group-items：遍历每个 data-group=true 的 header，折叠其下一个兄弟
      currentTabList.querySelectorAll('.group-header[data-group="true"]').forEach(h => {
        const items = h.nextElementSibling;
        if (items) items.classList.add('collapsed');
      });
    });
  }
  if (expandAllBtn) {
    expandAllBtn.addEventListener('click', () => {
      currentTabList.querySelectorAll('.group-header').forEach(h => {
        h.classList.remove('collapsed');
        const toggle = h.querySelector('.group-toggle');
        if (toggle) toggle.textContent = '▼';
      });
      currentTabList.querySelectorAll('.group-items').forEach(items => {
        items.classList.remove('collapsed');
      });
    });
  }

  // 搜索已保存标签
  if (savedSearchInput) {
    savedSearchInput.addEventListener('input', () => {
      searchQuery = savedSearchInput.value;
      if (savedSearchClear) savedSearchClear.style.display = searchQuery ? 'flex' : 'none';
      renderSavedTabs();
    });
  }
  if (savedSearchClear) {
    savedSearchClear.addEventListener('click', () => {
      savedSearchInput.value = '';
      searchQuery = '';
      savedSearchClear.style.display = 'none';
      renderSavedTabs();
      savedSearchInput.focus();
    });
  }

  console.log('[Tab Keeper] Events bound');
}

// ========= 设置视图（弹窗内嵌） =========

// 加载设置数据到UI
function loadSettingsView() {
  const sCloseTab = document.getElementById('s-close-tab');
  const sConfirmFreeze = document.getElementById('s-confirm-freeze');
  const sTheme = document.getElementById('s-theme');

  // 读取当前设置
  chrome.storage.local.get(['settings', 'savedTabs'], (result) => {
    const s = result.settings || {};
    if (sCloseTab) sCloseTab.checked = s.closeTabOnFreeze !== false;
    if (sConfirmFreeze) sConfirmFreeze.checked = s.confirmBeforeFreezeAll !== false;
    if (sTheme) sTheme.value = s.theme || 'auto';

    // 数据统计
    const tabs = result.savedTabs || [];
    const groupNames = new Set();
    tabs.forEach(t => { if (t.groupName) groupNames.add(t.groupName); });
    const ungrouped = tabs.length - tabs.filter(t => t.groupName).length;
    const statsEl = document.getElementById('s-stats');
    if (statsEl) {
      statsEl.textContent = tabs.length + ' 个标签，' + groupNames.size + ' 个分组' +
        (ungrouped > 0 ? '，' + ungrouped + ' 个未分组' : '');
    }
  });

  // 加载快捷键
  loadSettingsShortcuts();
  bindSettingsEvents();
}

// 加载快捷键描述
function loadSettingsShortcuts() {
  try {
    chrome.commands.getAll((commands) => {
      if (chrome.runtime.lastError || !commands) return;
      commands.forEach(cmd => {
        const shortcut = cmd.shortcut || '未设置';
        const desc = '当前：' + shortcut;
        switch (cmd.name) {
          case 'open-popup': { const el = document.getElementById('s-sc-open'); if (el) el.textContent = desc; break; }
          case 'freeze-current': { const el = document.getElementById('s-sc-freeze'); if (el) el.textContent = desc; break; }
          case 'freeze-all': { const el = document.getElementById('s-sc-all'); if (el) el.textContent = desc; break; }
        }
      });
    });
  } catch (e) {
    const fallback = { 's-sc-open': 'Alt+T', 's-sc-freeze': 'Alt+Shift+F', 's-sc-all': 'Alt+Shift+A' };
    Object.entries(fallback).forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (el) el.textContent = '当前：' + key;
    });
  }
}

// 绑定设置视图事件（用标记防止重复绑定）
function bindSettingsEvents() {
  const root = document.getElementById('settings-view');
  if (root.dataset.bound === 'true') return;
  root.dataset.bound = 'true';

  // 冻结时关闭标签
  const sCloseTab = document.getElementById('s-close-tab');
  if (sCloseTab) sCloseTab.addEventListener('change', (e) => {
    updateSetting('closeTabOnFreeze', e.target.checked);
    settings.closeTabOnFreeze = e.target.checked;
    showToast('设置已保存');
  });

  // 全部冻结前确认
  const sConfirmFreeze = document.getElementById('s-confirm-freeze');
  if (sConfirmFreeze) sConfirmFreeze.addEventListener('change', (e) => {
    updateSetting('confirmBeforeFreezeAll', e.target.checked);
    showToast('设置已保存');
  });

  // 主题
  const sTheme = document.getElementById('s-theme');
  if (sTheme) sTheme.addEventListener('change', (e) => {
    updateSetting('theme', e.target.value);
    applyTheme(e.target.value);
    showToast('主题已切换');
  });

  // 快捷键修改按钮
  root.querySelectorAll('[data-shortcut]').forEach(btn => {
    btn.addEventListener('click', () => {
      chrome.tabs.create({ url: 'edge://extensions/shortcuts' });
    });
  });

  // 导出
  const exportBtn = document.getElementById('s-export');
  if (exportBtn) exportBtn.addEventListener('click', exportSettingsData);

  // 导入
  const importBtn = document.getElementById('s-import');
  if (importBtn) importBtn.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json';
    input.onchange = (e) => { if (e.target.files[0]) importSettingsData(e.target.files[0]); };
    input.click();
  });

  // 清空
  const clearBtn = document.getElementById('s-clear');
  if (clearBtn) clearBtn.addEventListener('click', async () => {
    if (savedTabs.length === 0) { showToast('没有需要清空的数据'); return; }
    if (!confirm('确定清空所有已冻结的 ' + savedTabs.length + ' 个标签吗？')) return;
    if (!confirm('⚠️ 二次确认：此操作不可恢复！')) return;
    savedTabs = [];
    await new Promise(r => chrome.storage.local.set({ savedTabs: [] }, r));
    renderSavedTabs(); updateSavedCount(); updateBadge(0);
    // 刷新统计
    const statsEl = document.getElementById('s-stats');
    if (statsEl) statsEl.textContent = '0 个标签，0 个分组';
    showToast('已清空所有数据');
  });
}

// 更新单个设置项
function updateSetting(key, value) {
  chrome.storage.local.get(['settings'], (result) => {
    const s = result.settings || {};
    s[key] = value;
    chrome.storage.local.set({ settings: s });
  });
}

// 导出数据
function exportSettingsData() {
  chrome.storage.local.get(['savedTabs', 'settings'], (result) => {
    const payload = {
      _meta: { app: 'Tab Keeper', version: '1.0.0', exportedAt: new Date().toISOString(), count: (result.savedTabs || []).length },
      savedTabs: result.savedTabs || [],
      settings: result.settings || {}
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tab-keeper-' + new Date().toISOString().split('T')[0] + '.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出 ' + payload._meta.count + ' 个标签');
  });
}

// 导入数据
function importSettingsData(file) {
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (!data.savedTabs || !Array.isArray(data.savedTabs)) {
        showToast('无效的备份文件'); return;
      }
      const importCount = data.savedTabs.length;
      const mode = confirm(
        '导入数据\n\n文件包含 ' + importCount + ' 个标签\n\n' +
        '确定 = 合并（跳过重复URL）\n取消 = 替换（清空现有数据）'
      ) ? 'merge' : 'replace';

      if (mode === 'replace') {
        if (!confirm('⚠️ 替换模式将清空当前所有数据，确定继续吗？')) return;
      }

      const existing = await new Promise(r => chrome.storage.local.get(['savedTabs'], r));
      const existingUrls = new Set((existing.savedTabs || []).map(t => t.url));

      let result;
      if (mode === 'replace') {
        result = { savedTabs: data.savedTabs };
      } else {
        const newTabs = data.savedTabs.filter(t => !existingUrls.has(t.url));
        const dup = importCount - newTabs.length;
        result = { savedTabs: [...(existing.savedTabs || []), ...newTabs] };
        result.savedTabs.forEach((t, i) => { t.order = i; });
        showToast('导入完成：新增 ' + newTabs.length + ' 个' + (dup > 0 ? '，跳过 ' + dup + ' 个重复' : ''));
      }

      await new Promise(r => chrome.storage.local.set(result, r));
      savedTabs = result.savedTabs;
      renderSavedTabs(); updateSavedCount(); updateBadge(savedTabs.length);

      if (mode === 'replace') showToast('已替换为 ' + result.savedTabs.length + ' 个标签');

      // 刷新统计
      const groupNames = new Set();
      savedTabs.forEach(t => { if (t.groupName) groupNames.add(t.groupName); });
      const statsEl = document.getElementById('s-stats');
      if (statsEl) {
        statsEl.textContent = savedTabs.length + ' 个标签，' + groupNames.size + ' 个分组';
      }
    } catch (err) {
      showToast('导入失败：' + (err.message || '文件格式错误'));
    }
  };
  reader.readAsText(file);
}
