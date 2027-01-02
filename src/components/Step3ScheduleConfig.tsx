import { useMemo, useRef, type ChangeEvent } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, RotateCcw } from 'lucide-react';
import type { AutoScheduleConfig, ExamState, GradeKey, SessionPeriod } from '../types/exam';
import {
  ALL_MANAGED_SUBJECTS,
  DEFAULT_SUBJECT_DURATIONS,
  createDefaultAutoScheduleConfig,
  getDetectedNoteForeignLanguagesFromStudents,
  getSubjectDisplayShort,
  isoToDisplayDate,
  makeDeptExamKey,
} from '../lib/subjectRooms';
import {
  DEFAULT_GRADE_SHIFTS,
  resizeLogoFileToDataUrl,
  sanitizeLogoDataUrl,
} from '../lib/storage';
import { stripAccents } from '../lib/utils';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onGoStep: (step: number) => void;
}

export function Step3ScheduleConfig({ state, updateState, onNotify, onGoStep }: Props) {
  const cfg = state.roomConfig;
  const meta = state.meta;
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const gradeShifts = useMemo(
    () => ({
      ...DEFAULT_GRADE_SHIFTS,
      ...(cfg.gradeShifts || {}),
    }),
    [cfg.gradeShifts]
  );

  const schedCfg: AutoScheduleConfig = useMemo(() => {
    const base = createDefaultAutoScheduleConfig(cfg.availableRoomCount || 24);
    return {
      ...base,
      ...(state.autoScheduleConfig || {}),
      availableRooms: cfg.availableRoomCount || state.autoScheduleConfig?.availableRooms || 24,
      subjectDurations: {
        ...DEFAULT_SUBJECT_DURATIONS,
        ...(state.autoScheduleConfig?.subjectDurations || {}),
      },
    };
  }, [state.autoScheduleConfig, cfg.availableRoomCount]);

  const patchRoomConfig = (patch: Partial<ExamState['roomConfig']>) => {
    updateState((prev) => ({
      ...prev,
      roomConfig: {
        ...prev.roomConfig,
        ...patch,
      },
    }));
  };

  const patchSchedConfig = (patch: Partial<AutoScheduleConfig>) => {
    updateState((prev) => {
      const nextSched = {
        ...schedCfg,
        ...patch,
      };
      let nextMeta = prev.meta;
      if (patch.startDate !== undefined || patch.endDate !== undefined) {
        const sLabel = isoToDisplayDate(nextSched.startDate);
        const eLabel = isoToDisplayDate(nextSched.endDate);
        const rangeLabel =
          sLabel && eLabel ? (sLabel === eLabel ? sLabel : `${sLabel} – ${eLabel}`) : sLabel || eLabel;
        if (rangeLabel) {
          nextMeta = { ...prev.meta, examDate: rangeLabel };
        }
      }
      return {
        ...prev,
        meta: nextMeta,
        autoScheduleConfig: nextSched,
      };
    });
  };

  const deptExamKeys = useMemo(() => schedCfg.deptExamKeys || [], [schedCfg.deptExamKeys]);

  const customSubjects = useMemo(() => state.customSubjects || [], [state.customSubjects]);
  const customSubjectsNormSet = useMemo(
    () => new Set(customSubjects.map((s) => stripAccents(s))),
    [customSubjects]
  );
  const detectedNoteLangs = useMemo(
    () => getDetectedNoteForeignLanguagesFromStudents(state.students, customSubjects),
    [state.students, customSubjects]
  );
  const managedSubjectsList = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const pushUnique = (name: string) => {
      const clean = String(name || '').trim();
      if (!clean) return;
      const key = stripAccents(clean);
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    ALL_MANAGED_SUBJECTS.forEach(pushUnique);
    customSubjects.forEach(pushUnique);
    detectedNoteLangs.forEach(pushUnique);
    return list;
  }, [customSubjects, detectedNoteLangs]);
  const baseSubjectsNormSet = useMemo(
    () => new Set(ALL_MANAGED_SUBJECTS.map((s) => stripAccents(s))),
    []
  );
  const subjectGroups = useMemo(() => {
    const mid = Math.ceil(managedSubjectsList.length / 2);
    return [managedSubjectsList.slice(0, mid), managedSubjectsList.slice(mid)];
  }, [managedSubjectsList]);

  const toggleDeptExam = (grade: GradeKey, subject: string) => {
    const key = makeDeptExamKey(grade, subject);
    const has = deptExamKeys.includes(key);
    const nextKeys = has
      ? deptExamKeys.filter((k) => k !== key)
      : [...deptExamKeys, key];
    const nextSet = new Set(nextKeys);

    updateState((prev) => ({
      ...prev,
      autoScheduleConfig: {
        ...schedCfg,
        deptExamKeys: nextKeys,
      },
      autoSchedule: Array.isArray(prev.autoSchedule)
        ? prev.autoSchedule.map((entry) =>
            entry.grade === grade && entry.subject === subject
              ? { ...entry, note: nextSet.has(key) ? 'Đề Sở' : 'Đề trường' }
              : entry
          )
        : prev.autoSchedule,
    }));
  };

  const setShiftRange = (
    period: SessionPeriod,
    grade: GradeKey,
    field: 'from' | 'to',
    rawValue: string
  ) => {
    const parsed = rawValue.trim() === '' ? undefined : Math.max(1, Number.parseInt(rawValue, 10) || 1);
    updateState((prev) => {
      const curRanges = prev.roomConfig.shiftRoomRanges || {};
      const curPeriod = curRanges[period] || {};
      const curGrade = curPeriod[grade] || {};
      return {
        ...prev,
        roomConfig: {
          ...prev.roomConfig,
          shiftRoomRanges: {
            ...curRanges,
            [period]: {
              ...curPeriod,
              [grade]: {
                ...curGrade,
                [field]: parsed,
              },
            },
          },
        },
      };
    });
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('Vui lòng chọn tệp ảnh (.png, .jpg, .webp, .svg).', 'warning');
      return;
    }
    resizeLogoFileToDataUrl(file)
      .then((dataUrl) => {
        updateState((prev) => ({
          ...prev,
          meta: { ...prev.meta, schoolLogoDataUrl: dataUrl },
        }));
        onNotify('Đã cập nhật logo trường (tối ưu tối đa 160×160px).', 'success');
      })
      .catch(() => {
        onNotify('Không đọc được ảnh logo. Hãy thử tệp PNG hoặc JPG khác.', 'error');
      });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Thiết lập tổng số phòng khả dụng, ca thi/khoảng phòng theo khối, khoảng ngày thi và thời lượng làm bài từng môn.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onGoStep(2)} className="btn btn-sm">
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <button type="button" onClick={() => onGoStep(4)} className="btn btn-primary btn-sm">
            Tiếp tục: Sơ đồ phòng thi
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 1. Tổng số phòng khả dụng & sĩ số */}
      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            1. Tổng số phòng khả dụng &amp; Thông tin kỳ thi
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-3.5 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="form-group mb-0">
            <label>Tổng số phòng khả dụng / ca</label>
            <input
              type="number"
              min={1}
              max={200}
              className="form-control form-control-sm tabular-nums"
              value={cfg.availableRoomCount || 24}
              onChange={(e) => {
                const v = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                patchRoomConfig({ availableRoomCount: v });
                patchSchedConfig({ availableRooms: v });
              }}
            />
          </div>
          <div className="form-group mb-0">
            <label>Sĩ số tối đa / phòng</label>
            <input
              type="number"
              min={4}
              max={100}
              className="form-control form-control-sm tabular-nums"
              value={cfg.maxPerRoom || 24}
              onChange={(e) =>
                patchRoomConfig({
                  maxPerRoom: Math.max(4, Math.min(100, Number.parseInt(e.target.value, 10) || 24)),
                })
              }
            />
          </div>
          <div className="form-group mb-0">
            <label>Tên kỳ thi</label>
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="vd: KIỂM TRA CUỐI KỲ I"
              value={meta.examName}
              onChange={(e) =>
                updateState((prev) => ({
                  ...prev,
                  meta: { ...prev.meta, examName: e.target.value },
                }))
              }
            />
          </div>
          <div className="form-group mb-0">
            <label>Trường &amp; Logo</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                className="form-control form-control-sm flex-1"
                placeholder="vd: TRƯỜNG THPT ..."
                value={meta.school}
                onChange={(e) =>
                  updateState((prev) => ({
                    ...prev,
                    meta: { ...prev.meta, school: e.target.value },
                  }))
                }
              />
              {(() => {
                const customLogo = sanitizeLogoDataUrl(meta.schoolLogoDataUrl);
                if (customLogo) {
                  return (
                    <>
                      <img
                        src={customLogo}
                        alt="Logo trường"
                        className="h-8 w-8 shrink-0 rounded border border-[var(--border)] bg-white object-contain"
                      />
                      <button
                        type="button"
                        className="btn btn-sm px-2"
                        title="Đổi logo trường"
                        aria-label="Đổi logo trường"
                        onClick={() => logoInputRef.current?.click()}
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm px-2"
                        title="Xóa logo trường"
                        aria-label="Xóa logo trường"
                        onClick={() =>
                          updateState((prev) => ({
                            ...prev,
                            meta: { ...prev.meta, schoolLogoDataUrl: '' },
                          }))
                        }
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    </>
                  );
                }
                return (
                  <button
                    type="button"
                    className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded border border-dashed border-[#94a3b8] bg-[#f8fafc] text-[#64748b] transition-colors hover:border-[var(--primary)] hover:bg-[#eff6ff] hover:text-[var(--primary)]"
                    title="Tải logo trường"
                    aria-label="Tải logo trường"
                    onClick={() => logoInputRef.current?.click()}
                  >
                    <ImagePlus className="h-4 w-4" />
                  </button>
                );
              })()}
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleLogoUpload}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 2. Ca thi theo khối & khoảng phòng theo ca */}
      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            2. Ca thi cho Khối 10, 11, 12 &amp; Khoảng phòng theo ca
          </h3>
          <span className="text-[12px] text-[#64748b]">Để trống khoảng phòng = hệ thống tự chia</span>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th className="w-28">Khối</th>
                <th className="w-40">Ca thi mặc định</th>
                <th>Buổi Sáng (từ phòng – đến phòng)</th>
                <th>Buổi Chiều (từ phòng – đến phòng)</th>
              </tr>
            </thead>
            <tbody>
              {(['10', '11', '12'] as GradeKey[]).map((grade) => {
                const morning = cfg.shiftRoomRanges?.Sáng?.[grade];
                const afternoon = cfg.shiftRoomRanges?.Chiều?.[grade];
                return (
                  <tr key={grade}>
                    <td className="font-semibold text-[var(--primary)]">Khối {grade}</td>
                    <td>
                      <select
                        className="form-control form-control-sm"
                        value={gradeShifts[grade]}
                        onChange={(e) =>
                          patchRoomConfig({
                            gradeShifts: {
                              ...gradeShifts,
                              [grade]: e.target.value as SessionPeriod,
                            },
                          })
                        }
                      >
                        <option value="Sáng">Ca Sáng</option>
                        <option value="Chiều">Ca Chiều</option>
                      </select>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          placeholder="Tự chia"
                          className="form-control form-control-sm w-24 tabular-nums"
                          value={morning?.from ?? ''}
                          onChange={(e) => setShiftRange('Sáng', grade, 'from', e.target.value)}
                        />
                        <span className="text-[#64748b]">–</span>
                        <input
                          type="number"
                          min={1}
                          placeholder="Tự chia"
                          className="form-control form-control-sm w-24 tabular-nums"
                          value={morning?.to ?? ''}
                          onChange={(e) => setShiftRange('Sáng', grade, 'to', e.target.value)}
                        />
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          placeholder="Tự chia"
                          className="form-control form-control-sm w-24 tabular-nums"
                          value={afternoon?.from ?? ''}
                          onChange={(e) => setShiftRange('Chiều', grade, 'from', e.target.value)}
                        />
                        <span className="text-[#64748b]">–</span>
                        <input
                          type="number"
                          min={1}
                          placeholder="Tự chia"
                          className="form-control form-control-sm w-24 tabular-nums"
                          value={afternoon?.to ?? ''}
                          onChange={(e) => setShiftRange('Chiều', grade, 'to', e.target.value)}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Khoảng thời gian thi, thời lượng & nguồn đề (Đề Sở / Đề trường) */}
      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            3. Khoảng thời gian thi, Thời lượng &amp; Nguồn đề (Đề Sở / Đề trường)
          </h3>
        </div>
        <div className="flex flex-col gap-4 p-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="form-group mb-0">
              <label className="flex items-center justify-between gap-2">
                <span>Từ ngày</span>
                <span className="font-mono text-[11px] font-normal text-[#64748b]">
                  {isoToDisplayDate(schedCfg.startDate)}
                </span>
              </label>
              <input
                type="date"
                className="form-control form-control-sm"
                value={schedCfg.startDate}
                onChange={(e) => patchSchedConfig({ startDate: e.target.value })}
              />
            </div>
            <div className="form-group mb-0">
              <label className="flex items-center justify-between gap-2">
                <span>Đến ngày</span>
                <span className="font-mono text-[11px] font-normal text-[#64748b]">
                  {isoToDisplayDate(schedCfg.endDate)}
                </span>
              </label>
              <input
                type="date"
                className="form-control form-control-sm"
                value={schedCfg.endDate}
                onChange={(e) => patchSchedConfig({ endDate: e.target.value })}
              />
            </div>
            <div className="form-group mb-0">
              <label>Số ca Sáng / ngày</label>
              <input
                type="number"
                min={1}
                max={4}
                className="form-control form-control-sm tabular-nums"
                value={schedCfg.morningSlots}
                onChange={(e) =>
                  patchSchedConfig({
                    morningSlots: Math.max(1, Math.min(4, Number.parseInt(e.target.value, 10) || 2)),
                  })
                }
              />
            </div>
            <div className="form-group mb-0">
              <label>Số ca Chiều / ngày</label>
              <input
                type="number"
                min={0}
                max={4}
                className="form-control form-control-sm tabular-nums"
                value={schedCfg.afternoonSlots}
                onChange={(e) =>
                  patchSchedConfig({
                    afternoonSlots: Math.max(0, Math.min(4, Number.parseInt(e.target.value, 10) || 2)),
                  })
                }
              />
            </div>
            <div className="form-group mb-0">
              <label>Tối đa môn / ngày / khối</label>
              <input
                type="number"
                min={1}
                max={5}
                className="form-control form-control-sm tabular-nums"
                value={schedCfg.maxSubjectsPerDayPerGrade}
                onChange={(e) =>
                  patchSchedConfig({
                    maxSubjectsPerDayPerGrade: Math.max(
                      1,
                      Math.min(5, Number.parseInt(e.target.value, 10) || 2)
                    ),
                  })
                }
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label className="flex w-fit cursor-pointer items-center gap-2 rounded-md border border-[var(--border)] bg-[#f8fafc] px-3 py-2 text-[13px] font-medium text-[#0f172a]">
              <input
                type="checkbox"
                checked={schedCfg.skipSundays !== false}
                onChange={(e) => patchSchedConfig({ skipSundays: e.target.checked })}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>Không xếp lịch thi vào Chủ Nhật (tự nhảy ngày, ví dụ 26/12 → 28/12)</span>
            </label>

            <label className="flex w-fit cursor-pointer items-start gap-2 rounded-md border border-[var(--border)] bg-[#f8fafc] px-3 py-2 text-[13px] font-medium text-[#0f172a]">
              <input
                type="checkbox"
                checked={Boolean(schedCfg.separateNoteLanguageSchedule)}
                onChange={(e) =>
                  patchSchedConfig({ separateNoteLanguageSchedule: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
              />
              <span className="flex flex-col gap-0.5">
                <span>
                  Tách lịch thi riêng cho ngoại ngữ ghi trong Ghi chú (không trùng giờ Tiếng Anh)
                </span>
                <span className="text-[12px] font-normal text-[#64748b]">
                  Khi tắt (mặc định): thi cùng buổi với Tiếng Anh và đánh số phòng nối tiếp (vd: Anh 01–20 → Pháp 21). Khi bật: xếp sang khung giờ riêng không trùng Tiếng Anh và đánh số từ Phòng 01.
                </span>
              </span>
            </label>
          </div>

          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {subjectGroups.map((group, gIdx) => (
                  <div
                    key={gIdx}
                    className="overflow-x-auto rounded-md border border-[var(--border)] bg-white"
                  >
                    <table className="w-full border-collapse text-[12.5px]">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[#f8fafc] text-[#334155]">
                          <th className="px-2.5 py-2 text-left font-semibold">Môn kiểm tra</th>
                          <th className="w-20 px-2 py-2 text-center font-semibold">Phút</th>
                          <th className="w-16 px-1.5 py-2 text-center font-semibold" title="Tick nếu Khối 10 thi Đề Sở">
                            Sở K10
                          </th>
                          <th className="w-16 px-1.5 py-2 text-center font-semibold" title="Tick nếu Khối 11 thi Đề Sở">
                            Sở K11
                          </th>
                          <th className="w-16 px-1.5 py-2 text-center font-semibold" title="Tick nếu Khối 12 thi Đề Sở">
                            Sở K12
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.map((subj) => {
                          const norm = stripAccents(subj);
                          const isCustom = customSubjectsNormSet.has(norm);
                          const isNoteOnly = !isCustom && !baseSubjectsNormSet.has(norm);
                          return (
                          <tr
                            key={subj}
                            className="border-b border-[var(--border)] last:border-b-0"
                          >
                            <td className="px-2.5 py-1.5 font-medium text-[#0f172a]" title={subj}>
                              <span>{getSubjectDisplayShort(subj)}</span>
                              {isCustom && (
                                <span className="ml-1.5 text-[11px] font-normal text-[#64748b]">
                                  (môn thêm)
                                </span>
                              )}
                              {isNoteOnly && (
                                <span className="ml-1.5 text-[11px] font-normal text-[#64748b]">
                                  (từ Ghi chú)
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <input
                                type="number"
                                min={15}
                                max={180}
                                step={5}
                                className="form-control form-control-sm mx-auto w-16 px-1.5 text-center tabular-nums"
                                value={
                                  schedCfg.subjectDurations[subj] ??
                                  DEFAULT_SUBJECT_DURATIONS[subj] ??
                                  45
                                }
                                onChange={(e) => {
                                  const val = Math.max(15, Number.parseInt(e.target.value, 10) || 45);
                                  patchSchedConfig({
                                    subjectDurations: {
                                      ...schedCfg.subjectDurations,
                                      [subj]: val,
                                    },
                                  });
                                }}
                              />
                            </td>
                            {(['10', '11', '12'] as GradeKey[]).map((grade) => {
                              const checked = deptExamKeys.includes(makeDeptExamKey(grade, subj));
                              return (
                                <td key={grade} className="px-1.5 py-1.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleDeptExam(grade, subj)}
                                    title={`Khối ${grade} - ${subj}: ${checked ? 'Đề Sở' : 'Đề trường'}`}
                                    aria-label={`Khối ${grade} môn ${subj} thi Đề Sở`}
                                    className="h-4 w-4 cursor-pointer accent-[var(--primary)]"
                                  />
                                </td>
                              );
                            })}
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
              ))}
            </div>
            <p className="text-[12px] text-[#64748b]">
              Ô không tick mặc định là <strong>Đề trường</strong>. Tick vào ô <strong>Sở K10 / K11 / K12</strong> để ghi chú môn đó thi <strong>Đề Sở</strong> trong bảng Lịch thi.
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <button type="button" onClick={() => onGoStep(2)} className="btn">
          <ChevronLeft className="h-4 w-4" />
          Quay lại
        </button>
        <button type="button" onClick={() => onGoStep(4)} className="btn btn-primary">
          Tiếp tục: Sơ đồ phòng thi
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
