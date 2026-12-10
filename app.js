// Powershorebase 2026 - Field Ops Web App (Offline-First PWA)

const STORAGE_KEYS = {
  DAILY: 'psb_daily_reports',
  MAINT: 'psb_maintenance_findings',
  QUEUE: 'psb_sync_queue',
  SETTINGS: 'psb_settings'
};

const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbxr9W_L0kf7-x0eaPlWqB1-kBj3-FDA45vCAGjXai7BzDaNfeCcDBaJyMDQUn9DFizN/exec';

// State
let dailyReports = JSON.parse(localStorage.getItem(STORAGE_KEYS.DAILY) || '[]');
let maintFindings = JSON.parse(localStorage.getItem(STORAGE_KEYS.MAINT) || '[]');
let syncQueue = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE) || '[]');
let settings = JSON.parse(localStorage.getItem(STORAGE_KEYS.SETTINGS) || JSON.stringify({ gasUrl: DEFAULT_GAS_URL, defaultOperator: '' }));
if (!settings.gasUrl) settings.gasUrl = DEFAULT_GAS_URL;

function getScriptUrl() {
  return (settings && settings.gasUrl) ? settings.gasUrl : DEFAULT_GAS_URL;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function fetchJsonWithTimeout(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Init
document.addEventListener('DOMContentLoaded', () => {
  initDates();
  initNavigation();
  initDailyForm();
  initMaintForm();
  initJadwalOps();
  initInventory();
  initSettingsModal();
  initExport();
  renderAll();
  updateConnectionUI();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((r) => r.unregister());
    }).catch(() => {});
  }
  if ('caches' in window) {
    caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
  }
});

function initDates() {
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('daily-date').value = today;
  document.getElementById('maint-date').value = today;

  if (settings.defaultOperator) {
    document.getElementById('daily-operator').value = settings.defaultOperator;
    document.getElementById('maint-pic').value = settings.defaultOperator;
  }
}

function initNavigation() {
  const navItems = document.querySelectorAll('.nav-item');
  const panels = document.querySelectorAll('.tab-panel');

  navItems.forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.target;
      navItems.forEach(b => b.classList.remove('active'));
      panels.forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(target).classList.add('active');
    });
  });
}

function initDailyForm() {
  const radios = document.querySelectorAll('input[name="statusKonek"]');
  const konekFields = document.getElementById('konek-fields');
  const tidakKonekFields = document.getElementById('tidak-konek-fields');

  radios.forEach(r => {
    r.addEventListener('change', () => {
      const isTidakKonek = r.value === 'TIDAK KONEK' && r.checked;
      konekFields.classList.toggle('hidden', isTidakKonek);
      tidakKonekFields.classList.toggle('hidden', !isTidakKonek);
    });
  });

  document.getElementById('form-daily').addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = document.querySelector('input[name="statusKonek"]:checked').value;
    const dateVal = document.getElementById('daily-date').value;
    const startVal = document.getElementById('daily-start').value;
    const stopVal = document.getElementById('daily-stop').value;
    const estSandarVal = document.getElementById('daily-est-sandar').value;
    const selSandarVal = document.getElementById('daily-sel-sandar').value;

    const record = {
      id: 'DR-' + Date.now(),
      type: 'DAILY_REPORT',
      date: dateVal,
      port: document.getElementById('daily-port').value,
      ship: document.getElementById('daily-ship').value.trim(),
      status,
      start: status === 'KONEK' ? startVal : '',
      stop: status === 'KONEK' ? stopVal : '',
      startFull: status === 'KONEK' && startVal ? `${dateVal} ${startVal}:00` : '',
      stopFull: status === 'KONEK' && stopVal ? `${dateVal} ${stopVal}:00` : '',
      kwh: status === 'KONEK' ? parseFloat(document.getElementById('daily-kwh').value || 0) : 0,
      fuelPrice: status === 'KONEK' ? parseFloat(document.getElementById('daily-fuel').value || 0) : 0,
      estimasiSandar: status === 'TIDAK KONEK' && estSandarVal ? `${dateVal} ${estSandarVal}:00` : '',
      selesaiSandar: status === 'TIDAK KONEK' && selSandarVal ? `${dateVal} ${selSandarVal}:00` : '',
      konfirmasiTidakKonek: status === 'TIDAK KONEK' ? document.getElementById('daily-konfirmasi').value : '',
      statusSandar: document.getElementById('daily-status-sandar').value,
      operator: document.getElementById('daily-operator').value.trim(),
      notes: document.getElementById('daily-notes').value.trim(),
      createdAt: new Date().toISOString()
    };

    dailyReports.unshift(record);
    localStorage.setItem(STORAGE_KEYS.DAILY, JSON.stringify(dailyReports));

    await enqueueAndSync(record);
    e.target.reset();
    initDates();
    konekFields.classList.remove('hidden');
    tidakKonekFields.classList.add('hidden');
    renderAll();
    alert('Daily Report tersimpan!');
  });
}

