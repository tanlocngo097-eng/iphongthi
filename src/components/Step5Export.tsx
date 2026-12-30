import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, FileDown, FileSpreadsheet, FileText, Loader2, Printer } from 'lucide-react';
import type { ExamState, Orientation, PaperSize } from '../types/exam';
import {
  REPORT_DEFS,
  buildReportHTML,
  exportReportExcel,
  exportReportPDF,
  exportReportWord,
  getExamDateRangeLabel,
  getExamDatesSorted,
  triggerNativePrint,
} from '../lib/exportEngine';
import { SIGNER_ROLE_PRESETS } from '../lib/storage';
import { SubjectRoomPlansPanel } from './SubjectRoomPlansPanel';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onGoStep?: (step: number) => void;
}

export function Step5Export({
  state,
  updateState,
  onNotify,
  onGoStep,
}: Props) {
  const [exportingPdf, setExportingPdf] = useState(false);

  const cfg = state.exportConfig;
  const meta = state.meta;
  const activeRooms = useMemo(
    () => state.rooms.filter((r) => (r.studentIds?.length || 0) > 0),
    [state.rooms]
  );
  const plans = state.subjectRoomPlans || [];
  const hasPlans = plans.length > 0;
  const scopeGrade = cfg.scopeGrade || 'ALL';
  const scopeSubject = cfg.scopeSubject || 'ALL';
  const isRoomScopedReport = ['room_list', 'submission_form', 'seating_chart'].includes(
    cfg.reportType
  );

  const availableGrades = useMemo(() => {
    const set = new Set<string>();
    plans.forEach((p) => set.add(p.grade));
    return ['10', '11', '12'].filter((g) => set.has(g));
  }, [plans]);

  const availableSubjects = useMemo(() => {
    const filtered =
      scopeGrade === 'ALL' ? plans : plans.filter((p) => p.grade === scopeGrade);
    const seen = new Set<string>();
    const list: string[] = [];
    filtered.forEach((p) => {
      if (!seen.has(p.subject)) {
        seen.add(p.subject);
        list.push(p.subject);
      }
    });
    return list;
  }, [plans, scopeGrade]);

  const filteredPlans = useMemo(
    () =>
      plans.filter(
        (p) =>
          (scopeGrade === 'ALL' || p.grade === scopeGrade) &&
          (scopeSubject === 'ALL' || p.subject === scopeSubject)
      ),
    [plans, scopeGrade, scopeSubject]
  );

  const totalMatchingSheets = useMemo(() => {
    if (!hasPlans) return activeRooms.length;
    if (cfg.scopeRoomId !== 'ALL') return 1;
    return filteredPlans.reduce(
      (sum, p) => sum + (p.rooms || []).filter((rm) => (rm.studentIds?.length || 0) > 0).length,
      0
    );
  }, [hasPlans, activeRooms.length, filteredPlans, cfg.scopeRoomId]);

  const totalAllPlanRooms = useMemo(
    () =>
      plans.reduce(
        (sum, p) => sum + (p.rooms || []).filter((rm) => (rm.studentIds?.length || 0) > 0).length,
        0
      ),
    [plans]
  );

  const examDates = useMemo(() => getExamDatesSorted(state), [state.autoSchedule]);
  const derivedExamDateRange = useMemo(() => getExamDateRangeLabel(state), [state]);
  const previewHtml = useMemo(() => buildReportHTML(state), [state]);

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const filename = await exportReportPDF(state);
      onNotify(`Đã xuất thành công file ${filename}.`, 'success');
    } catch (err) {
      onNotify(
        `Không thể tạo PDF trực tiếp: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportWord = () => {
    try {
      const filename = exportReportWord(state);
      onNotify(`Đã xuất file ${filename}. Mở bằng Word để chỉnh sửa hoặc in.`, 'success');
    } catch (err) {
      onNotify(
        `Không thể xuất Word: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  };

  const handleExportExcel = () => {
    try {
      const filename = exportReportExcel(state);
      onNotify(`Đã xuất file Excel ${filename}.`, 'success');
    } catch (err) {
      onNotify(
        `Không thể xuất Excel: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  };

  const updateMeta = (key: keyof ExamState['meta'], value: string) => {
    updateState((prev) => ({
      ...prev,
      meta: { ...prev.meta, [key]: value },
    }));
  };

  const currentPresetIdx = SIGNER_ROLE_PRESETS.findIndex(
    (p) =>
      p.title.trim().toUpperCase() === (meta.signerTitle || '').trim().toUpperCase() &&
      p.subTitle.trim().toUpperCase() === (meta.signerSubTitle || '').trim().toUpperCase()
  );
  const rolePresetValue = currentPresetIdx >= 0 ? String(currentPresetIdx) : 'custom';

  return (
    <div className="flex flex-col gap-5">
      {/* Action strip với nút Xuất PDF riêng cạnh Word/Excel */}
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Chuẩn khổ A4/A3, tự ngắt trang từng phòng/lớp, đầy đủ chân trang hệ thống và chữ ký.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onGoStep && (
            <button
              type="button"
              onClick={() => onGoStep(7)}
              className="btn btn-sm"
            >
              <ChevronLeft className="h-4 w-4" />
              Quay lại
            </button>
          )}
          <button
            type="button"
            id="btn-export-pdf"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            className="btn btn-primary btn-sm"
          >
            {exportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileDown className="h-3.5 w-3.5" />
            )}
            {exportingPdf ? 'Đang xuất PDF...' : 'Xuất PDF (.pdf)'}
          </button>
          <button
            type="button"
            onClick={handleExportWord}
            className="btn btn-soft btn-sm"
          >
            <FileText className="h-3.5 w-3.5" />
            Xuất Word (.doc)
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="btn btn-accent btn-sm"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Xuất Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => triggerNativePrint(state)}
            className="btn btn-sm"
          >
            <Printer className="h-3.5 w-3.5" />
            In ({cfg.paperSize})
          </button>
          {onGoStep && (
            <button
              type="button"
              onClick={() => onGoStep(9)}
              className="btn btn-soft btn-sm"
            >
              Tiếp tục: Sinh link tra cứu
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Vertical single-column flow */}
      <div className="flex flex-col gap-5">
        {/* 1. Chọn biểu mẫu */}
        <div className="card">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              1. Chọn biểu mẫu in ấn
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
            {REPORT_DEFS.map((def) => {
              const active = cfg.reportType === def.id;
              return (
                <button
                  key={def.id}
                  type="button"
                  onClick={() =>
                    updateState((prev) => ({
                      ...prev,
                      exportConfig: {
                        ...prev.exportConfig,
                        reportType: def.id,
                        orientation: def.defaultOrient,
                        scopeGrade: 'ALL',
                        scopeSubject: 'ALL',
                        scopeRoomId: 'ALL',
                      },
                    }))
                  }
                  className={`flex w-full flex-col rounded-md border px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                      : 'border-[var(--border)] bg-white text-[#0f172a] hover:bg-[#f4f7fb]'
                  }`}
                >
                  <span className="text-[12.5px] font-semibold leading-snug">{def.title}</span>
                  <span
                    className={`mt-0.5 text-[11px] leading-snug ${
                      active ? 'text-white/80' : 'text-[#64748b]'
                    }`}
                  >
                    {def.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Khổ giấy & Phạm vi */}
        <div className="card">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              2. Khổ giấy &amp; Phạm vi in
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="form-group mb-0">
              <label>Khổ giấy</label>
              <select
                className="form-control form-control-sm"
                value={cfg.paperSize}
                onChange={(e) =>
                  updateState((prev) => ({
                    ...prev,
                    exportConfig: {
                      ...prev.exportConfig,
                      paperSize: e.target.value as PaperSize,
                    },
                  }))
                }
              >
                <option value="A4">Khổ A4</option>
                <option value="A3">Khổ A3</option>
              </select>
            </div>
            <div className="form-group mb-0">
              <label>Hướng trang</label>
              <select
                className="form-control form-control-sm"
                value={cfg.orientation}
                onChange={(e) =>
                  updateState((prev) => ({
                    ...prev,
                    exportConfig: {
                      ...prev.exportConfig,
                      orientation: e.target.value as Orientation,
                    },
                  }))
                }
              >
                <option value="portrait">Dọc (Portrait)</option>
                <option value="landscape">Ngang (Landscape)</option>
              </select>
            </div>

            {isRoomScopedReport && hasPlans && (
              <>
                <div className="form-group mb-0">
                  <label>Khối</label>
                  <select
                    className="form-control form-control-sm"
                    value={scopeGrade}
                    onChange={(e) =>
                      updateState((prev) => ({
                        ...prev,
                        exportConfig: {
                          ...prev.exportConfig,
                          scopeGrade: e.target.value,
                          scopeSubject: 'ALL',
                          scopeRoomId: 'ALL',
                        },
                      }))
                    }
                  >
                    <option value="ALL">Tất cả khối ({totalAllPlanRooms} tờ)</option>
                    {availableGrades.map((g) => {
                      const gCount = plans
                        .filter((p) => p.grade === g)
                        .reduce(
                          (sum, p) =>
                            sum +
                            (p.rooms || []).filter((rm) => (rm.studentIds?.length || 0) > 0)
                              .length,
                          0
                        );
                      return (
                        <option key={g} value={g}>
                          Khối {g} ({gCount} tờ)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="form-group mb-0">
                  <label>Môn thi</label>
                  <select
                    className="form-control form-control-sm"
                    value={scopeSubject}
                    onChange={(e) =>
                      updateState((prev) => ({
                        ...prev,
                        exportConfig: {
                          ...prev.exportConfig,
                          scopeSubject: e.target.value,
                          scopeRoomId: 'ALL',
                        },
                      }))
                    }
                  >
                    <option value="ALL">Tất cả môn</option>
                    {availableSubjects.map((subj) => {
                      const sCount = plans
                        .filter(
                          (p) =>
                            (scopeGrade === 'ALL' || p.grade === scopeGrade) &&
                            p.subject === subj
                        )
                        .reduce(
                          (sum, p) =>
                            sum +
                            (p.rooms || []).filter((rm) => (rm.studentIds?.length || 0) > 0)
                              .length,
                          0
                        );
                      return (
                        <option key={subj} value={subj}>
                          {subj} ({sCount} phòng)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="form-group mb-0">
                  <label>Phòng ({totalMatchingSheets} tờ)</label>
                  <select
                    className="form-control form-control-sm"
                    value={cfg.scopeRoomId}
                    onChange={(e) =>
                      updateState((prev) => ({
                        ...prev,
                        exportConfig: { ...prev.exportConfig, scopeRoomId: e.target.value },
                      }))
                    }
                  >
                    <option value="ALL">
                      Tất cả (
                      {filteredPlans.reduce(
                        (s, p) =>
                          s +
                          (p.rooms || []).filter((rm) => (rm.studentIds?.length || 0) > 0).length,
                        0
                      )}{' '}
                      tờ)
                    </option>
                    {filteredPlans.map((plan) => (
                      <optgroup key={plan.id} label={`${plan.subject} — Khối ${plan.grade}`}>
                        {(plan.rooms || [])
                          .filter((rm) => (rm.studentIds?.length || 0) > 0)
                          .map((rm) => (
                            <option key={rm.id} value={rm.id}>
                              {plan.subject} · K{plan.grade} · {rm.roomName} ({rm.studentIds.length} TS)
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </>
            )}

            {isRoomScopedReport && !hasPlans && (
              <div className="form-group mb-0">
                <label>Chọn phòng xuất</label>
                <select
                  className="form-control form-control-sm"
                  value={cfg.scopeRoomId}
                  onChange={(e) =>
                    updateState((prev) => ({
                      ...prev,
                      exportConfig: { ...prev.exportConfig, scopeRoomId: e.target.value },
                    }))
                  }
                >
                  <option value="ALL">Tất cả các phòng ({activeRooms.length})</option>
                  {activeRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      Chỉ {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* 3. Tiêu đề & Thông tin ký tên (Người lập bảng + Hiệu trưởng / Ký thay) */}
        <div className="card">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              3. Tiêu đề văn bản &amp; Thông tin ký tên
            </h3>
            <span className="text-[12px] text-[#64748b]">
              Tự động lưu &amp; đồng bộ trên PDF, Word, Excel và JSON
            </span>
          </div>
          <div className="p-3.5">
            <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              <div className="form-group">
                <label>Sở GD&amp;ĐT</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={meta.department}
                  onChange={(e) => updateMeta('department', e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>Tên trường</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={meta.school}
                  onChange={(e) => updateMeta('school', e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>Tên kỳ thi</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={meta.examName}
                  onChange={(e) => updateMeta('examName', e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>Năm học</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={meta.schoolYear}
                  onChange={(e) => updateMeta('schoolYear', e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>
                  Thời gian thi (theo lịch)
                </label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={derivedExamDateRange}
                  readOnly={examDates.length > 0}
                  onChange={(e) => updateMeta('examDate', e.target.value)}
                  placeholder="VD: 26/12/2026 – 31/12/2026"
                />
                {examDates.length > 0 ? (
                  <p className="mt-1 text-[11.5px] leading-snug text-[#475569]">
                    {examDates.length > 1 ? (
                      <>
                        Tự đồng bộ {examDates.length} ngày:{' '}
                        <span className="font-medium text-[var(--primary)]">
                          {examDates.map((d) => d.slice(0, 5)).join(', ')}
                        </span>{' '}
                        (mỗi môn hiển thị đúng ngày riêng).
                      </>
                    ) : (
                      <>Tự đồng bộ từ lịch thi (sửa ngày tại Bước 3 hoặc Bước 7).</>
                    )}
                  </p>
                ) : null}
              </div>
              <div className="form-group">
                <label>Địa điểm ký</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={meta.location}
                  onChange={(e) => updateMeta('location', e.target.value)}
                />
              </div>
            </div>

            <div className="mt-2 border-t border-[var(--border)] pt-3">
              <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                <div className="form-group">
                  <label htmlFor="meta-signer-preset">Chọn chức vụ ký duyệt</label>
                  <select
                    id="meta-signer-preset"
                    className="form-control form-control-sm"
                    value={rolePresetValue}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'custom') return;
                      const preset = SIGNER_ROLE_PRESETS[Number.parseInt(val, 10)];
                      if (!preset) return;
                      updateState((prev) => ({
                        ...prev,
                        meta: {
                          ...prev.meta,
                          signerTitle: preset.title,
                          signerSubTitle: preset.subTitle,
                        },
                      }));
                    }}
                  >
                    {SIGNER_ROLE_PRESETS.map((p, i) => (
                      <option key={p.label} value={String(i)}>
                        {p.label}
                      </option>
                    ))}
                    <option value="custom">Tùy chỉnh (VD: Ký thay Hiệu trưởng)</option>
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="meta-signer-title">Dòng chức danh chính</label>
                  <input
                    id="meta-signer-title"
                    type="text"
                    className="form-control form-control-sm"
                    value={meta.signerTitle}
                    onChange={(e) => updateMeta('signerTitle', e.target.value)}
                    placeholder="VD: HIỆU TRƯỞNG hoặc KT. HIỆU TRƯỞNG"
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="meta-signer-subtitle">Dòng chức danh phụ (tùy chọn)</label>
                  <input
                    id="meta-signer-subtitle"
                    type="text"
                    className="form-control form-control-sm"
                    value={meta.signerSubTitle || ''}
                    onChange={(e) => updateMeta('signerSubTitle', e.target.value)}
                    placeholder="VD: PHÓ HIỆU TRƯỞNG (ký thay hiệu trưởng)"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2">
                <div className="form-group mb-0">
                  <label htmlFor="meta-preparer-name">Họ tên Người lập bảng</label>
                  <input
                    id="meta-preparer-name"
                    type="text"
                    className="form-control form-control-sm"
                    value={meta.preparerName}
                    onChange={(e) => updateMeta('preparerName', e.target.value)}
                    placeholder="Nhập họ tên người lập bảng..."
                  />
                </div>
                <div className="form-group mb-0">
                  <label htmlFor="meta-signer-name">Họ tên Hiệu trưởng / Người ký duyệt</label>
                  <input
                    id="meta-signer-name"
                    type="text"
                    className="form-control form-control-sm"
                    value={meta.signerName}
                    onChange={(e) => updateMeta('signerName', e.target.value)}
                    placeholder="Nhập họ tên Hiệu trưởng hoặc người ký thay..."
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 4. Xem trước bản in full-width */}
        <div className="card min-w-0">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              4. Xem trước bản in ({cfg.paperSize} ·{' '}
              {cfg.orientation === 'landscape' ? 'Ngang' : 'Dọc'})
            </h3>
            <span className="text-[12px] text-[#64748b]">
              Tự ngắt trang riêng từng phòng / lớp khi in &amp; xuất PDF
            </span>
          </div>

          <div className="max-h-[78vh] overflow-auto bg-[#dce3ec] p-4">
            <div
              className="export-preview-canvas"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          </div>
        </div>

        {/* 5. Danh sách dự thi theo Khối -> Môn thi -> Phòng (A4 niêm yết) */}
        <SubjectRoomPlansPanel
          state={state}
          updateState={updateState}
          defaultMaxPerRoom={state.roomConfig.maxPerRoom || 24}
          defaultFloor1={2}
          onNotify={onNotify}
        />

        {/* Chuyển sang Bước 9: Sinh link tra cứu */}
        <div className="flex items-center justify-between pt-1">
          {onGoStep ? (
            <button type="button" onClick={() => onGoStep(7)} className="btn">
              <ChevronLeft className="h-4 w-4" />
              Quay lại
            </button>
          ) : (
            <span />
          )}
          {onGoStep && (
            <button
              type="button"
              onClick={() => onGoStep(9)}
              className="btn btn-primary shrink-0 whitespace-nowrap"
            >
              Tiếp tục: Sinh link tra cứu
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
