import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  FloorMapConfig,
  FloorMapFileKind,
  FloorMapSheetPreview,
} from '../types/exam';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_EXCEL_ROWS = 200;
const MAX_EXCEL_COLS = 40;
const MAX_PDF_RENDER_PAGES = 12;

export function getFileExtension(fileName?: string): string {
  const clean = String(fileName || '').trim();
  const idx = clean.lastIndexOf('.');
  if (idx < 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function detectFloorMapFileKind(fileName?: string, mimeType?: string): FloorMapFileKind {
  const mime = String(mimeType || '').toLowerCase();
  const ext = getFileExtension(fileName);

  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif'].includes(ext)) {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    ['xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'csv', 'tsv'].includes(ext) ||
    mime.includes('spreadsheet') ||
    mime.includes('excel') ||
    mime === 'text/csv'
  ) {
    return 'excel';
  }
  return 'other';
}

export function getFloorMapKindLabel(kind?: FloorMapFileKind, fileName?: string): string {
  if (kind === 'image') return 'Hình ảnh';
  if (kind === 'pdf') return 'PDF';
  if (kind === 'excel') return 'Excel / Bảng tính';
  const ext = getFileExtension(fileName);
  return ext ? `Tệp .${ext.toUpperCase()}` : 'Tệp đính kèm';
}

export function formatFileSize(bytes?: number): string {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function getSafeFloorMapArchiveName(floorMap?: FloorMapConfig): string {
  const extFromName = getFileExtension(floorMap?.fileName);
  if (extFromName) return `floor-map.${extFromName}`;
  const mime = String(floorMap?.fileType || '').toLowerCase();
  if (mime === 'application/pdf') return 'floor-map.pdf';
  if (mime === 'image/png') return 'floor-map.png';
  if (mime === 'image/webp') return 'floor-map.webp';
  if (mime === 'image/gif') return 'floor-map.gif';
  if (mime === 'image/svg+xml') return 'floor-map.svg';
  if (mime.startsWith('image/')) return 'floor-map.jpg';
  if (floorMap?.fileKind === 'excel') return 'floor-map.xlsx';
  return 'floor-map.bin';
}

export function parseExcelFileForFloorMap(buffer: ArrayBuffer): FloorMapSheetPreview[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheets: FloorMapSheetPreview[] = [];

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const trimmedRows: string[][] = [];
    let maxCols = 0;

    for (let r = 0; r < Math.min(rawRows.length, MAX_EXCEL_ROWS); r += 1) {
      const src = Array.isArray(rawRows[r]) ? rawRows[r] : [];
      const row = src.slice(0, MAX_EXCEL_COLS).map((cell) => String(cell ?? '').trim());
      while (row.length > 0 && row[row.length - 1] === '') {
        row.pop();
      }
      if (row.length > maxCols) maxCols = row.length;
      trimmedRows.push(row);
    }

    if (trimmedRows.length > 0 && maxCols > 0) {
      const normalized = trimmedRows.map((row) => {
        const padded = [...row];
        while (padded.length < maxCols) padded.push('');
        return padded;
      });
      sheets.push({ name: name || `Trang ${sheets.length + 1}`, rows: normalized });
    }
  }

  return sheets;
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const b64 = dataUrl.slice(commaIdx + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export async function renderPdfDataToImages(
  source: ArrayBuffer | string,
  maxPages = MAX_PDF_RENDER_PAGES
): Promise<{ images: string[]; totalPages: number }> {
  let bytes: Uint8Array | null = null;
  if (typeof source === 'string') {
    bytes = dataUrlToUint8Array(source);
  } else {
    bytes = new Uint8Array(source.slice(0));
  }
  if (!bytes || bytes.length === 0) {
    throw new Error('Không thể đọc dữ liệu tệp PDF.');
  }

  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const pdf = await loadingTask.promise;
  try {
    const totalPages = pdf.numPages;
    const count = Math.min(totalPages, Math.max(1, maxPages));
    const images: string[] = [];

    for (let p = 1; p <= count; p += 1) {
      const page = await pdf.getPage(p);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetWidth = 1800;
      const scale = Math.max(1.2, Math.min(2.5, targetWidth / Math.max(baseViewport.width, 1)));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      }).promise;

      images.push(canvas.toDataURL('image/jpeg', 0.88));
      page.cleanup();
    }

    return { images, totalPages };
  } finally {
    await loadingTask.destroy();
  }
}

