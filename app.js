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

// Init
document.addEventListener('DOMContentLoaded', () => {
  initDates();
  initNavigation();
  initDailyForm();
  initMaintForm();
  initSettingsModal();
  initExport();
  renderAll();
  updateConnectionUI();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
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

function initMaintForm() {
  document.getElementById('form-maintenance').addEventListener('submit', async (e) => {
    e.preventDefault();
    const record = {
      id: 'MT-' + Date.now(),
      type: 'MAINTENANCE',
      date: document.getElementById('maint-date').value,
      location: document.getElementById('maint-location').value,
      unit: document.getElementById('maint-unit').value.trim(),
      priority: document.getElementById('maint-priority').value,
      status: document.getElementById('maint-status').value,
      description: document.getElementById('maint-desc').value.trim(),
      pic: document.getElementById('maint-pic').value.trim(),
      createdAt: new Date().toISOString()
    };

    maintFindings.unshift(record);
    localStorage.setItem(STORAGE_KEYS.MAINT, JSON.stringify(maintFindings));

    await enqueueAndSync(record);
    e.target.reset();
    initDates();
    renderAll();
    alert('Temuan Maintenance tersimpan!');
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
