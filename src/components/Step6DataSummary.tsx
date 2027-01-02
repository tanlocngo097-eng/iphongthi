import { useMemo, useState } from 'react';
import { Check, ChevronLeft, Copy, Link2, Loader2 } from 'lucide-react';
import type { ExamState } from '../types/exam';
import {
  buildPublicLookupLinks,
  buildSupabaseLookupRecord,
  createExamCode,
  saveExamLookupToSupabase,
} from '../config/supabase';
import {
  DEFAULT_SCHOOL_LOGO_PATH,
  resizeImageDataUrl,
  sanitizeLogoDataUrl,
} from '../lib/storage';

interface Props {
  state: ExamState;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onGoStep: (step: number) => void;
}

export function Step6DataSummary({ state, onNotify, onGoStep }: Props) {
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [examCode, setExamCode] = useState('');
  const [copiedKey, setCopiedKey] = useState<'student' | 'teacher' | null>(null);

  const [failedLogoSrc, setFailedLogoSrc] = useState<string | null>(null);

  const links = useMemo(
    () => (examCode ? buildPublicLookupLinks(examCode) : null),
    [examCode]
  );

  const customLogo = sanitizeLogoDataUrl(state.meta.schoolLogoDataUrl);
  const logoSrc =
    customLogo && customLogo !== failedLogoSrc ? customLogo : DEFAULT_SCHOOL_LOGO_PATH;

  const handleGenerateLinks = async () => {
    if (saving) return;
    setSaving(true);
    setErrorMsg('');

    try {
      let compactLogo: string | null = customLogo;
      if (compactLogo) {
        try {
          compactLogo = sanitizeLogoDataUrl(await resizeImageDataUrl(compactLogo));
        } catch {
          // Keep sanitized existing data URL if canvas resize fails
        }
      }

      const code = createExamCode(state);
      const record = buildSupabaseLookupRecord(state, code, compactLogo);
      const res = await saveExamLookupToSupabase(record);

      if (!res.ok) {
        setErrorMsg(`Không thể lưu lên Supabase: ${res.error}`);
        onNotify(`Lưu Supabase thất bại: ${res.error}`, 'error');
        return;
      }

      setExamCode(res.data.code);
      onNotify(`Đã lưu dữ liệu công khai (mã ${res.data.code}) và sinh 2 link tra cứu.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi không xác định khi sinh link.';
      setErrorMsg(`Không thể lưu lên Supabase: ${msg}`);
      onNotify(`Lưu Supabase thất bại: ${msg}`, 'error');
    } finally {
      setSaving(false);
    }
  };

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
          ? 'Đã sao chép link tra cứu phòng thi cho học sinh.'
          : 'Đã sao chép link tra cứu lịch coi thi cho giáo viên.',
        'success'
      );
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      onNotify('Không thể tự sao chép đường link. Vui lòng thử lại.', 'error');
    }
  };

  const items: Array<{
    key: 'student' | 'teacher';
    label: string;
    href: string;
  }> = links
    ? [
        {
          key: 'teacher',
          label: '1. Link tra cứu lịch coi thi cho giáo viên',
          href: links.teacherUrl,
        },
        {
          key: 'student',
          label: '2. Link tra cứu phòng thi cho học sinh',
          href: links.studentUrl,
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <button type="button" onClick={() => onGoStep(8)} className="btn btn-sm">
          <ChevronLeft className="h-4 w-4" />
          Quay lại
        </button>
      </div>

      {!links ? (
        <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-4 py-8">
          <button
            type="button"
            onClick={handleGenerateLinks}
            disabled={saving}
            className="btn btn-primary px-7 py-3 text-[15px] font-semibold disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang lưu &amp; sinh link tra cứu...
              </>
            ) : (
              <>
                <Link2 className="h-4 w-4" />
                Sinh link tra cứu
              </>
            )}
          </button>

          {errorMsg ? (
            <div className="w-full rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-center text-[13px] leading-relaxed text-[#b91c1c]">
              {errorMsg}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 py-6">
          {items.map((item) => {
            const isCopied = copiedKey === item.key;
            return (
              <div
                key={item.key}
                className="flex min-w-0 flex-col items-stretch gap-2.5 sm:flex-row"
              >
                <a
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[58px] min-w-0 flex-1 items-center gap-3 overflow-hidden rounded-xl border border-[var(--border)] bg-white px-3.5 py-2 shadow-sm transition-all hover:border-[var(--primary-line)] hover:shadow-md"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#e0e7ff]">
                    <img
                      src={logoSrc}
                      alt="Logo trường"
                      className="h-7 w-7 object-contain"
                      onError={() => {
                        if (logoSrc !== DEFAULT_SCHOOL_LOGO_PATH) setFailedLogoSrc(logoSrc);
                      }}
                    />
                  </div>
                  <div className="min-w-0 flex-1 text-left">
                    <div className="text-[14px] font-bold text-[#0f172a]">
                      {item.label}
                    </div>
                    <div className="truncate text-[12px] text-[var(--primary)]">
                      {item.href}
                    </div>
                  </div>
                </a>

                <button
                  type="button"
                  onClick={() => handleCopy(item.key, item.href)}
                  className={`flex min-h-[58px] shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-5 text-[13.5px] font-semibold text-white shadow-sm transition-all hover:shadow-md ${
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
                      Sao chép
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
