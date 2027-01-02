import { normalizeSpaces, stripAccents } from './utils';

export interface ParsedNoteTags {
  needsGroundFloor: boolean;
  isExempt: boolean;
  /** Ngoại ngữ khác ngoài Tiếng Anh (giữ đúng nhãn người dùng ghi, vd: "Tiếng Hoa") */
  otherLanguages: string[];
  /** Các môn riêng khác ghi trong cột Ghi chú (vd: "Âm nhạc", "Mỹ thuật") */
  extraSubjects: string[];
  /** Nhãn tóm tắt ngắn gọn để hiển thị xem trước (vd: ["Tầng 1", "Tiếng Hoa"]) */
  summaryLabels: string[];
}

interface LanguageRule {
  canonical: string;
  /** Khớp cụm cụ thể giữ nguyên nhãn người dùng (vd: "Tiếng Hoa" thay vì ép thành "Tiếng Trung") */
  exactLabelPatterns: Array<{ re: RegExp; defaultLabel: string }>;
  /** Khớp viết tắt / ngắn gọn */
  patterns: RegExp[];
}

const OTHER_LANGUAGE_RULES: LanguageRule[] = [
  {
    canonical: 'Tiếng Pháp',
    exactLabelPatterns: [
      { re: /\btieng\s+phap\b/i, defaultLabel: 'Tiếng Pháp' },
      { re: /\bphap\s+ngu\b/i, defaultLabel: 'Tiếng Pháp' },
    ],
    patterns: [
      /\btieng\s+phap\b/,
      /\bchuyen\s+phap\b/,
      /\bphap\s+ngu\b/,
      /(?:^|[^a-z])t\.?\s*phap(?:\b|$)/,
      /\bphap\b/,
    ],
  },
  {
    canonical: 'Tiếng Trung',
    exactLabelPatterns: [
      { re: /\btieng\s+hoa\b/i, defaultLabel: 'Tiếng Hoa' },
      { re: /\bhoa\s+ngu\b/i, defaultLabel: 'Tiếng Hoa' },
      { re: /\bhoa\s+van\b/i, defaultLabel: 'Tiếng Hoa' },
      { re: /\btieng\s+trung\b/i, defaultLabel: 'Tiếng Trung' },
      { re: /\btrung\s+van\b/i, defaultLabel: 'Tiếng Trung' },
    ],
    patterns: [
      /\btieng\s+trung\b/,
      /\bchuyen\s+trung\b/,
      /\btieng\s+hoa\b/,
      /\bchuyen\s+hoa\b/,
      /\bhoa\s+ngu\b/,
      /\bhoa\s+van\b/,
      /\btrung\s+quoc\b/,
      /\btrung\s+van\b/,
      /(?:^|[^a-z])t\.?\s*trung(?:\b|$)/,
      /(?:^|[^a-z])t\.?\s*hoa(?:\b|$)/,
    ],
  },
  {
    canonical: 'Tiếng Nhật',
    exactLabelPatterns: [
      { re: /\btieng\s+nhat\b/i, defaultLabel: 'Tiếng Nhật' },
      { re: /\bnhat\s+ngu\b/i, defaultLabel: 'Tiếng Nhật' },
    ],
    patterns: [
      /\btieng\s+nhat\b/,
      /\bchuyen\s+nhat\b/,
      /\bnhat\s+ngu\b/,
      /\bnhat\s+ban\b/,
      /(?:^|[^a-z])t\.?\s*nhat(?:\b|$)/,
    ],
  },
  {
    canonical: 'Tiếng Hàn',
    exactLabelPatterns: [
      { re: /\btieng\s+han\b/i, defaultLabel: 'Tiếng Hàn' },
      { re: /\bhan\s+ngu\b/i, defaultLabel: 'Tiếng Hàn' },
    ],
    patterns: [
      /\btieng\s+han\b/,
      /\bchuyen\s+han\b/,
      /\bhan\s+ngu\b/,
      /\bhan\s+quoc\b/,
      /(?:^|[^a-z])t\.?\s*han(?:\b|$)/,
    ],
  },
  {
    canonical: 'Tiếng Đức',
    exactLabelPatterns: [
      { re: /\btieng\s+duc\b/i, defaultLabel: 'Tiếng Đức' },
      { re: /\bduc\s+ngu\b/i, defaultLabel: 'Tiếng Đức' },
    ],
    patterns: [
      /\btieng\s+duc\b/,
      /\bchuyen\s+duc\b/,
      /\bduc\s+ngu\b/,
      /(?:^|[^a-z])t\.?\s*duc(?:\b|$)/,
    ],
  },
  {
    canonical: 'Tiếng Nga',
    exactLabelPatterns: [
      { re: /\btieng\s+nga\b/i, defaultLabel: 'Tiếng Nga' },
      { re: /\bnga\s+ngu\b/i, defaultLabel: 'Tiếng Nga' },
    ],
    patterns: [
      /\btieng\s+nga\b/,
      /\bchuyen\s+nga\b/,
      /\bnga\s+ngu\b/,
      /(?:^|[^a-z])t\.?\s*nga(?:\b|$)/,
    ],
  },
  {
    canonical: 'Tiếng Tây Ban Nha',
    exactLabelPatterns: [{ re: /\btieng\s+tay\s+ban\s+nha\b/i, defaultLabel: 'Tiếng Tây Ban Nha' }],
    patterns: [/\btieng\s+tay\s+ban\s+nha\b/, /\btay\s+ban\s+nha\b/],
  },
];

