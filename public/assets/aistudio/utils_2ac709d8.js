/* ============================================================
   CÁC HÀM TIỆN ÍCH DÙNG CHUNG (utils.js)
   - Xử lý họ tên tiếng Việt, tách Họ đệm / Tên
   - Sắp xếp chuẩn bảng chữ cái tiếng Việt localeCompare('vi')
   - Đọc/xuất Excel (SheetJS), xuất Word (.doc), parse TSV dán
   ============================================================ */

window.ExamApp = window.ExamApp || {};

window.ExamApp.utils = (function () {
  /** Thoát ký tự HTML để tránh lỗi hiển thị hoặc XSS */
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** Tạo mã ID duy nhất ngắn gọn */
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  /** Chuẩn hóa khoảng trắng thừa */
  function normalizeSpaces(str) {
    return String(str || '').replace(/\s+/g, ' ').trim();
  }

  /** Viết hoa chữ cái đầu mỗi từ tiếng Việt */
  function titleCaseVN(str) {
    const clean = normalizeSpaces(str);
    if (!clean) return '';
    return clean
      .split(' ')
      .map((w) => w.charAt(0).toLocaleUpperCase('vi') + w.slice(1).toLocaleLowerCase('vi'))
      .join(' ');
  }

  /** Tách "Họ và tên" thành { fullName, lastName (Họ đệm), firstName (Tên) } */
  function splitVietnameseName(rawFullName) {
    const fullName = normalizeSpaces(rawFullName);
    if (!fullName) return { fullName: '', lastName: '', firstName: '' };
    const parts = fullName.split(' ');
    if (parts.length === 1) {
      return { fullName, lastName: '', firstName: parts[0] };
    }
    const firstName = parts[parts.length - 1];
    const lastName = parts.slice(0, -1).join(' ');
    return { fullName, lastName, firstName };
  }

  /** Ghép họ đệm và tên thành họ tên đầy đủ */
  function joinVietnameseName(lastName, firstName) {
    return normalizeSpaces((lastName || '') + ' ' + (firstName || ''));
  }

  /**
   * So sánh 2 chuỗi tiếng Việt chuẩn bảng chữ cái (A, Ă, Â, B, C, D, Đ, E, Ê, ...).
   * Dùng localeCompare('vi') với sensitivity mặc định để phân biệt đúng chữ có dấu mũ/móc/gạch ngang.
   */
  function compareVN(a, b) {
    const sa = normalizeSpaces(a).toLocaleLowerCase('vi');
    const sb = normalizeSpaces(b).toLocaleLowerCase('vi');
    return sa.localeCompare(sb, 'vi', { numeric: true });
  }

  /** Sắp xếp học sinh ưu tiên: Tên -> Họ đệm -> Lớp */
  function sortStudentsVN(students) {
    return [...students].sort((a, b) => {
      const c1 = compareVN(a.firstName, b.firstName);
      if (c1 !== 0) return c1;
      const c2 = compareVN(a.lastName, b.lastName);
      if (c2 !== 0) return c2;
      const c3 = compareVN(a.className, b.className);
      if (c3 !== 0) return c3;
      return compareVN(a.fullName, b.fullName);
    });
  }

  /** Chuẩn hóa ngày sinh (hỗ trợ cả số serial từ Excel, yyyy-mm-dd, dd/mm/yyyy) */
  function formatDateVN(val) {
    if (val === null || val === undefined || val === '') return '';
    if (val instanceof Date && !isNaN(val)) {
      const d = String(val.getDate()).padStart(2, '0');
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const y = val.getFullYear();
      return `${d}/${m}/${y}`;
    }
    if (typeof val === 'number' && val > 1000 && val < 80000) {
      // Excel serial date
      const utcDays = Math.floor(val - 25569);
      const dObj = new Date(utcDays * 86400 * 1000);
      if (!isNaN(dObj)) {
        const d = String(dObj.getUTCDate()).padStart(2, '0');
        const m = String(dObj.getUTCMonth() + 1).padStart(2, '0');
        const y = dObj.getUTCFullYear();
        return `${d}/${m}/${y}`;
      }
    }
    const s = normalizeSpaces(val);
    // ISO YYYY-MM-DD
    const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) {
      return `${iso[3].padStart(2, '0')}/${iso[2].padStart(2, '0')}/${iso[1]}`;
    }
    // D/M/YYYY
    const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) {
      return `${dmy[1].padStart(2, '0')}/${dmy[2].padStart(2, '0')}/${dmy[3]}`;
    }
    return s;
  }

  /** Bỏ dấu tiếng Việt để so khớp tên cột Excel/SMAS/vnEdu linh hoạt */
  function stripAccents(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Tự động nhận diện vị trí cột từ dòng tiêu đề mẫu SMAS / vnEdu */
  function detectStudentColumnMapping(headers) {
    const map = {
      studentCode: -1,
      fullName: -1,
      lastName: -1,
      firstName: -1,
      dob: -1,
      gender: -1,
      className: -1,
      subjectCombo: -1,
      note: -1,
    };

    headers.forEach((raw, idx) => {
      const h = stripAccents(raw);
      if (!h) return;
      if (map.studentCode === -1 && (h.includes('ma hs') || h.includes('ma hoc sinh') || h.includes('ma dinh danh') || h === 'ma')) {
        map.studentCode = idx;
      } else if (map.fullName === -1 && (h.includes('ho va ten') || h.includes('ho ten') || h === 'hoten' || h.includes('ten hoc sinh'))) {
        map.fullName = idx;
      } else if (map.lastName === -1 && (h === 'ho' || h.includes('ho dem') || h.includes('ho lot'))) {
        map.lastName = idx;
      } else if (map.firstName === -1 && (h === 'ten' || h === 'ten goi')) {
        map.firstName = idx;
      } else if (map.dob === -1 && (h.includes('ngay sinh') || h.includes('nam sinh') || h === 'ns' || h === 'dob')) {
        map.dob = idx;
      } else if (map.gender === -1 && (h.includes('gioi tinh') || h === 'gt' || h === 'phai' || h === 'nu')) {
        map.gender = idx;
      } else if (map.className === -1 && (h === 'lop' || h.includes('ten lop') || h.includes('lop hoc'))) {
        map.className = idx;
      } else if (map.subjectCombo === -1 && (h.includes('to hop') || h.includes('mon tu chon') || h.includes('tu chon') || h.includes('mon thi') || h.includes('ban'))) {
        map.subjectCombo = idx;
      } else if (map.note === -1 && (h.includes('ghi chu') || h.includes('dac biet') || h.includes('trang thai'))) {
        map.note = idx;
      }
    });

    return map;
  }

  /** Kiểm tra một dòng có phải dòng tiêu đề bảng không */
  function looksLikeHeaderRow(row) {
    if (!row || !row.length) return false;
    const joined = row.map(stripAccents).join(' ');
    const keywords = ['ho va ten', 'ho ten', 'ngay sinh', 'lop', 'gioi tinh', 'stt', 'ma hs', 'ma hoc sinh', 'ho dem'];
    let hit = 0;
    keywords.forEach((k) => { if (joined.includes(k)) hit++; });
    return hit >= 2;
  }

  /** Parse văn bản dán từ Excel / Google Sheets (phân tách bằng Tab hoặc dấu phẩy/chấm phẩy) */
  function parsePastedTable(text) {
    const rawLines = String(text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .filter((line) => line.trim() !== '');
    if (!rawLines.length) return [];

    // Ưu tiên tab (copy trực tiếp từ Excel/Google Sheets)
    const hasTab = rawLines.some((l) => l.includes('\t'));
    if (hasTab) {
      return rawLines.map((line) => line.split('\t').map((c) => normalizeSpaces(c)));
    }
    // Nếu có dấu chấm phẩy
    const hasSemi = rawLines.some((l) => l.includes(';'));
    if (hasSemi) {
      return rawLines.map((line) => line.split(';').map((c) => normalizeSpaces(c)));
    }
    // Nếu có dấu phẩy
    const hasComma = rawLines.some((l) => l.includes(','));
    if (hasComma) {
      return rawLines.map((line) => line.split(',').map((c) => normalizeSpaces(c.replace(/^"|"$/g, ''))));
    }
    return rawLines.map((line) => [normalizeSpaces(line)]);
  }

  /** Tách chuỗi danh sách lớp (vd: "12A1, 12A3; 12A4") thành mảng chuẩn hóa */
  function parseClassList(str) {
    if (!str) return [];
    const tokens = String(str)
      .split(/[,;|/\n]+/)
      .map((s) => normalizeSpaces(s).toUpperCase())
      .filter(Boolean);
    return [...new Set(tokens)];
  }

  /** Đọc file Excel (.xlsx, .xls, .csv) bằng SheetJS */
  function readSpreadsheetFile(file) {
    return new Promise((resolve, reject) => {
      if (typeof XLSX === 'undefined') {
        reject(new Error('Thư viện SheetJS chưa tải được. Vui lòng kiểm tra kết nối Internet hoặc dán trực tiếp từ Excel!'));
        return;
      }
      const reader = new FileReader();
      reader.onload = function (e) {
        try {
          const data = new Uint8Array(e.target.result);
          const wb = XLSX.read(data, { type: 'array', cellDates: true });
          const sheetNames = wb.SheetNames;
          const result = {};
          sheetNames.forEach((name) => {
            const ws = wb.Sheets[name];
            const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
            result[name] = rows;
          });
          resolve({ sheetNames, sheets: result });
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = function () {
        reject(new Error('Không thể đọc file đã chọn.'));
      };
      reader.readAsArrayBuffer(file);
    });
  }

  /** Xuất file Excel nhiều sheet bằng SheetJS */
  function downloadExcel(sheetDefs, filename) {
    if (typeof XLSX === 'undefined') {
      throw new Error('Thư viện SheetJS chưa tải được. Vui lòng kiểm tra kết nối Internet!');
    }
    const wb = XLSX.utils.book_new();
    sheetDefs.forEach((def) => {
      const ws = XLSX.utils.aoa_to_sheet(def.rows);
      if (def.colWidths) {
        ws['!cols'] = def.colWidths.map((w) => ({ wch: w }));
      }
      if (def.merges) {
        ws['!merges'] = def.merges;
      }
      // Tên sheet Excel tối đa 31 ký tự và không chứa : \ / ? * [ ]
      const safeName = String(def.name || 'Sheet').replace(/[:\\/?*\[\]]/g, '_').slice(0, 31) || 'Sheet';
      XLSX.utils.book_append_sheet(wb, ws, safeName);
    });
    XLSX.writeFile(wb, filename);
  }

  /** Tải xuống file văn bản / JSON */
  function downloadText(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Xuất file Word tương thích (.doc dựa trên HTML chuẩn UTF-8) */
  function downloadWord(bodyHtml, filename, options) {
    const opts = options || {};
    const size = opts.paperSize === 'A3' ? '297mm 420mm' : '210mm 297mm';
    const orient = opts.orientation === 'landscape' ? 'landscape' : 'portrait';
    const pageRule = opts.paperSize === 'A3'
      ? (orient === 'landscape' ? 'size: 420mm 297mm;' : 'size: 297mm 420mm;')
      : (orient === 'landscape' ? 'size: 297mm 210mm;' : 'size: 210mm 297mm;');
    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(filename)}</title>
  <style>
    @page { ${pageRule} margin: 12mm; }
    body { font-family: 'Times New Roman', Times, serif; font-size: 12.5pt; color: #000; }
    .print-sheet { page-break-after: always; margin-bottom: 16pt; }
    .print-sheet:last-child { page-break-after: auto; }
    .doc-header-grid { width: 100%; display: table; margin-bottom: 10pt; text-align: center; }
    .doc-header-grid > div { display: table-cell; width: 50%; vertical-align: top; }
    .doc-org-top { font-size: 11pt; text-transform: uppercase; }
    .doc-org-main { font-size: 11.5pt; font-weight: bold; text-transform: uppercase; }
    .doc-underline { display: inline-block; width: 90pt; border-bottom: 1pt solid #000; }
    .doc-title { text-align: center; margin: 10pt 0; }
    .doc-title h2 { font-size: 14pt; text-transform: uppercase; margin: 0 0 3pt; }
    .doc-sub { font-style: italic; font-size: 11.5pt; }
    .doc-meta-row { margin-bottom: 8pt; font-size: 11.5pt; }
    table.doc-table { width: 100%; border-collapse: collapse; margin-bottom: 10pt; font-size: 11pt; }
    table.doc-table th, table.doc-table td { border: 1px solid #000; padding: 4pt 5pt; }
    table.doc-table th { background: #f2f2f2; text-align: center; font-weight: bold; }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .fw-bold { font-weight: bold; }
    .doc-signatures { width: 100%; display: table; margin-top: 14pt; text-align: center; }
    .doc-signatures > div { display: table-cell; vertical-align: top; }
    .doc-sig-title { font-weight: bold; text-transform: uppercase; }
    .doc-sig-note { font-style: italic; font-size: 10.5pt; }
    .doc-sig-space { height: 48pt; }
    .doc-stage { border: 1.5pt solid #000; text-align: center; font-weight: bold; padding: 5pt; margin: 6pt auto; width: 50%; background: #f2f2f2; }
    .doc-aisles { width: 100%; display: table; border-spacing: 8pt; }
    .doc-aisle { display: table-cell; vertical-align: top; }
    .doc-aisle-title { text-align: center; font-weight: bold; font-size: 10.5pt; margin-bottom: 4pt; }
    .doc-desk { border: 1pt solid #000; padding: 2pt; margin-bottom: 4pt; }
    .doc-seat { border: 0.5pt solid #555; padding: 3pt; font-size: 9.5pt; margin-bottom: 2pt; }
    .zalo-card-actions { display: none; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
    downloadText('\ufeff' + html, filename, 'application/msword;charset=utf-8');
  }

  /** Cập nhật thẻ @page CSS động theo khổ A4/A3 và chiều dọc/ngang */
  function setPrintPageStyle(paperSize, orientation) {
    let el = document.getElementById('dynamic-page-style');
    if (!el) {
      el = document.createElement('style');
      el.id = 'dynamic-page-style';
      document.head.appendChild(el);
    }
    const size = paperSize === 'A3' ? 'A3' : 'A4';
    const orient = orientation === 'landscape' ? 'landscape' : 'portrait';
    el.textContent = `@media print { @page { size: ${size} ${orient}; margin: 10mm; } }`;
  }

  /** Sao chép văn bản vào clipboard (hỗ trợ cả HTTP và file://) */
  async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }

  /** Trộn ngẫu nhiên mảng (Fisher-Yates) */
  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  return {
    escapeHtml,
    uid,
    normalizeSpaces,
    titleCaseVN,
    splitVietnameseName,
    joinVietnameseName,
    compareVN,
    sortStudentsVN,
    formatDateVN,
    stripAccents,
    detectStudentColumnMapping,
    looksLikeHeaderRow,
    parsePastedTable,
    parseClassList,
    readSpreadsheetFile,
    downloadExcel,
    downloadText,
    downloadWord,
    setPrintPageStyle,
    copyToClipboard,
    shuffle,
  };
})();
