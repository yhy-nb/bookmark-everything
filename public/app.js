// ===== 全局状态 =====
let currentTag = '';
let currentSearch = '';
let currentPage = 1;

// ===== DOM 引用 =====
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const searchInput = $('#searchInput');
const urlInput = $('#urlInput');
const addBtn = $('#addBtn');
const tagList = $('#tagList');
const bookmarkGrid = $('#bookmarkGrid');
const loading = $('#loading');
const emptyState = $('#emptyState');
const pagination = $('#pagination');
const bookmarkCount = $('#bookmarkCount');
const detailModal = $('#detailModal');
const detailBody = $('#detailBody');
const toast = $('#toast');

// ===== 初始化 =====
document.addEventListener('DOMContentLoaded', () => {
  loadBookmarks();
  loadTags();
  setupEvents();
});

function setupEvents() {
  // 添加链接
  addBtn.addEventListener('click', addBookmark);
  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addBookmark();
  });

  // 搜索（300ms 防抖）
  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      currentSearch = searchInput.value.trim();
      currentPage = 1;
      loadBookmarks();
    }, 300);
  });

  // 标签筛选（事件委托）
  tagList.addEventListener('click', (e) => {
    if (e.target.classList.contains('tag-item')) {
      currentTag = e.target.dataset.tag;
      currentPage = 1;
      loadBookmarks();
      // 更新 active
      tagList.querySelectorAll('.tag-item').forEach(el => el.classList.remove('active'));
      e.target.classList.add('active');
    }
  });

  // 清除搜索
  $('#clearSearchBtn').addEventListener('click', () => {
    searchInput.value = '';
    currentSearch = '';
    currentTag = '';
    currentPage = 1;
    loadBookmarks();
    loadTags();
  });

  // 导出
  $('#exportBtn').addEventListener('click', exportData);

  // 导入
  $('#importFile').addEventListener('change', importData);

  // 卡片点击（事件委托）
  bookmarkGrid.addEventListener('click', (e) => {
    const card = e.target.closest('.bookmark-card');
    if (!card) return;
    // 点击删除按钮
    if (e.target.closest('.btn-delete')) {
      e.stopPropagation();
      const id = card.dataset.id;
      if (confirm('确认删除这条收藏？')) deleteBookmark(id);
      return;
    }
    // 点击刷新按钮
    if (e.target.closest('.btn-refresh')) {
      e.stopPropagation();
      refreshBookmark(card.dataset.id);
      return;
    }
    // 否则打开详情
    openDetail(card.dataset.id);
  });

  // 模态框关闭
  detailModal.addEventListener('click', (e) => {
    if (e.target === detailModal.querySelector('.modal-backdrop')) closeDetail();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDetail();
  });
}

// ===== API 调用 =====
async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: '请求失败' }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// ===== 加载书签列表 =====
async function loadBookmarks() {
  loading.style.display = 'block';
  emptyState.style.display = 'none';
  bookmarkGrid.innerHTML = '';

  const params = new URLSearchParams({ page: currentPage });
  if (currentSearch) params.set('search', currentSearch);
  if (currentTag) params.set('tag', currentTag);

  try {
    const data = await api(`/api/bookmarks?${params}`);
    bookmarkCount.textContent = `${data.total} 条`;

    if (data.total === 0) {
      emptyState.style.display = 'block';
    } else {
      data.items.forEach(renderCard);
    }

    renderPagination(data);
  } catch (err) {
    bookmarkGrid.innerHTML = `<div class="loading">❌ 加载失败: ${err.message}</div>`;
  } finally {
    loading.style.display = 'none';
  }
}

// ===== 渲染卡片 =====
function renderCard(bm) {
  const tags = Array.isArray(bm.tags) ? bm.tags : JSON.parse(bm.tags || '[]');

  const card = document.createElement('div');
  card.className = 'bookmark-card';
  card.dataset.id = bm.id;
  card.innerHTML = `
    ${bm.screenshot
      ? `<img class="card-screenshot" src="/screenshots/${bm.screenshot}" alt="截图" loading="lazy" onerror="this.outerHTML='<div class=\\'card-screenshot-placeholder\\'\\>📷</div>'">`
      : `<div class="card-screenshot-placeholder">📷</div>`
    }
    <div class="card-body">
      <div class="card-title">${escapeHtml(bm.title || '无标题')}</div>
      <div class="card-desc">${escapeHtml(bm.description || bm.full_text?.substring(0, 120) || '暂无描述')}</div>
      <div class="card-tags">
        ${tags.map(t => `<span class="card-tag">${escapeHtml(t)}</span>`).join('')}
      </div>
      <div class="card-footer">
        <span class="card-url" title="${escapeHtml(bm.url)}">${escapeHtml(shortUrl(bm.url))}</span>
        <div class="card-actions">
          <button class="btn-refresh" title="重新抓取">🔄</button>
          <button class="btn-delete" title="删除">🗑️</button>
        </div>
      </div>
    </div>
  `;
  bookmarkGrid.appendChild(card);
}

