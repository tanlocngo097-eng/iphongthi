import { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, Loader2, MapPin, Search } from 'lucide-react';
import {
  fetchExamLookupFromSupabase,
  type ExamLookupRow,
  type PublicStudentRecord,
} from '../config/supabase';
import {
  SYSTEM_NAME,
  sanitizeLogoDataUrl,
} from '../lib/storage';
import { stripAccents } from '../lib/utils';

interface Props {
  mode: 'student' | 'teacher';
  code: string;
}

function formatDateDisplay(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return 'Chưa cập nhật';
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) return `${ymd[3]}/${ymd[2]}/${ymd[1]}`;
  return s;
}

export function PublicLookupView({ mode, code }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [record, setRecord] = useState<ExamLookupRow | null>(null);

  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<PublicStudentRecord | null>(null);
  const [studentChoices, setStudentChoices] = useState<PublicStudentRecord[]>([]);
  const [studentMessage, setStudentMessage] = useState('');

  const [filterDate, setFilterDate] = useState('');
  const [filterPeriod, setFilterPeriod] = useState('');
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setRecord(null);
    setLogoLoadFailed(false);
    setSelectedStudent(null);
    setStudentChoices([]);
    setStudentMessage('');
    setSubmittedQuery('');
    setQuery('');
    setFilterDate('');
    setFilterPeriod('');

    fetchExamLookupFromSupabase(code).then((res) => {
      if (!active) return;
      if (res.ok) {
        setRecord(res.data);
      } else {
        setError(res.error);
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [code, mode]);

  useEffect(() => {
    if (!record) return;
    const prefix =
      mode === 'student' ? 'HỆ THỐNG TRA CỨU PHÒNG THI' : 'TRA CỨU LỊCH COI THI';
    document.title = record.school_name ? `${prefix} - ${record.school_name}` : prefix;
  }, [record, mode]);

  const teacherDates = useMemo(() => {
    if (!record) return [];
    return [...new Set(record.teacher_data.map((r) => r.ngay).filter(Boolean))];
  }, [record]);

  const teacherPeriods = useMemo(() => {
    if (!record) return [];
    return [...new Set(record.teacher_data.map((r) => r.buoi).filter(Boolean))];
  }, [record]);

  const handleStudentSearch = () => {
    const trimmed = query.trim();
    setSelectedStudent(null);
    setStudentChoices([]);
    setStudentMessage('');

    if (!trimmed) {
      setStudentMessage('Vui lòng nhập số báo danh hoặc họ và tên.');
      return;
    }
    const list = record?.student_data || [];
    if (list.length === 0) {
      setStudentMessage('Chưa có dữ liệu phòng thi.');
      return;
    }

    const qNorm = stripAccents(trimmed);

    // 1. Khớp chính xác SBD
    const bySbd = list.find((st) => stripAccents(st.sbd) === qNorm);
    if (bySbd) {
      setSelectedStudent(bySbd);
      return;
    }

    // 2. Khớp chính xác Họ tên
    const exact = list.filter((st) => stripAccents(st.ho_ten) === qNorm);
    if (exact.length === 1) {
      setSelectedStudent(exact[0]);
      return;
    }
    if (exact.length > 1) {
      setStudentChoices(exact.slice(0, 20));
      return;
    }

    // 3. Khớp một phần Họ tên hoặc SBD
    const partial = list.filter(
      (st) =>
        stripAccents(st.ho_ten).includes(qNorm) || stripAccents(st.sbd).includes(qNorm)
    );
    if (partial.length === 1) {
      setSelectedStudent(partial[0]);
      return;
    }
    if (partial.length > 1) {
      setStudentChoices(partial.slice(0, 20));
      return;
    }

    setStudentMessage(
      'Không tìm thấy học sinh phù hợp. Hãy kiểm tra lại SBD hoặc họ và tên.'
    );
  };

  const teacherResults = useMemo(() => {
    if (mode !== 'teacher' || !record) return [];
    const qNorm = stripAccents(submittedQuery);
    if (!qNorm && !filterDate && !filterPeriod) return [];

    const filtered = record.teacher_data.filter((row) => {
      if (filterDate && row.ngay !== filterDate) return false;
      if (filterPeriod && row.buoi !== filterPeriod) return false;
      if (qNorm && !stripAccents(row.ten_gv).includes(qNorm)) return false;
      return true;
    });

    const grouped = new Map<string, typeof filtered>();
    filtered.forEach((row) => {
      const name = row.ten_gv.trim();
      if (!name) return;
      if (!grouped.has(name)) grouped.set(name, []);
      grouped.get(name)!.push(row);
    });

    return [...grouped.entries()].map(([name, items]) => ({ name, items }));
  }, [mode, record, submittedQuery, filterDate, filterPeriod]);

  const hasTeacherFilter = Boolean(
    stripAccents(submittedQuery) || filterDate || filterPeriod
  );

  const syncedLogo = sanitizeLogoDataUrl(record?.school_logo);
  const logoSrc = !logoLoadFailed && syncedLogo ? syncedLogo : null;

  return (
    <div
      className={`min-h-screen w-full px-3.5 py-5 sm:py-8 ${
        mode === 'student' ? 'flex items-center justify-center' : 'flex items-start justify-center'
      }`}
      style={{ background: 'linear-gradient(135deg, #e0f2fe, #f8fafc)' }}
    >
      <div
        className={`w-full rounded-[22px] bg-white p-5 shadow-[0_25px_50px_rgba(0,0,0,0.12)] sm:p-7 ${
          mode === 'student' ? 'max-w-[560px]' : 'my-3 max-w-[720px]'
        }`}
      >
        <div className="mb-5 flex items-center gap-3.5">
          {logoSrc ? (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-[#e0e7ff]">
              <img
                src={logoSrc}
                alt="Logo trường"
                className="h-11 w-11 object-contain"
                onError={() => setLogoLoadFailed(true)}
              />
            </div>
          ) : null}
          <div className="min-w-0">
            <h1 className="m-0 text-[18px] font-bold leading-snug text-[#0f172a] sm:text-[20px]">
              {mode === 'student' ? 'HỆ THỐNG TRA CỨU PHÒNG THI' : 'TRA CỨU LỊCH COI THI'}
            </h1>
            {loading ? (
              <p className="m-0 mt-0.5 text-[13px] text-[#64748b]">
                Đang tải thông tin...
              </p>
            ) : record?.school_name ? (
              <p className="m-0 mt-0.5 text-[13px] text-[#64748b]">
                {record.school_name}
              </p>
            ) : null}
            {record?.exam_name ? (
              <p className="m-0 mt-1 text-[13px] font-semibold text-[#084298]">
                {record.exam_name}
                {record.school_year ? ` · ${record.school_year}` : ''}
              </p>
            ) : null}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#e2e8f0] bg-[#f8fafc] px-4 py-10 text-[14px] text-[#334155]">
            <Loader2 className="h-4 w-4 animate-spin text-[#0b5ed7]" />
            <span>Đang tải dữ liệu tra cứu...</span>
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-[#fecaca] bg-[#fef2f2] px-4 py-5 text-center text-[14px] text-[#b91c1c]">
            {error}
          </div>
        ) : mode === 'student' ? (
          <>
            <div className="flex gap-2.5">
              <input
                type="text"
                className="min-w-0 flex-1 rounded-xl border border-[#c7d2fe] px-3.5 py-3 text-[14px] text-[#0f172a] outline-none focus:border-[#0b5ed7] focus:ring-2 focus:ring-[#0b5ed7]/15"
                placeholder="Nhập số báo danh hoặc họ và tên"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleStudentSearch();
                }}
              />
              <button
                type="button"
                onClick={handleStudentSearch}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border-0 bg-[#0b5ed7] px-5 py-3 text-[14px] font-semibold text-white transition-colors hover:bg-[#084298]"
              >
                <Search className="h-4 w-4" />
                Tra cứu
              </button>
            </div>
            <p className="mt-2.5 mb-3.5 text-[13px] text-[#64748b]">
              Gợi ý: Nhập số báo danh hoặc họ và tên học sinh (không cần dấu).
            </p>

            {studentMessage ? (
              <div className="rounded-xl bg-[#fef2f2] px-4 py-3 text-center text-[14px] text-[#dc2626]">
                {studentMessage}
              </div>
            ) : null}

            {studentChoices.length > 0 && !selectedStudent ? (
              <div className="rounded-[18px] border border-[#e5e7eb] bg-white p-4 sm:p-5">
                <div className="mb-4 text-center">
                  <h2 className="m-0 text-[17px] font-bold text-[#172033]">
                    Tìm thấy {studentChoices.length} thí sinh trùng / gần giống họ tên
                  </h2>
                  <p className="mt-1 mb-0 text-[13px] text-[#64748b]">
                    Vui lòng chọn đúng SBD và lớp học của bạn.
                  </p>
                </div>
                <div className="flex flex-col gap-2.5">
                  {studentChoices.map((st, idx) => (
                    <button
                      key={`${st.sbd}-${idx}`}
                      type="button"
                      onClick={() => {
                        setSelectedStudent(st);
                        setStudentChoices([]);
                      }}
                      className="w-full cursor-pointer rounded-[14px] border border-[#e2e8f0] bg-white px-4 py-3.5 text-center transition-colors hover:border-[#93c5fd] hover:bg-[#f8fbff]"
                    >
                      <div className="text-[15px] font-bold text-[#172033]">
                        {st.ho_ten.toUpperCase()}
                      </div>
                      <div className="mt-1 text-[13px] text-[#475569]">
                        SBD: {st.sbd || 'Chưa có'} · Lớp {st.lop || 'Chưa có'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {selectedStudent ? (
              <div className="rounded-[18px] border border-[#e5e7eb] bg-white p-4 sm:p-5">
                <div className="mb-2 inline-block rounded-md bg-[#dbeafe] px-3 py-1 text-[12px] font-semibold text-[#084298]">
                  SBD {selectedStudent.sbd}
                </div>
                <div className="mb-4 flex flex-wrap items-center gap-2.5">
                  <h2 className="m-0 text-[21px] font-bold text-[#0f172a]">
                    {selectedStudent.ho_ten.toUpperCase()}
                  </h2>
                  <span className="rounded-md bg-[#e0f2fe] px-2.5 py-0.5 text-[12px] font-semibold text-[#075985]">
                    {selectedStudent.lop}
                  </span>
                </div>

                {selectedStudent.mon_thi.length > 0 ? (
                  <>
                    <div className="grid grid-cols-2 gap-3 sm:gap-4">
                      {selectedStudent.mon_thi.map((item, idx) => (
                        <div
                          key={`${item.mon}-${idx}`}
                          className="min-w-0 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-2.5 sm:p-3"
                        >
                          <div className="text-[11.5px] font-semibold text-[#64748b]">
                            {item.mon}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 text-[13.5px] font-bold text-[#0f172a]">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0b5ed7]" />
                            <span>Phòng {item.phong}</span>
                          </div>
                          {(item.ngay || item.gio) && (
                            <div className="mt-1.5 flex flex-col gap-0.5 text-[12px] leading-snug text-[#334155]">
                              {item.ngay ? (
                                <span className="inline-flex items-center gap-1">
                                  <Calendar className="h-3 w-3 shrink-0 text-[#64748b]" />
                                  {formatDateDisplay(item.ngay)}
                                </span>
                              ) : null}
                              {item.gio ? (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3 w-3 shrink-0 text-[#64748b]" />
                                  {item.gio}
                                </span>
                              ) : null}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="mt-3.5 rounded-[10px] border border-[#bfdbfe] bg-[#eff6ff] px-3 py-2.5 text-[12.5px] leading-relaxed text-[#1e40af]">
                      <strong>Lưu ý:</strong> Giờ ở trên là giờ phát đề, thí sinh vui lòng có mặt trước 30 phút để tập trung trước khi phát đề.
                    </div>
                  </>
                ) : (
                  <div className="py-3 text-center text-[14px] text-[#dc2626]">
                    Chưa có thông tin phòng thi của học sinh này.
                  </div>
                )}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div className="flex gap-2.5">
              <input
                type="text"
                className="min-w-0 flex-1 rounded-xl border border-[#c7d2fe] px-3.5 py-3 text-[14px] text-[#0f172a] outline-none focus:border-[#0b5ed7] focus:ring-2 focus:ring-[#0b5ed7]/15"
                placeholder="Nhập tên giáo viên"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setSubmittedQuery(query);
                }}
              />
              <button
                type="button"
                onClick={() => setSubmittedQuery(query)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border-0 bg-[#0b5ed7] px-5 py-3 text-[14px] font-semibold text-white transition-colors hover:bg-[#084298]"
              >
                <Search className="h-4 w-4" />
                Tra cứu
              </button>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                className="w-full rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2 text-[13px] text-[#0f172a]"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
              >
                <option value="">Tất cả ngày thi</option>
                {teacherDates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                className="w-full rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2 text-[13px] text-[#0f172a]"
                value={filterPeriod}
                onChange={(e) => setFilterPeriod(e.target.value)}
              >
                <option value="">Tất cả buổi</option>
                {teacherPeriods.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <p className="mt-2.5 mb-3.5 text-[12.5px] text-[#64748b]">
              Gợi ý: Nhập họ tên giáo viên (không cần dấu) hoặc lọc theo ngày, buổi. Phòng coi thi bốc thăm sát giờ thi.
            </p>

            {!hasTeacherFilter ? (
              <p className="py-4 text-center text-[13px] text-[#64748b]">
                Nhập tên giáo viên hoặc chọn bộ lọc Ngày / Buổi để xem lịch coi thi.
              </p>
            ) : teacherResults.length === 0 ? (
              <div className="rounded-xl bg-[#fef2f2] px-4 py-3 text-center text-[14px] text-[#dc2626]">
                Không tìm thấy lịch coi thi phù hợp.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {teacherResults.map((group) => (
                  <div
                    key={group.name}
                    className="rounded-[18px] border border-[#e2e8f0] bg-white p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h2 className="m-0 text-[18px] font-bold text-[#0f172a]">
                        {group.name}
                      </h2>
                      <span className="rounded-md bg-[#dbeafe] px-2.5 py-1 text-[12px] font-semibold text-[#084298]">
                        {group.items.length} buổi
                      </span>
                    </div>
                    <div className="flex flex-col gap-2">
                      {group.items.map((item, idx) => (
                        <div
                          key={`${group.name}-${item.ngay}-${item.buoi}-${idx}`}
                          className="flex flex-col justify-between gap-2 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0">
                            <div className="text-[14px] font-bold text-[#0f172a]">
                              {item.ngay || '—'} · Buổi {item.buoi || '—'}
                            </div>
                            <div className="mt-0.5 text-[13px] text-[#334155]">
                              Nhiệm vụ: <strong>{item.nhiem_vu || 'Coi thi'}</strong>
                            </div>
                            {item.ghi_chu ? (
                              <div className="mt-0.5 text-[11.5px] text-[#64748b]">
                                {item.ghi_chu}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <div className="mt-5 text-center text-[12px] text-[#64748b]">{SYSTEM_NAME}</div>
      </div>
    </div>
  );
}
