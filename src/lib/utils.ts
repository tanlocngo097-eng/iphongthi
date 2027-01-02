import * as XLSX from 'xlsx';
import type {
  ExcelSheetDef,
  ProctorColumnMapping,
  ProctorDutyRole,
  SpreadsheetWorkbook,
  Student,
  StudentColumnMapping,
} from '../types/exam';

export function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeSpaces(str: unknown): string {
  return String(str ?? '').replace(/\s+/g, ' ').trim();
}

export function titleCaseVN(str: string): string {
  const clean = normalizeSpaces(str);
  if (!clean) return '';
  return clean
    .split(' ')
    .map((w) => w.charAt(0).toLocaleUpperCase('vi') + w.slice(1).toLocaleLowerCase('vi'))
    .join(' ');
}

export function splitVietnameseName(rawFullName: string): {
  fullName: string;
  lastName: string;
  firstName: string;
} {
  const fullName = normalizeSpaces(rawFullName);
  if (!fullName) return { fullName: '', lastName: '', firstName: '' };
  const parts = fullName.split(' ');
  if (parts.length === 1) {
    return { fullName, lastName: '', firstName: parts[0] };
  }
  return {
    fullName,
    lastName: parts.slice(0, -1).join(' '),
    firstName: parts[parts.length - 1],
  };
}

export function joinVietnameseName(lastName: string, firstName: string): string {
  return normalizeSpaces(`${lastName || ''} ${firstName || ''}`);
}

/**
 * Loại bỏ hậu tố lớp hoặc mã học sinh vô tình dính trong tên GV (ví dụ: "Nguyễn Minh Tuấn [12A1]", "[HS001]").
 */
export function sanitizeProctorName(rawName: string): string {
  const cleaned = normalizeSpaces(rawName)
    .replace(/\s*\[[^\]]*\]\s*/g, ' ')
    .replace(
      /\s*\(\s*(?:lớp|mã\s*hs|hs|sbd)?\s*[A-Za-z0-9_.-]*\d[A-Za-zÀ-ỹ0-9\s,;/._-]*\)\s*/gi,
      ' '
    );
  return normalizeSpaces(cleaned);
}

/** So sánh 2 chuỗi chuẩn bảng chữ cái tiếng Việt (A, Ă, Â, B, C, D, Đ, E, Ê, ...). */
export function compareVN(a: unknown, b: unknown): number {
  const sa = normalizeSpaces(a).toLocaleLowerCase('vi');
  const sb = normalizeSpaces(b).toLocaleLowerCase('vi');
  return sa.localeCompare(sb, 'vi', { numeric: true });
}

