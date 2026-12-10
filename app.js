// Powershorebase OPS - Industrial Mobile-First App
const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbxr9W_L0kf7-x0eaPlWqB1-kBj3-FDA45vCAGjXai7BzDaNfeCcDBaJyMDQUn9DFizN/exec';

// === NO-CACHE ENFORCEMENT (Pertahankan agar update langsung aktif) ===
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((reg) => reg.unregister());
  }).catch(() => {});
}
if ('caches' in window) {
  caches.keys().then((keys) => {
    keys.forEach((k) => caches.delete(k));
  }).catch(() => {});
}

// === STATE ===
const state = {
  role: localStorage.getItem('ops_role') || '',
  pin: localStorage.getItem('ops_pin') || '',
  operatorName: localStorage.getItem('ops_operator_name') || '',
  jadwalMonths: [],
  inventoryItems: [],
  maintTickets: [],
  dailyLogs: JSON.parse(localStorage.getItem('psb_daily_logs') || '[]'),
  jadwalEditMode: false,
  maintFilter: 'ALL',
  invFilter: 'ALL',
  pendingPhotoBase64: '',
  pendingPhotoName: ''
};

function getScriptUrl() {
  const custom = localStorage.getItem('psb_script_url');
  return (custom && custom.trim()) ? custom.trim() : DEFAULT_GAS_URL;
}

function generateUUID() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
}

// === INDEXEDDB OFFLINE QUEUE ===
const IDBQueue = (() => {
  const DB_NAME = 'PowershorebaseQueueDB';
  const DB_VERSION = 1;
  const STORE_NAME = 'sync_queue';

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'request_id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function enqueue(item) {
    const db = await openDB();
    const record = {
      ...item,
      request_id: item.request_id || generateUUID(),
      queued_at: item.queued_at || new Date().toISOString()
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getAll() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function remove(requestId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(requestId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function count() {
    const items = await getAll();
    return items.length;
  }

  return { enqueue, getAll, remove, count };
})();

// === KOMPRESI FOTO + WATERMARK OTOMATIS DI CANVAS ===
async function compressImageWithWatermark(file, options = {}) {
  const maxDim = options.maxDim || 1280;
  const quality = options.quality || 0.75;
  const operatorName = options.operatorName || state.operatorName || 'OPS Operator';
  const label = options.label || 'POWERSHOREBASE OPS';

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid'));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        const now = new Date();
        const timestamp = now.toLocaleString('id-ID', {
          day: '2-digit', month: 'short', year: 'numeric',
          hour: '2-digit', minute: '2-digit', second: '2-digit'
        }) + ' WIB';

        const barHeight = Math.max(44, Math.round(h * 0.075));
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.fillRect(0, h - barHeight, w, barHeight);

        const fontSize = Math.max(13, Math.round(barHeight * 0.34));
        ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
        ctx.fillStyle = '#F8FAFC';
        ctx.textBaseline = 'middle';

        const padX = Math.round(w * 0.025);
        ctx.fillText(`${label}  •  ${operatorName}`, padX, h - barHeight * 0.65);

        ctx.font = `500 ${Math.max(11, Math.round(fontSize * 0.85))}px ui-monospace, monospace`;
        ctx.fillStyle = '#CBD5E1';
        ctx.fillText(timestamp, padX, h - barHeight * 0.28);

        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// === TOAST & LIGHTBOX ===
function showToast(message, type = 'info', duration = 3200) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, duration);
}

function openPhotoLightbox(imageUrl, caption = '') {
  let modal = document.getElementById('photo-lightbox');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'photo-lightbox';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.92);z-index:1000;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;';
    modal.innerHTML = `
      <button id="lightbox-close" style="position:absolute;top:16px;right:16px;background:#1E293B;color:#fff;border:1px solid #475569;border-radius:999px;width:42px;height:42px;font-size:20px;cursor:pointer;">&times;</button>
      <img id="lightbox-img" style="max-width:96vw;max-height:80vh;border-radius:10px;object-fit:contain;" />
      <div id="lightbox-caption" style="color:#E2E8F0;margin-top:12px;font-size:0.88rem;text-align:center;"></div>
    `;
    modal.addEventListener('click', (e) => {
      if (e.target === modal || e.target.id === 'lightbox-close') modal.style.display = 'none';
    });
    document.body.appendChild(modal);
  }
  document.getElementById('lightbox-img').src = imageUrl;
  document.getElementById('lightbox-caption').textContent = caption;
  modal.style.display = 'flex';
}

