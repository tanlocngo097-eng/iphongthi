import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ExamState } from '../types/exam';
import { DEFAULT_COMPULSORY_SUBJECTS } from '../lib/subjectRooms';
import { SubjectMatrixCard } from './SubjectMatrixCard';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onGoStep: (step: number) => void;
}

const COMPULSORY_CANDIDATES = ['Toán', 'Ngữ văn', 'Lịch sử', 'Tiếng Anh'];

export function Step2Config({ state, updateState, onNotify, onGoStep }: Props) {
  const compulsory = state.compulsorySubjects?.length
    ? state.compulsorySubjects
    : DEFAULT_COMPULSORY_SUBJECTS;

  const toggleCompulsory = (subject: string) => {
    const has = compulsory.includes(subject);
    const next = has ? compulsory.filter((s) => s !== subject) : [...compulsory, subject];
    updateState((prev) => ({
      ...prev,
      compulsorySubjects: next.length > 0 ? next : DEFAULT_COMPULSORY_SUBJECTS,
    }));
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Chọn các môn bắt buộc chung toàn trường ở mục 1, sau đó tick các môn lựa chọn / tổ hợp còn lại cho từng lớp ở mục 2.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onGoStep(1)} className="btn btn-sm">
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <button type="button" onClick={() => onGoStep(3)} className="btn btn-primary btn-sm">
            Tiếp tục: Phòng, ca &amp; lịch thi
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 1. Môn bắt buộc chung toàn trường */}
      <div className="card">
        <div className="card-header">
          <h3 className="text-[13.5px] font-semibold text-[var(--primary)]">
            1. Môn bắt buộc chung toàn trường
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-4 p-3.5 text-[13px]">
          {COMPULSORY_CANDIDATES.map((subj) => (
            <label key={subj} className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-[#0f172a]">
              <input
                type="checkbox"
                checked={compulsory.includes(subj)}
                onChange={() => toggleCompulsory(subj)}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>{subj}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Hướng dẫn phân tách 2 luồng ngoại ngữ khác / môn độc lập */}
      <div className="rounded-md border border-[#dbeafe] bg-[#f8fbff] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#334155]">
        <p className="mb-1">
          • Nếu có ít thí sinh dự thi ngoại ngữ khác (vd: <strong>Tiếng Pháp, Tiếng Trung, Tiếng Hàn, Tiếng Nhật...</strong>), vui lòng điền tên môn ngoại ngữ đó (vd: <em>Tiếng Pháp</em>) vào ô <strong>Ghi chú</strong> của học sinh.
        </p>
        <p>
          • Nếu muốn môn ngoại ngữ đó có lịch thi riêng không trùng với Tiếng Anh: trường hợp ít học sinh vẫn nhập ở cột <strong>Ghi chú</strong> (sau đó bật tùy chọn tách lịch ở Bước 3); trường hợp số lượng học sinh nhiều, hãy bấm nút <strong>[+ Thêm môn]</strong> ở bảng bên dưới để hệ thống tách thành môn độc lập và xếp lịch thi riêng không trùng với Tiếng Anh.
        </p>
      </div>

      {/* 2. Chọn môn thi / tổ hợp theo từng lớp (tự ẩn các môn bắt buộc đã tick ở trên) */}
      <SubjectMatrixCard
        state={state}
        updateState={updateState}
        onNotify={onNotify}
        title="2. Chọn môn thi / tổ hợp theo từng lớp"
        excludedSubjects={compulsory}
        allowAddCustomSubject
      />

      <div className="flex items-center justify-between">
        <button type="button" onClick={() => onGoStep(1)} className="btn">
          <ChevronLeft className="h-4 w-4" />
          Quay lại
        </button>
        <button type="button" onClick={() => onGoStep(3)} className="btn btn-primary">
          Tiếp tục: Phòng, ca &amp; lịch thi
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
