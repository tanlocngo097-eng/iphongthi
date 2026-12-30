import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ExamState, FillOrder, Room, Student } from '../types/exam';
import {
  buildRoomLayout,
  buildSeatFillOrder,
  findSameClassAdjacentSeats,
  optimizeSeatingNoAdjacentClass,
} from '../lib/allocation';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onGoStep: (step: number) => void;
}

export function Step3Seating({ state, updateState, onNotify, onGoStep }: Props) {
  const activeRooms = useMemo(
    () => state.rooms.filter((r) => (r.studentIds?.length || 0) > 0),
    [state.rooms]
  );

  const studentMap = useMemo(() => {
    const map: Record<string, Student> = {};
    state.students.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [state.students]);

  const selectedRoom: Room | null = useMemo(() => {
    if (!activeRooms.length) return null;
    return (
      activeRooms.find((r) => r.id === state.seatingView.selectedRoomId) || activeRooms[0]
    );
  }, [activeRooms, state.seatingView.selectedRoomId]);

  const [draftAisles, setDraftAisles] = useState(state.seatingView.defaultAisles);
  const [draftDesks, setDraftDesks] = useState(state.seatingView.defaultDesksPerAisle);
  const [draftSeatsPerDesk, setDraftSeatsPerDesk] = useState(
    state.seatingView.defaultSeatsPerDesk
  );
  const [draftFillOrder, setDraftFillOrder] = useState<FillOrder>(
    state.seatingView.defaultFillOrder
  );

  const [selectedSwapIdx, setSelectedSwapIdx] = useState<number | null>(null);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // Đồng bộ thông số draft khi đổi phòng
  useEffect(() => {
    if (!selectedRoom) return;
    if (selectedRoom.layout) {
      setDraftAisles(selectedRoom.layout.aisles);
      setDraftDesks(selectedRoom.layout.desksPerAisle);
      setDraftSeatsPerDesk(selectedRoom.layout.seatsPerDesk);
      setDraftFillOrder(selectedRoom.layout.fillOrder);
    } else {
      const generated = buildRoomLayout(selectedRoom, {
        aisles: state.seatingView.defaultAisles,
        desksPerAisle: state.seatingView.defaultDesksPerAisle,
        seatsPerDesk: state.seatingView.defaultSeatsPerDesk,
        fillOrder: state.seatingView.defaultFillOrder,
      });
      updateState((prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.id === selectedRoom.id ? { ...r, layout: generated } : r
        ),
      }));
    }
    setSelectedSwapIdx(null);
  }, [selectedRoom?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!selectedRoom || !selectedRoom.layout) {
    return (
      <div>
        <div className="mb-3.5">
          <h2 className="text-[18px] font-semibold tracking-tight text-[var(--primary)]">
            3. Sơ đồ chỗ ngồi
          </h2>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Tùy biến số dãy bàn, số bàn/dãy, quy tắc đổ Ziczac / dọc / ngang và kéo thả đổi chỗ.
          </p>
        </div>
        <div className="card px-6 py-12 text-center">
          <h3 className="text-[16px] font-semibold text-[var(--primary)]">
            Chưa có phòng thi nào được chia
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-[13px] text-[#475569]">
            Vui lòng thực hiện chia phòng thi và đánh SBD ở <strong>Bước 2</strong> trước khi thiết
            lập sơ đồ chỗ ngồi.
          </p>
          <button
            type="button"
            onClick={() => onGoStep(2)}
            className="btn btn-primary mt-4"
          >
            <ChevronLeft className="h-4 w-4" />
            Quay lại Bước 2: Chia phòng &amp; SBD
          </button>
        </div>
      </div>
    );
  }

  const layout = selectedRoom.layout;
  const { aisles, desksPerAisle, seatsPerDesk, fillOrder, seats } = layout;
  const fillSequence = buildSeatFillOrder(aisles, desksPerAisle, seatsPerDesk, fillOrder);
  const orderNumMap: Record<number, number> = {};
  fillSequence.forEach((seatIdx, pos) => {
    orderNumMap[seatIdx] = pos + 1;
  });

  const warnSet = findSameClassAdjacentSeats(selectedRoom, studentMap);
  const totalSeats = seats.length;
  const occupiedCount = seats.filter((id) => id && studentMap[id]).length;
  const emptyCount = totalSeats - occupiedCount;
  // Luôn hiển thị góc nhìn từ dưới lớp nhìn lên bảng: Dãy 1 → 2 → 3 → 4 từ trái sang phải, Bàn 1 gần bảng nhất ở trên.
  const aisleOrder = Array.from({ length: aisles }, (_, i) => i);
  const deskOrder = Array.from({ length: desksPerAisle }, (_, i) => i);
  const seatPosOrder = Array.from({ length: seatsPerDesk }, (_, i) => i);

  const performSwap = (idxA: number, idxB: number) => {
    if (idxA === idxB) return;
    updateState((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) => {
        if (r.id !== selectedRoom.id || !r.layout) return r;
        const nextSeats = [...r.layout.seats];
        const tmp = nextSeats[idxA];
        nextSeats[idxA] = nextSeats[idxB];
        nextSeats[idxB] = tmp;
        return { ...r, layout: { ...r.layout, seats: nextSeats } };
      }),
    }));
    setSelectedSwapIdx(null);
    onNotify('Đã đổi chỗ thành công giữa 2 vị trí.', 'success');
  };

  const handleRefillCurrent = () => {
    const nextLayout = buildRoomLayout(selectedRoom, {
      aisles: draftAisles,
      desksPerAisle: draftDesks,
      seatsPerDesk: draftSeatsPerDesk,
      fillOrder: draftFillOrder,
    });
    updateState((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) =>
        r.id === selectedRoom.id ? { ...r, layout: nextLayout } : r
      ),
    }));
    setDraftDesks(nextLayout.desksPerAisle);
    setSelectedSwapIdx(null);
    const label =
      draftFillOrder === 'zigzag'
        ? 'Ziczac theo dãy (cột)'
        : draftFillOrder === 'zigzag_row'
          ? 'Ziczac theo hàng (ngang)'
          : draftFillOrder === 'vertical'
            ? 'Hàng dọc'
            : 'Hàng ngang';
    onNotify(`Đã đổ lại sơ đồ ${selectedRoom.name} (${label}).`, 'success');
  };

  const handleApplyAllRooms = () => {
    updateState((prev) => ({
      ...prev,
      seatingView: {
        ...prev.seatingView,
        defaultAisles: draftAisles,
        defaultDesksPerAisle: draftDesks,
        defaultSeatsPerDesk: draftSeatsPerDesk,
        defaultFillOrder: draftFillOrder,
      },
      rooms: prev.rooms.map((r) =>
        r.studentIds.length > 0
          ? {
              ...r,
              layout: buildRoomLayout(r, {
                aisles: draftAisles,
                desksPerAisle: draftDesks,
                seatsPerDesk: draftSeatsPerDesk,
                fillOrder: draftFillOrder,
              }),
            }
          : r
      ),
    }));
    setSelectedSwapIdx(null);
    onNotify(`Đã áp dụng bố cục & đổ lại sơ đồ cho ${activeRooms.length} phòng thi.`, 'success');
  };

  const handleOptimizeNoSameClass = () => {
    const res = optimizeSeatingNoAdjacentClass(selectedRoom, studentMap);
    updateState((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) =>
        r.id === selectedRoom.id ? { ...r, layout: res.nextLayout } : r
      ),
    }));
    setSelectedSwapIdx(null);
    if (res.before === 0) {
      onNotify('Sơ đồ hiện tại đã không có cặp thí sinh cùng lớp ngồi liền kề.', 'success');
    } else if (res.after < res.before) {
      onNotify(
        `Đã tối ưu: giảm từ ${res.before} xuống còn ${res.after} ghế liền kề cùng lớp (giữ nguyên HS ưu tiên Tầng 1).`,
        'success'
      );
    } else {
      onNotify(
        'Không thể giảm thêm số ghế cùng lớp liền kề do cơ cấu lớp trong phòng.',
        'info'
      );
    }
  };

  const stageBar = (
    <div className="mb-3 flex items-center justify-center">
      <div className="w-full max-w-sm rounded bg-[var(--primary)] px-4 py-1.5 text-center text-[11.5px] font-semibold tracking-wider text-white">
        BỤC GIẢNG / BÀN GIÁM THỊ &amp; BẢNG VIẾT
      </div>
    </div>
  );

  const getAisleArrow = (aIdx: number): string => {
    if (fillOrder === 'vertical') return '↓';
    if (fillOrder === 'zigzag') {
      const goesDownFromStage = aIdx % 2 === 0;
      return goesDownFromStage ? '↓' : '↑';
    }
    return '';
  };

  const getDeskRowArrow = (dIdx: number): string => {
    if (fillOrder === 'horizontal') return '→';
    if (fillOrder === 'zigzag_row') {
      const goesRightFromAisle1 = dIdx % 2 === 0;
      return goesRightFromAisle1 ? '→' : '←';
    }
    return '';
  };

  const activeFillLabel =
    fillOrder === 'zigzag'
      ? 'Ziczac theo dãy (Dãy 1 từ bục giảng → cuối, Dãy 2 từ cuối → bục giảng...)'
      : fillOrder === 'zigzag_row'
        ? 'Ziczac theo hàng (Bàn 1 trái → phải, Bàn 2 phải → trái...)'
        : fillOrder === 'vertical'
          ? 'Hàng dọc (mỗi dãy đều từ bục giảng → cuối)'
          : 'Hàng ngang (mỗi bàn đều từ Dãy 1 → Dãy cuối)';

  const draftDiffersFromCurrent =
    draftFillOrder !== fillOrder ||
    draftAisles !== aisles ||
    draftDesks !== desksPerAisle ||
    draftSeatsPerDesk !== seatsPerDesk;

  const seatingGrid = (
    <div className="mx-auto flex min-w-max items-start justify-center gap-4">
      {aisleOrder.map((a) => {
        const aisleArrow = getAisleArrow(a);
        return (
        <div key={a} className="flex flex-col gap-2">
          <div className="flex items-center justify-center gap-1.5 rounded bg-[var(--primary-soft)] px-2.5 py-1 text-center text-[11.5px] font-semibold text-[var(--primary)]">
            <span>Dãy {a + 1}</span>
            {aisleArrow && (
              <span
                className="font-mono text-[13px] font-bold text-[var(--accent)]"
                title={aisleArrow === '↓' ? 'Đánh số từ trên xuống' : 'Đánh số từ dưới lên'}
              >
                {aisleArrow}
              </span>
            )}
          </div>
          {deskOrder.map((d) => {
            const rowArrow = getDeskRowArrow(d);
            return (
            <div key={d}>
              <div className="mb-0.5 flex items-center justify-center gap-1 text-[10px] font-medium text-[#64748b]">
                <span>Bàn {d + 1}</span>
                {rowArrow && (
                  <span className="font-mono text-[11px] font-bold text-[var(--accent)]">
                    {rowArrow}
                  </span>
                )}
              </div>
              <div className="flex gap-1 rounded border border-[#cbd5e1] bg-white p-1">
                {seatPosOrder.map((sp) => {
                  const idx = (a * desksPerAisle + d) * seatsPerDesk + sp;
                  const sid = seats[idx];
                  const st = sid ? studentMap[sid] : null;
                  const isWarn = Boolean(st && warnSet.has(idx));
                  const isSwapSel = selectedSwapIdx === idx;
                  const isDragOver = dragOverIdx === idx;
                  const isDragging = draggedIdx === idx;

                  const baseCls = [
                    'w-[206px] min-h-[60px] overflow-hidden rounded-sm border text-center transition-colors select-none',
                    st ? 'grid grid-cols-[36%_64%] items-stretch' : 'flex flex-col items-center justify-center px-2 py-1.5',
                    isDragging ? 'opacity-45' : '',
                    isDragOver
                      ? 'border-2 border-[var(--primary)] bg-[var(--primary-soft)]'
                      : isSwapSel
                        ? 'border-2 border-[var(--accent)] bg-[#eff7f6]'
                        : !st
                          ? 'cursor-pointer border-dashed border-[#cbd5e1] bg-[#f8fafc] text-[#64748b] hover:border-[var(--primary)]'
                          : st.isDisability
                            ? 'cursor-grab border-[var(--accent)] bg-[#eff7f6] hover:border-[var(--primary)]'
                            : isWarn
                              ? 'cursor-grab border-[#94a3b8] border-l-[3px] border-l-[#334155] bg-[#f8fafc] hover:border-[var(--primary)]'
                              : 'cursor-grab border-[#d1dbe6] bg-white hover:border-[var(--primary)] hover:bg-[#f4f7fb]',
                  ]
                    .filter(Boolean)
                    .join(' ');

                  if (!st) {
                    return (
                      <div
                        key={idx}
                        className={baseCls}
                        title="Ghế trống — thả thí sinh vào đây hoặc nhấp chọn để đổi chỗ"
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (draggedIdx !== null && draggedIdx !== idx) setDragOverIdx(idx);
                        }}
                        onDragLeave={() => setDragOverIdx((prev) => (prev === idx ? null : prev))}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOverIdx(null);
                          const fromIdx =
                            draggedIdx !== null
                              ? draggedIdx
                              : Number.parseInt(e.dataTransfer.getData('text/plain'), 10);
                          setDraggedIdx(null);
                          if (!Number.isNaN(fromIdx)) performSwap(fromIdx, idx);
                        }}
                        onClick={() => {
                          if (selectedSwapIdx === null) setSelectedSwapIdx(idx);
                          else if (selectedSwapIdx === idx) setSelectedSwapIdx(null);
                          else performSwap(selectedSwapIdx, idx);
                        }}
                      >
                        <span className="text-[11px] font-medium">Trống</span>
                        <span className="text-[10px] tabular-nums">#{orderNumMap[idx] || idx + 1}</span>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={idx}
                      draggable
                      className={baseCls}
                      title={`${st.fullName} · Lớp ${st.className} — Kéo thả hoặc nhấp chọn 2 ghế để đổi chỗ`}
                      onDragStart={(e) => {
                        setDraggedIdx(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(idx));
                      }}
                      onDragEnd={() => {
                        setDraggedIdx(null);
                        setDragOverIdx(null);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (draggedIdx !== null && draggedIdx !== idx) setDragOverIdx(idx);
                      }}
                      onDragLeave={() => setDragOverIdx((prev) => (prev === idx ? null : prev))}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverIdx(null);
                        const fromIdx =
                          draggedIdx !== null
                            ? draggedIdx
                            : Number.parseInt(e.dataTransfer.getData('text/plain'), 10);
                        setDraggedIdx(null);
                        if (!Number.isNaN(fromIdx)) performSwap(fromIdx, idx);
                      }}
                      onClick={() => {
                        if (selectedSwapIdx === null) setSelectedSwapIdx(idx);
                        else if (selectedSwapIdx === idx) setSelectedSwapIdx(null);
                        else performSwap(selectedSwapIdx, idx);
                      }}
                    >
                      <div className="flex flex-col items-center justify-center px-1.5 py-1.5">
                        <span className="font-sans text-[13px] leading-tight font-extrabold text-[var(--primary)] tabular-nums">
                          {st.sbd}
                        </span>
                        <span className="mt-0.5 text-[9px] font-medium text-[#64748b] tabular-nums">
                          #{orderNumMap[idx] || ''}
                        </span>
                      </div>
                      <div className="flex flex-col items-center justify-center gap-0.5 px-1.5 py-1.5">
                        <div className="whitespace-nowrap text-[10.5px] leading-tight font-bold text-[#0f172a]">
                          {st.fullName}
                        </div>
                        <div className="text-[10px] leading-tight font-semibold text-[var(--primary)]">
                          {st.className}
                        </div>
                        {st.isDisability ? (
                          <span className="text-[9px] font-semibold text-[var(--accent)]">Ưu tiên</span>
                        ) : isWarn ? (
                          <span className="text-[9px] font-medium text-[#475569]">Cùng lớp</span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            );
          })}
        </div>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Kéo thả hoặc nhấp lần lượt 2 ghế để đổi chỗ. Hỗ trợ đảo góc nhìn Giám thị / cửa vào.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onGoStep(2)}
            className="btn btn-sm"
          >
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <button
            type="button"
            onClick={() => onGoStep(4)}
            className="btn btn-primary btn-sm"
          >
            Tiếp tục: Phân công giám thị
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="card">
        {/* Controls bar 1 */}
        <div className="toolbar">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[12.5px] font-semibold text-[var(--primary)]">Phòng thi:</label>
            <select
              className="form-control form-control-sm w-52 font-medium"
              value={selectedRoom.id}
              onChange={(e) => {
                const roomId = e.target.value;
                updateState((prev) => ({
                  ...prev,
                  seatingView: { ...prev.seatingView, selectedRoomId: roomId },
                }));
              }}
            >
              {activeRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} (Tầng {r.floor} · {r.studentIds.length} TS)
                </option>
              ))}
            </select>

            <label className="ml-1 text-[12px] font-medium text-[#475569]">Dãy:</label>
            <select
              className="form-control form-control-sm w-20"
              value={draftAisles}
              onChange={(e) => setDraftAisles(Number.parseInt(e.target.value, 10) || 3)}
            >
              {[2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n} dãy
                </option>
              ))}
            </select>

            <label className="text-[12px] font-medium text-[#475569]">Bàn/dãy:</label>
            <select
              className="form-control form-control-sm w-20"
              value={draftDesks}
              onChange={(e) => setDraftDesks(Number.parseInt(e.target.value, 10) || 4)}
            >
              {[2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map((n) => (
                <option key={n} value={n}>
                  {n} bàn
                </option>
              ))}
            </select>

            <label className="text-[12px] font-medium text-[#475569]">HS/bàn:</label>
            <select
              className="form-control form-control-sm w-24"
              value={draftSeatsPerDesk}
              onChange={(e) =>
                setDraftSeatsPerDesk(Number.parseInt(e.target.value, 10) === 1 ? 1 : 2)
              }
            >
              <option value={1}>1 em/bàn</option>
              <option value={2}>2 em/bàn</option>
            </select>

            <label className="text-[12px] font-medium text-[#475569]">Đổ ghế:</label>
            <select
              className="form-control form-control-sm w-44"
              value={draftFillOrder}
              onChange={(e) => setDraftFillOrder(e.target.value as FillOrder)}
            >
              <option value="zigzag">Ziczac theo dãy (cột)</option>
              <option value="zigzag_row">Ziczac theo hàng (ngang)</option>
              <option value="vertical">Hàng dọc (cùng chiều)</option>
              <option value="horizontal">Hàng ngang (cùng chiều)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleRefillCurrent}
              className="btn btn-primary btn-sm whitespace-nowrap"
            >
              Đổ lại sơ đồ
            </button>
            <button
              type="button"
              onClick={handleApplyAllRooms}
              className="btn btn-sm btn-soft whitespace-nowrap"
            >
              Áp dụng tất cả phòng
            </button>
            {warnSet.size > 0 && (
              <button
                type="button"
                onClick={handleOptimizeNoSameClass}
                className="btn btn-sm btn-accent whitespace-nowrap"
              >
                Tối ưu chống cùng lớp
              </button>
            )}
          </div>
        </div>

        {/* View angle & clean text summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-white px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[#334155]">
            <span className="font-semibold text-[var(--primary)]">Góc nhìn:</span>
            <span>Từ dưới lớp nhìn lên bảng (Dãy 1 → {aisles} từ trái sang phải)</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#475569] tabular-nums">
            <span>
              Sĩ số: <strong className="text-[var(--primary)]">{occupiedCount}</strong> / {totalSeats} ghế
            </span>
            <span aria-hidden="true">·</span>
            <span>Ghế trống: {emptyCount}</span>
            <span aria-hidden="true">·</span>
            <span className={warnSet.size === 0 ? 'font-medium text-[var(--accent)]' : 'text-[#334155]'}>
              {warnSet.size === 0
                ? 'Không có cặp cùng lớp liền kề'
                : `${warnSet.size} ghế liền kề cùng lớp`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[#f8fafc] px-3.5 py-2 text-[12px] text-[#334155]">
          <span>
            <strong className="text-[var(--primary)]">Kiểu đang áp dụng:</strong> {activeFillLabel}
          </span>
          {draftDiffersFromCurrent && (
            <span className="font-medium text-[var(--accent)]">
              Bạn vừa đổi cấu hình — nhấn &ldquo;Đổ lại sơ đồ&rdquo; để áp dụng
            </span>
          )}
        </div>

        <div className="p-3.5">
          {selectedSwapIdx !== null && (
            <div className="mb-3 rounded-md border border-[var(--border-strong)] bg-[#f4f7fb] px-3 py-2 text-[12.5px] text-[var(--primary)]">
              Đang chọn ghế <strong>#{orderNumMap[selectedSwapIdx] || selectedSwapIdx + 1}</strong>.
              Hãy nhấp vào ghế thứ 2 để đổi chỗ (hoặc nhấp lại để hủy).
            </div>
          )}

          <div className="overflow-x-auto rounded-md border border-[var(--border)] bg-[#f4f6f9] p-4">
            <div className="mb-2.5 text-center text-[11.5px] italic text-[#334155]">
              (Góc nhìn từ dưới lớp nhìn lên bảng)
            </div>
            {stageBar}
            {seatingGrid}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-[#475569]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-[2px] border border-[#d1dbe6] bg-white" />
              Thí sinh bình thường
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-[2px] border border-[var(--accent)] bg-[#eff7f6]" />
              Ưu tiên tầng 1 (khuyết tật)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-[2px] border border-[#94a3b8] border-l-[3px] border-l-[#334155] bg-[#f8fafc]" />
              Liền kề cùng lớp (vạch xám mảnh)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-[2px] border border-dashed border-[#cbd5e1] bg-[#f8fafc]" />
              Ghế trống
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