// === WHATSAPP REPORT ===
function buildWhatsAppReport({ dateStr, onDutyNames, openTickets, lowStocks, dailyCount }) {
  const lines = [
    `*LAPORAN OPERASIONAL POWERSHOREBASE*`,
    `Tanggal: ${dateStr}`,
    ``,
    `*1. Tim ON Duty (${onDutyNames.length}):*`,
    onDutyNames.length ? onDutyNames.map((n) => `- ${n}`).join('\n') : '- (Belum ada data)',
    ``,
    `*2. Daily Check Hari Ini:* ${dailyCount} laporan tercatat`,
    ``,
    `*3. Tiket Maintenance Aktif (${openTickets.length}):*`,
    openTickets.length
      ? openTickets.slice(0, 8).map((t, i) => `${i + 1}. ${t.unit || t.description || 'Temuan'} [${t.status || 'OPEN'}]`).join('\n')
      : '- Nihil / Semua normal',
    ``,
    `*4. Alert Stok Inventory Kritis (${lowStocks.length}):*`,
    lowStocks.length
      ? lowStocks.slice(0, 8).map((s) => `- ${s.nama || s.kode}: ${s.stok ?? 0} (${s.status || 'MENIPIS'})`).join('\n')
      : '- Semua stok aman',
    ``,
    `_Generated via Powershorebase-app_`
  ];
  return lines.join('\n');
}

async function copyWhatsAppReport(reportData) {
  const text = buildWhatsAppReport(reportData);
  try {
    await navigator.clipboard.writeText(text);
    showToast('Laporan WA disalin! Tinggal paste ke grup.', 'success');
  } catch (err) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('Laporan WA berhasil disalin.', 'success');
  }
}

// === NETWORK & SYNC ===
function updateOnlineStatus() {
  const pill = document.getElementById('sync-status');
  const txt = document.getElementById('sync-text');
  if (!pill || !txt) return;
  if (navigator.onLine) {
    pill.className = 'status-pill online';
    txt.textContent = 'Online';
  } else {
    pill.className = 'status-pill offline';
    txt.textContent = 'Offline';
  }
}

async function updateQueueBadge() {
  const count = await IDBQueue.count();
  const pill = document.getElementById('queue-pill');
  const badge = document.getElementById('queue-count');
  const kpiSub = document.getElementById('kpi-queue-sub');
  if (badge) badge.textContent = count;
  if (kpiSub) kpiSub.textContent = `${count} antrean pending`;
  if (pill) {
    if (count > 0) pill.classList.remove('hidden');
    else pill.classList.add('hidden');
  }
}

async function postToGas(payload) {
  const body = {
    ...payload,
    pin: state.pin || '',
    request_id: payload.request_id || generateUUID()
  };
  const res = await fetch(getScriptUrl(), {
    method: 'POST',
    body: JSON.stringify(body)
  });
  const json = await res.json();
  if (!json.ok && json.status !== 'ok') {
    throw new Error(json.message || json.error || 'Gagal menyimpan ke server');
  }
  return json;
}

async function enqueueAndSync(payload, successMsg) {
  if (!state.pin) {
    openAuthModal();
    showToast('Silakan login dengan PIN terlebih dahulu.', 'warning');
    return false;
  }
  const record = await IDBQueue.enqueue({ ...payload, pin: state.pin });
  await updateQueueBadge();
  if (navigator.onLine) {
    await trySyncQueue(true);
  } else {
    showToast('Offline: data disimpan di antrean lokal.', 'warning');
  }
  if (successMsg) showToast(successMsg, 'success');
  return record;
}

async function trySyncQueue(silent = false) {
  if (!navigator.onLine) return;
  const items = await IDBQueue.getAll();
  if (!items.length) return;
  let synced = 0;
  for (const item of items) {
    try {
      await postToGas(item);
      await IDBQueue.remove(item.request_id);
      synced++;
    } catch (err) {
      if (!silent) showToast(`Sync gagal: ${err.message}`, 'error');
      break;
    }
  }
  await updateQueueBadge();
  if (synced > 0 && !silent) {
    showToast(`${synced} data berhasil disinkronkan.`, 'success');
    loadBootstrapData(true);
  }
}

