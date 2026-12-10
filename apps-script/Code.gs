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
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
