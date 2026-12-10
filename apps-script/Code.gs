// Google Apps Script untuk 2026 Powershorebase Dashboard
// Spreadsheet ID: 1AWB1eX4ilfSaZrkdTkZ_Jd2BY3iroUsKudbpCGSIjh8

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.openById('1AWB1eX4ilfSaZrkdTkZ_Jd2BY3iroUsKudbpCGSIjh8');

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
      let sheet = ss.getSheetByName('Maintenance');
      if (!sheet) {
        sheet = ss.insertSheet('Maintenance');
        sheet.appendRow(['Tanggal', 'Lokasi/Port', 'Unit', 'Prioritas', 'Status', 'Deskripsi', 'PIC', 'ID']);
      }
      sheet.appendRow([
        data.date,
        data.location,
        data.unit,
        data.priority,
        data.status,
        data.description,
        data.pic,
        data.id
      ]);
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message })).setMimeType(ContentService.MimeType.JSON);
  }
}
