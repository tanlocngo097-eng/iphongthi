import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, LayoutGrid, List, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type {
  AllocationRule,
  ExamState,
  GradeKey,
  RemainderPlacement,
  Room,
  SessionPeriod,
  Student,
} from '../types/exam';
import {
  moveStudentBetweenRooms,
  previewSbdRange,
  regenerateSbdsOnly,
  runRoomAllocation,
} from '../lib/allocation';
import {
  DEFAULT_GRADE_SHIFTS,
  createDefaultSessions,
  formatSessionLabel,
  resizeLogoFileToDataUrl,
  sanitizeLogoDataUrl,
} from '../lib/storage';
import { compareVN, normalizeSpaces, uid } from '../lib/utils';
import { SubjectMatrixCard } from './SubjectMatrixCard';
import { SubjectRoomPlansPanel } from './SubjectRoomPlansPanel';
import type { ConfirmRequest } from './ToastAndModal';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onConfirm: (req: ConfirmRequest) => void;
  onGoStep: (step: number) => void;
}

type SbdStyleId = 'continuous_plain' | 'continuous_prefix' | 'per_room_plain' | 'per_room_code';
type ResultViewMode = 'cards' | 'table';

function getActiveSbdStyle(cfg: ExamState['roomConfig']): SbdStyleId {
  if (cfg.sbdMode === 'per_room') {
    return cfg.includeRoomInSbd ? 'per_room_code' : 'per_room_plain';
  }
  return (cfg.sbdPrefix || '').trim() ? 'continuous_prefix' : 'continuous_plain';
}

