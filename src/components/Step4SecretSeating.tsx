import { useMemo } from 'react';
import { ChevronLeft, ChevronRight, Lock, Sparkles } from 'lucide-react';
import type { ExamState, FillOrder, Student } from '../types/exam';
import { buildRoomLayout } from '../lib/allocation';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onGoStep: (step: number) => void;
}

const FILL_ORDER_OPTIONS: Array<{ id: FillOrder; label: string }> = [
  { id: 'zigzag', label: 'Ziczac theo dãy (cột)' },
  { id: 'zigzag_row', label: 'Ziczac theo hàng (ngang)' },
  { id: 'vertical', label: 'Theo cột dọc (từ bục giảng xuống)' },
  { id: 'horizontal', label: 'Theo hàng ngang (từ trái sang phải)' },
];

export function Step4SecretSeating({ state, updateState, onNotify, onGoStep }: Props) {
  const view = state.seatingView;
  const plans = state.subjectRoomPlans || [];
  const hasSubjectPlans = plans.length > 0;

  const activeRooms = useMemo(
    () => state.rooms.filter((r) => (r.studentIds?.length || 0) > 0),
    [state.rooms]
  );

  const totalSeatingCharts = useMemo(() => {
    if (hasSubjectPlans) {
      return plans.reduce(
        (sum, plan) =>
          sum + (plan.rooms || []).filter((rm) => (rm.studentIds?.length || 0) > 0).length,
        0
      );
    }
    return activeRooms.length;
  }, [hasSubjectPlans, plans, activeRooms.length]);

  const laidOutCount = useMemo(() => {
    if (hasSubjectPlans) {
      return plans.reduce(
        (sum, plan) =>
          sum +
          (plan.rooms || []).filter(
            (rm) =>
              (rm.studentIds?.length || 0) > 0 &&
              rm.layout &&
              Array.isArray(rm.layout.seats)
          ).length,
        0
      );
    }
    return activeRooms.filter((r) => r.layout && Array.isArray(r.layout.seats)).length;
  }, [hasSubjectPlans, plans, activeRooms]);

  const avoidSameClass = view.avoidSameClassAdjacent !== false;

  const patchSeating = (patch: Partial<ExamState['seatingView']>) => {
    updateState((prev) => ({
      ...prev,
      seatingView: {
        ...prev.seatingView,
        ...patch,
      },
    }));
  };

  const handleApplyAllRooms = () => {
    if (totalSeatingCharts === 0) {
      onNotify('Chưa có danh sách phòng thi nào. Hãy chạy tự động ở Bước 5 trước.', 'warning');
      return;
    }

    updateState((prev) => {
      const studentMap: Record<string, Student> = {};
      prev.students.forEach((s) => {
        studentMap[s.id] = s;
      });
      const layoutOpts = {
        aisles: prev.seatingView.defaultAisles,
        desksPerAisle: prev.seatingView.defaultDesksPerAisle,
        seatsPerDesk: prev.seatingView.defaultSeatsPerDesk,
        fillOrder: prev.seatingView.defaultFillOrder,
        avoidSameClassAdjacent: prev.seatingView.avoidSameClassAdjacent !== false,
        studentMap,
      };

      const nextSubjectRoomPlans = (prev.subjectRoomPlans || []).map((plan) => ({
        ...plan,
        rooms: (plan.rooms || []).map((rm) => {
          if ((rm.studentIds?.length || 0) === 0) return rm;
          return {
            ...rm,
            layout: buildRoomLayout(
              {
                id: rm.id,
                name: rm.roomName,
                floor: rm.floor || 1,
                capacity: rm.capacity || 24,
                comboLabel: plan.subject,
                studentIds: rm.studentIds || [],
                layout: null,
              },
              layoutOpts
            ),
          };
        }),
      }));

      const nextRooms = prev.rooms.map((room) => {
        if ((room.studentIds?.length || 0) === 0) return room;
        return {
          ...room,
          layout: buildRoomLayout(room, layoutOpts),
        };
      });

      return {
        ...prev,
        subjectRoomPlans: nextSubjectRoomPlans,
        rooms: nextRooms,
      };
    });

    onNotify(
      `Đã xếp chỗ ngồi bí mật cho ${totalSeatingCharts} sơ đồ phòng (tỉ lệ 1–1 theo từng Khối · Môn · Phòng, ẩn hoàn toàn khỏi tra cứu công khai).`,
      'success'
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="notice-bar mb-0">
        <div className="flex min-w-0 items-center gap-2">
          <Lock className="h-4 w-4 shrink-0 text-[var(--primary)]" />
          <p className="font-medium text-[var(--primary)]">
            Sơ đồ phòng thi &amp; chỗ ngồi là dữ liệu bí mật nội bộ — KHÔNG đưa vào link tra cứu công khai, chỉ dùng để xuất file in ở Bước 8.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onGoStep(5)} className="btn btn-sm">
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <button type="button" onClick={() => onGoStep(7)} className="btn btn-primary btn-sm">
            Tiếp tục: Tùy chỉnh lịch thi
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            Quy tắc xếp chỗ ngồi bí mật
          </h3>
          <span className="text-[12.5px] text-[#64748b] tabular-nums">
            Đã xếp: {laidOutCount} / {totalSeatingCharts} sơ đồ phòng
          </span>
        </div>

        <div className="flex flex-col gap-4 p-4">
          <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[var(--border)] bg-[#f8fafc] px-3.5 py-3 text-[13.5px] font-medium text-[#0f172a]">
            <input
              type="checkbox"
              checked={avoidSameClass}
              onChange={(e) => patchSeating({ avoidSameClassAdjacent: e.target.checked })}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Không xếp 2 học sinh cùng lớp ngồi cạnh nhau</span>
          </label>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="form-group mb-0">
              <label>Số dãy bàn</label>
              <input
                type="number"
                min={1}
                max={8}
                className="form-control form-control-sm tabular-nums"
                value={view.defaultAisles}
                onChange={(e) =>
                  patchSeating({
                    defaultAisles: Math.max(1, Math.min(8, Number.parseInt(e.target.value, 10) || 4)),
                  })
                }
              />
            </div>
            <div className="form-group mb-0">
              <label>Số bàn / dãy</label>
              <input
                type="number"
                min={1}
                max={16}
                className="form-control form-control-sm tabular-nums"
                value={view.defaultDesksPerAisle}
                onChange={(e) =>
                  patchSeating({
                    defaultDesksPerAisle: Math.max(
                      1,
                      Math.min(16, Number.parseInt(e.target.value, 10) || 6)
                    ),
                  })
                }
              />
            </div>
            <div className="form-group mb-0">
              <label>Số HS / bàn</label>
              <select
                className="form-control form-control-sm"
                value={view.defaultSeatsPerDesk}
                onChange={(e) =>
                  patchSeating({
                    defaultSeatsPerDesk: Number(e.target.value) === 1 ? 1 : 2,
                  })
                }
              >
                <option value={1}>1 em / bàn</option>
                <option value={2}>2 em / bàn</option>
              </select>
            </div>
            <div className="form-group mb-0">
              <label>Kiểu đổ ghế</label>
              <select
                className="form-control form-control-sm"
                value={view.defaultFillOrder}
                onChange={(e) =>
                  patchSeating({ defaultFillOrder: e.target.value as FillOrder })
                }
              >
                {FILL_ORDER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button type="button" onClick={handleApplyAllRooms} className="btn btn-accent">
              <Sparkles className="h-4 w-4" />
              Tự động xếp chỗ ngồi bí mật cho tất cả phòng
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <button type="button" onClick={() => onGoStep(5)} className="btn">
          <ChevronLeft className="h-4 w-4" />
          Quay lại
        </button>
        <button type="button" onClick={() => onGoStep(7)} className="btn btn-primary">
          Tiếp tục: Tùy chỉnh lịch thi &amp; ghi chú
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
