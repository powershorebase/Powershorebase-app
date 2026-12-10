// Google Apps Script untuk 2026 Powershorebase Dashboard
// Spreadsheet ID: 1AWB1eX4ilfSaZrkdTkZ_Jd2BY3iroUsKudbpCGSIjh8

const SPREADSHEET_ID = '1AWB1eX4ilfSaZrkdTkZ_Jd2BY3iroUsKudbpCGSIjh8';
const PHOTO_FOLDER_NAME = 'Powershorebase Maintenance Photos';
const CACHE_TTL_BOOTSTRAP = 90; // detik
const CACHE_TTL_IDEMPOTENCY = 600; // 10 menit

function getSecurityPins() {
  const props = PropertiesService.getScriptProperties();
  return {
    operator: props.getProperty('PIN_OPERATOR') || '1234',
    admin: props.getProperty('PIN_ADMIN') || '9999'
  };
}

function validatePinRole(pin) {
  const pins = getSecurityPins();
  if (!pin) return null;
  const cleanPin = String(pin).trim();
  if (cleanPin === pins.admin) return 'admin';
  if (cleanPin === pins.operator) return 'operator';
  return null;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function invalidateBootstrapCache() {
  try {
    CacheService.getScriptCache().remove('BOOTSTRAP_PAYLOAD_V1');
  } catch (err) {
    // Abaikan error cache
  }
}

function getOrCreatePhotoFolder() {
  const folders = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(PHOTO_FOLDER_NAME);
}

function getJadwalData(ss) {
  const sheet = ss.getSheetByName('Jadwal OPS');
  if (!sheet) {
    throw new Error('Tab Jadwal OPS tidak ditemukan');
  }
  const lastRow = sheet.getLastRow();
  const values = sheet.getRange(1, 1, lastRow, 37).getDisplayValues();
  const months = [];
  let currentMonth = null;

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const colB = String(row[1] || '').trim();

    if (colB.indexOf('📅') === 0) {
      if (currentMonth) months.push(currentMonth);
      currentMonth = {
        title: colB.replace('📅', '').trim(),
        operators: []
      };
    } else if (currentMonth && /^\d+$/.test(colB)) {
      const days = [];
      for (let d = 1; d <= 31; d++) {
        days.push(String(row[3 + d] || '.').trim() || '.');
      }
      currentMonth.operators.push({
        rowIndex: i + 1,
        no: colB,
        name: String(row[2] || '').trim(),
        role: String(row[3] || '').trim(),
        days: days,
        totalOn: String(row[35] || '0').trim(),
        cutiDinas: String(row[36] || '0').trim()
      });
    }
  }
  if (currentMonth) months.push(currentMonth);
  return months;
}

function getInventoryData(ss) {
  const sheet = ss.getSheetByName('Inventory');
  if (!sheet) {
    throw new Error('Tab Inventory tidak ditemukan');
  }
  const lastRow = sheet.getLastRow();
  const items = [];
  if (lastRow >= 3) {
    const values = sheet.getRange(3, 1, lastRow - 2, 11).getDisplayValues();
    for (let i = 0; i < values.length; i++) {
      const r = values[i];
      const kode = String(r[1] || '').trim();
      const nama = String(r[2] || '').trim();
      if (!kode && !nama) continue;
      items.push({
        rowIndex: i + 3,
        kode: kode,
        nama: nama,
        kategori: String(r[3] || '').trim(),
        lokasi: String(r[4] || '').trim(),
        stok: String(r[5] || '').trim(),
        satuan: String(r[6] || '').trim(),
        minStok: String(r[7] || '').trim(),
        status: String(r[8] || '').trim(),
        tglUpdate: String(r[9] || '').trim(),
        remarks: String(r[10] || '').trim()
      });
    }
  }
  return items;
}