export function hasActiveFloorMap(floorMap?: FloorMapConfig): boolean {
  if (!floorMap || floorMap.skipped || floorMap.attachToLookup === false) return false;
  return Boolean(
    floorMap.fileDataUrl ||
      (Array.isArray(floorMap.pdfPageImages) && floorMap.pdfPageImages.length > 0) ||
      (Array.isArray(floorMap.excelSheets) && floorMap.excelSheets.length > 0)
  );
}

export function dataUrlToBlobUrl(dataUrl: string, fallbackMime = 'application/octet-stream'): string | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(0, commaIdx);
    const mimeMatch = header.match(/data:([^;]+)/i);
    const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
    const b64 = dataUrl.slice(commaIdx + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  } catch {
    return null;
  }
}

export function hydrateFloorMap(raw: unknown): FloorMapConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;

  const note = typeof rec.note === 'string' ? rec.note.trim() : '';
  const skipped = Boolean(rec.skipped);
  const attachToLookup = skipped ? false : rec.attachToLookup !== false;

  if (typeof rec.fileDataUrl === 'string' && rec.fileDataUrl) {
    const fileName = typeof rec.fileName === 'string' && rec.fileName.trim() ? rec.fileName.trim() : 'so-do-phong-thi';
    const fileType = typeof rec.fileType === 'string' ? rec.fileType : '';
    const fileSize = typeof rec.fileSize === 'number' && Number.isFinite(rec.fileSize) ? rec.fileSize : undefined;
    const fileKind: FloorMapFileKind =
      rec.fileKind === 'image' || rec.fileKind === 'pdf' || rec.fileKind === 'excel' || rec.fileKind === 'other'
        ? rec.fileKind
        : detectFloorMapFileKind(fileName, fileType);
    const excelSheets = Array.isArray(rec.excelSheets)
      ? rec.excelSheets
          .filter((s): s is FloorMapSheetPreview => Boolean(s && typeof s === 'object' && Array.isArray((s as FloorMapSheetPreview).rows)))
          .map((s, idx) => ({
            name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : `Trang ${idx + 1}`,
            rows: s.rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : [])),
          }))
      : undefined;

    const pdfPageImages = Array.isArray(rec.pdfPageImages)
      ? rec.pdfPageImages.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : undefined;
    const pdfPageCount =
      typeof rec.pdfPageCount === 'number' && Number.isFinite(rec.pdfPageCount)
        ? rec.pdfPageCount
        : undefined;

    return {
      fileName,
      fileType,
      fileSize,
      fileKind,
      fileDataUrl: rec.fileDataUrl,
      ...(pdfPageImages && pdfPageImages.length > 0 ? { pdfPageImages } : {}),
      ...(pdfPageCount && pdfPageCount > 0 ? { pdfPageCount } : {}),
      ...(excelSheets && excelSheets.length > 0 ? { excelSheets } : {}),
      note,
      attachToLookup,
      skipped,
    };
  }

  // Tương thích ngược nếu dữ liệu cũ từng lưu ảnh trong customImageDataUrl
  if (typeof rec.customImageDataUrl === 'string' && rec.customImageDataUrl) {
    const isPng = rec.customImageDataUrl.startsWith('data:image/png');
    return {
      fileName: isPng ? 'so-do-phong-thi.png' : 'so-do-phong-thi.jpg',
      fileType: isPng ? 'image/png' : 'image/jpeg',
      fileKind: 'image',
      fileDataUrl: rec.customImageDataUrl,
      note,
      attachToLookup,
      skipped,
    };
  }

  return {
    note,
    attachToLookup,
    skipped,
  };
}
