import { useMemo, useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';
import type { ExamState, GradeKey, SubjectRoomPlan } from '../types/exam';
import { exportSubjectRoomsPDF } from '../lib/exportEngine';

interface Props {
  state: ExamState;
  updateState?: (updater: (prev: ExamState) => ExamState) => void;
  defaultMaxPerRoom?: number;
  defaultFloor1?: number;
  onNotify?: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

function slugPart(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

export function SubjectRoomPlansPanel({ state, onNotify }: Props) {
  const plans = state.subjectRoomPlans || [];
  const [exportingMode, setExportingMode] = useState<'room' | 'subject' | 'grade' | null>(null);

  const [selectedGrade, setSelectedGrade] = useState<GradeKey>('10');
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');

  const studentMap = useMemo(
    () => new Map(state.students.map((s) => [s.id, s])),
    [state.students]
  );

  const availableGrades = useMemo(() => {
    const set = new Set<GradeKey>();
    plans.forEach((p) => set.add(p.grade));
    return (['10', '11', '12'] as GradeKey[]).filter((g) => set.has(g));
  }, [plans]);

  const effectiveGrade: GradeKey = availableGrades.includes(selectedGrade)
    ? selectedGrade
    : availableGrades[0] || '10';

  const gradePlans = useMemo(
    () => plans.filter((p) => p.grade === effectiveGrade),
    [plans, effectiveGrade]
  );

  const activePlan: SubjectRoomPlan | null = useMemo(() => {
    if (!gradePlans.length) return null;
    return gradePlans.find((p) => p.id === selectedPlanId) || gradePlans[0];
  }, [gradePlans, selectedPlanId]);

  const activeRoom = useMemo(() => {
    if (!activePlan?.rooms.length) return null;
    return activePlan.rooms.find((r) => r.id === selectedRoomId) || activePlan.rooms[0];
  }, [activePlan, selectedRoomId]);

  if (plans.length === 0) {
    return null;
  }

  const roomSizeSummary = (plan: SubjectRoomPlan) => {
    const counts = plan.rooms.map((r) => r.studentIds.length);
    if (!counts.length) return '';
    const min = Math.min(...counts);
    const max = Math.max(...counts);
    return min === max ? `${min} HS/P` : `${min}–${max} HS/P`;
  };

  const deptText = (state.meta.department || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO')
    .replace(/GD\s*&\s*ĐT/gi, 'GIÁO DỤC VÀ ĐÀO TẠO')
    .toUpperCase();
  const cleanYear = (state.meta.schoolYear || '').replace(/\s*-\s*/g, '-').toUpperCase();
  const examLine = `${(state.meta.examName || 'KIỂM TRA').toUpperCase()} - NĂM HỌC ${cleanYear}`;

  const totalGradeRooms = gradePlans.reduce((sum, p) => sum + p.rooms.length, 0);

  const handleExportPdf = async (mode: 'room' | 'subject' | 'grade') => {
    if (exportingMode) return;
    let items: Array<{ plan: SubjectRoomPlan; rooms: SubjectRoomPlan['rooms'] }> = [];
    let filename = '';

    if (mode === 'room') {
      if (!activePlan || !activeRoom) return;
      items = [{ plan: activePlan, rooms: [activeRoom] }];
      filename = `niem_yet_khoi_${effectiveGrade}_${slugPart(activePlan.subject)}_p${String(activeRoom.roomNumber).padStart(2, '0')}.pdf`;
    } else if (mode === 'subject') {
      if (!activePlan) return;
      items = [{ plan: activePlan, rooms: activePlan.rooms }];
      filename = `niem_yet_khoi_${effectiveGrade}_${slugPart(activePlan.subject)}.pdf`;
    } else {
      if (!gradePlans.length) return;
      items = gradePlans.map((p) => ({ plan: p, rooms: p.rooms }));
      filename = `niem_yet_ca_khoi_${effectiveGrade}.pdf`;
    }

    setExportingMode(mode);
    try {
      const saved = await exportSubjectRoomsPDF(state.meta, items, state.students, filename);
      onNotify?.(`Đã xuất thành công file ${saved}.`, 'success');
    } catch (err) {
      onNotify?.(
        `Không thể xuất PDF: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setExportingMode(null);
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
          Xuất PDF danh sách niêm yết theo Khối &amp; Môn thi
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {activePlan && activeRoom && (
            <button
              type="button"
              disabled={exportingMode !== null}
              onClick={() => handleExportPdf('room')}
              className="btn btn-sm whitespace-nowrap"
            >
              {exportingMode === 'room' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="h-3.5 w-3.5" />
              )}
              {exportingMode === 'room' ? 'Đang xuất...' : 'Xuất PDF phòng này'}
            </button>
          )}
          {activePlan && (
            <button
              type="button"
              disabled={exportingMode !== null}
              onClick={() => handleExportPdf('subject')}
              className="btn btn-sm btn-soft whitespace-nowrap"
            >
              {exportingMode === 'subject' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="h-3.5 w-3.5" />
              )}
              {exportingMode === 'subject'
                ? 'Đang xuất...'
                : `Xuất PDF môn này (${activePlan.rooms.length}P)`}
            </button>
          )}
          {gradePlans.length > 0 && totalGradeRooms > 0 && (
            <button
              type="button"
              disabled={exportingMode !== null}
              onClick={() => handleExportPdf('grade')}
              className="btn btn-sm btn-primary whitespace-nowrap"
            >
              {exportingMode === 'grade' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="h-3.5 w-3.5" />
              )}
              {exportingMode === 'grade'
                ? 'Đang xuất...'
                : `Xuất PDF cả Khối ${effectiveGrade} (${totalGradeRooms}P)`}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3 p-3.5">
        {/* Chọn Khối */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-semibold text-[#475569]">Khối:</span>
          {availableGrades.map((g) => {
            const isActive = g === effectiveGrade;
            const gPlans = plans.filter((p) => p.grade === g);
            return (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setSelectedGrade(g);
                  const first = plans.find((p) => p.grade === g);
                  setSelectedPlanId(first?.id || '');
                  setSelectedRoomId(first?.rooms[0]?.id || '');
                }}
                className={`rounded-md border px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${
                  isActive
                    ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                    : 'border-[var(--border)] bg-white text-[#334155] hover:bg-[#f4f7fb]'
                }`}
              >
                Khối {g} ({gPlans.length} môn)
              </button>
            );
          })}
        </div>

        {/* Chọn Môn thi trong khối */}
        <div className="flex flex-wrap gap-1.5 rounded-md border border-[var(--border)] bg-[#f8fafc] p-2">
          {gradePlans.map((p) => {
            const isActive = p.id === activePlan?.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedPlanId(p.id);
                  setSelectedRoomId(p.rooms[0]?.id || '');
                }}
                className={`rounded border px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                  isActive
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]'
                    : 'border-[var(--border)] bg-white text-[#334155] hover:bg-[#f1f5f9]'
                }`}
              >
                <span>{p.subject}</span>
                <span className="ml-1.5 text-[11px] font-normal text-[#64748b] tabular-nums">
                  ({p.totalStudents} HS · {p.rooms.length}P)
                </span>
              </button>
            );
          })}
        </div>

        {/* Chọn Phòng số */}
        {activePlan && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-semibold text-[#475569]">
                Phòng ({activePlan.rooms.length} phòng · {roomSizeSummary(activePlan)}):
              </span>
              {activePlan.rooms.map((rm) => {
                const isActive = rm.id === activeRoom?.id;
                return (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() => setSelectedRoomId(rm.id)}
                    className={`rounded border px-2 py-1 text-[11.5px] tabular-nums transition-colors ${
                      isActive
                        ? 'border-[var(--accent)] bg-[var(--accent)] font-semibold text-white'
                        : 'border-[var(--border)] bg-white text-[#334155] hover:bg-[#f4f7fb]'
                    }`}
                  >
                    P.{String(rm.roomNumber).padStart(2, '0')} ({rm.studentIds.length})
                  </button>
                );
              })}
            </div>

            {/* Xem trước đúng chuẩn PDF niem-yet_chung_12.pdf */}
            {activeRoom && (
              <div className="overflow-x-auto rounded-lg border border-[var(--border-strong)] bg-[#dce3ec] p-4">
                <div className="print-sheet niemyet-sheet mx-auto mb-0 min-h-0">
                  <div className="niemyet-header">
                    <div className="niemyet-col-left">
                      <div className="niemyet-dept">{deptText}</div>
                      <div className="niemyet-school">{(state.meta.school || '').toUpperCase()}</div>
                      <div className="niemyet-exam">{examLine}</div>
                    </div>
                    <div className="niemyet-col-right">
                      <div className="niemyet-title">DANH SÁCH NIÊM YẾT</div>
                      <div className="niemyet-room">
                        Phòng số: <strong>{String(activeRoom.roomNumber).padStart(2, '0')}</strong>
                      </div>
                      <div className="niemyet-subject">
                        Môn: {activePlan.subject.toUpperCase()}
                      </div>
                    </div>
                  </div>

                  <table className="niemyet-table">
                    <thead>
                      <tr>
                        <th style={{ width: '42px' }}>STT</th>
                        <th style={{ width: '84px' }}>SBD</th>
                        <th>Họ và tên thí sinh</th>
                        <th style={{ width: '68px' }}>Lớp</th>
                        <th style={{ width: '140px' }}>Ghi chú</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeRoom.studentIds.map((sid, idx) => {
                        const st = studentMap.get(sid);
                        if (!st) return null;
                        return (
                          <tr key={sid}>
                            <td className="nm-center">{idx + 1}</td>
                            <td className="nm-center">{st.sbd}</td>
                            <td className="nm-name">{st.fullName}</td>
                            <td className="nm-center">{st.className}</td>
                            <td />
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  <div className="niemyet-footer-count">
                    Danh sách có {activeRoom.studentIds.length} thí sinh dự thi
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