// ===== 添加书签 =====
async function addBookmark() {
  const url = urlInput.value.trim();
  if (!url) return showToast('请输入链接地址', 'error');

  addBtn.disabled = true;
  addBtn.textContent = '抓取中...';

  try {
    const bm = await api('/api/bookmarks', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
    urlInput.value = '';
    showToast(`✅ 已收藏: ${bm.title || url}`);
    currentPage = 1;
    await Promise.all([loadBookmarks(), loadTags()]);
  } catch (err) {
    showToast(`❌ 收藏失败: ${err.message}`, 'error');
  } finally {
    addBtn.disabled = false;
    addBtn.textContent = '收藏';
  }
}

// ===== 删除 =====
async function deleteBookmark(id) {
  try {
    await api(`/api/bookmarks/${id}`, { method: 'DELETE' });
    showToast('已删除');
    loadBookmarks();
    loadTags();
  } catch (err) {
    showToast(`删除失败: ${err.message}`, 'error');
  }
}

// ===== 刷新 =====
async function refreshBookmark(id) {
  showToast('⏳ 后台正在重新抓取，等 15 秒后刷新页面查看...');
  try {
    await api(`/api/bookmarks/${id}/refresh`, { method: 'POST' });
    // 10 秒后自动刷新列表
    setTimeout(() => loadBookmarks(), 10000);
  } catch (err) {
    showToast(`刷新失败: ${err.message}`, 'error');
  }
}

// ===== 详情弹窗 =====
async function openDetail(id) {
  try {
    const bm = await api(`/api/bookmarks/${id}`);
    const tags = Array.isArray(bm.tags) ? bm.tags : JSON.parse(bm.tags || '[]');
    detailBody.innerHTML = `
      <h2 class="detail-title">${escapeHtml(bm.title || '无标题')}</h2>
      <div class="detail-meta">${bm.created_at} · ${escapeHtml(new URL(bm.url).hostname)}</div>
      ${bm.screenshot ? `<img class="detail-screenshot" src="/screenshots/${bm.screenshot}" alt="截图">` : ''}
      <a class="detail-url" href="${escapeHtml(bm.url)}" target="_blank">🔗 ${escapeHtml(bm.url)}</a>
      <p style="color:var(--text-secondary);margin-bottom:8px">${escapeHtml(bm.description || '')}</p>
      <div class="detail-tags">
        ${tags.map(t => `<span class="card-tag" style="font-size:13px;padding:4px 12px">${escapeHtml(t)}</span>`).join('')}
      </div>
      ${bm.full_text ? `<h4 style="margin:16px 0 8px">📄 正文摘要</h4><div class="detail-text">${escapeHtml(bm.full_text.substring(0, 5000))}</div>` : ''}
    `;
    detailModal.style.display = 'flex';
  } catch (err) {
    showToast(`加载详情失败: ${err.message}`, 'error');
  }
}

function closeDetail() {
  detailModal.style.display = 'none';
}

// ===== 标签列表 =====
async function loadTags() {
  try {
    const tags = await api('/api/tags');
    tagList.innerHTML = '<span class="tag-item active" data-tag="">全部</span>';
    tags.forEach(tag => {
      const el = document.createElement('span');
      el.className = 'tag-item';
      el.dataset.tag = tag;
      el.textContent = tag;
      tagList.appendChild(el);
    });
  } catch (err) {
    // 静默失败
  }
}

// ===== 分页 =====
function renderPagination(data) {
  if (data.totalPages <= 1) {
    pagination.style.display = 'none';
    return;
  }
  pagination.style.display = 'flex';
  pagination.innerHTML = '';

  for (let i = 1; i <= data.totalPages; i++) {
    const btn = document.createElement('button');
    btn.textContent = i;
    if (i === data.page) btn.classList.add('current');
    if (i === data.page) btn.disabled = true;
    btn.addEventListener('click', () => {
      currentPage = i;
      loadBookmarks();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    pagination.appendChild(btn);
  }
}

// ===== 导出/导入 =====
async function exportData() {
  try {
    const data = await api('/api/bookmarks?limit=99999');
    const blob = new Blob([JSON.stringify(data.items, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bookmarks-${new Date().toISOString().slice(0,10)}.json`;
    a.click();
    showToast('✅ 导出成功');
  } catch (err) {
    showToast(`导出失败: ${err.message}`, 'error');
  }
}

async function importData(e) {
  const file = e.target.files[0];
  if (!file) return;

  try {
    const text = await file.text();
    const items = JSON.parse(text);
    if (!Array.isArray(items)) throw new Error('JSON 格式错误：需要数组');

    let count = 0;
    for (const item of items) {
      if (!item.url) continue;
      try {
        await api('/api/bookmarks', {
          method: 'POST',
          body: JSON.stringify({ url: item.url, title: item.title }),
        });
        count++;
      } catch { /* skip duplicates */ }
    }
    showToast(`✅ 导入完成: ${count}/${items.length} 条`);
    currentPage = 1;
    await Promise.all([loadBookmarks(), loadTags()]);
  } catch (err) {
    showToast(`❌ 导入失败: ${err.message}`, 'error');
  } finally {
    e.target.value = '';
  }
}

// ===== 工具函数 =====
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function shortUrl(url) {
  try {
    const u = new URL(url);
    return u.hostname + u.pathname.substring(0, 25);
  } catch {
    return url.substring(0, 50);
  }
}

function showToast(msg, type = 'success') {
  toast.textContent = msg;
  toast.style.display = 'block';
  toast.style.background = type === 'error' ? '#dc2626' : '#1e293b';
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { toast.style.display = 'none'; }, 3000);
}