function getMaintenanceData(ss) {
  const sheet = ss.getSheetByName('Maintenance');
  if (!sheet) {
    throw new Error('Tab Maintenance tidak ditemukan');
  }
  const lastRow = sheet.getLastRow();
  const tickets = [];
  if (lastRow >= 2) {
    const values = sheet.getRange(2, 1, lastRow - 1, 12).getDisplayValues();
    for (let i = 0; i < values.length; i++) {
      const r = values[i];
      const id = String(r[1] || '').trim();
      const unit = String(r[4] || '').trim();
      const detail = String(r[6] || '').trim();
      if (!id && !unit && !detail) continue;
      tickets.push({
        rowIndex: i + 2,
        id: id,
        date: String(r[2] || '').trim(),
        location: String(r[3] || '').trim(),
        unit: unit,
        jenisLaporan: String(r[5] || '').trim(),
        description: detail,
        tindakan: String(r[7] || '').trim(),
        status: String(r[8] || '').trim().toUpperCase() || 'OPEN',
        pic: String(r[10] || '').trim(),
        remarks: String(r[11] || '').trim()
      });
    }
  }
  return tickets.reverse();
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? e.parameter.action : '';

    if (action === 'auth') {
      const role = validatePinRole(e.parameter.pin);
      if (!role) {
        return jsonResponse({ ok: false, status: 'error', message: 'PIN tidak valid' });
      }
      return jsonResponse({ ok: true, status: 'ok', role: role });
    }

    if (action === 'bootstrap') {
      const cache = CacheService.getScriptCache();
      const cached = cache.get('BOOTSTRAP_PAYLOAD_V1');
      if (cached && e.parameter.nocache !== '1') {
        return ContentService.createTextOutput(cached).setMimeType(ContentService.MimeType.JSON);
      }

      const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
      const payload = {
        ok: true,
        status: 'ok',
        timestamp: new Date().toISOString(),
        months: getJadwalData(ss),
        items: getInventoryData(ss),
        tickets: getMaintenanceData(ss)
      };

      const jsonStr = JSON.stringify(payload);
      try {
        if (jsonStr.length < 95000) {
          cache.put('BOOTSTRAP_PAYLOAD_V1', jsonStr, CACHE_TTL_BOOTSTRAP);
        }
      } catch (err) {}

      return ContentService.createTextOutput(jsonStr).setMimeType(ContentService.MimeType.JSON);
    }

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

    if (action === 'jadwal') {
      return jsonResponse({ ok: true, months: getJadwalData(ss) });
    } else if (action === 'inventory') {
      return jsonResponse({ ok: true, items: getInventoryData(ss) });
    } else if (action === 'maintenance') {
      return jsonResponse({ ok: true, tickets: getMaintenanceData(ss) });
    }

    return jsonResponse({ ok: true, status: 'Powershorebase API Ready' });
  } catch (err) {
    return jsonResponse({ ok: false, status: 'error', error: err.message });
  }
}