// === NAVIGATION ===
function switchTab(targetId) {
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === targetId);
  });
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.target === targetId);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// === AUTH & ROLE ===
function updateAuthUI() {
  const sub = document.getElementById('header-operator-sub');
  const btnAddInv = document.getElementById('btn-add-inv');
  const adminUrlSec = document.getElementById('admin-url-section');
  const btnLogout = document.getElementById('btn-logout');

  if (state.role && state.operatorName) {
    sub.textContent = `${state.operatorName} (${state.role.toUpperCase()})`;
  } else {
    sub.textContent = 'Belum login';
  }

  const isAdmin = state.role === 'admin';
  if (btnAddInv) btnAddInv.classList.toggle('hidden', !isAdmin);
  if (adminUrlSec) adminUrlSec.classList.toggle('hidden', !isAdmin);
  if (btnLogout) btnLogout.classList.toggle('hidden', !state.role);
}

function openAuthModal() {
  const modal = document.getElementById('auth-modal');
  document.getElementById('auth-operator-name').value = state.operatorName || '';
  document.getElementById('auth-pin').value = '';
  document.getElementById('admin-script-url').value = getScriptUrl();
  modal.classList.remove('hidden');
}

// === BOOTSTRAP DATA LOADER ===
async function loadBootstrapData(nocache = false) {
  try {
    const url = `${getScriptUrl()}?action=bootstrap${nocache ? '&nocache=1' : ''}`;
    const res = await fetch(url);
    const data = await res.json();

    if (data.ok && Array.isArray(data.months)) {
      state.jadwalMonths = data.months;
      state.inventoryItems = data.items || [];
      state.maintTickets = data.tickets || [];
      renderAll();
      return;
    }
  } catch (err) {
    // Fallback ke endpoint individual jika Code.gs belum di-deploy ulang
  }

  await Promise.allSettled([
    fetch(`${getScriptUrl()}?action=jadwal`).then((r) => r.json()).then((d) => {
      if (d.ok) state.jadwalMonths = d.months || [];
    }),
    fetch(`${getScriptUrl()}?action=inventory`).then((r) => r.json()).then((d) => {
      if (d.ok) state.inventoryItems = d.items || [];
    }),
    fetch(`${getScriptUrl()}?action=maintenance`).then((r) => r.json()).then((d) => {
      if (d.ok) state.maintTickets = d.tickets || [];
    })
  ]);
  renderAll();
}

// === RENDERERS ===
function getTodayOnDutyNames() {
  if (!state.jadwalMonths.length) return [];
  const today = new Date().getDate();
  const currentMonth = state.jadwalMonths[state.jadwalMonths.length - 1];
  if (!currentMonth || !currentMonth.operators) return [];
  return currentMonth.operators
    .filter((op) => op.days[today - 1] === '1')
    .map((op) => op.name);
}

function renderDashboard() {
  const onNames = getTodayOnDutyNames();
  const openTickets = state.maintTickets.filter((t) => t.status !== 'CLOSED');
  const lowStocks = state.inventoryItems.filter((i) => {
    const st = (i.status || '').toUpperCase();
    return st === 'MENIPIS' || st === 'HABIS' || st === 'RUSAK';
  });

  document.getElementById('kpi-on-count').textContent = onNames.length;
  document.getElementById('kpi-on-names').textContent = onNames.length ? onNames.join(', ') : 'Belum ada data ON';
  document.getElementById('kpi-maint-count').textContent = openTickets.length;
  document.getElementById('kpi-stock-count').textContent = lowStocks.length;
  document.getElementById('kpi-daily-count').textContent = state.dailyLogs.length;

  const recentEl = document.getElementById('dashboard-recent-list');
  const combined = [
    ...state.dailyLogs.slice(0, 3).map((d) => ({
      title: `Daily: ${d.ship || '-'} (${d.status || 'KONEK'})`,
      meta: `${d.date || ''} • ${d.operator || ''}`,
      badge: d.status === 'KONEK' ? 'badge-ok' : 'badge-warn',
      badgeText: d.status || 'LOG'
    })),
    ...state.maintTickets.slice(0, 3).map((t) => ({
      title: `Maint: ${t.unit || '-'}`,
      meta: `${t.date || ''} • ${t.location || ''}`,
      badge: t.status === 'CLOSED' ? 'badge-ok' : 'badge-danger',
      badgeText: t.status || 'OPEN'
    }))
  ].slice(0, 5);

  recentEl.innerHTML = combined.length
    ? combined.map((c) => `
      <div class="list-card">
        <div class="list-card-head">
          <div class="list-card-title">${c.title}</div>
          <span class="badge ${c.badge}">${c.badgeText}</span>
        </div>
        <div class="list-card-meta">${c.meta}</div>
      </div>
    `).join('')
    : '<div class="list-card-meta">Belum ada aktivitas tercatat.</div>';
}

