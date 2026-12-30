import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ExamState } from '../types/exam';
import { getSubjectDisplayShort, makeDeptExamKey } from '../lib/subjectRooms';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onGoStep: (step: number) => void;
}

export function Step6ScheduleReview({ state, updateState, onGoStep }: Props) {
  const schedule = state.autoSchedule || [];
  const uniqueDays = new Set(schedule.map((e) => e.date)).size;

  return (
    <div className="flex flex-col gap-5">
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Kiểm tra và chỉnh ghi chú đề thi (<strong>Đề trường</strong> / <strong>Đề Sở</strong>) cho từng ca trước khi xuất bản biểu mẫu hành chính.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onGoStep(6)} className="btn btn-sm">
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <button type="button" onClick={() => onGoStep(8)} className="btn btn-primary btn-sm">
            Tiếp tục: Xuất biểu mẫu
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {schedule.length === 0 ? (
        <div className="card">
          <div className="p-6 text-center text-[13.5px] text-[var(--text-muted)]">
            Chưa có lịch thi tự động. Vui lòng quay lại Bước 5 để chạy chia phòng &amp; xếp lịch thi.
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="card-header">
            <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
              Lịch thi chi tiết ({schedule.length} ca · {uniqueDays} ngày)
            </h3>
            <span className="text-[12px] text-[var(--text-soft)]">
              Thay đổi tự động đồng bộ sang biểu mẫu lịch thi ở Bước 8
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="w-28">Ngày / Thứ</th>
                  <th className="w-16 text-center">Buổi</th>
                  <th className="w-16 text-center">Khối</th>
                  <th>Môn kiểm tra</th>
                  <th className="w-16 text-center">Phút</th>
                  <th className="w-20 text-center">Phát đề</th>
                  <th className="w-20 text-center">Bắt đầu</th>
                  <th className="w-20 text-center">Thu bài</th>
                  <th className="w-20 text-center">Số phòng</th>
                  <th className="w-32 text-center">Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {schedule.map((e) => (
                  <tr key={e.id}>
                    <td className="tabular-nums">
                      <div className="font-medium text-[#0f172a]">{e.date}</div>
                      <div className="text-[11px] text-[#64748b]">{e.weekday}</div>
                    </td>
                    <td className="text-center">{e.period}</td>
                    <td className="text-center font-semibold text-[var(--primary)]">
                      K{e.grade}
                    </td>
                    <td className="font-medium">{getSubjectDisplayShort(e.subject)}</td>
                    <td className="text-center tabular-nums">{e.durationMin}</td>
                    <td className="text-center tabular-nums">{e.handoutTime}</td>
                    <td className="text-center font-semibold tabular-nums">{e.startTime}</td>
                    <td className="text-center tabular-nums">{e.endTime}</td>
                    <td className="text-center tabular-nums">{e.roomCount}</td>
                    <td className="text-center">
                      <select
                        className="form-control form-control-sm w-28 text-[12px]"
                        value={e.note === 'Đề Sở' ? 'Đề Sở' : 'Đề trường'}
                        onChange={(ev) => {
                          const val = ev.target.value;
                          const key = makeDeptExamKey(e.grade, e.subject);
                          updateState((prev) => {
                            const prevKeys = prev.autoScheduleConfig?.deptExamKeys || [];
                            const nextKeys =
                              val === 'Đề Sở'
                                ? [...new Set([...prevKeys, key])]
                                : prevKeys.filter((k) => k !== key);
                            return {
                              ...prev,
                              autoScheduleConfig: prev.autoScheduleConfig
                                ? { ...prev.autoScheduleConfig, deptExamKeys: nextKeys }
                                : prev.autoScheduleConfig,
                              autoSchedule: (prev.autoSchedule || []).map((row) =>
                                row.id === e.id ? { ...row, note: val } : row
                              ),
                            };
                          });
                        }}
                      >
                        <option value="Đề trường">Đề trường</option>
                        <option value="Đề Sở">Đề Sở</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between pt-1">
        <button type="button" onClick={() => onGoStep(6)} className="btn">
          <ChevronLeft className="h-4 w-4" />
          Quay lại
        </button>
        <button
          type="button"
          onClick={() => onGoStep(8)}
          className="btn btn-primary shrink-0 whitespace-nowrap"
        >
          Tiếp tục: Xuất biểu mẫu hành chính
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
