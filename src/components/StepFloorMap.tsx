import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  SkipForward,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ExamState, FloorMapConfig } from '../types/exam';
import {
  detectFloorMapFileKind,
  formatFileSize,
  getFloorMapKindLabel,
  parseExcelFileForFloorMap,
  renderPdfDataToImages,
} from '../lib/floorMap';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onGoStep: (step: number) => void;
}

const LOCAL_STORAGE_WARN_BYTES = 3.5 * 1024 * 1024;
const IMAGE_COMPRESS_THRESHOLD_BYTES = 1.5 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Không thể đọc nội dung tệp.'));
    };
    reader.onerror = () => reject(new Error('Lỗi khi đọc tệp.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error('Không thể đọc dữ liệu bảng tính.'));
    };
    reader.onerror = () => reject(new Error('Lỗi khi đọc tệp bảng tính.'));
    reader.readAsArrayBuffer(file);
  });
}

function compressLargeImage(dataUrl: string, mime: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 2200;
      const scale = Math.min(1, maxW / Math.max(img.width || 1, 1));
      const w = Math.max(1, Math.round((img.width || 1) * scale));
      const h = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const outMime = mime === 'image/png' ? 'image/jpeg' : mime === 'image/webp' ? 'image/webp' : 'image/jpeg';
      resolve(canvas.toDataURL(outMime, 0.86));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export function StepFloorMap({ state, updateState, onNotify, onGoStep }: Props) {
  const fm = state.floorMap;
  const hasFile = Boolean(fm?.fileDataUrl || (fm?.excelSheets && fm.excelSheets.length > 0));
  const isSkipped = Boolean(fm?.skipped && !hasFile);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoConvertedRef = useRef<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [readingLabel, setReadingLabel] = useState('Đang đọc tệp sơ đồ phòng thi...');
  const [pdfRenderError, setPdfRenderError] = useState<string | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [showSkipConfirm, setShowSkipConfirm] = useState(false);

  // Tự động chuyển đổi nếu người dùng đã tải lên file PDF từ trước khi nâng cấp
  useEffect(() => {
    const key = fm?.fileKind === 'pdf' && fm.fileDataUrl && (!fm.pdfPageImages || fm.pdfPageImages.length === 0)
      ? `${fm.fileName || ''}:${fm.fileDataUrl.length}`
      : null;
    if (!key || autoConvertedRef.current === key || !fm?.fileDataUrl) return;
    autoConvertedRef.current = key;

    let cancelled = false;
    setIsReading(true);
    setReadingLabel('Đang chuyển đổi trang PDF sang ảnh hiển thị trực tiếp...');
    setPdfRenderError(null);

    renderPdfDataToImages(fm.fileDataUrl)
      .then(({ images, totalPages }) => {
        if (cancelled) return;
        if (images.length > 0) {
          updateState((prev) => ({
            ...prev,
            floorMap: {
              ...(prev.floorMap || {}),
              pdfPageImages: images,
              pdfPageCount: totalPages,
            },
          }));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setPdfRenderError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setIsReading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [fm?.fileKind, fm?.fileDataUrl, fm?.fileName, fm?.pdfPageImages, updateState]);

  useEffect(() => {
    setActiveSheetIdx(0);
  }, [fm?.fileName]);

  const handleSelectedFile = async (file: File) => {
    setIsReading(true);
    setReadingLabel('Đang đọc tệp sơ đồ phòng thi...');
    setPdfRenderError(null);
    try {
      const kind = detectFloorMapFileKind(file.name, file.type);
      let dataUrl = await readFileAsDataUrl(file);
      let outType = file.type || '';
      let excelSheets: FloorMapConfig['excelSheets'];
      let pdfPageImages: string[] | undefined;
      let pdfPageCount: number | undefined;

      if (kind === 'image' && file.size > IMAGE_COMPRESS_THRESHOLD_BYTES && file.type !== 'image/svg+xml' && file.type !== 'image/gif') {
        const compressed = await compressLargeImage(dataUrl, file.type);
        if (compressed.length < dataUrl.length) {
          dataUrl = compressed;
          const m = compressed.match(/^data:([^;]+);/i);
          if (m) outType = m[1];
        }
      }

      if (kind === 'pdf') {
        setReadingLabel('Đang chuyển đổi trang PDF sang ảnh hiển thị trực tiếp (tránh bị Chrome chặn)...');
        try {
          const buf = await readFileAsArrayBuffer(file);
          const rendered = await renderPdfDataToImages(buf);
          if (rendered.images.length > 0) {
            pdfPageImages = rendered.images;
            pdfPageCount = rendered.totalPages;
          }
        } catch (err) {
          setPdfRenderError(err instanceof Error ? err.message : String(err));
        }
      }

      if (kind === 'excel') {
        try {
          const buf = await readFileAsArrayBuffer(file);
          const sheets = parseExcelFileForFloorMap(buf);
          if (sheets.length > 0) excelSheets = sheets;
        } catch {
          // Vẫn giữ file gốc để đính kèm & tải về nếu không đọc được cấu trúc sheet
        }
      }

      const nextConfig: FloorMapConfig = {
        fileName: file.name,
        fileType: outType || file.type || 'application/octet-stream',
        fileSize: file.size,
        fileKind: kind,
        fileDataUrl: dataUrl,
        ...(pdfPageImages && pdfPageImages.length > 0 ? { pdfPageImages, pdfPageCount } : {}),
        ...(excelSheets && excelSheets.length > 0 ? { excelSheets } : {}),
        note: fm?.note || '',
        attachToLookup: true,
        skipped: false,
      };

      updateState((prev) => ({
        ...prev,
        floorMap: nextConfig,
      }));

      const approxTotalSize =
        dataUrl.length + (pdfPageImages ? pdfPageImages.reduce((s, x) => s + x.length, 0) : 0);

      if (approxTotalSize > LOCAL_STORAGE_WARN_BYTES * 1.3 || file.size > LOCAL_STORAGE_WARN_BYTES) {
        onNotify(
          `Đã tải lên "${file.name}" (${formatFileSize(file.size)}). Tệp khá lớn nên hãy xuất gói web ở Bước 9 để lưu đầy đủ khi cần dùng lại.`,
          'warning'
        );
      } else if (kind === 'pdf' && pdfPageImages && pdfPageImages.length > 0) {
        onNotify(
          `Đã tải lên PDF "${file.name}" và tự chuyển thành ${pdfPageImages.length} trang ảnh sắc nét (xem trực tiếp không bị chặn).`,
          'success'
        );
      } else {
        onNotify(`Đã tải lên sơ đồ phòng thi "${file.name}".`, 'success');
      }
    } catch (err) {
      onNotify(
        `Không thể đọc tệp sơ đồ: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setIsReading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void handleSelectedFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    void handleSelectedFile(file);
  };

  const handleRemoveFile = () => {
    updateState((prev) => ({
      ...prev,
      floorMap: {
        note: prev.floorMap?.note || '',
        attachToLookup: false,
        skipped: false,
      },
    }));
    onNotify('Đã xóa tệp sơ đồ phòng thi.', 'info');
  };

  const handleConfirmSkip = () => {
    updateState((prev) => ({
      ...prev,
      floorMap: {
        note: '',
        attachToLookup: false,
        skipped: true,
      },
    }));
    setShowSkipConfirm(false);
    onNotify('Đã xác nhận bỏ qua sơ đồ phòng thi (sẽ không đưa vào link tra cứu).', 'info');
    onGoStep(5);
  };

  const handleNext = () => {
    if (hasFile || isSkipped) {
      onGoStep(5);
      return;
    }
    setShowSkipConfirm(true);
  };

  const sheets = fm?.excelSheets || [];
  const activeSheet = sheets[Math.min(activeSheetIdx, Math.max(0, sheets.length - 1))];

  return (
    <div className="flex flex-col gap-5">
      {/* Thanh trên cùng */}
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Tải lên tệp sơ đồ phòng thi (PDF, ảnh, Excel hoặc bất kỳ định dạng nào) để hiển thị trực tiếp trong trang tra cứu học sinh &amp; giám thị. Bạn có thể bỏ qua nếu chưa cần.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onGoStep(3)} className="btn btn-sm">
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <button
            type="button"
            onClick={() => setShowSkipConfirm(true)}
            className="btn btn-sm"
          >
            <SkipForward className="h-4 w-4" />
            Bỏ qua
          </button>
          <button type="button" onClick={handleNext} className="btn btn-primary btn-sm">
            Tiếp tục: Quy tắc chia phòng
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Trạng thái đã bỏ qua */}
      {isSkipped && (
        <div className="rounded-xl border border-[#cbd5e1] bg-[#f8fafc] px-4 py-3 text-[13px] text-[#334155]">
          <strong className="text-[#0f172a]">Đã xác nhận bỏ qua sơ đồ phòng thi.</strong>{' '}
          Đường link tra cứu của học sinh và giáo viên sẽ không hiển thị mục sơ đồ phòng thi. Bạn có thể tải tệp lên bên dưới bất cứ lúc nào nếu muốn bổ sung lại.
        </div>
      )}

      {/* Vùng tải lên (chấp nhận tất cả định dạng) */}
      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            Tải lên sơ đồ phòng thi (mọi định dạng)
          </h3>
          {hasFile && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn btn-sm"
              >
                <Upload className="h-3.5 w-3.5" />
                Đổi tệp khác
              </button>
              <button
                type="button"
                onClick={handleRemoveFile}
                className="btn btn-sm text-[var(--danger)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xóa tệp
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4 p-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="*/*"
            className="hidden"
            onChange={handleFileChange}
          />

          {!hasFile ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
                isDragging
                  ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                  : 'border-[#cbd5e1] bg-[#f8fafc] hover:border-[var(--primary-line)] hover:bg-[#f0f7ff]'
              }`}
            >
              {isReading ? (
                <Loader2 className="h-10 w-10 animate-spin text-[var(--primary)]" />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)]">
                  <Upload className="h-7 w-7" />
                </div>
              )}
              <div>
                <div className="text-[15px] font-semibold text-[#0f172a]">
                  {isReading ? readingLabel : 'Nhấn để chọn tệp hoặc kéo thả sơ đồ phòng thi vào đây'}
                </div>
                <p className="mt-1 text-[12.5px] text-[#64748b]">
                  Hỗ trợ tất cả định dạng: PDF (tự chuyển thành ảnh sắc nét để không bị Chrome chặn), Hình ảnh (PNG, JPG, WebP, SVG...), Excel / CSV, Word hoặc tệp khác.
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="btn btn-primary btn-sm mt-1"
              >
                <Upload className="h-4 w-4" />
                Chọn tệp từ máy
              </button>
            </div>
          ) : (
            <>
              {/* Thông tin tệp đã tải lên */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#bfdbfe] bg-[#eff6ff] px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-[var(--primary)] shadow-sm">
                    {fm?.fileKind === 'image' ? (
                      <ImageIcon className="h-5 w-5" />
                    ) : fm?.fileKind === 'excel' ? (
                      <FileSpreadsheet className="h-5 w-5" />
                    ) : (
                      <FileText className="h-5 w-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-semibold text-[#0f172a]">
                      {fm?.fileName || 'so-do-phong-thi'}
                    </div>
                    <div className="text-[12px] text-[#475569]">
                      {getFloorMapKindLabel(fm?.fileKind, fm?.fileName)}
                      {fm?.fileSize ? ` · ${formatFileSize(fm.fileSize)}` : ''}
                      {' · Sẽ hiển thị trong link tra cứu học sinh & giám thị (→ Sơ đồ phòng thi)'}
                    </div>
                  </div>
                </div>
                {fm?.fileDataUrl && (
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={fm.fileDataUrl}
                      download={fm.fileName || 'so-do-phong-thi'}
                      className="btn btn-sm"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {fm.fileKind === 'pdf' ? 'Tải PDF gốc' : 'Tải về'}
                    </a>
                  </div>
                )}
              </div>

              {/* Xem trước trực tiếp theo đúng định dạng */}
              <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white">
                {fm?.fileKind === 'image' && fm.fileDataUrl && (
                  <div className="bg-[#f8fafc] p-3">
                    <img
                      src={fm.fileDataUrl}
                      alt={fm.fileName || 'Sơ đồ phòng thi'}
                      className="mx-auto max-h-[540px] w-full rounded-lg border border-[#e2e8f0] bg-white object-contain"
                    />
                  </div>
                )}

                {fm?.fileKind === 'pdf' && (
                  <div className="flex flex-col gap-3 bg-[#f8fafc] p-3">
                    {isReading ? (
                      <div className="flex flex-col items-center justify-center gap-2 py-12 text-[13px] text-[#475569]">
                        <Loader2 className="h-7 w-7 animate-spin text-[var(--primary)]" />
                        <span>{readingLabel}</span>
                      </div>
                    ) : fm.pdfPageImages && fm.pdfPageImages.length > 0 ? (
                      <>
                        {fm.pdfPageImages.map((src, idx) => (
                          <div key={idx} className="flex flex-col gap-1.5">
                            {fm.pdfPageImages && fm.pdfPageImages.length > 1 && (
                              <div className="text-[12px] font-semibold text-[#64748b]">
                                Trang {idx + 1} / {fm.pdfPageCount || fm.pdfPageImages.length}
                              </div>
                            )}
                            <img
                              src={src}
                              alt={`Sơ đồ phòng thi - Trang ${idx + 1}`}
                              className="mx-auto w-full rounded-lg border border-[#e2e8f0] bg-white object-contain shadow-sm"
                            />
                          </div>
                        ))}
                        {fm.pdfPageCount && fm.pdfPageCount > fm.pdfPageImages.length && (
                          <div className="text-center text-[12px] text-[#64748b]">
                            Đang hiển thị {fm.pdfPageImages.length} / {fm.pdfPageCount} trang đầu. Tệp PDF gốc đầy đủ vẫn có nút tải về ở trên.
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-[13px] text-[#475569]">
                        <FileText className="h-9 w-9 text-[var(--primary)]" />
                        <div className="font-medium text-[#0f172a]">
                          Chưa chuyển được xem trước cho tệp PDF này.
                        </div>
                        {pdfRenderError && (
                          <p className="max-w-lg text-[12px] text-[#b45309]">{pdfRenderError}</p>
                        )}
                        <p className="max-w-lg text-[12px] text-[#64748b]">
                          Tệp PDF gốc vẫn được giữ lại để tải xuống, hoặc bạn có thể chụp ảnh / xuất sang PNG, JPG để xem trực tiếp.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {fm?.fileKind === 'excel' && (
                  <div className="p-3">
                    {sheets.length > 0 && activeSheet ? (
                      <div className="flex flex-col gap-3">
                        {sheets.length > 1 && (
                          <div className="flex flex-wrap gap-1.5">
                            {sheets.map((sh, idx) => (
                              <button
                                key={`${sh.name}-${idx}`}
                                type="button"
                                onClick={() => setActiveSheetIdx(idx)}
                                className={`rounded-md border px-2.5 py-1 text-[12px] font-medium ${
                                  idx === activeSheetIdx
                                    ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                                    : 'border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#f8fafc]'
                                }`}
                              >
                                {sh.name}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="max-h-[460px] overflow-auto rounded-lg border border-[#cbd5e1]">
                          <table className="w-full border-collapse text-[12.5px]">
                            <tbody>
                              {activeSheet.rows.slice(0, 120).map((row, rIdx) => (
                                <tr
                                  key={rIdx}
                                  className={rIdx === 0 ? 'bg-[#eff6ff] font-semibold text-[#0f172a]' : 'odd:bg-white even:bg-[#f8fafc]'}
                                >
                                  {row.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className="border border-[#e2e8f0] px-2.5 py-1.5 whitespace-nowrap"
                                    >
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {activeSheet.rows.length > 120 && (
                          <div className="text-[12px] text-[#64748b]">
                            Đang hiển thị 120 dòng đầu (tệp gốc đầy đủ vẫn được đính kèm để tải xuống).
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-lg bg-[#f8fafc] px-4 py-6 text-center text-[13px] text-[#475569]">
                        Đã nhận tệp bảng tính. Trên website tra cứu, người xem có thể tải tệp gốc để mở xem chi tiết.
                      </div>
                    )}
                  </div>
                )}

                {fm?.fileKind === 'other' && (
                  <div className="flex flex-col items-center justify-center gap-3 bg-[#f8fafc] px-6 py-10 text-center">
                    <FileText className="h-10 w-10 text-[var(--primary)]" />
                    <div className="text-[13.5px] font-medium text-[#0f172a]">
                      Đã đính kèm tệp <strong>{fm.fileName}</strong>
                    </div>
                    <p className="max-w-lg text-[12.5px] text-[#64748b]">
                      Định dạng này không xem trước trực tiếp được trên trình duyệt, nhưng học sinh và giáo viên vẫn có thể bấm <strong>→ Sơ đồ phòng thi</strong> để mở/tải tệp về máy.
                    </p>
                  </div>
                )}
              </div>

              {/* Ghi chú tùy chọn */}
              <div className="form-group mb-0">
                <label>Ghi chú ngắn kèm theo sơ đồ (tùy chọn)</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="VD: Cổng chính vào thẳng Khu A, nhà xe học sinh ở bên trái..."
                  value={fm?.note || ''}
                  onChange={(e) =>
                    updateState((prev) => ({
                      ...prev,
                      floorMap: {
                        ...(prev.floorMap || {}),
                        note: e.target.value,
                      },
                    }))
                  }
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Thanh mũi tên chuyển bước dưới cùng */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button type="button" onClick={() => onGoStep(3)} className="btn">
          <ChevronLeft className="h-4 w-4" />
          Quay lại
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSkipConfirm(true)}
            className="btn"
          >
            <SkipForward className="h-4 w-4" />
            Bỏ qua sơ đồ phòng thi
          </button>
          <button type="button" onClick={handleNext} className="btn btn-primary">
            Tiếp tục: Quy tắc chia phòng &amp; ưu tiên
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Hộp xác nhận chính thức bỏ qua sơ đồ phòng thi */}
      {showSkipConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="skip-floormap-title"
          onClick={() => setShowSkipConfirm(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fef3c7] text-[#d97706]">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h4
                  id="skip-floormap-title"
                  className="text-[15.5px] font-bold text-[#0f172a]"
                >
                  Xác nhận bỏ qua sơ đồ phòng thi
                </h4>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#475569]">
                  Bạn xác nhận chính thức bỏ qua sơ đồ phòng thi để{' '}
                  <strong className="text-[#0f172a]">
                    không đưa vào đường link tra cứu
                  </strong>{' '}
                  của học sinh và giáo viên?
                </p>
                {hasFile && (
                  <p className="mt-1.5 text-[12.5px] text-[#b45309]">
                    Lưu ý: Tệp "{fm?.fileName}" đang tải lên sẽ bị gỡ khỏi gói tra cứu.
                  </p>
                )}
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSkipConfirm(false)}
                className="btn btn-sm"
              >
                Quay lại
              </button>
              <button
                type="button"
                onClick={handleConfirmSkip}
                className="btn btn-primary btn-sm"
              >
                Xác nhận bỏ qua
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