const EXTRA_SUBJECT_RULES: Array<{ label: string; patterns: RegExp[] }> = [
  { label: 'Âm nhạc', patterns: [/\bam\s+nhac\b/, /^nhac$/] },
  { label: 'Mỹ thuật', patterns: [/\bmy\s+thuat\b/, /\bmi\s+thuat\b/, /\bhoi\s+hoa\b/] },
  { label: 'GDTC', patterns: [/\bgdtc\b/, /\bgiao\s+duc\s+the\s+chat\b/, /\bthe\s+duc\b/] },
  { label: 'GDQP-AN', patterns: [/\bgdqp\b/, /\bgdqpan\b/, /\bquoc\s+phong\b/] },
  { label: 'Tin học', patterns: [/\btin\s+hoc\b/, /^tin$/] },
  { label: 'Công nghệ', patterns: [/\bcong\s+nghe\b/, /^cn$/] },
  {
    label: 'GDKT&PL',
    patterns: [/\bgdkt\s*pl\b/, /\bgdktpl\b/, /\bktpl\b/, /\bkinh\s+te\s+va\s+phap\s+luat\b/, /\bkinh\s+te\s+phap\s+luat\b/],
  },
  { label: 'Vật lí', patterns: [/\bvat\s+li\b/, /\bvat\s+ly\b/, /^li$/, /^ly$/] },
  { label: 'Hóa học', patterns: [/\bhoa\s+hoc\b/, /^hoa$/] },
  { label: 'Sinh học', patterns: [/\bsinh\s+hoc\b/, /^sinh$/] },
  { label: 'Địa lí', patterns: [/\bdia\s+li\b/, /\bdia\s+ly\b/, /^dia$/] },
  { label: 'Lịch sử', patterns: [/\blich\s+su\b/, /^su$/] },
  { label: 'Tiếng Thái', patterns: [/\btieng\s+thai\b/] },
  { label: 'Tiếng Khmer', patterns: [/\btieng\s+khmer\b/] },
  { label: 'Tiếng Chăm', patterns: [/\btieng\s+cham\b/] },
];

