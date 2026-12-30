import { useMemo, useState } from 'react';
import { Check, ChevronLeft, Copy } from 'lucide-react';
import type { ExamState } from '../types/exam';
import { DEFAULT_SCHOOL_LOGO_PATH } from '../lib/storage';

interface Props {
  state: ExamState;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onGoStep: (step: number) => void;
}

export function Step6DataSummary({ state, onNotify, onGoStep }: Props) {
  const [copiedKey, setCopiedKey] = useState<'student' | 'teacher' | null>(null);

  const studentLink = useMemo(() => {
    if (typeof window === 'undefined') return '/?view=tra-cuu-hs';
    return `${window.location.origin}/?view=tra-cuu-hs`;
  }, []);

  const teacherLink = useMemo(() => {
    if (typeof window === 'undefined') return '/?view=tra-cuu-gv';
    return `${window.location.origin}/?view=tra-cuu-gv`;
  }, []);

  const logoSrc = state.meta.schoolLogoDataUrl || DEFAULT_SCHOOL_LOGO_PATH;

  const handleCopy = async (key: 'student' | 'teacher', url: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopiedKey(key);
      onNotify(
        key === 'student'
          ? 'Đã sao chép đường link tra cứu phòng thi cho học sinh.'
          : 'Đã sao chép đường link tra cứu lịch coi thi của giáo viên.',
        'success'
      );
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      onNotify('Không thể tự sao chép đường link. Vui lòng thử lại.', 'error');
    }
  };

  const items: Array<{
    key: 'student' | 'teacher';
    title: string;
    href: string;
  }> = [
    {
      key: 'teacher',
      title: 'TRA CỨU LỊCH COI THI GIÁO VIÊN',
      href: teacherLink,
    },
    {
      key: 'student',
      title: 'HỆ THỐNG TRA CỨU PHÒNG THI',
      href: studentLink,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <button type="button" onClick={() => onGoStep(8)} className="btn btn-sm">
          <ChevronLeft className="h-4 w-4" />
          Quay lại
        </button>
      </div>

      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 py-6">
        {items.map((item) => {
          const isCopied = copiedKey === item.key;
          return (
            <div
              key={item.key}
              className="flex flex-col items-stretch gap-2.5 sm:flex-row"
            >
              <a
                href={item.href}
                className="flex h-[54px] flex-1 items-center gap-3 rounded-xl border border-[var(--border)] bg-white px-3.5 shadow-sm transition-all hover:border-[var(--primary-line)] hover:shadow-md"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#e0e7ff]">
                  <img
                    src={logoSrc}
                    alt="Logo trường"
                    className="h-7 w-7 object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1 text-left">
                  <div className="truncate text-[16px] font-bold tracking-tight text-[#0f172a] sm:text-[17px]">
                    {item.title}
                  </div>
                </div>
              </a>

              <button
                type="button"
                onClick={() => handleCopy(item.key, item.href)}
                className={`flex h-[54px] shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-5 text-[13.5px] font-semibold text-white shadow-sm transition-all hover:shadow-md ${
                  isCopied
                    ? 'border-[var(--accent)] bg-[var(--accent)] hover:bg-[var(--accent-hover)]'
                    : 'border-[var(--primary)] bg-[var(--primary)] hover:bg-[var(--primary-hover)]'
                }`}
              >
                {isCopied ? (
                  <>
                    <Check className="h-4 w-4" />
                    Đã sao chép
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    Sao chép đường link
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