function processPostPayload(data) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

  if (data.type === 'DAILY_REPORT') {
    const sheet = ss.getSheetByName('Report Harian');
    sheet.appendRow([
      new Date(),
      data.date || '',
      data.ship || '',
      data.startFull || '',
      data.stopFull || '',
      data.port || '',
      data.fuelPrice || '',
      data.kwh || '',
      data.operator || '',
      data.notes || '',
      '',
      '',
      '',
      '',
      data.status || '',
      data.estimasiSandar || '',
      data.selesaiSandar || '',
      '',
      data.status || '',
      data.konfirmasiTidakKonek || '',
      data.statusSandar || 'SANDAR'
    ]);
  } else if (data.type === 'MAINTENANCE') {
    const sheet = ss.getSheetByName('Maintenance');
    let fotoCell = data.photoName || '-';

    if (data.photoBase64) {
      const folder = getOrCreatePhotoFolder();
      const safeName = data.photoName || ('MTC_' + Date.now() + '.jpg');
      const blob = Utilities.newBlob(
        Utilities.base64Decode(data.photoBase64),
        data.photoMime || 'image/jpeg',
        safeName
      );
      const file = folder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      const fileUrl = file.getUrl();
      fotoCell = '=HYPERLINK("' + fileUrl + '", "' + safeName.replace(/"/g, '') + '")';
    }

    const ticketId = data.id || ('MTC-' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd-HHmm'));
    sheet.appendRow([
      '',
      ticketId,
      data.date || '',
      data.location || '',
      data.unit || '',
      data.jenisLaporan || 'Temuan Defect',
      data.description || '',
      data.tindakan || '-',
      data.status || 'OPEN',
      fotoCell,
      data.pic || '',
      data.remarks || ''
    ]);
  } else if (data.type === 'UPDATE_JADWAL') {
    const sheet = ss.getSheetByName('Jadwal OPS');
    const rowIndex = Number(data.rowIndex);
    const day = Number(data.day);
    const val = String(data.value || '.').trim();
    const allowed = ['1', 'C', 'E', '.', ''];
    if (!rowIndex || day < 1 || day > 31 || allowed.indexOf(val) === -1) {
      throw new Error('Parameter UPDATE_JADWAL tidak valid');
    }
    sheet.getRange(rowIndex, 4 + day).setValue(val);
  } else if (data.type === 'ADD_INVENTORY') {
    const sheet = ss.getSheetByName('Inventory');
    if (!sheet) throw new Error('Tab Inventory tidak ditemukan');
    const kode = String(data.kode || '').trim() || ('INV-' + String(Math.max(1, sheet.getLastRow() - 1)).padStart(3, '0'));
    sheet.appendRow([
      '',
      kode,
      String(data.nama || '').trim(),
      String(data.kategori || '').trim(),
      String(data.lokasi || '').trim(),
      data.stok !== undefined ? data.stok : 0,
      String(data.satuan || 'Unit').trim(),
      data.minStok !== undefined ? data.minStok : 1,
      String(data.status || 'TERSEDIA').trim(),
      String(data.tglUpdate || '').trim(),
      String(data.remarks || '').trim()
    ]);
  } else if (data.type === 'UPDATE_INVENTORY') {
    const sheet = ss.getSheetByName('Inventory');
    if (!sheet) throw new Error('Tab Inventory tidak ditemukan');
    const rowIndex = Number(data.rowIndex);
    if (!rowIndex || rowIndex < 3) throw new Error('rowIndex Inventory tidak valid');
    sheet.getRange(rowIndex, 2, 1, 10).setValues([[
      String(data.kode || '').trim(),
      String(data.nama || '').trim(),
      String(data.kategori || '').trim(),
      String(data.lokasi || '').trim(),
      data.stok !== undefined ? data.stok : 0,
      String(data.satuan || 'Unit').trim(),
      data.minStok !== undefined ? data.minStok : 1,
      String(data.status || 'TERSEDIA').trim(),
      String(data.tglUpdate || '').trim(),
      String(data.remarks || '').trim()
    ]]);
  } else if (data.type === 'UPDATE_MAINTENANCE') {
    const sheet = ss.getSheetByName('Maintenance');
    if (!sheet) throw new Error('Tab Maintenance tidak ditemukan');
    const rowIndex = Number(data.rowIndex);
    if (!rowIndex || rowIndex < 2) throw new Error('rowIndex Maintenance tidak valid');
    if (data.status) {
      sheet.getRange(rowIndex, 9).setValue(String(data.status).trim().toUpperCase());
    }
    if (data.tindakan !== undefined && String(data.tindakan).trim() !== '') {
      sheet.getRange(rowIndex, 8).setValue(String(data.tindakan).trim());
    }
    if (data.remarks !== undefined && String(data.remarks).trim() !== '') {
      sheet.getRange(rowIndex, 12).setValue(String(data.remarks).trim());
    }
  }

  return { ok: true, status: 'ok' };
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);

    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const data = JSON.parse(rawBody);

    // 1. Validasi PIN
    const role = validatePinRole(data.pin);
    if (!role) {
      return jsonResponse({ ok: false, status: 'error', code: 'UNAUTHORIZED', message: 'PIN salah atau sesi tidak valid.' });
    }

    // 2. Cek hak akses khusus Admin untuk edit Jadwal OPS & Inventory
    const adminTypes = ['UPDATE_JADWAL', 'ADD_INVENTORY', 'UPDATE_INVENTORY'];
    if (adminTypes.indexOf(data.type) !== -1 && role !== 'admin') {
      return jsonResponse({ ok: false, status: 'error', code: 'FORBIDDEN', message: 'Aksi ini memerlukan PIN Admin/Leader.' });
    }

    // 3. Anti-Dobel Kirim (Idempotency Check)
    const reqId = data.request_id ? String(data.request_id).trim() : '';
    const cache = CacheService.getScriptCache();
    if (reqId) {
      const idemKey = 'REQ_' + reqId;
      if (cache.get(idemKey)) {
        return jsonResponse({ ok: true, status: 'ok', duplicate: true, message: 'Data sudah pernah diproses sebelumnya.' });
      }
      cache.put(idemKey, '1', CACHE_TTL_IDEMPOTENCY);
    }

    // 4. Jalankan fungsi simpan eksisting
    const result = processPostPayload(data);

    // 5. Hapus cache bootstrap agar data terbaru langsung terbaca
    invalidateBootstrapCache();

    return jsonResponse(result);
  } catch (err) {
    return jsonResponse({ ok: false, status: 'error', error: err.message, message: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}