/** Sắp xếp học sinh chuẩn: Tên -> Họ đệm -> Lớp -> Họ và tên. */
export function sortStudentsVN<T extends Pick<Student, 'firstName' | 'lastName' | 'className' | 'fullName'>>(
  students: T[]
): T[] {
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

/** Chuẩn hóa ngày sinh (hỗ trợ Date, Excel serial, yyyy-mm-dd, dd/mm/yyyy). */
export function formatDateVN(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const d = String(val.getDate()).padStart(2, '0');
    const m = String(val.getMonth() + 1).padStart(2, '0');
    return `${d}/${m}/${val.getFullYear()}`;
  }
  if (typeof val === 'number' && val > 1000 && val < 80000) {
    const utcDays = Math.floor(val - 25569);
    const dObj = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(dObj.getTime())) {
      const d = String(dObj.getUTCDate()).padStart(2, '0');
      const m = String(dObj.getUTCMonth() + 1).padStart(2, '0');
      return `${d}/${m}/${dObj.getUTCFullYear()}`;
    }
  }
  const s = normalizeSpaces(val);
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    return `${iso[3].padStart(2, '0')}/${iso[2].padStart(2, '0')}/${iso[1]}`;
  }
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[1].padStart(2, '0')}/${dmy[2].padStart(2, '0')}/${dmy[3]}`;
  }
  return s;
}

export function stripAccents(str: unknown): string {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectStudentColumnMapping(headers: unknown[]): StudentColumnMapping {
  const map: StudentColumnMapping = {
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
    if (
      map.studentCode === -1 &&
      (h.includes('ma hs') || h.includes('ma hoc sinh') || h.includes('ma dinh danh') || h === 'ma')
    ) {
      map.studentCode = idx;
    } else if (
      map.fullName === -1 &&
      (h.includes('ho va ten') || h.includes('ho ten') || h === 'hoten' || h.includes('ten hoc sinh'))
    ) {
      map.fullName = idx;
    } else if (map.lastName === -1 && (h === 'ho' || h.includes('ho dem') || h.includes('ho lot'))) {
      map.lastName = idx;
    } else if (map.firstName === -1 && (h === 'ten' || h === 'ten goi')) {
      map.firstName = idx;
    } else if (
      map.dob === -1 &&
      (h.includes('ngay sinh') || h.includes('nam sinh') || h === 'ns' || h === 'dob')
    ) {
      map.dob = idx;
    } else if (
      map.gender === -1 &&
      (h.includes('gioi tinh') || h === 'gt' || h === 'phai' || h === 'sex' || h === 'gender')
    ) {
      map.gender = idx;
    } else if (map.className === -1 && (h === 'lop' || h.includes('ten lop') || h.includes('lop hoc'))) {
      map.className = idx;
    } else if (
      map.subjectCombo === -1 &&
      (h === 'ban' ||
        h.includes('to hop') ||
        h.includes('mon tu chon') ||
        h.includes('tu chon') ||
        h.includes('mon thi') ||
        h.includes('khoi thi'))
    ) {
      map.subjectCombo = idx;
    } else if (
      map.note === -1 &&
      (h.includes('ghi chu') || h.includes('dac biet') || h.includes('trang thai'))
    ) {
      map.note = idx;
    }
  });

  return map;
}

export function looksLikeHeaderRow(row: unknown[]): boolean {
  if (!row || !row.length) return false;
  const joined = row.map(stripAccents).join(' ');
  const keywords = ['ho va ten', 'ho ten', 'ngay sinh', 'lop', 'gioi tinh', 'stt', 'ma hs', 'ma hoc sinh', 'ho dem'];
  let hit = 0;
  keywords.forEach((k) => {
    if (joined.includes(k)) hit += 1;
  });
  return hit >= 2;
}

export function detectProctorColumnMapping(headers: unknown[]): ProctorColumnMapping {
  const map: ProctorColumnMapping = {
    fullName: -1,
    lastName: -1,
    firstName: -1,
    role: -1,
    note: -1,
    teachingClasses: -1,
    maxSessions: -1,
  };

  headers.forEach((raw, idx) => {
    const h = stripAccents(raw);
    if (!h) return;
    if (
      map.fullName === -1 &&
      (h.includes('ho va ten') ||
        h.includes('ho ten') ||
        h === 'hoten' ||
        h.includes('ten giao vien') ||
        h.includes('ten gv') ||
        h === 'giao vien' ||
        h === 'can bo coi thi')
    ) {
      map.fullName = idx;
    } else if (map.lastName === -1 && (h === 'ho' || h.includes('ho dem') || h.includes('ho lot'))) {
      map.lastName = idx;
    } else if (map.firstName === -1 && (h === 'ten' || h === 'ten goi')) {
      map.firstName = idx;
    } else if (
      map.role === -1 &&
      (h.includes('nhiem vu') ||
        h.includes('vai tro') ||
        h.includes('chuc vu') ||
        h.includes('phan cong') ||
        h.includes('chuc danh') ||
        h === 'loai')
    ) {
      map.role = idx;
    } else if (
      map.note === -1 &&
      (h.includes('ghi chu') || h.includes('cong viec') || h.includes('chi tiet') || h.includes('mo ta'))
    ) {
      map.note = idx;
    } else if (
      map.teachingClasses === -1 &&
      (h.includes('lop cn') ||
        h.includes('lop day') ||
        h.includes('chu nhiem') ||
        h.includes('day lop') ||
        h === 'lop')
    ) {
      map.teachingClasses = idx;
    } else if (
      map.maxSessions === -1 &&
      (h.includes('so ca') || h.includes('so buoi') || h.includes('toi da') || h.includes('dinh muc'))
    ) {
      map.maxSessions = idx;
    }
  });

  return map;
}

export function looksLikeProctorHeaderRow(row: unknown[]): boolean {
  if (!row || !row.length) return false;
  const joined = row.map(stripAccents).join(' ');
  const keywords = [
    'stt',
    'ho va ten',
    'ho ten',
    'giao vien',
    'nhiem vu',
    'vai tro',
    'chuc vu',
    'ghi chu',
    'lop',
    'so ca',
    'so buoi',
    'ho dem',
  ];
  let hit = 0;
  keywords.forEach((k) => {
    if (joined.includes(k)) hit += 1;
  });
  return hit >= 2;
}

export function parseProctorDutyRole(raw: unknown): ProctorDutyRole | undefined {
  const s = stripAccents(raw);
  if (!s) return undefined;
  if (
    s.includes('pho ct') ||
    s.includes('pho chu tich') ||
    s === 'pct' ||
    s === 'p ct' ||
    s.includes('dieu hanh') ||
    s.includes('chu tich') ||
    s === 'bgh'
  ) {
    return 'Phó CT';
  }
  if (s.includes('thu ky') || s === 'tk') {
    return 'Thư ký';
  }
  if (s.includes('khao thi') || s === 'kt' || s.includes('in sao') || s.includes('an chi')) {
    return 'Khảo thí';
  }
  if (s.includes('phach')) {
    return 'Phách';
  }
  if (
    s.includes('giam thi') ||
    s === 'gt' ||
    s.includes('coi thi') ||
    s.includes('coi kiem tra') ||
    s.includes('giao vien') ||
    s === 'gv'
  ) {
    return 'Giám thị';
  }
  return undefined;
}

export type PastedDelimiter = '\t' | '|' | ';' | ',' | null;

export function detectPastedDelimiter(text: string): PastedDelimiter {
  const rawLines = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '');
  if (!rawLines.length) return null;

  if (rawLines.some((l) => l.includes('\t'))) return '\t';
  if (rawLines.some((l) => l.includes('|'))) return '|';
  if (rawLines.some((l) => l.includes(';'))) return ';';
  if (rawLines.some((l) => l.includes(','))) return ',';
  return null;
}

export function parsePastedTable(text: string): string[][] {
  const rawLines = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '');
  if (!rawLines.length) return [];

  const delimiter = detectPastedDelimiter(text);
  if (delimiter === '\t') {
    return rawLines.map((line) => line.split('\t').map((c) => normalizeSpaces(c)));
  }
  if (delimiter === '|') {
    return rawLines.map((line) => {
      let cleaned = line.trim();
      if (cleaned.startsWith('|') && cleaned.endsWith('|') && cleaned.length >= 2) {
        cleaned = cleaned.slice(1, -1);
      }
      return cleaned.split('|').map((c) => normalizeSpaces(c));
    });
  }
  if (delimiter === ';') {
    return rawLines.map((line) => line.split(';').map((c) => normalizeSpaces(c)));
  }
  if (delimiter === ',') {
    return rawLines.map((line) =>
      line.split(',').map((c) => normalizeSpaces(c.replace(/^"|"$/g, '')))
    );
  }
  return rawLines.map((line) => [normalizeSpaces(line)]);
}

export function parseClassList(str: string): string[] {
  if (!str) return [];
  const tokens = String(str)
    .split(/[,;|/\n]+/)
    .map((s) => normalizeSpaces(s).toUpperCase())
    .filter(Boolean);
  return [...new Set(tokens)];
}

export function getGradeFromClass(cls: string): string {
  const m = String(cls || '').match(/^(\d{1,2})/);
  return m ? m[1] : '';
}

export function readSpreadsheetFile(file: File): Promise<SpreadsheetWorkbook> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const result = e.target?.result;
        if (!(result instanceof ArrayBuffer)) {
          throw new Error('Không thể đọc nội dung tệp.');
        }
        const data = new Uint8Array(result);
        const wb = XLSX.read(data, { type: 'array', cellDates: true });
        const sheets: Record<string, unknown[][]> = {};
        wb.SheetNames.forEach((name) => {
          const ws = wb.Sheets[name];
          sheets[name] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true }) as unknown[][];
        });
        resolve({ sheetNames: wb.SheetNames, sheets });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    reader.onerror = () => reject(new Error('Không thể đọc file đã chọn.'));
    reader.readAsArrayBuffer(file);
  });
}

function makeUniqueSheetName(raw: string, used: Set<string>): string {
  const base = String(raw || 'Sheet').replace(/[:\\/?*[\]]/g, '_').trim().slice(0, 31) || 'Sheet';
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let idx = 2;
  while (idx < 999) {
    const suffix = `_${idx}`;
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
    idx += 1;
  }
  return `Sheet_${Date.now().toString().slice(-4)}`;
}

export function downloadExcel(sheetDefs: ExcelSheetDef[], filename: string): void {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  sheetDefs.forEach((def) => {
    const ws = XLSX.utils.aoa_to_sheet(def.rows);
    if (def.colWidths) {
      ws['!cols'] = def.colWidths.map((w) => ({ wch: w }));
    }
    if (def.merges) {
      ws['!merges'] = def.merges;
    }
    XLSX.utils.book_append_sheet(wb, ws, makeUniqueSheetName(def.name, usedNames));
  });
  XLSX.writeFile(wb, filename);
}

export function downloadText(content: string, filename: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadWord(
  bodyHtml: string,
  filename: string,
  options: { paperSize?: 'A4' | 'A3'; orientation?: 'portrait' | 'landscape' } = {}
): void {
  const orient = options.orientation === 'landscape' ? 'landscape' : 'portrait';
  const pageRule =
    options.paperSize === 'A3'
      ? orient === 'landscape'
        ? 'size: 420mm 297mm;'
        : 'size: 297mm 420mm;'
      : orient === 'landscape'
        ? 'size: 297mm 210mm;'
        : 'size: 210mm 297mm;';

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(filename)}</title>
  <style>
    @page { ${pageRule} margin: 12mm; }
    body { font-family: 'Times New Roman', Times, serif; font-size: 12pt; color: #000; }
    .print-sheet { page-break-after: always; margin-bottom: 16pt; }
    .print-sheet:last-child { page-break-after: auto; }
    .doc-header-grid { width: 100%; display: table; margin-bottom: 10pt; text-align: center; }
    .doc-header-grid > div { display: table-cell; width: 50%; vertical-align: top; }
    .doc-org-top { font-size: 11pt; text-transform: uppercase; }
    .doc-org-main { font-size: 11.5pt; font-weight: bold; text-transform: uppercase; }
    .doc-underline { display: inline-block; width: 90pt; border-bottom: 1pt solid #000; }
    .doc-title { text-align: center; margin: 10pt 0; }
    .doc-title h2 { font-size: 14pt; text-transform: uppercase; margin: 0 0 3pt; color: #000; }
    .doc-sub { font-style: italic; font-size: 11.5pt; }
    .doc-meta-row { margin-bottom: 8pt; font-size: 11.5pt; display: table; width: 100%; }
    .doc-meta-row > div { display: table-cell; }
    table.doc-table { width: 100%; border-collapse: collapse; margin-bottom: 10pt; font-size: 10.5pt; }
    table.doc-table th, table.doc-table td { border: 1px solid #000; padding: 4pt 5pt; }
    table.doc-table th { background: #f2f4f7; text-align: center; font-weight: bold; }
    table.doc-table td.tall-row { height: 22pt; }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .fw-bold { font-weight: bold; }
    .doc-summary-box { font-size: 11pt; margin: 8pt 0 12pt; line-height: 1.45; }
    .doc-signatures { width: 100%; display: table; margin-top: 14pt; text-align: center; }
    .doc-signatures > div { display: table-cell; width: 50%; vertical-align: top; }
    .doc-sig-title { font-weight: bold; text-transform: uppercase; }
    .doc-sig-note { font-style: italic; font-size: 10pt; }
    .doc-sig-space { height: 48pt; }
    .doc-system-foot { margin-top: 12pt; padding-top: 4pt; border-top: 0.75pt solid #b8c2cf; font-size: 9.5pt; color: #475569; text-align: right; font-style: italic; }
    .doc-seating-title-row { width: 100%; display: table; margin: 6pt 0 8pt; }
    .doc-seating-title-spacer { display: table-cell; width: 24%; vertical-align: middle; }
    .doc-seating-title-center { display: table-cell; width: 52%; vertical-align: middle; text-align: center; }
    .doc-seating-title-center h2 { font-size: 14pt; text-transform: uppercase; margin: 0 0 2pt; color: #000; }
    .doc-seating-title-right { display: table-cell; width: 24%; vertical-align: middle; text-align: right; }
    .doc-seating-room-badge { display: inline-block; background: transparent; border: none; padding: 0 2pt; text-align: right; line-height: 1.35; }
    .doc-seating-badge-subject { font-size: 10.5pt; font-weight: bold; }
    .doc-seating-badge-room { font-size: 10.5pt; font-weight: bold; }
    .doc-view-caption { text-align: center; font-size: 9.5pt; font-style: italic; margin-bottom: 4pt; }
    .doc-stage-row { width: 100%; display: table; margin: 6pt 0; }
    .doc-stage-row > div { display: table-cell; vertical-align: middle; text-align: center; }
    .doc-stage-row.centered .doc-stage { width: 48%; margin: 0 auto; }
    .doc-stage { border: 1.5pt solid #000; text-align: center; font-weight: bold; padding: 5pt; background: #f2f4f7; font-size: 10.5pt; }
    .doc-door { border: 1pt solid #000; padding: 4pt 8pt; font-size: 9.5pt; font-weight: bold; width: 68pt; }
    .doc-aisles { width: 100%; display: table; border-spacing: 6pt; }
    .doc-aisle { display: table-cell; vertical-align: top; }
    .doc-aisle-title { text-align: center; font-weight: bold; font-size: 10pt; margin-bottom: 4pt; border-bottom: 0.75pt dashed #666; }
    .doc-desk { border: 1pt solid #000; padding: 2pt; margin-bottom: 4pt; }
    .doc-seat { border: 0.6pt solid #475569; margin-bottom: 2pt; }
    .doc-seat.split { width: 100%; display: table; border-collapse: collapse; }
    .doc-seat-sbd-cell { display: table-cell; width: 38%; vertical-align: middle; text-align: center; padding: 4pt 2pt; }
    .doc-seat-info-cell { display: table-cell; width: 62%; vertical-align: middle; text-align: center; padding: 4pt 3pt; }
    .doc-seat.empty { color: #666; font-style: italic; text-align: center; padding: 6pt 3pt; }
    .doc-seat-sbd { font-weight: bold; font-family: Arial, Helvetica, sans-serif; font-size: 11pt; }
    .doc-seat-name { font-weight: bold; font-size: 9pt; white-space: nowrap; }
    .doc-seat-name.name-sm { font-size: 8pt; }
    .doc-seat-name.name-xs { font-size: 7.2pt; }
    .doc-seat-class { font-weight: bold; font-size: 8.5pt; }
    .doc-aisles.compact .doc-seat-sbd { font-size: 9pt; }
    .doc-aisles.compact .doc-seat-name { font-size: 7.5pt; white-space: nowrap; }
    .doc-aisles.compact .doc-seat-name.name-sm { font-size: 6.8pt; }
    .doc-aisles.compact .doc-seat-name.name-xs { font-size: 6.2pt; }
    .doc-aisles.compact .doc-seat-class { font-size: 7.5pt; }
    .zalo-card-actions { display: none; }
    .sched-doc-sheet { font-family: 'Times New Roman', Times, serif; color: #000; font-size: 11.5pt; line-height: 1.3; }
    .sched-doc-header { display: table; width: 100%; margin-bottom: 12pt; text-align: center; }
    .sched-doc-header-left, .sched-doc-header-right { display: table-cell; width: 50%; vertical-align: top; }
    .sched-doc-dept { font-size: 10.5pt; text-transform: uppercase; }
    .sched-doc-school { font-size: 11pt; font-weight: bold; text-transform: uppercase; }
    .sched-doc-docno { font-size: 10.5pt; margin-top: 5pt; }
    .sched-doc-nation { font-size: 10.5pt; font-weight: bold; text-transform: uppercase; }
    .sched-doc-motto { font-size: 11pt; font-weight: bold; }
    .sched-doc-rule { display: inline-block; width: 110pt; border-bottom: 0.75pt solid #000; margin-top: 2pt; }
    .sched-doc-date-line { font-size: 10.5pt; font-style: italic; margin-top: 5pt; }
    .sched-doc-title-block { text-align: center; margin: 10pt 0 12pt; }
    .sched-doc-title-main { font-size: 13pt; font-weight: bold; text-transform: uppercase; }
    .sched-doc-title-sub { font-size: 12pt; font-weight: bold; margin-top: 2pt; }
    .sched-doc-title-rule { display: inline-block; width: 120pt; border-bottom: 0.75pt solid #000; margin-top: 4pt; }
    .sched-doc-section { margin-bottom: 12pt; }
    .sched-doc-section-title { font-size: 11.5pt; font-weight: bold; margin: 6pt 0 4pt 14pt; }
    table.sched-doc-table { width: 100%; border-collapse: collapse; font-size: 10.5pt; color: #000; }
    table.sched-doc-table th, table.sched-doc-table td { border: 1pt solid #000; padding: 4pt 3pt; vertical-align: middle; }
    table.sched-doc-table th { font-weight: bold; text-align: center; }
    .sched-doc-center { text-align: center; }
    .sched-doc-date { white-space: nowrap; }
    .sched-doc-footer { display: table; width: 100%; margin-top: 16pt; }
    .sched-doc-recipients { display: table-cell; width: 50%; vertical-align: top; font-size: 10pt; }
    .sched-doc-recipients-title { font-weight: bold; font-style: italic; }
    .sched-doc-signer { display: table-cell; width: 50%; vertical-align: top; text-align: center; }
    .sched-doc-signer-title, .sched-doc-signer-sub { font-weight: bold; text-transform: uppercase; font-size: 11.5pt; }
    .sched-doc-signer-space { height: 50pt; }
    .sched-doc-signer-name { font-weight: bold; font-size: 11.5pt; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
  downloadText('\ufeff' + html, filename, 'application/msword;charset=utf-8');
}

export function setPrintPageStyle(paperSize: 'A4' | 'A3', orientation: 'portrait' | 'landscape'): void {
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

export async function copyToClipboard(text: string): Promise<void> {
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

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