function renderDailyLogs() {
  const list = document.getElementById('daily-recent-list');
  const badge = document.getElementById('daily-count-badge');
  badge.textContent = state.dailyLogs.length;
  if (!state.dailyLogs.length) {
    list.innerHTML = '<div class="list-card-meta">Belum ada log harian lokal.</div>';
    return;
  }
  list.innerHTML = state.dailyLogs.slice(0, 10).map((d) => `
    <div class="list-card">
      <div class="list-card-head">
        <div class="list-card-title">${d.ship}</div>
        <span class="badge ${d.status === 'KONEK' ? 'badge-ok' : 'badge-warn'}">${d.status}</span>
      </div>
      <div class="list-card-meta">${d.date} • ${d.port} • ${d.operator}</div>
    </div>
  `).join('');
}

function renderMaintenance() {
  const list = document.getElementById('maint-list');
  const badge = document.getElementById('maint-count-badge');
  const filtered = state.maintTickets.filter((t) => {
    if (state.maintFilter === 'OPEN') return t.status !== 'CLOSED';
    if (state.maintFilter === 'CLOSED') return t.status === 'CLOSED';
    return true;
  });
  badge.textContent = filtered.length;
  if (!filtered.length) {
    list.innerHTML = '<div class="list-card-meta">Tidak ada tiket maintenance.</div>';
    return;
  }
  list.innerHTML = filtered.slice(0, 30).map((t) => {
    const cls = t.status === 'CLOSED' ? 'badge-ok' : (t.status === 'PROSES' ? 'badge-warn' : 'badge-danger');
    return `
      <div class="list-card">
        <div class="list-card-head">
          <div class="list-card-title">${t.unit || 'Unit'} (${t.id || '-'})</div>
          <span class="badge ${cls}">${t.status}</span>
        </div>
        <div class="list-card-meta">${t.date} • ${t.location} • PIC: ${t.pic || '-'}</div>
        <div style="font-size:0.85rem;margin-top:6px;">${t.description || ''}</div>
      </div>
    `;
  }).join('');
}

function renderJadwal() {
  const select = document.getElementById('jadwal-month-select');
  const container = document.getElementById('jadwal-container');
  const summaryBox = document.getElementById('jadwal-today-summary');

  if (!state.jadwalMonths.length) {
    container.innerHTML = '<div style="padding:14px;" class="list-card-meta">Data jadwal belum tersedia.</div>';
    return;
  }

  if (select.options.length !== state.jadwalMonths.length) {
    select.innerHTML = state.jadwalMonths.map((m, idx) => `<option value="${idx}">${m.title}</option>`).join('');
    select.selectedIndex = state.jadwalMonths.length - 1;
  }

  const m = state.jadwalMonths[select.selectedIndex] || state.jadwalMonths[0];
  const today = new Date().getDate();
  const onList = m.operators.filter((o) => o.days[today - 1] === '1').map((o) => o.name);
  const cutiList = m.operators.filter((o) => ['C', 'E'].includes(o.days[today - 1])).map((o) => o.name);

  summaryBox.classList.remove('hidden');
  summaryBox.innerHTML = `
    <strong>Piket Hari Ini (Tgl ${today}):</strong><br>
    🟢 ON: ${onList.length ? onList.join(', ') : '-'}<br>
    🟡 Cuti/Dinas: ${cutiList.length ? cutiList.join(', ') : '-'}
  `;

  let html = '<table class="jadwal-table"><thead><tr><th>Operator</th>';
  for (let d = 1; d <= 31; d++) html += `<th>${d}</th>`;
  html += '</tr></thead><tbody>';

  m.operators.forEach((op) => {
    html += `<tr><td class="op-name">${op.name}</td>`;
    op.days.forEach((val, idx) => {
      const cls = val === '1' ? 'cell-on' : (['C', 'E'].includes(val) ? 'cell-cuti' : 'cell-off');
      html += `<td class="${cls}" data-row="${op.rowIndex}" data-day="${idx + 1}" data-val="${val}">${val}</td>`;
    });
    html += '</tr>';
  });
  html += '</tbody></table>';
  container.innerHTML = html;
}