let pendingMaintPhoto = null;

function compressImageToBase64(file, maxDim = 1280, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto'));
    reader.onload = (ev) => {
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
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve({
          base64: dataUrl.split(',')[1],
          dataUrl,
          mime: 'image/jpeg',
          name: (file.name ? file.name.replace(/\.[^.]+$/, '') : 'foto') + '.jpg'
        });
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function initMaintForm() {
  const photoInput = document.getElementById('maint-photo');
  const previewBox = document.getElementById('maint-photo-preview');
  const previewImg = document.getElementById('maint-photo-img');
  const clearBtn = document.getElementById('btn-clear-photo');

  if (photoInput) {
    photoInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) {
        pendingMaintPhoto = null;
        previewBox.classList.add('hidden');
        return;
      }
      try {
        pendingMaintPhoto = await compressImageToBase64(file);
        previewImg.src = pendingMaintPhoto.dataUrl;
        previewBox.classList.remove('hidden');
      } catch (err) {
        alert(err.message);
        pendingMaintPhoto = null;
        previewBox.classList.add('hidden');
      }
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      pendingMaintPhoto = null;
      if (photoInput) photoInput.value = '';
      previewBox.classList.add('hidden');
    });
  }

  document.getElementById('form-maintenance').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ticketId = 'MTC-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(Date.now()).slice(-4);
    const baseRecord = {
      id: ticketId,
      type: 'MAINTENANCE',
      date: document.getElementById('maint-date').value,
      location: document.getElementById('maint-location').value,
      unit: document.getElementById('maint-unit').value.trim(),
      jenisLaporan: document.getElementById('maint-jenis').value,
      status: document.getElementById('maint-status').value,
      description: document.getElementById('maint-desc').value.trim(),
      tindakan: document.getElementById('maint-action').value.trim() || '-',
      pic: document.getElementById('maint-pic').value.trim(),
      remarks: document.getElementById('maint-remarks').value.trim(),
      photoName: pendingMaintPhoto ? pendingMaintPhoto.name : '-',
      createdAt: new Date().toISOString()
    };

    const syncRecord = pendingMaintPhoto
      ? {
          ...baseRecord,
          photoBase64: pendingMaintPhoto.base64,
          photoMime: pendingMaintPhoto.mime
        }
      : baseRecord;

    maintFindings.unshift(baseRecord);
    localStorage.setItem(STORAGE_KEYS.MAINT, JSON.stringify(maintFindings));

    await enqueueAndSync(syncRecord);
    e.target.reset();
    pendingMaintPhoto = null;
    if (previewBox) previewBox.classList.add('hidden');
    initDates();
    renderAll();
    alert('Temuan Maintenance tersimpan & disinkronkan!');
  });
}

async function enqueueAndSync(record) {
  syncQueue.push(record);
  localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(syncQueue));
  await trySyncQueue();
}

async function trySyncQueue() {
  if (!settings.gasUrl || !navigator.onLine || syncQueue.length === 0) {
    renderQueueBanner();
    return;
  }

  const remaining = [];
  for (const item of syncQueue) {
    try {
      const res = await fetch(settings.gasUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item)
      });
      // mode: 'no-cors' tidak mengembalikan status readable, anggap terkirim jika tidak throw
    } catch (err) {
      remaining.push(item);
    }
  }

  syncQueue = remaining;
  localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(syncQueue));
  renderQueueBanner();
  renderMonitor();
}

function renderAll() {
  renderDailyList();
  renderMaintList();
  renderLogbook();
  renderMonitor();
  renderQueueBanner();
}