export function Step2Rooms({
  state,
  updateState,
  onNotify,
  onConfirm,
  onGoStep,
}: Props) {
  const cfg = state.roomConfig;
  const meta = state.meta;
  const eligible = useMemo(() => state.students.filter((s) => !s.isExempt), [state.students]);
  const exemptCount = state.students.length - eligible.length;
  const disabilityCount = useMemo(
    () => eligible.filter((s) => s.isDisability).length,
    [eligible]
  );

  const [genCap, setGenCap] = useState<number>(() =>
    state.rooms[0]?.capacity ? Number(state.rooms[0].capacity) : 24
  );
  const [genCount, setGenCount] = useState<number>(
    () => state.rooms.length || Math.max(1, Math.ceil(Math.max(eligible.length, 1) / 24))
  );
  const [genFloor1, setGenFloor1] = useState<number>(() => {
    const cur = state.rooms.filter((r) => Number(r.floor) === 1).length;
    return cur > 0 ? cur : Math.max(2, Math.ceil(Math.max(disabilityCount, 1) / 24) + 1);
  });
  const [genPrefix, setGenPrefix] = useState('Phòng ');
  const [previewRoomId, setPreviewRoomId] = useState<string>(
    () => state.rooms.find((r) => r.studentIds.length > 0)?.id || state.rooms[0]?.id || ''
  );
  const [resultView, setResultView] = useState<ResultViewMode>('cards');
  const [lastWarnings, setLastWarnings] = useState<string[]>([]);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const gradeShifts = useMemo(
    () => ({
      ...DEFAULT_GRADE_SHIFTS,
      ...(cfg.gradeShifts || {}),
    }),
    [cfg.gradeShifts]
  );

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

  const handleGradeShiftChange = (grade: GradeKey, shift: SessionPeriod) => {
    updateState((prev) => ({
      ...prev,
      roomConfig: {
        ...prev.roomConfig,
        gradeShifts: {
          ...DEFAULT_GRADE_SHIFTS,
          ...(prev.roomConfig.gradeShifts || {}),
          [grade]: shift,
        },
      },
    }));
  };

  const studentMap = useMemo(() => {
    const map: Record<string, Student> = {};
    state.students.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [state.students]);

  const classes = useMemo(
    () => [...new Set(state.students.map((s) => s.className).filter(Boolean))].sort(compareVN),
    [state.students]
  );

  const totalCap = useMemo(
    () => state.rooms.reduce((sum, r) => sum + Math.max(0, Number(r.capacity) || 0), 0),
    [state.rooms]
  );
  const activeRooms = useMemo(
    () => state.rooms.filter((r) => (r.studentIds?.length || 0) > 0),
    [state.rooms]
  );
  const assignedCount = useMemo(
    () => state.rooms.reduce((sum, r) => sum + (r.studentIds?.length || 0), 0),
    [state.rooms]
  );
  const floor1Count = useMemo(
    () => state.rooms.filter((r) => Number(r.floor) === 1).length,
    [state.rooms]
  );
  const sbdPreview = useMemo(() => previewSbdRange(cfg, eligible.length), [cfg, eligible.length]);
  const activeSbdStyle = getActiveSbdStyle(cfg);

  const sessionsSummary = useMemo(() => {
    if (!state.proctorConfig.sessions.length) return 'Chưa có ca thi';
    return state.proctorConfig.sessions
      .map((s) => {
        const label = s.subject?.trim() || s.slotLabel || s.name;
        const timeRange = s.startTime && s.endTime ? `${s.startTime}–${s.endTime}` : s.startTime;
        const meta = [s.period, timeRange].filter(Boolean).join(' ');
        return meta ? `${label} (${meta})` : label;
      })
      .join(', ');
  }, [state.proctorConfig.sessions]);

  const reconciliation = useMemo(() => {
    const counts = activeRooms.map((r) => r.studentIds.length);
    const minCount = counts.length ? Math.min(...counts) : 0;
    const maxCount = counts.length ? Math.max(...counts) : 0;
    const maxDiff = counts.length ? maxCount - minCount : 0;

    let disabilityOnFloor1 = 0;
    state.rooms.forEach((r) => {
      if (Number(r.floor) !== 1) return;
      r.studentIds.forEach((sid) => {
        if (studentMap[sid]?.isDisability) disabilityOnFloor1 += 1;
      });
    });

    const diff = eligible.length - assignedCount;
    return { minCount, maxCount, maxDiff, diff, disabilityOnFloor1 };
  }, [activeRooms, state.rooms, studentMap, eligible.length, assignedCount]);

  // Precompute room summaries once for smooth rendering even with 40+ rooms (1,000 HS)
  const roomSummaries = useMemo(
    () =>
      state.rooms.map((r) => {
        const list = r.studentIds.map((id) => studentMap[id]).filter(Boolean);
        const classMap: Record<string, number> = {};
        let disCount = 0;
        list.forEach((s) => {
          const key = s.className || '?';
          classMap[key] = (classMap[key] || 0) + 1;
          if (s.isDisability) disCount += 1;
        });
        const classSummary = Object.keys(classMap)
          .sort(compareVN)
          .map((c) => `${c}(${classMap[c]})`)
          .join(', ');
        const firstSbd = list[0]?.sbd || '';
        const lastSbd = list[list.length - 1]?.sbd || '';
        return {
          room: r,
          count: list.length,
          cap: Math.max(1, Number(r.capacity) || 24),
          classSummary,
          disCount,
          sbdRange: list.length > 0 ? `${firstSbd} – ${lastSbd}` : '—',
        };
      }),
    [state.rooms, studentMap]
  );

  const previewRoom =
    state.rooms.find((r) => r.id === previewRoomId) ||
    activeRooms[0] ||
    state.rooms[0] ||
    null;

  const handleAllocate = (balanceEvenly: boolean) => {
    // Nếu chưa khai báo phòng hoặc sức chứa cũ nhỏ hơn hẳn, tự tạo nhanh theo genCap trước khi chia
    let workingState = state;
    if (workingState.rooms.length === 0 && eligible.length > 0) {
      const cap = Math.max(1, Math.min(200, Number(genCap) || 24));
      const needed = Math.max(1, Math.ceil(eligible.length / cap));
      const f1 = Math.max(1, Math.min(needed, Math.max(genFloor1, Math.ceil(disabilityCount / cap) || 2)));
      const autoRooms: Room[] = Array.from({ length: needed }, (_, i) => ({
        id: uid('room'),
        name: `${genPrefix || 'Phòng '}${String(i + 1).padStart(2, '0')}`,
        floor: i < f1 ? 1 : 2,
        capacity: cap,
        comboLabel: '',
        studentIds: [],
        layout: null,
      }));
      workingState = { ...state, rooms: autoRooms };
      setGenCount(needed);
      setGenFloor1(f1);
    }

    const res = runRoomAllocation(workingState, { balanceEvenly });
    setLastWarnings(res.warnings);
    if (res.assignedCount === 0) {
      onNotify(res.warnings[0] || 'Không thể chia phòng.', 'warning');
      return;
    }
    updateState(() => res.nextState);
    const firstActive = res.nextState.rooms.find((r) => r.studentIds.length > 0);
    if (firstActive) setPreviewRoomId(firstActive.id);

    if (res.warnings.length > 0) {
      onNotify(res.warnings[0], 'warning');
    } else {
      onNotify(
        `Đã chia đủ ${res.assignedCount} / ${eligible.length} thí sinh vào ${res.activeRoomsCount} phòng (${res.ruleName}) và đánh SBD.`,
        'success'
      );
    }
  };

  const handleUpdateSbdConfig = (patch: Partial<ExamState['roomConfig']>) => {
    updateState((prev) => {
      const nextCfg = { ...prev.roomConfig, ...patch };
      const updated = { ...prev, roomConfig: nextCfg };
      if (prev.rooms.some((r) => r.studentIds.length > 0)) {
        return regenerateSbdsOnly(updated);
      }
      return updated;
    });
  };

  const handleSelectSbdStyle = (style: SbdStyleId) => {
    if (style === 'continuous_plain') {
      handleUpdateSbdConfig({ sbdMode: 'continuous', includeRoomInSbd: false, sbdPrefix: '' });
    } else if (style === 'continuous_prefix') {
      handleUpdateSbdConfig({
        sbdMode: 'continuous',
        includeRoomInSbd: false,
        sbdPrefix: (cfg.sbdPrefix || '').trim() || 'NVH_',
      });
    } else if (style === 'per_room_plain') {
      handleUpdateSbdConfig({ sbdMode: 'per_room', includeRoomInSbd: false });
    } else {
      handleUpdateSbdConfig({ sbdMode: 'per_room', includeRoomInSbd: true });
    }
  };

  const handleGenerateRooms = (autoFitEligible = false) => {
    const cap = Math.max(1, Math.min(200, Number(genCap) || 24));
    const count = autoFitEligible
      ? Math.max(1, Math.ceil(Math.max(eligible.length, 1) / cap))
      : Math.max(1, Math.min(100, Number(genCount) || 1));
    const f1 = Math.max(0, Math.min(count, Number(genFloor1) || 0));
    const prefix = genPrefix || 'Phòng ';

    const created: Room[] = Array.from({ length: count }, (_, i) => ({
      id: uid('room'),
      name: `${prefix}${String(i + 1).padStart(2, '0')}`,
      floor: i < f1 ? 1 : 2,
      capacity: cap,
      comboLabel: '',
      studentIds: [],
      layout: null,
    }));

    updateState((prev) => ({
      ...prev,
      rooms: created,
      assignments: {},
      students: prev.students.map((s) => ({ ...s, roomId: '', sbd: '' })),
    }));
    setGenCount(count);
    setPreviewRoomId(created[0]?.id || '');
    setLastWarnings([]);
    onNotify(`Đã tạo ${count} phòng thi (${cap} HS/phòng, ${f1} phòng Tầng 1).`, 'success');
  };

  const ruleOptions: Array<{ value: AllocationRule; title: string; desc: string }> = [
    {
      value: 'alphabet',
      title: 'A-B-C nối tiếp',
      desc: 'Sắp theo Tên → Họ đệm → Lớp rồi xếp lần lượt.',
    },
    {
      value: 'mixed',
      title: 'Trộn lớp chống quay cóp',
      desc: 'Đan xen các lớp khác nhau trong từng phòng.',
    },
    {
      value: 'combo',
      title: 'Cùng môn / tổ hợp tập trung',
      desc: 'Xếp chung phòng cho HS khác lớp cùng tổ hợp.',
    },
  ];

  const sbdStyles: Array<{ id: SbdStyleId; title: string; sample: string }> = [
    { id: 'continuous_plain', title: '1. Liên tục toàn khối', sample: '0001 → 1000' },
    { id: 'continuous_prefix', title: '2. Tiền tố + Liên tục', sample: `${(cfg.sbdPrefix || '').trim() || 'NVH_'}0001…` },
    { id: 'per_room_plain', title: '3. Đánh lại từng phòng', sample: 'P1: 0001… · P2: 0001…' },
    { id: 'per_room_code', title: '4. Mã phòng + Số thứ tự', sample: `${(cfg.sbdPrefix || '').trim()}P01_0001…` },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* Action strip */}
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Thiết lập tên kỳ thi/trường, sĩ số phòng, 4 kiểu đánh SBD và ma trận tổ hợp rồi chia phòng ngay.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onGoStep(1)}
            className="btn btn-sm"
          >
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <button
            type="button"
            onClick={() => handleAllocate(true)}
            disabled={eligible.length === 0}
            className="btn btn-accent btn-sm"
          >
            Chia đều tự động
          </button>
          <button
            type="button"
            onClick={() => handleAllocate(false)}
            disabled={eligible.length === 0}
            className="btn btn-primary btn-sm"
          >
            Chia phòng &amp; Đánh SBD
          </button>
        </div>
      </div>

      {lastWarnings.length > 0 && (
        <div className="notice-bar notice-bar-danger mb-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {lastWarnings.map((w, i) => (
                <p key={i} className={i > 0 ? 'mt-1' : ''}>
                  {w}
                </p>
              ))}
            </div>
            <button
              type="button"
              onClick={() => handleAllocate(true)}
              className="btn btn-sm btn-primary whitespace-nowrap shrink-0"
            >
              Tự mở thêm phòng &amp; chia đều
            </button>
          </div>
        </div>
      )}

      {/* A. Thông tin kỳ thi, Sĩ số phòng & Ca/Môn */}
      <div className="flex flex-col gap-5">
        <div className="card">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              A. Thông tin kỳ thi, Sĩ số tối đa / phòng &amp; Ca / môn thi
            </h3>
            <span className="text-[12px] text-[#64748b] tabular-nums">
              Đầu vào: <strong className="text-[#0f172a]">{eligible.length} TS</strong> · Miễn thi:{' '}
              {exemptCount} · Khuyết tật: <strong className="text-[var(--accent)]">{disabilityCount}</strong>
            </span>
          </div>
          <div className="p-3.5">
            <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="form-group">
                <label>Tên trường</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="vd: TRƯỜNG THPT ..."
                  value={meta.school}
                  onChange={(e) =>
                    updateState((prev) => ({ ...prev, meta: { ...prev.meta, school: e.target.value } }))
                  }
                />
              </div>
              <div className="form-group">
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
              <div className="form-group">
                <label>Ngày thi</label>
                <input
                  type="text"
                  className="form-control form-control-sm tabular-nums"
                  value={meta.examDate}
                  onChange={(e) =>
                    updateState((prev) => ({
                      ...prev,
                      meta: { ...prev.meta, examDate: e.target.value },
                    }))
                  }
                />
              </div>
              <div className="form-group">
                <label>Sĩ số tối đa / phòng</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={200}
                    className="form-control form-control-sm w-24 text-center tabular-nums"
                    value={genCap}
                    onChange={(e) => {
                      const nextCap = Math.max(1, Number.parseInt(e.target.value, 10) || 24);
                      setGenCap(nextCap);
                      setGenCount(Math.max(1, Math.ceil(Math.max(eligible.length, 1) / nextCap)));
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleGenerateRooms(true)}
                    className="btn btn-sm btn-soft whitespace-nowrap shrink-0"
                    title="Tự tạo đủ phòng theo sĩ số tối đa"
                  >
                    Tạo đủ phòng
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 rounded-md border border-[var(--border)] bg-[#f8fafc] p-3 lg:grid-cols-12">
              {/* Logo trường */}
              <div className="flex items-center gap-3 lg:col-span-4">
                {(() => {
                  const customLogo = sanitizeLogoDataUrl(meta.schoolLogoDataUrl);
                  return (
                    <>
                      {customLogo ? (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-white p-1">
                          <img
                            src={customLogo}
                            alt="Logo trường"
                            className="h-full w-full object-contain"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          className="flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-dashed border-[#94a3b8] bg-white text-[#64748b] transition-colors hover:border-[var(--primary)] hover:bg-[#eff6ff] hover:text-[var(--primary)]"
                          title="Tải logo trường"
                          aria-label="Tải logo trường"
                        >
                          <ImagePlus className="h-5 w-5" />
                        </button>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-semibold text-[var(--primary)]">
                          Logo trường (hiển thị trang tra cứu)
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <input
                            ref={logoInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/svg+xml"
                            className="hidden"
                            onChange={handleLogoUpload}
                          />
                          <button
                            type="button"
                            onClick={() => logoInputRef.current?.click()}
                            className="btn btn-sm whitespace-nowrap"
                          >
                            <ImagePlus className="h-3.5 w-3.5" />
                            {customLogo ? 'Đổi logo' : 'Tải logo'}
                          </button>
                          {customLogo ? (
                            <button
                              type="button"
                              onClick={() => {
                                updateState((prev) => ({
                                  ...prev,
                                  meta: { ...prev.meta, schoolLogoDataUrl: '' },
                                }));
                                onNotify('Đã xóa logo trường.', 'info');
                              }}
                              className="btn btn-sm whitespace-nowrap"
                              title="Xóa logo trường"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Xóa logo
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Số phòng hiện có của trường */}
              <div className="lg:col-span-4">
                <label className="mb-1 block text-[12px] font-semibold text-[var(--primary)]">
                  Số phòng thi hiện có (tự dời ca khi vượt)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={200}
                    className="form-control form-control-sm w-24 text-center tabular-nums"
                    value={cfg.availableRoomCount || 0}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(200, Number.parseInt(e.target.value, 10) || 0));
                      updateState((prev) => ({
                        ...prev,
                        roomConfig: { ...prev.roomConfig, availableRoomCount: val },
                      }));
                    }}
                  />
                  <span className="text-[11.5px] text-[#475569] tabular-nums">
                    {(cfg.availableRoomCount || 0) > 0
                      ? `Tối đa ${(cfg.availableRoomCount || 0) * (genCap || 24)} HS/buổi`
                      : '0 = không giới hạn phòng'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#64748b]">
                  Khi số HS một ca vượt ngưỡng, hệ thống tự động dời sang buổi Chiều / ca tiếp theo.
                </p>
              </div>

              {/* Chọn ca Sáng/Chiều theo khối */}
              <div className="lg:col-span-4">
                <div className="mb-1 text-[12px] font-semibold text-[var(--primary)]">
                  Ca thi theo khối lớp (Sáng / Chiều)
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['10', '11', '12'] as GradeKey[]).map((g) => (
                    <div key={g} className="flex flex-col gap-0.5">
                      <span className="text-[11px] font-medium text-[#475569]">Khối {g}</span>
                      <select
                        className="form-control form-control-sm"
                        value={gradeShifts[g]}
                        onChange={(e) =>
                          handleGradeShiftChange(
                            g,
                            e.target.value === 'Chiều' ? 'Chiều' : 'Sáng'
                          )
                        }
                      >
                        <option value="Sáng">Sáng</option>
                        <option value="Chiều">Chiều</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[#f8fafc] px-3 py-2 text-[12.5px]">
              <div className="min-w-0">
                <span className="font-semibold text-[var(--primary)]">Ca / môn thi đang dùng: </span>
                <span className="text-[#334155]">{sessionsSummary}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const defaults = createDefaultSessions(meta.examDate);
                  updateState((prev) => ({
                    ...prev,
                    proctorConfig: { ...prev.proctorConfig, sessions: defaults },
                  }));
                  onNotify('Đã nạp lịch thi mẫu (Ngữ văn, Toán, Tiếng Anh).', 'success');
                }}
                className="text-[12px] font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--primary)] whitespace-nowrap"
              >
                Nạp lịch thi mẫu
              </button>
            </div>
          </div>
        </div>

        {/* B. Quy tắc chia phòng & 4 kiểu đánh SBD */}
        <div className="card">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              B. Quy tắc chia phòng &amp; 4 kiểu đánh Số báo danh (SBD)
            </h3>
            <span className="font-mono text-[12px] text-[var(--primary)] tabular-nums">
              {sbdPreview.first} … {sbdPreview.last}
            </span>
          </div>
          <div className="p-3.5">
            <p className="mb-2 text-[12.5px] font-semibold text-[#334155]">
              1. Chọn quy tắc xếp thí sinh vào phòng
            </p>
            <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {ruleOptions.map((opt) => {
                const selected = cfg.rule === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`relative flex cursor-pointer flex-col gap-0.5 rounded-md border p-2.5 transition-colors ${
                      selected
                        ? 'border-[var(--primary)] bg-[#eef2f7] ring-1 ring-[var(--primary)]'
                        : 'border-[var(--border)] bg-white hover:bg-[#f8fafc]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="m2-rule"
                      value={opt.value}
                      checked={selected}
                      onChange={() =>
                        updateState((prev) => ({
                          ...prev,
                          roomConfig: { ...prev.roomConfig, rule: opt.value },
                        }))
                      }
                      className="absolute top-2.5 right-2.5 h-3.5 w-3.5 accent-[var(--primary)]"
                    />
                    <span className="pr-5 text-[12.5px] font-semibold text-[var(--primary)]">
                      {opt.title}
                    </span>
                    <span className="text-[11.5px] text-[#475569]">{opt.desc}</span>
                  </label>
                );
              })}
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border border-[var(--border)] bg-[#f8fafc] px-3 py-2 text-[12.5px]">
              <span className="font-semibold text-[var(--primary)]">Khi chia dư:</span>
              {(
                [
                  { value: 'start', label: 'Dồn phòng đầu' },
                  { value: 'end', label: 'Dồn phòng cuối' },
                ] as Array<{ value: RemainderPlacement; label: string }>
              ).map((opt) => (
                <label key={opt.value} className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    name="m2-remainder"
                    checked={(cfg.remainderPlacement || 'start') === opt.value}
                    onChange={() =>
                      updateState((prev) => ({
                        ...prev,
                        roomConfig: { ...prev.roomConfig, remainderPlacement: opt.value },
                      }))
                    }
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
              <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={cfg.prioritizeFloor1}
                  onChange={(e) =>
                    updateState((prev) => ({
                      ...prev,
                      roomConfig: { ...prev.roomConfig, prioritizeFloor1: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>
                  Ưu tiên <strong>Tầng 1</strong> cho HS Khuyết tật ({disabilityCount} HS)
                </span>
              </label>
            </div>

            <p className="mb-2 text-[12.5px] font-semibold text-[#334155]">
              2. Chọn 1 trong 4 kiểu đánh Số báo danh (SBD)
            </p>
            <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {sbdStyles.map((st) => {
                const active = activeSbdStyle === st.id;
                return (
                  <label
                    key={st.id}
                    className={`relative flex cursor-pointer flex-col gap-0.5 rounded-md border p-2.5 transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[#eef2f7] ring-1 ring-[var(--primary)]'
                        : 'border-[var(--border)] bg-white hover:bg-[#f8fafc]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="m2-sbd-style"
                      checked={active}
                      onChange={() => handleSelectSbdStyle(st.id)}
                      className="absolute top-2.5 right-2.5 h-3.5 w-3.5 accent-[var(--primary)]"
                    />
                    <span className="pr-5 text-[12.5px] font-semibold text-[var(--primary)]">
                      {st.title}
                    </span>
                    <span className="font-mono text-[11.5px] text-[#475569]">{st.sample}</span>
                  </label>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="form-group mb-0">
                <label>Tiền tố SBD (tùy chọn)</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={cfg.sbdPrefix}
                  onChange={(e) => handleUpdateSbdConfig({ sbdPrefix: e.target.value })}
                  placeholder="VD: NVH_ hoặc 26"
                />
              </div>
              <div className="form-group mb-0">
                <label>Số chữ số</label>
                <select
                  className="form-control form-control-sm"
                  value={cfg.sbdDigits}
                  onChange={(e) =>
                    handleUpdateSbdConfig({
                      sbdDigits: Number.parseInt(e.target.value, 10) || 4,
                    })
                  }
                >
                  {[3, 4, 5, 6].map((d) => (
                    <option key={d} value={d}>
                      {d} chữ số
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group mb-0">
                <label>Bắt đầu từ số</label>
                <input
                  type="number"
                  min={0}
                  className="form-control form-control-sm tabular-nums"
                  value={cfg.sbdStart}
                  onChange={(e) =>
                    handleUpdateSbdConfig({
                      sbdStart: Math.max(0, Number.parseInt(e.target.value, 10) || 1),
                    })
                  }
                />
              </div>
            </div>
          </div>
        </div>

        {/* C. Ma trận tick từng môn riêng lẻ theo lớp */}
        {classes.length > 0 && (
          <SubjectMatrixCard
            state={state}
            updateState={updateState}
            onNotify={onNotify}
            title="C. Ma trận tick chọn môn thi theo lớp"
            collapsible
            defaultOpen={classes.length <= 15}
          />
        )}

        {/* D. Quản lý danh sách phòng thi (gọn) */}
        <details className="card" open={state.rooms.length === 0}>
          <summary className="card-header cursor-pointer list-none select-none">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              D. Danh sách phòng thi ({state.rooms.length} phòng · Sức chứa {totalCap} · Tầng 1:{' '}
              {floor1Count} phòng)
            </h3>
            <span className="text-[12px] text-[#64748b]">
              Bấm để tùy chỉnh từng phòng (tầng, sức chứa, tên phòng)
            </span>
          </summary>
          <div className="p-3.5">
            <div className="mb-3 flex flex-wrap items-end gap-2 rounded-md border border-[var(--border)] bg-[#f8fafc] p-2.5">
              <div className="w-20">
                <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">
                  Số phòng
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  className="form-control form-control-sm text-center tabular-nums"
                  value={genCount}
                  onChange={(e) => setGenCount(Number.parseInt(e.target.value, 10) || 1)}
                />
              </div>
              <div className="w-20">
                <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">
                  Sức chứa
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  className="form-control form-control-sm text-center tabular-nums"
                  value={genCap}
                  onChange={(e) => setGenCap(Number.parseInt(e.target.value, 10) || 24)}
                />
              </div>
              <div className="w-24">
                <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">
                  Phòng T.1
                </label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  className="form-control form-control-sm text-center tabular-nums"
                  value={genFloor1}
                  onChange={(e) => setGenFloor1(Number.parseInt(e.target.value, 10) || 0)}
                />
              </div>
              <div className="min-w-[110px] flex-1">
                <label className="mb-1 block text-[11.5px] font-medium text-[#475569]">
                  Tiền tố tên
                </label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={genPrefix}
                  onChange={(e) => setGenPrefix(e.target.value)}
                />
              </div>
              <button
                type="button"
                onClick={() => handleGenerateRooms(false)}
                className="btn btn-primary btn-sm whitespace-nowrap shrink-0"
              >
                Tạo nhanh
              </button>
              <button
                type="button"
                className="btn btn-sm whitespace-nowrap shrink-0"
                onClick={() => {
                  const nextNum = state.rooms.length + 1;
                  const room: Room = {
                    id: uid('room'),
                    name: `Phòng ${String(nextNum).padStart(2, '0')}`,
                    floor: nextNum <= 2 ? 1 : 2,
                    capacity: genCap || 24,
                    comboLabel: '',
                    studentIds: [],
                    layout: null,
                  };
                  updateState((prev) => ({ ...prev, rooms: [...prev.rooms, room] }));
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm 1 phòng
              </button>
            </div>

            {state.rooms.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-[#64748b]">
                Chưa có phòng thi — hệ thống sẽ tự tính và tạo đủ phòng khi bạn nhấn{' '}
                <strong>&ldquo;Chia phòng &amp; Đánh SBD&rdquo;</strong>.
              </p>
            ) : (
              <div className="max-h-60 overflow-auto rounded-md border border-[var(--border)]">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="w-10 text-center">#</th>
                      <th>Tên phòng</th>
                      <th className="w-28 text-center">Tầng</th>
                      <th className="w-24 text-center">Sức chứa</th>
                      <th className="w-20 text-center">Đã xếp</th>
                      <th className="w-12 text-center">Xóa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.rooms.map((r, idx) => (
                      <tr key={r.id}>
                        <td className="text-center text-[#64748b] tabular-nums">{idx + 1}</td>
                        <td>
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            value={r.name}
                            onChange={(e) => {
                              const name = e.target.value;
                              updateState((prev) => ({
                                ...prev,
                                rooms: prev.rooms.map((x) =>
                                  x.id === r.id ? { ...x, name } : x
                                ),
                              }));
                            }}
                            onBlur={(e) => {
                              const clean = normalizeSpaces(e.target.value) || r.name;
                              updateState((prev) => ({
                                ...prev,
                                rooms: prev.rooms.map((x) =>
                                  x.id === r.id ? { ...x, name: clean } : x
                                ),
                              }));
                            }}
                          />
                        </td>
                        <td>
                          <select
                            className="form-control form-control-sm"
                            value={r.floor}
                            onChange={(e) => {
                              const floor = Number.parseInt(e.target.value, 10) || 1;
                              updateState((prev) => ({
                                ...prev,
                                rooms: prev.rooms.map((x) =>
                                  x.id === r.id ? { ...x, floor } : x
                                ),
                              }));
                            }}
                          >
                            {[1, 2, 3, 4, 5].map((fl) => (
                              <option key={fl} value={fl}>
                                Tầng {fl}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            min={1}
                            max={200}
                            className="form-control form-control-sm text-center tabular-nums"
                            value={r.capacity}
                            onChange={(e) => {
                              const capacity = Math.max(
                                1,
                                Number.parseInt(e.target.value, 10) || 24
                              );
                              updateState((prev) => ({
                                ...prev,
                                rooms: prev.rooms.map((x) =>
                                  x.id === r.id ? { ...x, capacity } : x
                                ),
                              }));
                            }}
                          />
                        </td>
                        <td className="text-center font-semibold text-[var(--primary)] tabular-nums">
                          {r.studentIds.length}
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => {
                              const doDel = () => {
                                updateState((prev) => ({
                                  ...prev,
                                  rooms: prev.rooms.filter((x) => x.id !== r.id),
                                  students: prev.students.map((s) =>
                                    s.roomId === r.id ? { ...s, roomId: '', sbd: '' } : s
                                  ),
                                }));
                              };
                              if (r.studentIds.length > 0) {
                                onConfirm({
                                  title: 'Xóa phòng thi',
                                  message: `Xóa "${r.name}" đang có ${r.studentIds.length} thí sinh?`,
                                  confirmLabel: 'Xóa phòng',
                                  danger: true,
                                  onConfirm: doDel,
                                });
                              } else {
                                doDel();
                              }
                            }}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] bg-white text-[#b91c1c] hover:bg-[#fef2f2]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </details>
      </div>

      {/* E. Đối chiếu tổng HS đầu vào = tổng HS trong phòng */}
      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            Đối chiếu sĩ số đầu vào &amp; phòng thi
          </h3>
          <span
            className={`text-[12.5px] font-semibold tabular-nums ${
              assignedCount > 0 && reconciliation.diff === 0
                ? 'text-[var(--accent)]'
                : assignedCount === 0
                  ? 'text-[#64748b]'
                  : 'text-[#b91c1c]'
            }`}
          >
            {assignedCount === 0
              ? 'Chưa chia phòng — nhấn "Chia phòng & Đánh SBD"'
              : reconciliation.diff === 0
                ? `Khớp 100%: ${eligible.length} HS đầu vào = ${assignedCount} HS trong phòng`
                : `Lệch ${Math.abs(reconciliation.diff)} thí sinh`}
          </span>
        </div>
        <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] sm:grid-cols-5 sm:divide-y-0">
          <div className="px-3.5 py-2.5">
            <div className="text-[11.5px] text-[#64748b]">Tổng HS đầu vào</div>
            <div className="text-[18px] font-bold text-[#0f172a] tabular-nums">
              {state.students.length}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11.5px] text-[#64748b]">Dự thi / Miễn thi</div>
            <div className="text-[18px] font-bold text-[var(--primary)] tabular-nums">
              {eligible.length} / {exemptCount}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11.5px] text-[#64748b]">Đã xếp trong phòng</div>
            <div className="text-[18px] font-bold text-[var(--accent)] tabular-nums">
              {assignedCount}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11.5px] text-[#64748b]">Độ đều phòng</div>
            <div className="text-[15px] font-semibold text-[#0f172a] tabular-nums">
              {activeRooms.length > 0
                ? `${reconciliation.minCount}–${reconciliation.maxCount} HS (lệch ${reconciliation.maxDiff})`
                : '—'}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11.5px] text-[#64748b]">Khuyết tật Tầng 1</div>
            <div
              className={`text-[15px] font-semibold tabular-nums ${
                disabilityCount > 0 && reconciliation.disabilityOnFloor1 < disabilityCount
                  ? 'text-[#b91c1c]'
                  : 'text-[var(--accent)]'
              }`}
            >
              {disabilityCount > 0
                ? `${reconciliation.disabilityOnFloor1} / ${disabilityCount} HS`
                : 'Không có'}
            </div>
          </div>
        </div>
      </div>

      {/* F. Kết quả chia phòng (Thẻ / Bảng gọn kiểu Tin Học 365) */}
      {assignedCount > 0 && (
        <div className="card">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              Kết quả chia phòng ({activeRooms.length} phòng · {assignedCount} thí sinh)
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex overflow-hidden rounded border border-[var(--border)] bg-white">
                <button
                  type="button"
                  onClick={() => setResultView('cards')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium ${
                    resultView === 'cards'
                      ? 'bg-[var(--primary)] text-white'
                      : 'text-[#475569] hover:bg-[#f4f7fb]'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Thẻ
                </button>
                <button
                  type="button"
                  onClick={() => setResultView('table')}
                  className={`inline-flex items-center gap-1 border-l border-[var(--border)] px-2.5 py-1 text-[12px] font-medium ${
                    resultView === 'table'
                      ? 'bg-[var(--primary)] text-white'
                      : 'text-[#475569] hover:bg-[#f4f7fb]'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                  Bảng
                </button>
              </div>
              <button
                type="button"
                onClick={() => onGoStep(3)}
                className="btn btn-primary btn-sm whitespace-nowrap"
              >
                Tiếp tục: Sơ đồ chỗ ngồi
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3.5">
            {resultView === 'cards' ? (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {roomSummaries.map(({ room: r, count, cap, classSummary, disCount, sbdRange }) => {
                  const pct = Math.min(100, Math.round((count / cap) * 100));
                  const isActive = previewRoom?.id === r.id;
                  return (
                    <div
                      key={r.id}
                      className={`flex flex-col gap-1.5 rounded-md border p-3 ${
                        isActive
                          ? 'border-[var(--primary)] bg-[#f4f7fb] ring-1 ring-[var(--primary)]'
                          : 'border-[var(--border)] bg-white'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[14px] font-semibold text-[var(--primary)]">
                          {r.name}
                        </span>
                        <span
                          className={`shrink-0 text-[11.5px] font-medium ${
                            Number(r.floor) === 1 ? 'text-[var(--accent)]' : 'text-[#64748b]'
                          }`}
                        >
                          Tầng {r.floor}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="tabular-nums text-[#334155]">
                          Sĩ số: <strong>{count}</strong>/{cap}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-[var(--primary)] tabular-nums">
                          {sbdRange}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[#e2e8f0]">
                        <div
                          className={`h-full ${
                            count > cap
                              ? 'bg-[#b91c1c]'
                              : count === cap
                                ? 'bg-[var(--accent)]'
                                : 'bg-[var(--primary)]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="truncate text-[11.5px] text-[#475569]" title={r.comboLabel || sessionsSummary}>
                        <strong>Ca/Môn:</strong>{' '}
                        {r.shift ? `${r.shift}${r.sessionSlot ? ` · ${r.sessionSlot}` : ''}` : ''}
                        {r.overflowed ? ' (tự dời ca)' : ''}
                        {(r.shift ? ' — ' : '') + (r.comboLabel || sessionsSummary)}
                      </p>
                      <p className="line-clamp-2 text-[11.5px] text-[#475569]" title={classSummary}>
                        <strong>Lớp:</strong> {classSummary || '—'}
                      </p>
                      {disCount > 0 && (
                        <p className="text-[11.5px] font-medium text-[var(--accent)]">
                          Ưu tiên T1: {disCount} HS khuyết tật
                        </p>
                      )}
                      <div className="mt-auto flex gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setPreviewRoomId(r.id)}
                          className="btn btn-sm flex-1"
                        >
                          Xem DS
                        </button>
                        <button
                          type="button"
                          disabled={count === 0}
                          onClick={() => {
                            updateState((prev) => ({
                              ...prev,
                              seatingView: { ...prev.seatingView, selectedRoomId: r.id },
                            }));
                            onGoStep(3);
                          }}
                          className="btn btn-sm btn-soft flex-1"
                        >
                          Sơ đồ
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="max-h-[460px] overflow-auto rounded-md border border-[var(--border)]">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="w-10 text-center">#</th>
                      <th className="w-28">Phòng thi</th>
                      <th className="w-20 text-center">Tầng</th>
                      <th className="min-w-[180px]">Ca / Môn / Tổ hợp</th>
                      <th className="w-24 text-center">Sĩ số</th>
                      <th className="min-w-[180px]">Dải SBD</th>
                      <th className="min-w-[200px]">Các lớp</th>
                      <th className="w-36 text-center">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roomSummaries.map(({ room: r, count, cap, classSummary, disCount, sbdRange }, idx) => (
                      <tr key={r.id}>
                        <td className="text-center text-[#64748b] tabular-nums">{idx + 1}</td>
                        <td className="font-semibold text-[var(--primary)]">{r.name}</td>
                        <td
                          className={`text-center ${
                            Number(r.floor) === 1 ? 'font-medium text-[var(--accent)]' : ''
                          }`}
                        >
                          T.{r.floor}
                        </td>
                        <td className="text-[12px] text-[#334155]">
                          {r.shift ? (
                            <span className="font-medium text-[var(--primary)]">
                              {r.shift}{r.sessionSlot ? ` · ${r.sessionSlot}` : ''}
                              {r.overflowed ? ' (dời ca)' : ''}
                              {' · '}
                            </span>
                          ) : null}
                          {r.comboLabel || sessionsSummary}
                        </td>
                        <td className="text-center font-semibold tabular-nums">
                          {count}/{cap}
                          {disCount > 0 ? (
                            <span className="block text-[10.5px] font-normal text-[var(--accent)]">
                              {disCount} KT (T1)
                            </span>
                          ) : null}
                        </td>
                        <td className="font-mono text-[11.5px] text-[var(--primary)] tabular-nums">
                          {sbdRange}
                        </td>
                        <td className="text-[12px] text-[#475569]">{classSummary || '—'}</td>
                        <td className="text-center">
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewRoomId(r.id)}
                              className="btn btn-sm px-2"
                            >
                              DS
                            </button>
                            <button
                              type="button"
                              disabled={count === 0}
                              onClick={() => {
                                updateState((prev) => ({
                                  ...prev,
                                  seatingView: { ...prev.seatingView, selectedRoomId: r.id },
                                }));
                                onGoStep(3);
                              }}
                              className="btn btn-sm btn-soft px-2"
                            >
                              Sơ đồ
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Chi tiết 1 phòng đang chọn */}
            {previewRoom && previewRoom.studentIds.length > 0 && (
              <div className="mt-4 border-t border-[var(--border)] pt-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-[14px] font-semibold text-[var(--primary)]">
                    Danh sách thí sinh: {previewRoom.name} (Tầng {previewRoom.floor}) ·{' '}
                    <span className="tabular-nums">{previewRoom.studentIds.length}</span> thí sinh
                  </h4>
                  <span className="text-[12px] text-[#64748b]">
                    Ca thi áp dụng: {state.proctorConfig.sessions.map((s) => formatSessionLabel(s)).slice(0, 2).join(' · ')}
                    {state.proctorConfig.sessions.length > 2 ? '…' : ''}
                  </span>
                </div>
                <div className="max-h-72 overflow-auto rounded-md border border-[var(--border)]">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th className="w-11 text-center">STT</th>
                        <th className="w-28 text-center">SBD</th>
                        <th>Họ và tên</th>
                        <th className="w-24 text-center">Ngày sinh</th>
                        <th className="w-16 text-center">Lớp</th>
                        <th>Tổ hợp môn</th>
                        <th>Ghi chú</th>
                        <th className="w-40">Chuyển phòng</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewRoom.studentIds.map((sid, i) => {
                        const s = studentMap[sid];
                        if (!s) return null;
                        return (
                          <tr key={sid} className={s.isDisability ? 'row-disability' : ''}>
                            <td className="text-center text-[#64748b] tabular-nums">{i + 1}</td>
                            <td className="text-center font-mono text-[12px] font-semibold text-[var(--primary)] tabular-nums">
                              {s.sbd}
                            </td>
                            <td className="font-medium text-[#0f172a]">{s.fullName}</td>
                            <td className="text-center tabular-nums">{s.dob}</td>
                            <td className="text-center font-medium">{s.className}</td>
                            <td className="text-[12px] text-[#334155]">{s.subjectCombo || '—'}</td>
                            <td className="text-[12px] text-[#475569]">
                              {[s.isDisability ? 'Ưu tiên T1' : '', s.note]
                                .filter(Boolean)
                                .join(' · ')}
                            </td>
                            <td>
                              <select
                                className="form-control form-control-sm"
                                value={previewRoom.id}
                                onChange={(e) => {
                                  const toId = e.target.value;
                                  if (toId === previewRoom.id) return;
                                  const toRoom = state.rooms.find((r) => r.id === toId);
                                  updateState((prev) =>
                                    moveStudentBetweenRooms(prev, s.id, previewRoom.id, toId)
                                  );
                                  onNotify(
                                    `Đã chuyển ${s.fullName} sang ${toRoom?.name || 'phòng mới'}.`,
                                    'success'
                                  );
                                }}
                              >
                                {state.rooms.map((rm) => (
                                  <option key={rm.id} value={rm.id}>
                                    {rm.name} ({rm.studentIds.length}/{rm.capacity})
                                  </option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <SubjectRoomPlansPanel
        state={state}
        updateState={updateState}
        defaultMaxPerRoom={genCap}
        defaultFloor1={genFloor1}
        onNotify={onNotify}
      />
    </div>
  );
}
