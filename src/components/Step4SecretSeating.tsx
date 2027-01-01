import { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Sparkles,
} from 'lucide-react';
import type { ExamState, FillOrder, Student } from '../types/exam';
import { buildRoomLayout } from '../lib/allocation';

interface SeatingProposal {
  id: string;
  title: string;
  description: string;
  aisles: number;
  desksPerAisle: number;
  seatsPerDesk: 1 | 2;
  capacity: number;
}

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

  const aisles = Math.max(1, Math.min(8, Number(view.defaultAisles) || 1));
  const desksPerAisle = Math.max(1, Math.min(16, Number(view.defaultDesksPerAisle) || 1));
  const seatsPerDesk: 1 | 2 = view.defaultSeatsPerDesk === 1 ? 1 : 2;
  const seatCapacity = aisles * desksPerAisle * seatsPerDesk;

  const { maxStudentsInRoom, overflowRoomsCount } = useMemo(() => {
    const roomSizes: number[] = hasSubjectPlans
      ? plans.flatMap((plan) =>
          (plan.rooms || [])
            .map((rm) => rm.studentIds?.length || 0)
            .filter((cnt) => cnt > 0)
        )
      : activeRooms.map((r) => r.studentIds?.length || 0).filter((cnt) => cnt > 0);
    if (roomSizes.length === 0) {
      return { maxStudentsInRoom: 0, overflowRoomsCount: 0 };
    }
    const max = Math.max(...roomSizes);
    const overflow = roomSizes.filter((cnt) => cnt > seatCapacity).length;
    return { maxStudentsInRoom: max, overflowRoomsCount: overflow };
  }, [hasSubjectPlans, plans, activeRooms, seatCapacity]);

  const requiredCapacity = maxStudentsInRoom || Math.max(1, Number(state.roomConfig.maxPerRoom) || 24);
  const isCapacityInsufficient = seatCapacity < requiredCapacity;

  const seatingProposals = useMemo<SeatingProposal[]>(() => {
    if (!isCapacityInsufficient) return [];
    const list: SeatingProposal[] = [];
    const seen = new Set<string>();
    const add = (p: Omit<SeatingProposal, 'capacity'>) => {
      if (p.aisles < 1 || p.aisles > 8 || p.desksPerAisle < 1 || p.desksPerAisle > 16) return;
      const capacity = p.aisles * p.desksPerAisle * p.seatsPerDesk;
      if (capacity < requiredCapacity) return;
      const sig = `${p.aisles}x${p.desksPerAisle}x${p.seatsPerDesk}`;
      if (seen.has(sig)) return;
      seen.add(sig);
      list.push({ ...p, capacity });
    };

    // Đề xuất 1: Tăng số bàn / dãy (giữ nguyên số dãy và số HS / bàn)
    const neededDesks = Math.ceil(requiredCapacity / (aisles * seatsPerDesk));
    if (neededDesks > desksPerAisle && neededDesks <= 16) {
      add({
        id: 'increase_desks',
        title: `Tăng số bàn / dãy lên ${neededDesks} bàn`,
        description: `Giữ nguyên ${aisles} dãy và ${seatsPerDesk} em/bàn → tổng ${aisles} × ${neededDesks} × ${seatsPerDesk} = ${aisles * neededDesks * seatsPerDesk} chỗ ngồi (đủ cho ${requiredCapacity} thí sinh).`,
        aisles,
        desksPerAisle: neededDesks,
        seatsPerDesk,
      });
    }

    // Đề xuất 2: Tăng số dãy bàn (giữ nguyên số bàn / dãy và số HS / bàn)
    const neededAisles = Math.ceil(requiredCapacity / (desksPerAisle * seatsPerDesk));
    if (neededAisles > aisles && neededAisles <= 8) {
      add({
        id: 'increase_aisles',
        title: `Tăng số dãy bàn lên ${neededAisles} dãy`,
        description: `Giữ nguyên ${desksPerAisle} bàn/dãy và ${seatsPerDesk} em/bàn → tổng ${neededAisles} × ${desksPerAisle} × ${seatsPerDesk} = ${neededAisles * desksPerAisle * seatsPerDesk} chỗ ngồi (đủ cho ${requiredCapacity} thí sinh).`,
        aisles: neededAisles,
        desksPerAisle,
        seatsPerDesk,
      });
    }

    // Đề xuất 3: Chuyển sang 2 em / bàn (nếu đang là 1 em / bàn)
    if (seatsPerDesk === 1) {
      const doubled = aisles * desksPerAisle * 2;
      if (doubled >= requiredCapacity) {
        add({
          id: 'switch_to_2_per_desk',
          title: 'Chuyển sang 2 em / bàn',
          description: `Giữ nguyên ${aisles} dãy × ${desksPerAisle} bàn → tổng ${aisles} × ${desksPerAisle} × 2 = ${doubled} chỗ ngồi (đủ cho ${requiredCapacity} thí sinh).`,
          aisles,
          desksPerAisle,
          seatsPerDesk: 2,
        });
      }
    }

    // Đề xuất dự phòng nếu cấu hình hiện tại quá nhỏ (vd 1 dãy × 1 bàn)
    if (list.length < 2) {
      const fallbackAisles = Math.min(8, Math.max(4, Math.ceil(requiredCapacity / 12)));
      const fallbackDesks = Math.min(16, Math.max(1, Math.ceil(requiredCapacity / (fallbackAisles * 2))));
      add({
        id: 'balanced_2_per_desk',
        title: `Bố trí cân đối: ${fallbackAisles} dãy × ${fallbackDesks} bàn × 2 em/bàn`,
        description: `Tổng sức chứa ${fallbackAisles * fallbackDesks * 2} chỗ ngồi, đủ cho phòng đông nhất (${requiredCapacity} thí sinh).`,
        aisles: fallbackAisles,
        desksPerAisle: fallbackDesks,
        seatsPerDesk: 2,
      });
    }

    if (list.length < 3 && requiredCapacity <= 128) {
      const stdAisles = Math.min(8, Math.max(4, Math.ceil(requiredCapacity / 10)));
      const stdDesks = Math.min(16, Math.max(1, Math.ceil(requiredCapacity / stdAisles)));
      add({
        id: 'balanced_1_per_desk',
        title: `Ngồi giãn cách 1 em/bàn: ${stdAisles} dãy × ${stdDesks} bàn`,
        description: `Tổng sức chứa ${stdAisles * stdDesks} chỗ ngồi (1 em/bàn), đủ cho ${requiredCapacity} thí sinh.`,
        aisles: stdAisles,
        desksPerAisle: stdDesks,
        seatsPerDesk: 1,
      });
    }

    return list.slice(0, 3);
  }, [isCapacityInsufficient, aisles, desksPerAisle, seatsPerDesk, requiredCapacity]);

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

  const applyAllRoomsWithConfig = (
    override?: { aisles: number; desksPerAisle: number; seatsPerDesk: 1 | 2 },
    appliedLabel?: string
  ) => {
    if (totalSeatingCharts === 0) {
      onNotify('Chưa có danh sách phòng thi nào. Hãy chạy tự động ở Bước 5 trước.', 'warning');
      return;
    }

    const effAisles = override?.aisles ?? aisles;
    const effDesks = override?.desksPerAisle ?? desksPerAisle;
    const effSeats = override?.seatsPerDesk ?? seatsPerDesk;
    const effCapacity = effAisles * effDesks * effSeats;

    if (effCapacity < requiredCapacity) {
      onNotify(
        `Không xếp được: chỉ có ${effCapacity} chỗ ngồi (${effAisles} × ${effDesks} × ${effSeats}), ít hơn ${requiredCapacity} thí sinh ở phòng đông nhất. Vui lòng chọn một đề xuất bên dưới.`,
        'warning'
      );
      return;
    }

    updateState((prev) => {
      const studentMap: Record<string, Student> = {};
      prev.students.forEach((s) => {
        studentMap[s.id] = s;
      });
      const nextSeatingView = override
        ? {
            ...prev.seatingView,
            defaultAisles: override.aisles,
            defaultDesksPerAisle: override.desksPerAisle,
            defaultSeatsPerDesk: override.seatsPerDesk,
          }
        : prev.seatingView;
      const layoutOpts = {
        aisles: nextSeatingView.defaultAisles,
        desksPerAisle: nextSeatingView.defaultDesksPerAisle,
        seatsPerDesk: nextSeatingView.defaultSeatsPerDesk,
        fillOrder: nextSeatingView.defaultFillOrder,
        avoidSameClassAdjacent: nextSeatingView.avoidSameClassAdjacent !== false,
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
        seatingView: nextSeatingView,
        subjectRoomPlans: nextSubjectRoomPlans,
        rooms: nextRooms,
      };
    });

    const prefix = appliedLabel ? `Đã áp dụng đề xuất (${appliedLabel}) — ` : '';
    onNotify(
      `${prefix}Đã xếp chỗ ngồi bí mật cho ${totalSeatingCharts} sơ đồ phòng (ẩn hoàn toàn khỏi tra cứu công khai).`,
      'success'
    );
  };

  const handleApplyAllRooms = () => {
    applyAllRoomsWithConfig();
  };

  const handleApplyProposal = (prop: SeatingProposal) => {
    applyAllRoomsWithConfig(
      {
        aisles: prop.aisles,
        desksPerAisle: prop.desksPerAisle,
        seatsPerDesk: prop.seatsPerDesk,
      },
      prop.title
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

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span
              className={`text-[12.5px] font-medium tabular-nums ${
                isCapacityInsufficient ? 'text-[#b45309]' : 'text-[#475569]'
              }`}
            >
              Sức chứa hiện tại: {aisles} × {desksPerAisle} × {seatsPerDesk} ={' '}
              <strong>{seatCapacity} chỗ</strong> / phòng (cần tối thiểu{' '}
              <strong>{requiredCapacity} chỗ</strong>)
            </span>
            <button type="button" onClick={handleApplyAllRooms} className="btn btn-accent">
              <Sparkles className="h-4 w-4" />
              Tự động xếp chỗ ngồi bí mật cho tất cả phòng
            </button>
          </div>
        </div>
      </div>

      {isCapacityInsufficient && (
        <div className="rounded-xl border border-[#f59e0b]/60 bg-[#fffbeb] p-4 text-[13px] leading-relaxed text-[#78350f]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#d97706]" />
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-[#78350f]">
                Không xếp được — Tổng số chỗ ngồi đang ít hơn số thí sinh tối đa trong một phòng
              </div>
              <p className="mt-0.5 text-[12.5px] text-[#92400e]">
                {aisles} dãy × {desksPerAisle} bàn/dãy × {seatsPerDesk} em/bàn ={' '}
                <strong>{seatCapacity} chỗ</strong>, nhưng phòng đông nhất có{' '}
                <strong>{requiredCapacity} thí sinh</strong>
                {overflowRoomsCount > 0 ? ` (${overflowRoomsCount} sơ đồ phòng bị thiếu chỗ)` : ''}. Vui lòng chọn một đề xuất bên dưới hoặc tự điều chỉnh lại thông số.
              </p>
            </div>
          </div>

          {seatingProposals.length > 0 && (
            <div className="mt-3 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] p-3">
              <div className="mb-2 text-[12.5px] font-semibold text-[var(--primary)]">
                Đề xuất chỉnh sửa để bạn xác nhận (chỉ áp dụng khi bấm Đồng ý)
              </div>
              <div className="grid grid-cols-1 gap-2.5">
                {seatingProposals.map((prop) => (
                  <div
                    key={prop.id}
                    className="flex flex-col gap-2.5 rounded-lg border border-[#dbeafe] bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#0f172a]">{prop.title}</span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#dcfce7] px-2 py-0.5 text-[11.5px] font-semibold text-[#166534]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {prop.capacity} chỗ
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12.5px] text-[#475569]">{prop.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleApplyProposal(prop)}
                      className="btn btn-primary btn-sm shrink-0 self-start sm:self-center"
                    >
                      Đồng ý &amp; Áp dụng
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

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