function renderDailyList() {
  const container = document.getElementById('daily-recent-list');
  const badge = document.getElementById('daily-count-badge');
  badge.textContent = dailyReports.length;

  if (dailyReports.length === 0) {
    container.innerHTML = 'Belum ada laporan hari ini.';
    container.classList.add('empty-state');
    return;
  }

  container.classList.remove('empty-state');
  container.innerHTML = dailyReports.slice(0, 10).map(r => `
    <div class="list-item">
      <div class="list-item-top">
        <span>${r.ship} (${r.port})</span>
        <span class="tag ${r.status === 'KONEK' ? 'tag-konek' : 'tag-tidak'}">${r.status}</span>
      </div>
      <div class="list-item-sub">
        ${r.date} • ${r.statusSandar || 'SANDAR'} • Op: ${r.operator}
        ${r.status === 'KONEK' ? `• ${r.kwh} kWh` : ''}
      </div>
    </div>
  `).join('');
}

function renderMaintList() {
  const container = document.getElementById('maint-list');
  const badge = document.getElementById('maint-count-badge');
  badge.textContent = maintFindings.length;

  if (maintFindings.length === 0) {
    container.innerHTML = 'Belum ada temuan maintenance tercatat.';
    container.classList.add('empty-state');
    return;
  }

  container.classList.remove('empty-state');
  container.innerHTML = maintFindings.slice(0, 15).map(m => {
    const pClass = m.priority === 'HIGH' ? 'tag-high' : (m.priority === 'MEDIUM' ? 'tag-medium' : 'tag-low');
    return `
      <div class="list-item">
        <div class="list-item-top">
          <span>${m.unit} (${m.location})</span>
          <span class="tag ${pClass}">${m.priority}</span>
        </div>
        <div class="list-item-sub">${m.date} • ${m.status} • PIC: ${m.pic}</div>
        <div class="list-item-sub" style="margin-top:4px; color:#334155;">${m.description}</div>
      </div>
    `;
  }).join('');
}

let maintTicketsCache = [];

async function loadMaintenanceTickets() {
  const container = document.getElementById('maint-list');
  const badge = document.getElementById('maint-count-badge');
  if (!container) return;
  container.classList.remove('empty-state');
  container.innerHTML = '<div style="padding:12px;color:#64748b;">⏳ Memuat tiket maintenance dari Google Sheets...</div>';

  try {
    const res = await fetch(`${getGasUrl()}?action=maintenance`);
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Gagal memuat tiket maintenance');
    maintTicketsCache = json.tickets || [];
    renderMaintTicketsFromSheet();
  } catch (err) {
    if (maintFindings.length > 0) {
      renderMaintList();
    } else {
      badge.textContent = '0';
      container.innerHTML = `<div style="padding:12px;color:#b91c1c;">❌ Gagal memuat tiket: ${err.message}</div>`;
    }
  }
}

function renderMaintTicketsFromSheet() {
  const container = document.getElementById('maint-list');
  const badge = document.getElementById('maint-count-badge');
  if (!container) return;

  const openCount = maintTicketsCache.filter(t => t.status !== 'CLOSED').length;
  badge.textContent = `${openCount} Open`;

  if (maintTicketsCache.length === 0) {
    container.innerHTML = 'Belum ada tiket maintenance di Google Sheets.';
    container.classList.add('empty-state');
    return;
  }

  container.classList.remove('empty-state');
  container.innerHTML = maintTicketsCache.slice(0, 30).map(t => {
    const isClosed = t.status === 'CLOSED';
    const tagClass = isClosed ? 'tag-low' : (t.status === 'ON PROGRESS' ? 'tag-medium' : 'tag-high');
    const closeBtn = isClosed
      ? ''
      : `<button type="button" class="btn-sync-mini" style="background:#16a34a;color:#fff;border-color:#16a34a;" onclick="window.closeMaintTicket(${t.rowIndex}, '${(t.id || '').replace(/'/g, '')}')">✅ Close Tiket</button>`;
    return `
      <div class="list-item">
        <div class="list-item-top">
          <span><strong>${t.id || '-'}</strong> • ${t.unit} (${t.location})</span>
          <span class="tag ${tagClass}">${t.status}</span>
        </div>
        <div class="list-item-sub">${t.date} • ${t.jenisLaporan || '-'} • PIC: ${t.pic || '-'}</div>
        <div class="list-item-sub" style="margin-top:4px; color:#334155;">${t.description}</div>
        ${t.tindakan && t.tindakan !== '-' ? `<div class="list-item-sub" style="margin-top:2px; color:#0f766e;">Tindakan: ${t.tindakan}</div>` : ''}
        <div style="margin-top:8px; display:flex; justify-content:flex-end;">${closeBtn}</div>
      </div>
    `;
  }).join('');
}