const GROUND_FLOOR_PATTERNS: RegExp[] = [
  /\bkhuyet\s+tat\b/,
  /\bkho\s+khan\s+trong\s+di\s+chuyen\b/,
  /\bkho\s+khan\s+di\s+chuyen\b/,
  /\bkho\s+di\s+chuyen\b/,
  /\bdi\s+chuyen\s+kho\b/,
  /\bdi\s+lai\s+kho\b/,
  /\bkho\s+di\s+lai\b/,
  /\bxe\s+lan\b/,
  /\bchan\s+thuong\b/,
  /\bgay\s+chan\b/,
  /\bdau\s+chan\b/,
  /\bchong\s+nang\b/,
  /\bkhong\s+leo\s+cau\s+thang\b/,
  /\bkhong\s+len\s+lau\b/,
  /\buu\s+tien\s+t\s*1\b/,
  /\buu\s+tien\s+tang\s*1\b/,
  /\btang\s*1\b/,
  /(?:^|[^a-z0-9])t1(?:$|[^a-z0-9])/,
];

const EXEMPT_PATTERNS: RegExp[] = [
  /\bmien\s+thi\b/,
  /\bbao\s+luu\b/,
  /\bnghi\s+hoc\b/,
  /\bchuyen\s+truong\b/,
];

function formatPreferredLanguageLabel(rawSegment: string, defaultLabel: string): string {
  const segClean = normalizeSpaces(rawSegment);
  const defaultNorm = stripAccents(defaultLabel);
  const segNorm = stripAccents(segClean);
  // Nếu cả đoạn chính là tên ngoại ngữ (vd: "Tiếng Hoa", "tiếng hoa"), giữ đúng nhãn chuẩn hóa chữ hoa đầu từ
  if (segNorm === defaultNorm) {
    return segClean
      .split(' ')
      .map((w) => (w ? w.charAt(0).toLocaleUpperCase('vi') + w.slice(1) : ''))
      .join(' ');
  }
  return defaultLabel;
}

export function splitNoteSegments(rawNote: string): string[] {
  return String(rawNote || '')
    .split(/[,;|/\n]+/)
    .map((part) => normalizeSpaces(part))
    .filter(Boolean);
}

/**
 * Quét đa nhãn độc lập từ cột Ghi chú (KHÔNG dùng if/else dừng sớm):
 * - Cờ ưu tiên Tầng 1 (needsGroundFloor)
 * - Cờ miễn thi (isExempt)
 * - Danh sách ngoại ngữ khác ngoài Tiếng Anh (otherLanguages[], giữ nhãn người dùng ghi như "Tiếng Hoa")
 * - Danh sách môn riêng khác (extraSubjects[], vd: "Âm nhạc", "Mỹ thuật")
 */
