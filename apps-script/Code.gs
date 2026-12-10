// Google Apps Script untuk 2026 Powershorebase Dashboard
// Spreadsheet ID: 1AWB1eX4ilfSaZrkdTkZ_Jd2BY3iroUsKudbpCGSIjh8

const SPREADSHEET_ID = '1AWB1eX4ilfSaZrkdTkZ_Jd2BY3iroUsKudbpCGSIjh8';
const PHOTO_FOLDER_NAME = 'Powershorebase Maintenance Photos';

function getOrCreatePhotoFolder() {
  const folders = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(PHOTO_FOLDER_NAME);
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? e.parameter.action : '';
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

    if (action === 'jadwal') {
      const sheet = ss.getSheetByName('Jadwal OPS');
      if (!sheet) {
        return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Tab Jadwal OPS tidak ditemukan' }))
          .setMimeType(ContentService.MimeType.JSON);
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

      return ContentService.createTextOutput(JSON.stringify({ ok: true, months: months }))
        .setMimeType(ContentService.MimeType.JSON);
    } else if (action === 'inventory') {
      const sheet = ss.getSheetByName('Inventory');
      if (!sheet) {
        return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Tab Inventory tidak ditemukan' }))
          .setMimeType(ContentService.MimeType.JSON);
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
      return ContentService.createTextOutput(JSON.stringify({ ok: true, items: items }))
        .setMimeType(ContentService.MimeType.JSON);
    } else if (action === 'maintenance') {
      const sheet = ss.getSheetByName('Maintenance');
      if (!sheet) {
        return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Tab Maintenance tidak ditemukan' }))
          .setMimeType(ContentService.MimeType.JSON);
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
      return ContentService.createTextOutput(JSON.stringify({ ok: true, tickets: tickets.reverse() }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true, status: 'Powershorebase API Ready' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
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

    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