window.closeMaintTicket = async function (rowIndex, ticketId) {
  const tindakan = prompt(`Tindakan perbaikan untuk menutup tiket ${ticketId || ''}:`, 'Sudah diperbaiki & normal');
  if (tindakan === null) return;
  try {
    await sendToGoogleSheet({
      type: 'UPDATE_MAINTENANCE',
      rowIndex,
      status: 'CLOSED',
      tindakan: tindakan.trim() || 'Sudah diperbaiki & normal'
    });
    showToast(`✅ Tiket ${ticketId || ''} berhasil di-CLOSE!`);
    setTimeout(loadMaintenanceTickets, 800);
  } catch (err) {
    showToast(`❌ Gagal close tiket: ${err.message}`);
  }
};

document.addEventListener('DOMContentLoaded', () => {
  const btnRefreshMaint = document.getElementById('btn-refresh-maint');
  if (btnRefreshMaint) btnRefreshMaint.addEventListener('click', loadMaintenanceTickets);
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.target === 'tab-maintenance') {
        loadMaintenanceTickets();
      }
    });
  });
});

function renderLogbook() {
  const container = document.getElementById('logbook-list');
  const konekOnly = dailyReports.filter(r => r.status === 'KONEK');

  if (konekOnly.length === 0) {
    container.innerHTML = 'Belum ada data kapal konek.';
    container.classList.add('empty-state');
    return;
  }

  container.classList.remove('empty-state');
  container.innerHTML = konekOnly.map(r => `
    <div class="list-item">
      <div class="list-item-top">
        <span>${r.ship} — ${r.port}</span>
        <span>${r.kwh} kWh</span>
      </div>
      <div class="list-item-sub">${r.date} • ${r.start || '-'} s/d ${r.stop || '-'} • Op: ${r.operator}</div>
    </div>
  `).join('');
}

function renderMonitor() {
  const konekOnly = dailyReports.filter(r => r.status === 'KONEK');
  const totalKwh = konekOnly.reduce((sum, r) => sum + (r.kwh || 0), 0);
  const openMaint = maintFindings.filter(m => m.status !== 'RESOLVED').length;

  document.getElementById('kpi-konek').textContent = konekOnly.length;
  document.getElementById('kpi-kwh').textContent = totalKwh.toFixed(1);
  document.getElementById('kpi-maint').textContent = openMaint;
  document.getElementById('kpi-queue').textContent = syncQueue.length;
}

function renderQueueBanner() {
  const banner = document.getElementById('queue-banner');
  const countEl = document.getElementById('queue-count');
  countEl.textContent = syncQueue.length;
  banner.classList.toggle('hidden', syncQueue.length === 0);
}

function initSettingsModal() {
  const modal = document.getElementById('modal-settings');
  document.getElementById('btn-settings').addEventListener('click', () => {
    document.getElementById('gas-url').value = settings.gasUrl || '';
    document.getElementById('default-operator').value = settings.defaultOperator || '';
    modal.classList.remove('hidden');
  });

  document.getElementById('btn-close-settings').addEventListener('click', () => {
    modal.classList.add('hidden');
  });

  document.getElementById('btn-save-settings').addEventListener('click', () => {
    settings.gasUrl = document.getElementById('gas-url').value.trim();
    settings.defaultOperator = document.getElementById('default-operator').value.trim();
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    modal.classList.add('hidden');
    updateConnectionUI();
    initDates();
  });

  document.getElementById('btn-sync-now').addEventListener('click', trySyncQueue);
}