export function parseStudentNoteTags(rawNote: string): ParsedNoteTags {
  const raw = String(rawNote || '');
  const segments = splitNoteSegments(raw);
  const fullNorm = stripAccents(raw);

  let needsGroundFloor = false;
  let isExempt = false;
  const otherLanguages: string[] = [];
  const seenLangNorms = new Set<string>();
  const extraSubjects: string[] = [];
  const seenExtraNorms = new Set<string>();

  const pushLang = (label: string) => {
    const key = stripAccents(label);
    if (!key || seenLangNorms.has(key)) return;
    seenLangNorms.add(key);
    otherLanguages.push(label);
  };

  const pushExtra = (label: string) => {
    const key = stripAccents(label);
    if (!key || seenLangNorms.has(key) || seenExtraNorms.has(key)) return;
    seenExtraNorms.add(key);
    extraSubjects.push(label);
  };

  // Kiểm tra toàn bộ chuỗi cho các cờ trạng thái (không dừng sớm)
  if (fullNorm) {
    if (GROUND_FLOOR_PATTERNS.some((re) => re.test(fullNorm))) {
      needsGroundFloor = true;
    }
    if (EXEMPT_PATTERNS.some((re) => re.test(fullNorm))) {
      isExempt = true;
    }
  }

  // Duyệt từng thẻ độc lập trong Ghi chú
  segments.forEach((seg) => {
    const segNorm = stripAccents(seg);
    if (!segNorm) return;

    if (GROUND_FLOOR_PATTERNS.some((re) => re.test(segNorm))) {
      needsGroundFloor = true;
    }
    if (EXEMPT_PATTERNS.some((re) => re.test(segNorm))) {
      isExempt = true;
    }

    // Quét tất cả ngoại ngữ khác trong thẻ (không break/return sớm)
    let segMatchedLanguage = false;
    OTHER_LANGUAGE_RULES.forEach((rule) => {
      let matched = false;
      let preferredLabel = rule.canonical;

      for (const exact of rule.exactLabelPatterns) {
        if (exact.re.test(segNorm)) {
          matched = true;
          preferredLabel = formatPreferredLanguageLabel(seg, exact.defaultLabel);
          break;
        }
      }
      if (!matched && rule.patterns.some((re) => re.test(segNorm))) {
        matched = true;
      }

      if (matched) {
        segMatchedLanguage = true;
        pushLang(preferredLabel);
      }
    });

    // Tránh hiểu nhầm từ "Hoa" trong "Hóa học" hay "Tiếng Hoa"
    EXTRA_SUBJECT_RULES.forEach((rule) => {
      if (rule.label === 'Hóa học' && segMatchedLanguage && /\btieng\s+hoa\b|\bhoa\s+ngu\b|\bhoa\s+van\b/.test(segNorm)) {
        return;
      }
      if (rule.patterns.some((re) => re.test(segNorm))) {
        pushExtra(rule.label);
      }
    });

    // Hỗ trợ ghi rõ dạng "Môn: Thiết kế" / "Thi: Mỹ thuật" khi chưa khớp danh sách sẵn
    if (!segMatchedLanguage && !GROUND_FLOOR_PATTERNS.some((re) => re.test(segNorm)) && !EXEMPT_PATTERNS.some((re) => re.test(segNorm))) {
      const explicitMatch = seg.match(/^(?:môn(?:\s+riêng)?|thi(?:\s+riêng)?)\s*[:\-]?\s*(.+)$/i);
      if (explicitMatch) {
        const candidate = normalizeSpaces(explicitMatch[1]);
        const cNorm = stripAccents(candidate);
        if (
          candidate &&
          candidate.length <= 30 &&
          cNorm !== 'tieng anh' &&
          !OTHER_LANGUAGE_RULES.some((r) => r.patterns.some((re) => re.test(cNorm))) &&
          !EXTRA_SUBJECT_RULES.some((r) => r.patterns.some((re) => re.test(cNorm)))
        ) {
          pushExtra(candidate);
        }
      }
    }
  });

  // Phòng trường hợp người dùng viết liền 1 dòng không có dấu phân cách (vd: "khó khăn di chuyển Tiếng Hoa")
  if (segments.length <= 1 && fullNorm) {
    OTHER_LANGUAGE_RULES.forEach((rule) => {
      let matched = false;
      let preferredLabel = rule.canonical;
      for (const exact of rule.exactLabelPatterns) {
        if (exact.re.test(fullNorm)) {
          matched = true;
          preferredLabel = exact.defaultLabel;
          break;
        }
      }
      if (!matched && rule.patterns.some((re) => re.test(fullNorm))) {
        matched = true;
      }
      if (matched) {
        pushLang(preferredLabel);
      }
    });
  }

  const summaryLabels: string[] = [];
  if (isExempt) summaryLabels.push('Miễn thi');
  if (needsGroundFloor) summaryLabels.push('Tầng 1');
  otherLanguages.forEach((l) => summaryLabels.push(l));
  extraSubjects.forEach((s) => summaryLabels.push(s));

  return {
    needsGroundFloor,
    isExempt,
    otherLanguages,
    extraSubjects,
    summaryLabels,
  };
}

export function isOtherForeignLanguageLabel(subject: string): boolean {
  const norm = stripAccents(subject);
  if (!norm || norm === 'tieng anh') return false;
  return OTHER_LANGUAGE_RULES.some((r) => r.patterns.some((re) => re.test(norm)));
}

export function formatParsedNoteSummary(tags: ParsedNoteTags): string {
  if (!tags.summaryLabels.length) return '';
  return tags.summaryLabels.join(' + ');
}