function renderInventory() {
  const list = document.getElementById('inventory-list');
  const q = (document.getElementById('inv-search').value || '').toLowerCase().trim();
  const isAdmin = state.role === 'admin';

  const filtered = state.inventoryItems.filter((item) => {
    const st = (item.status || '').toUpperCase();
    if (state.invFilter === 'MENIPIS' && st !== 'MENIPIS') return false;
    if (state.invFilter === 'HABIS' && st !== 'HABIS' && st !== 'RUSAK') return false;
    if (q) {
      const hay = `${item.kode} ${item.nama} ${item.lokasi} ${item.kategori}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    list.innerHTML = '<div class="list-card-meta">Tidak ada barang ditemukan.</div>';
    return;
  }

  list.innerHTML = filtered.map((item) => {
    const st = (item.status || 'TERSEDIA').toUpperCase();
    const cls = st === 'TERSEDIA' ? 'badge-ok' : (st === 'MENIPIS' ? 'badge-warn' : 'badge-danger');
    const adminBtns = isAdmin ? `
      <div class="stock-controls">
        <button type="button" class="stock-btn" data-act="dec" data-row="${item.rowIndex}">-</button>
        <button type="button" class="stock-btn" data-act="inc" data-row="${item.rowIndex}">+</button>
      </div>
    ` : '';
    return `
      <div class="list-card">
        <div class="list-card-head">
          <div>
            <div class="list-card-title">${item.kode} • ${item.nama}</div>
            <div class="list-card-meta">${item.kategori} • ${item.lokasi}</div>
          </div>
          <span class="badge ${cls}">${st}</span>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px;">
          <span style="font-size:0.86rem;font-weight:700;">Stok: ${item.stok} ${item.satuan} (Min: ${item.minStok})</span>
          ${adminBtns}
        </div>
      </div>
    `;
  }).join('');
}

function renderAll() {
  renderDashboard();
  renderDailyLogs();
  renderMaintenance();
  renderJadwal();
  renderInventory();
}

// === INIT & EVENT LISTENERS ===
document.addEventListener('DOMContentLoaded', async () => {
  const todayStr = new Date().toISOString().split('T')[0];
  const dailyDate = document.getElementById('daily-date');
  const maintDate = document.getElementById('maint-date');
  if (dailyDate) dailyDate.value = todayStr;
  if (maintDate) maintDate.value = todayStr;

  updateOnlineStatus();
  updateAuthUI();
  await updateQueueBadge();

  window.addEventListener('online', () => {
    updateOnlineStatus();
    trySyncQueue(false);
  });
  window.addEventListener('offline', updateOnlineStatus);

  // Bottom Nav
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.target));
  });

  // KPI Cards click
  document.querySelectorAll('.kpi-card[data-nav]').forEach((card) => {
    card.addEventListener('click', () => switchTab(card.dataset.nav));
  });

  // Quick Actions
  document.getElementById('qa-daily').addEventListener('click', () => switchTab('tab-daily'));
  document.getElementById('qa-maint').addEventListener('click', () => switchTab('tab-maintenance'));
  document.getElementById('qa-wa-report').addEventListener('click', () => {
    copyWhatsAppReport({
      dateStr: new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
      onDutyNames: getTodayOnDutyNames(),
      openTickets: state.maintTickets.filter((t) => t.status !== 'CLOSED'),
      lowStocks: state.inventoryItems.filter((i) => ['MENIPIS', 'HABIS', 'RUSAK'].includes((i.status || '').toUpperCase())),
      dailyCount: state.dailyLogs.length
    });
  });

  // Theme toggle
  document.getElementById('btn-theme').addEventListener('click', () => {
    const html = document.documentElement;
    const next = html.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    html.setAttribute('data-theme', next);
    localStorage.setItem('psb_theme', next);
  });
  const savedTheme = localStorage.getItem('psb_theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);

  // Auth modal
  document.getElementById('btn-auth-profile').addEventListener('click', openAuthModal);
  document.getElementById('btn-close-auth').addEventListener('click', () => {
    document.getElementById('auth-modal').classList.add('hidden');
  });
  document.getElementById('btn-logout').addEventListener('click', () => {
    state.role = '';
    state.pin = '';
    localStorage.removeItem('ops_role');
    localStorage.removeItem('ops_pin');
    updateAuthUI();
    renderAll();
    document.getElementById('auth-modal').classList.add('hidden');
    showToast('Sesi berhasil keluar.', 'info');
  });

  document.getElementById('form-auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const opName = document.getElementById('auth-operator-name').value.trim();
    const pin = document.getElementById('auth-pin').value.trim();
    const customUrl = document.getElementById('admin-script-url').value.trim();

    try {
      const res = await fetch(`${getScriptUrl()}?action=auth&pin=${encodeURIComponent(pin)}`);
      const data = await res.json();
      if (!data.ok && data.status !== 'ok') {
        showToast(data.message || 'PIN tidak valid', 'error');
        return;
      }
      state.role = data.role;
      state.pin = pin;
      state.operatorName = opName;
      localStorage.setItem('ops_role', data.role);
      localStorage.setItem('ops_pin', pin);
      localStorage.setItem('ops_operator_name', opName);
      if (data.role === 'admin' && customUrl) {
        localStorage.setItem('psb_script_url', customUrl);
      }
      updateAuthUI();
      renderAll();
      document.getElementById('auth-modal').classList.add('hidden');
      showToast(`Login berhasil sebagai ${data.role.toUpperCase()}`, 'success');
    } catch (err) {
      showToast('Gagal verifikasi PIN ke server.', 'error');
    }
  });

  // Daily KONEK / TIDAK KONEK toggle
  document.querySelectorAll('input[name="statusKonek"]').forEach((r) => {
    r.addEventListener('change', () => {
      const isKonek = document.getElementById('status-konek').checked;
      document.getElementById('konek-fields').classList.toggle('hidden', !isKonek);
      document.getElementById('tidak-konek-fields').classList.toggle('hidden', isKonek);
    });
  });

  // Daily Form Submit
  document.getElementById('form-daily').addEventListener('submit', async (e) => {
    e.preventDefault();
    const isKonek = document.getElementById('status-konek').checked;
    const payload = {
      type: 'DAILY_REPORT',
      status: isKonek ? 'KONEK' : 'TIDAK KONEK',
      date: document.getElementById('daily-date').value,
      port: document.getElementById('daily-port').value,
      ship: document.getElementById('daily-ship').value.trim(),
      startFull: document.getElementById('daily-start').value,
      stopFull: document.getElementById('daily-stop').value,
      kwh: document.getElementById('daily-kwh').value,
      fuelPrice: document.getElementById('daily-fuel').value,
      estimasiSandar: document.getElementById('daily-est-sandar').value,
      selesaiSandar: document.getElementById('daily-sel-sandar').value,
      konfirmasiTidakKonek: document.getElementById('daily-konfirmasi').value,
      operator: document.getElementById('daily-operator').value.trim(),
      statusSandar: document.getElementById('daily-status-sandar').value,
      notes: document.getElementById('daily-notes').value.trim()
    };
    const ok = await enqueueAndSync(payload, 'Daily Check disimpan!');
    if (ok) {
      state.dailyLogs.unshift(payload);
      localStorage.setItem('psb_daily_logs', JSON.stringify(state.dailyLogs.slice(0, 50)));
      renderAll();
      e.target.reset();
      document.getElementById('daily-date').value = todayStr;
    }
  });

  // Maintenance Photo Watermark
  document.getElementById('maint-photo').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageWithWatermark(file, {
        operatorName: state.operatorName || 'OPS Operator'
      });
      state.pendingPhotoBase64 = dataUrl.split(',')[1];
      state.pendingPhotoName = `MTC_${Date.now()}.jpg`;
      const img = document.getElementById('maint-photo-img');
      img.src = dataUrl;
      img.onclick = () => openPhotoLightbox(dataUrl, state.pendingPhotoName);
      document.getElementById('maint-photo-preview').classList.remove('hidden');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-clear-photo').addEventListener('click', () => {
    state.pendingPhotoBase64 = '';
    state.pendingPhotoName = '';
    document.getElementById('maint-photo').value = '';
    document.getElementById('maint-photo-preview').classList.add('hidden');
  });

  // Maintenance Submit
  document.getElementById('form-maintenance').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      type: 'MAINTENANCE',
      date: document.getElementById('maint-date').value,
      location: document.getElementById('maint-location').value,
      unit: document.getElementById('maint-unit').value.trim(),
      jenisLaporan: document.getElementById('maint-jenis').value,
      status: document.getElementById('maint-status').value,
      pic: document.getElementById('maint-pic').value.trim(),
      description: document.getElementById('maint-desc').value.trim(),
      tindakan: document.getElementById('maint-action').value.trim(),
      remarks: document.getElementById('maint-remarks').value.trim(),
      photoBase64: state.pendingPhotoBase64,
      photoName: state.pendingPhotoName,
      photoMime: 'image/jpeg'
    };
    const ok = await enqueueAndSync(payload, 'Laporan Maintenance dikirim!');
    if (ok) {
      e.target.reset();
      document.getElementById('maint-date').value = todayStr;
      document.getElementById('btn-clear-photo').click();
    }
  });

  // Filter Chips
  document.getElementById('maint-filter-chips').addEventListener('click', (e) => {
    if (!e.target.classList.contains('chip')) return;
    document.querySelectorAll('#maint-filter-chips .chip').forEach((c) => c.classList.remove('active'));
    e.target.classList.add('active');
    state.maintFilter = e.target.dataset.filter;
    renderMaintenance();
  });

  document.getElementById('inv-filter-chips').addEventListener('click', (e) => {
    if (!e.target.classList.contains('chip')) return;
    document.querySelectorAll('#inv-filter-chips .chip').forEach((c) => c.classList.remove('active'));
    e.target.classList.add('active');
    state.invFilter = e.target.dataset.filter;
    renderInventory();
  });

  document.getElementById('inv-search').addEventListener('input', renderInventory);

  // Quick Stock +/- (Admin Optimistic UI)
  document.getElementById('inventory-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('.stock-btn');
    if (!btn) return;
    const row = Number(btn.dataset.row);
    const act = btn.dataset.act;
    const item = state.inventoryItems.find((i) => Number(i.rowIndex) === row);
    if (!item) return;
    const nextStok = Math.max(0, Number(item.stok || 0) + (act === 'inc' ? 1 : -1));
    item.stok = String(nextStok);
    item.status = nextStok === 0 ? 'HABIS' : (nextStok <= Number(item.minStok || 0) ? 'MENIPIS' : 'TERSEDIA');
    renderInventory();
    await enqueueAndSync({
      type: 'UPDATE_INVENTORY',
      ...item,
      stok: nextStok
    });
  });

  // Jadwal Lock Toggle
  document.getElementById('btn-toggle-jadwal-edit').addEventListener('click', () => {
    if (state.role !== 'admin') {
      showToast('Hanya Admin yang dapat membuka kunci Jadwal OPS.', 'warning');
      return;
    }
    state.jadwalEditMode = !state.jadwalEditMode;
    document.getElementById('btn-toggle-jadwal-edit').textContent = state.jadwalEditMode ? '🔓 Mode Edit' : '🔒 Terkunci';
  });

  document.getElementById('jadwal-month-select').addEventListener('change', renderJadwal);

  // Refresh & Sync buttons
  document.getElementById('queue-pill').addEventListener('click', () => trySyncQueue(false));
  document.getElementById('btn-refresh-all').addEventListener('click', () => loadBootstrapData(true));
  document.getElementById('btn-refresh-maint').addEventListener('click', () => loadBootstrapData(true));
  document.getElementById('btn-reload-jadwal').addEventListener('click', () => loadBootstrapData(true));
  document.getElementById('btn-reload-inv').addEventListener('click', () => loadBootstrapData(true));

  await loadBootstrapData(false);
});