function initExport() {
  document.getElementById('btn-export').addEventListener('click', () => {
    const payload = { exportedAt: new Date().toISOString(), dailyReports, maintFindings };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `powershorebase-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

function updateConnectionUI() {
  const pill = document.getElementById('sync-status');
  const text = document.getElementById('sync-text');
  if (settings.gasUrl && navigator.onLine) {
    pill.classList.add('online');
    text.textContent = 'Sheet Connected';
  } else {
    pill.classList.remove('online');
    text.textContent = 'Offline Ready';
  }
}

window.addEventListener('online', () => {
  updateConnectionUI();
  trySyncQueue();
});
window.addEventListener('offline', updateConnectionUI);

// --- JADWAL OPS ---
let jadwalMonthsCache = [];

let jadwalEditMode = false;
let jadwalSelectedDay = new Date().getDate();

function initJadwalOps() {
  const select = document.getElementById('jadwal-month-select');
  const reloadBtn = document.getElementById('btn-reload-jadwal');
  const toggleEditBtn = document.getElementById('btn-toggle-jadwal-edit');
  if (!select || !reloadBtn) return;

  reloadBtn.addEventListener('click', loadJadwalOps);
  select.addEventListener('change', renderJadwalMonth);

  if (toggleEditBtn) {
    toggleEditBtn.addEventListener('click', () => {
      jadwalEditMode = !jadwalEditMode;
      toggleEditBtn.textContent = jadwalEditMode ? '🔓 Mode Edit' : '🔒 Terkunci';
      toggleEditBtn.className = jadwalEditMode ? 'btn-primary' : 'btn-secondary';
      const hint = document.getElementById('jadwal-edit-hint');
      if (hint) {
        hint.innerHTML = jadwalEditMode
          ? '<strong>Mode Edit AKTIF:</strong> Tap kotak tanggal untuk ubah status: <strong>1</strong> (ON), <strong>C</strong> (Cuti), <strong>E</strong> (Dinas), <strong>.</strong> (OFF).'
          : 'Mode Baca aktif (aman dari kepencet). Tekan <strong>🔒 Terkunci</strong> untuk mengaktifkan mode edit.';
      }
      renderJadwalMonth();
    });
  }

  // Muat otomatis saat tab Jadwal dibuka pertama kali
  const jadwalNav = document.querySelector('.nav-item[data-target="tab-jadwal"]');
  if (jadwalNav) {
    jadwalNav.addEventListener('click', () => {
      if (jadwalMonthsCache.length === 0) loadJadwalOps();
    });
  }
}

async function loadJadwalOps() {
  const container = document.getElementById('jadwal-container');
  const select = document.getElementById('jadwal-month-select');
  const scriptUrl = getScriptUrl();
  if (!scriptUrl) {
    container.innerHTML = 'URL Apps Script belum diatur.';
    return;
  }

  const applyMonths = (months) => {
    jadwalMonthsCache = months;
    select.innerHTML = jadwalMonthsCache
      .map((m, idx) => `<option value="${idx}">${escapeHtml(m.title)}</option>`)
      .join('');

    const now = new Date();
    const bulanIndo = ['JANUARI','FEBRUARI','MARET','APRIL','MEI','JUNI','JULI','AGUSTUS','SEPTEMBER','OKTOBER','NOVEMBER','DESEMBER'][now.getMonth()];
    const tahun = String(now.getFullYear());
    const matchIdx = jadwalMonthsCache.findIndex(m => m.title.toUpperCase().includes(bulanIndo) && m.title.includes(tahun));
    if (matchIdx >= 0) select.value = String(matchIdx);

    renderJadwalMonth();
  };

  let hasCached = false;
  try {
    const cached = JSON.parse(localStorage.getItem('psb_cache_jadwal') || 'null');
    if (Array.isArray(cached) && cached.length > 0) {
      applyMonths(cached);
      hasCached = true;
    }
  } catch (_) {}

  if (!hasCached) {
    container.innerHTML = 'Memuat Jadwal OPS dari Google Sheets...';
  }

  try {
    const json = await fetchJsonWithTimeout(scriptUrl + '?action=jadwal', 15000);
    if (!json.ok || !Array.isArray(json.months)) {
      throw new Error(json.error || 'Gagal memuat jadwal');
    }
    localStorage.setItem('psb_cache_jadwal', JSON.stringify(json.months));
    applyMonths(json.months);
  } catch (err) {
    if (!hasCached) {
      const msg = err.name === 'AbortError' ? 'Koneksi timeout (15 detik)' : err.message;
      container.innerHTML = 'Gagal memuat jadwal: ' + escapeHtml(msg);
    }
  }
}

function renderJadwalSummary(month) {
  const summaryEl = document.getElementById('jadwal-today-summary');
  if (!summaryEl || !month || !month.operators || month.operators.length === 0) return;

  const maxDays = month.operators[0].days.length || 31;
  if (jadwalSelectedDay > maxDays) jadwalSelectedDay = 1;
  const dIdx = jadwalSelectedDay - 1;

  const onList = [];
  const ceList = [];
  const offList = [];

  month.operators.forEach(op => {
    const val = (op.days[dIdx] || '.').trim();
    if (val === '1') onList.push(op.name);
    else if (val === 'C' || val === 'E') ceList.push(`${op.name} (${val})`);
    else offList.push(op.name);
  });

  const dayOptions = Array.from({ length: maxDays }, (_, i) => {
    const d = i + 1;
    return `<option value="${d}" ${d === jadwalSelectedDay ? 'selected' : ''}>Tanggal ${d}</option>`;
  }).join('');

  summaryEl.style.display = 'block';
  summaryEl.innerHTML = `
    <div class="jadwal-summary-head">
      <strong>📋 Ringkasan Piket</strong>
      <select id="jadwal-summary-day-select" class="jadwal-day-picker">${dayOptions}</select>
    </div>
    <div class="jadwal-summary-grid">
      <div class="sum-box sum-on">
        <div class="sum-title">🟢 ON (${onList.length})</div>
        <div class="sum-names">${onList.length ? onList.map(escapeHtml).join(', ') : '<span class="muted">Tidak ada</span>'}</div>
      </div>
      <div class="sum-box sum-ce">
        <div class="sum-title">🟡 Cuti/Dinas (${ceList.length})</div>
        <div class="sum-names">${ceList.length ? ceList.map(escapeHtml).join(', ') : '<span class="muted">Tidak ada</span>'}</div>
      </div>
      <div class="sum-box sum-off">
        <div class="sum-title">⚫ OFF (${offList.length})</div>
        <div class="sum-names">${offList.length ? offList.map(escapeHtml).join(', ') : '<span class="muted">Tidak ada</span>'}</div>
      </div>
    </div>
  `;

  const dayPicker = document.getElementById('jadwal-summary-day-select');
  if (dayPicker) {
    dayPicker.addEventListener('change', () => {
      jadwalSelectedDay = Number(dayPicker.value);
      renderJadwalMonth();
    });
  }
}

function renderJadwalMonth() {
  const container = document.getElementById('jadwal-container');
  const select = document.getElementById('jadwal-month-select');
  const idx = Number(select.value);
  const month = jadwalMonthsCache[idx];
  if (!month) {
    container.innerHTML = 'Data bulan tidak ditemukan.';
    const summaryEl = document.getElementById('jadwal-today-summary');
    if (summaryEl) summaryEl.style.display = 'none';
    return;
  }

  renderJadwalSummary(month);

  const cycle = ['1', 'C', 'E', '.'];
  container.classList.remove('empty-state');
  container.innerHTML = month.operators.map(op => {
    const cells = op.days.map((val, dIdx) => {
      const dayNum = dIdx + 1;
      const cls = val === '1' ? 'st-on' : val === 'C' ? 'st-cuti' : val === 'E' ? 'st-dinas' : 'st-off';
      const activeDayCls = dayNum === jadwalSelectedDay ? 'is-selected-day' : '';
      const lockCls = jadwalEditMode ? '' : 'is-locked';
      return `<button type="button" class="jadwal-day-btn ${cls} ${activeDayCls} ${lockCls}" data-row="${op.rowIndex}" data-day="${dayNum}" data-val="${escapeHtml(val)}" title="Tgl ${dayNum}">${dayNum}<br><strong>${escapeHtml(val)}</strong></button>`;
    }).join('');
    return `
      <div class="jadwal-op-card">
        <div class="jadwal-op-head">
          <strong>${escapeHtml(op.name)}</strong>
          <span class="badge">ON: ${escapeHtml(op.totalOn)} | C/E: ${escapeHtml(op.cutiDinas)}</span>
        </div>
        <div class="jadwal-days-grid">${cells}</div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('.jadwal-day-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const day = Number(btn.dataset.day);
      if (!jadwalEditMode) {
        // Dalam Mode Baca: klik tanggal hanya memindahkan ringkasan ke tanggal tersebut
        jadwalSelectedDay = day;
        renderJadwalMonth();
        return;
      }

      const rowIndex = Number(btn.dataset.row);
      const curVal = btn.dataset.val || '.';
      const nextVal = cycle[(cycle.indexOf(curVal) + 1) % cycle.length];

      btn.dataset.val = nextVal;
      btn.className = 'jadwal-day-btn ' + (nextVal === '1' ? 'st-on' : nextVal === 'C' ? 'st-cuti' : nextVal === 'E' ? 'st-dinas' : 'st-off') + (day === jadwalSelectedDay ? ' is-selected-day' : '');
      btn.innerHTML = `${day}<br><strong>${nextVal}</strong>`;

      // Update cache lokal
      const opObj = month.operators.find(o => o.rowIndex === rowIndex);
      if (opObj) opObj.days[day - 1] = nextVal;
      renderJadwalSummary(month);

      await enqueueAndSync({
        type: 'UPDATE_JADWAL',
        rowIndex,
        day,
        value: nextVal
      });
    });
  });
}

// ==========================================
// INVENTORY (LIHAT, TAMBAH, EDIT & SINKRON)
// ==========================================
let inventoryCache = [];

function initInventory() {
  const reloadBtn = document.getElementById('btn-reload-inv');
  const addBtn = document.getElementById('btn-add-inv');
  const cancelBtn = document.getElementById('btn-cancel-inv');
  const formCard = document.getElementById('inv-form-card');
  const form = document.getElementById('form-inventory');
  const searchInput = document.getElementById('inv-search');
  const invNav = document.querySelector('.nav-item[data-target="tab-inventory"]');

  if (reloadBtn) reloadBtn.addEventListener('click', loadInventory);
  if (addBtn) {
    addBtn.addEventListener('click', () => openInventoryForm(null));
  }
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => formCard.classList.add('hidden'));
  }
  if (searchInput) {
    searchInput.addEventListener('input', () => renderInventory(searchInput.value));
  }
  if (invNav) {
    invNav.addEventListener('click', () => {
      if (inventoryCache.length === 0) loadInventory();
    });
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rowIndex = document.getElementById('inv-row-index').value;
      const payload = {
        type: rowIndex ? 'UPDATE_INVENTORY' : 'ADD_INVENTORY',
        rowIndex: rowIndex ? Number(rowIndex) : undefined,
        kode: document.getElementById('inv-kode').value.trim(),
        nama: document.getElementById('inv-nama').value.trim(),
        kategori: document.getElementById('inv-kategori').value.trim(),
        lokasi: document.getElementById('inv-lokasi').value.trim(),
        stok: Number(document.getElementById('inv-stok').value || 0),
        satuan: document.getElementById('inv-satuan').value.trim() || 'Unit',
        minStok: Number(document.getElementById('inv-min').value || 0),
        status: document.getElementById('inv-status').value,
        tglUpdate: document.getElementById('inv-tgl-pic').value.trim(),
        remarks: document.getElementById('inv-remarks').value.trim()
      };

      formCard.classList.add('hidden');
      await enqueueAndSync(payload);
      setTimeout(loadInventory, 1200);
    });
  }
}

function openInventoryForm(item) {
  const formCard = document.getElementById('inv-form-card');
  const titleEl = document.getElementById('inv-form-title');
  const today = new Date().toISOString().slice(0, 10);

  if (item) {
    titleEl.textContent = `Edit Barang (${item.kode})`;
    document.getElementById('inv-row-index').value = item.rowIndex;
    document.getElementById('inv-kode').value = item.kode;
    document.getElementById('inv-nama').value = item.nama;
    document.getElementById('inv-kategori').value = item.kategori;
    document.getElementById('inv-lokasi').value = item.lokasi;
    document.getElementById('inv-stok').value = item.stok;
    document.getElementById('inv-satuan').value = item.satuan;
    document.getElementById('inv-min').value = item.minStok;
    document.getElementById('inv-status').value = item.status || 'TERSEDIA';
    document.getElementById('inv-tgl-pic').value = item.tglUpdate || today;
    document.getElementById('inv-remarks').value = item.remarks || '';
  } else {
    titleEl.textContent = 'Tambah Barang Baru';
    document.getElementById('inv-row-index').value = '';
    document.getElementById('inv-kode').value = '';
    document.getElementById('inv-nama').value = '';
    document.getElementById('inv-kategori').value = 'Alat Kerja (Tidak Habis)';
    document.getElementById('inv-lokasi').value = 'Office - PO - Pabelokan';
    document.getElementById('inv-stok').value = '1';
    document.getElementById('inv-satuan').value = 'Unit';
    document.getElementById('inv-min').value = '1';
    document.getElementById('inv-status').value = 'TERSEDIA';
    document.getElementById('inv-tgl-pic').value = today;
    document.getElementById('inv-remarks').value = '';
  }
  formCard.classList.remove('hidden');
  formCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function loadInventory() {
  const listEl = document.getElementById('inventory-list');
  const scriptUrl = getScriptUrl();
  if (!scriptUrl) {
    listEl.innerHTML = '<div class="empty-state">URL Apps Script belum diset.</div>';
    return;
  }

  let hasCached = false;
  try {
    const cached = JSON.parse(localStorage.getItem('psb_cache_inventory') || 'null');
    if (Array.isArray(cached) && cached.length > 0) {
      inventoryCache = cached;
      const q = document.getElementById('inv-search')?.value || '';
      renderInventory(q);
      hasCached = true;
    }
  } catch (_) {}

  if (!hasCached) {
    listEl.innerHTML = '<div class="empty-state">⏳ Mengambil data Inventory dari Google Sheets...</div>';
  }

  try {
    const data = await fetchJsonWithTimeout(`${scriptUrl}?action=inventory`, 15000);
    if (!data.ok || !Array.isArray(data.items)) {
      throw new Error(data.error || 'Format data Inventory tidak valid');
    }
    inventoryCache = data.items;
    localStorage.setItem('psb_cache_inventory', JSON.stringify(data.items));
    const q = document.getElementById('inv-search')?.value || '';
    renderInventory(q);
  } catch (err) {
    if (!hasCached) {
      const msg = err.name === 'AbortError' ? 'Koneksi timeout (15 detik)' : err.message;
      listEl.innerHTML = `<div class="empty-state">❌ Gagal memuat Inventory: ${escapeHtml(msg)}</div>`;
    }
  }
}

function isConsumableItem(item) {
  const kat = (item.kategori || '').toLowerCase();
  return /bahan|habis|consumable|atk|logistik/.test(kat);
}

function renderInventoryCard(item) {
  const st = (item.status || 'TERSEDIA').toUpperCase();
  const stCls = st === 'HABIS' || st === 'RUSAK'
    ? 'inv-badge-danger'
    : st === 'MENIPIS'
      ? 'inv-badge-warn'
      : 'inv-badge-ok';

  return `
    <div class="inv-card">
      <div class="inv-card-main">
        <div class="inv-card-title">
          <span class="inv-code">${escapeHtml(item.kode)}</span>
          <strong>${escapeHtml(item.nama)}</strong>
        </div>
        <div class="inv-card-meta">
          <span>Stok: <strong>${escapeHtml(item.stok)} ${escapeHtml(item.satuan)}</strong> <span class="muted">(Min ${escapeHtml(item.minStok)})</span></span>
          <span class="badge ${stCls}">${escapeHtml(st)}</span>
        </div>
        <div class="inv-card-sub muted">
          📍 ${escapeHtml(item.lokasi || '-')} • 🏷️ ${escapeHtml(item.kategori || '-')}
        </div>
        ${item.remarks ? `<div class="inv-card-sub muted">📝 ${escapeHtml(item.remarks)}</div>` : ''}
      </div>
      <button type="button" class="btn-secondary btn-edit-inv" data-row="${item.rowIndex}" style="padding:6px 10px;font-size:0.8rem;white-space:nowrap;">✏️ Edit</button>
    </div>
  `;
}

function renderInventory(query = '') {
  const listEl = document.getElementById('inventory-list');
  const q = query.trim().toLowerCase();
  const filtered = inventoryCache.filter(item => {
    if (!q) return true;
    return (
      item.kode.toLowerCase().includes(q) ||
      item.nama.toLowerCase().includes(q) ||
      item.lokasi.toLowerCase().includes(q) ||
      item.kategori.toLowerCase().includes(q)
    );
  });

  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="empty-state">Tidak ada barang yang cocok.</div>';
    return;
  }

  const tools = filtered.filter(item => !isConsumableItem(item));
  const consumables = filtered.filter(item => isConsumableItem(item));

  let html = '';
  if (tools.length > 0) {
    html += `
      <div class="inv-section-header">
        <span>🛠️ ALAT &amp; ASET</span>
        <span class="badge">${tools.length} item</span>
      </div>
      <div class="inv-section-list">${tools.map(renderInventoryCard).join('')}</div>
    `;
  }
  if (consumables.length > 0) {
    html += `
      <div class="inv-section-header" style="margin-top:${tools.length > 0 ? '16px' : '0'};">
        <span>📦 BAHAN HABIS PAKAI</span>
        <span class="badge">${consumables.length} item</span>
      </div>
      <div class="inv-section-list">${consumables.map(renderInventoryCard).join('')}</div>
    `;
  }

  listEl.innerHTML = html;

  listEl.querySelectorAll('.btn-edit-inv').forEach(btn => {
    btn.addEventListener('click', () => {
      const row = Number(btn.dataset.row);
      const item = inventoryCache.find(x => x.rowIndex === row);
      if (item) openInventoryForm(item);
    });
  });
}
