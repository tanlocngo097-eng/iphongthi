import { useMemo, useState } from 'react';
import { Check, Keyboard, Plus, X } from 'lucide-react';
import type { ExamState } from '../types/exam';
import {
  EXAM_SUBJECTS,
  canonicalizeSubjectName,
  formatSubjectsList,
  parseSubjectsList,
} from '../lib/storage';
import { DEFAULT_SUBJECT_DURATIONS } from '../lib/subjectRooms';
import { compareVN, stripAccents } from '../lib/utils';
import { Modal } from './ToastAndModal';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  title?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  excludedSubjects?: string[];
  allowAddCustomSubject?: boolean;
}

const KNOWN_SUBJECT_ALIASES: Record<string, string[]> = {
  toan: ['toan', 'toan hoc'],
  'ngu van': ['van', 'ngu van', 'nv'],
  'lich su': ['su', 'lich su', 'ls'],
  'tieng anh': ['anh', 'tieng anh', 'ta', 'eng', 'english', 'ngoai ngu'],
  'tieng phap': ['phap', 'tieng phap', 't phap', 'tp', 'french'],
  'tieng trung': ['trung', 'tieng trung', 't trung', 'tieng hoa', 'hoa ngu', 'chinese'],
  'tieng nhat': ['nhat', 'tieng nhat', 't nhat', 'nhat ngu', 'japanese'],
  'tieng han': ['han', 'tieng han', 't han', 'han ngu', 'korean'],
  'tieng duc': ['duc', 'tieng duc', 't duc', 'duc ngu', 'german'],
  'tieng nga': ['nga', 'tieng nga', 't nga', 'nga ngu', 'russian'],
  'vat li': ['ly', 'li', 'vat ly', 'vat li', 'vl'],
  'hoa hoc': ['hoa', 'hoa hoc', 'hh'],
  'sinh hoc': ['sinh', 'sinh hoc', 'sh'],
  'dia li': ['dia', 'dia ly', 'dia li', 'dl'],
  'giao duc kinh te va phap luat': [
    'ktpl',
    'gdktpl',
    'kinh te phap luat',
    'kinh te va phap luat',
    'giao duc kinh te va phap luat',
    'gdcd',
  ],
  'tin hoc': ['tin', 'tin hoc', 'th'],
  'cong nghe': ['cn', 'cong nghe', 'cnghe'],
};

interface MatrixSubjectItem {
  key: string;
  label: string;
  shortLabel: string;
  defaultMin: number;
  isCustom: boolean;
}

function buildSubjectAliasIndex(subjects: MatrixSubjectItem[]) {
  const aliasMap = new Map<string, string>();
  let maxWords = 1;

  const register = (rawAlias: string, targetKey: string, overwrite = false) => {
    const norm = stripAccents(rawAlias);
    if (!norm) return;
    if (overwrite || !aliasMap.has(norm)) {
      aliasMap.set(norm, targetKey);
      const wordCount = norm.split(' ').length;
      if (wordCount > maxWords) maxWords = wordCount;
    }
  };

  // Pass 1: register primary keys, labels, and known aliases for standard subjects
  subjects.forEach((subj) => {
    register(subj.key, subj.key, true);
    register(subj.shortLabel, subj.key, true);
    register(subj.label, subj.key, true);
    const normKey = stripAccents(subj.key);
    const known = KNOWN_SUBJECT_ALIASES[normKey];
    if (known) {
      known.forEach((al) => register(al, subj.key, false));
    }
  });

  // Pass 2: for custom languages like "Tiếng Ý" / "Tiếng Hàn", allow 1-word shorthand if not taken
  subjects.forEach((subj) => {
    const normKey = stripAccents(subj.key);
    if (normKey.startsWith('tieng ')) {
      const parts = normKey.split(' ').filter(Boolean);
      if (parts.length === 2) {
        register(parts[1], subj.key, false);
      }
    }
  });

  return { aliasMap, maxWords };
}

function parseQuickComboInput(
  rawText: string,
  aliasIndex: { aliasMap: Map<string, string>; maxWords: number }
): { matchedKeys: string[]; unrecognized: string[] } {
  const matchedSet = new Set<string>();
  const unrecognized: string[] = [];
  const segments = String(rawText || '').split(/[,;/]+/);

  for (const seg of segments) {
    const words = seg.trim().split(/\s+/).filter(Boolean);
    let i = 0;
    while (i < words.length) {
      let matched = false;
      const limit = Math.min(aliasIndex.maxWords, words.length - i);
      for (let len = limit; len >= 1; len -= 1) {
        const phraseRaw = words.slice(i, i + len).join(' ');
        const phraseNorm = stripAccents(phraseRaw);
        if (!phraseNorm) continue;
        const hit = aliasIndex.aliasMap.get(phraseNorm);
        if (hit) {
          matchedSet.add(hit);
          i += len;
          matched = true;
          break;
        }
      }
      if (!matched) {
        const bad = words[i].trim();
        if (bad && stripAccents(bad)) {
          unrecognized.push(bad);
        }
        i += 1;
      }
    }
  }

  return {
    matchedKeys: [...matchedSet],
    unrecognized: [...new Set(unrecognized)],
  };
}

export function SubjectMatrixCard({
  state,
  updateState,
  onNotify,
  title = 'Bảng ma trận tick chọn môn thi theo lớp',
  collapsible = false,
  defaultOpen = true,
  excludedSubjects = [],
  allowAddCustomSubject = false,
}: Props) {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [quickMode, setQuickMode] = useState(false);
  const [quickDrafts, setQuickDrafts] = useState<Record<string, string>>({});
  const [quickErrors, setQuickErrors] = useState<Record<string, string[]>>({});
  const [quickDirty, setQuickDirty] = useState<Record<string, boolean>>({});

  const excludedSet = useMemo(() => new Set(excludedSubjects), [excludedSubjects]);
  const customSubjects = useMemo(() => state.customSubjects || [], [state.customSubjects]);

  const visibleSubjects = useMemo(() => {
    const base = EXAM_SUBJECTS.filter((s) => !excludedSet.has(s.key)).map((s) => ({
      ...s,
      isCustom: false,
    }));
    const existingNorm = new Set(base.map((s) => stripAccents(s.key)));
    const excludedNorm = new Set(excludedSubjects.map((s) => stripAccents(s)));
    const extras = customSubjects
      .filter((raw) => {
        const n = stripAccents(raw);
        return n && !existingNorm.has(n) && !excludedNorm.has(n);
      })
      .map((name) => ({
        key: name,
        label: name,
        shortLabel: name,
        defaultMin: DEFAULT_SUBJECT_DURATIONS[name] ?? 45,
        isCustom: true,
      }));
    return [...base, ...extras];
  }, [excludedSet, excludedSubjects, customSubjects]);

  const aliasIndex = useMemo(() => buildSubjectAliasIndex(visibleSubjects), [visibleSubjects]);
  const visibleNormSet = useMemo(
    () => new Set(visibleSubjects.map((s) => stripAccents(s.key))),
    [visibleSubjects]
  );

  const handleAddCustomSubject = () => {
    const cleaned = canonicalizeSubjectName(newSubjectName);
    if (!cleaned) {
      onNotify('Vui lòng nhập tên môn thi cần thêm.', 'warning');
      return;
    }
    const norm = stripAccents(cleaned);
    if (visibleSubjects.some((s) => stripAccents(s.key) === norm)) {
      onNotify(`Môn "${cleaned}" đã có sẵn trên bảng.`, 'warning');
      return;
    }
    if (excludedSubjects.some((s) => stripAccents(s) === norm)) {
      onNotify(`Môn "${cleaned}" đang là môn bắt buộc chung ở mục 1.`, 'warning');
      return;
    }

    updateState((prev) => {
      const nextCustom = [...(prev.customSubjects || []), cleaned];
      const curSched = prev.autoScheduleConfig;
      const nextSched = curSched
        ? {
            ...curSched,
            subjectDurations: {
              ...(curSched.subjectDurations || {}),
              [cleaned]: curSched.subjectDurations?.[cleaned] ?? DEFAULT_SUBJECT_DURATIONS[cleaned] ?? 45,
            },
          }
        : undefined;
      return {
        ...prev,
        customSubjects: nextCustom,
        ...(nextSched ? { autoScheduleConfig: nextSched } : {}),
      };
    });
    setNewSubjectName('');
    setAddModalOpen(false);
    onNotify(
      `Đã thêm môn độc lập "${cleaned}" (có dòng thời lượng riêng ở Bước 3, đánh số phòng từ Phòng 01 và xếp lịch không trùng Tiếng Anh).`,
      'success'
    );
  };

  const handleDeleteCustomSubject = (subjectName: string) => {
    const normTarget = stripAccents(subjectName);
    updateState((prev) => {
      const nextCustom = (prev.customSubjects || []).filter(
        (s) => stripAccents(s) !== normTarget
      );
      const nextStudents = prev.students.map((s) => {
        const list = parseSubjectsList(s.subjectCombo);
        if (!list.some((x) => stripAccents(x) === normTarget)) return s;
        return {
          ...s,
          subjectCombo: formatSubjectsList(list.filter((x) => stripAccents(x) !== normTarget)),
        };
      });
      const nextMatrix = { ...prev.classComboMatrix };
      Object.keys(nextMatrix).forEach((cls) => {
        const list = parseSubjectsList(nextMatrix[cls]);
        if (list.some((x) => stripAccents(x) === normTarget)) {
          const filtered = list.filter((x) => stripAccents(x) !== normTarget);
          if (filtered.length > 0) nextMatrix[cls] = formatSubjectsList(filtered);
          else delete nextMatrix[cls];
        }
      });
      return {
        ...prev,
        customSubjects: nextCustom,
        students: nextStudents,
        classComboMatrix: nextMatrix,
      };
    });
    onNotify(`Đã xóa môn tự thêm "${subjectName}".`, 'info');
  };

  const classes = useMemo(
    () => [...new Set(state.students.map((s) => s.className).filter(Boolean))].sort(compareVN),
    [state.students]
  );

  const classTotals = useMemo(() => {
    const map: Record<string, number> = {};
    state.students.forEach((s) => {
      if (s.className) map[s.className] = (map[s.className] || 0) + 1;
    });
    return map;
  }, [state.students]);

  // Đếm chính xác số HS trong mỗi lớp đã được gắn từng môn riêng lẻ
  const classSubjectCounts = useMemo(() => {
    const map: Record<string, Record<string, number>> = {};
    state.students.forEach((s) => {
      const cls = s.className;
      if (!cls) return;
      if (!map[cls]) map[cls] = {};
      const subs = parseSubjectsList(s.subjectCombo);
      subs.forEach((subj) => {
        map[cls][subj] = (map[cls][subj] || 0) + 1;
      });
    });
    return map;
  }, [state.students]);

  const classAssignedStudentCounts = useMemo(() => {
    const map: Record<string, number> = {};
    state.students.forEach((s) => {
      const cls = s.className;
      if (!cls) return;
      if (parseSubjectsList(s.subjectCombo).length > 0) {
        map[cls] = (map[cls] || 0) + 1;
      }
    });
    return map;
  }, [state.students]);

  const activeSubjectsCount = useMemo(() => {
    const used = new Set<string>();
    classes.forEach((cls) => {
      const bySub = classSubjectCounts[cls] || {};
      visibleSubjects.forEach((subj) => {
        if ((bySub[subj.key] || 0) > 0) used.add(subj.key);
      });
    });
    return used.size;
  }, [classes, classSubjectCounts, visibleSubjects]);

  // Tick/bỏ tick 1 môn cho 1 lớp (hỗ trợ tick nhiều môn cùng lúc & tính đúng số HS đồng bộ trước setState)
  const handleToggleClassSubject = (cls: string, subject: string, checked: boolean) => {
    const studentsInClass = state.students.filter((s) => s.className === cls);
    let affected = 0;

    studentsInClass.forEach((s) => {
      const current = parseSubjectsList(s.subjectCombo);
      const hasIt = current.includes(subject);
      if (checked) {
        if (!hasIt) affected += 1;
      } else if (hasIt) {
        affected += 1;
      }
    });

    updateState((prev) => {
      const nextStudents = prev.students.map((s) => {
        if (s.className !== cls) return s;
        const current = parseSubjectsList(s.subjectCombo);
        const hasIt = current.includes(subject);
        if (checked) {
          if (hasIt) return s;
          return { ...s, subjectCombo: formatSubjectsList([...current, subject]) };
        }
        if (!hasIt) return s;
        return {
          ...s,
          subjectCombo: formatSubjectsList(current.filter((x) => x !== subject)),
        };
      });

      const nextMatrix = { ...prev.classComboMatrix };
      const updatedClassStudents = nextStudents.filter((s) => s.className === cls);
      const union = new Set<string>();
      updatedClassStudents.forEach((s) => {
        parseSubjectsList(s.subjectCombo).forEach((sub) => union.add(sub));
      });
      if (union.size > 0) nextMatrix[cls] = formatSubjectsList(union);
      else delete nextMatrix[cls];

      return { ...prev, classComboMatrix: nextMatrix, students: nextStudents };
    });

    if (checked) {
      if (affected > 0) {
        onNotify(`Đã gắn môn ${subject} cho lớp ${cls} (${affected} HS).`, 'success');
      } else {
        onNotify(`Lớp ${cls} đã có sẵn môn ${subject} (${studentsInClass.length} HS).`, 'info');
      }
    } else if (affected > 0) {
      onNotify(`Đã bỏ môn ${subject} khỏi lớp ${cls} (${affected} HS).`, 'info');
    }
  };

  // Chọn tất cả / Bỏ chọn tất cả cho 1 cột môn
  const handleToggleColumnAll = (subject: string) => {
    if (!classes.length) return;

    const alreadyAllChecked =
      state.students.length > 0 &&
      state.students.every((s) => parseSubjectsList(s.subjectCombo).includes(subject));

    const shouldCheck = !alreadyAllChecked;
    let affected = 0;

    state.students.forEach((s) => {
      const current = parseSubjectsList(s.subjectCombo);
      const hasIt = current.includes(subject);
      if (shouldCheck) {
        if (!hasIt) affected += 1;
      } else if (hasIt) {
        affected += 1;
      }
    });

    updateState((prev) => {
      const nextStudents = prev.students.map((s) => {
        const current = parseSubjectsList(s.subjectCombo);
        const hasIt = current.includes(subject);
        if (shouldCheck) {
          if (hasIt) return s;
          return { ...s, subjectCombo: formatSubjectsList([...current, subject]) };
        }
        if (!hasIt) return s;
        return {
          ...s,
          subjectCombo: formatSubjectsList(current.filter((x) => x !== subject)),
        };
      });

      const nextMatrix = { ...prev.classComboMatrix };
      classes.forEach((cls) => {
        const union = new Set<string>();
        nextStudents.forEach((s) => {
          if (s.className === cls) {
            parseSubjectsList(s.subjectCombo).forEach((sub) => union.add(sub));
          }
        });
        if (union.size > 0) nextMatrix[cls] = formatSubjectsList(union);
        else delete nextMatrix[cls];
      });

      return { ...prev, classComboMatrix: nextMatrix, students: nextStudents };
    });

    if (shouldCheck && affected > 0) {
      onNotify(`Đã chọn môn ${subject} cho ${classes.length} lớp (${affected} HS).`, 'success');
    } else if (!shouldCheck && affected > 0) {
      onNotify(`Đã bỏ môn ${subject} khỏi ${classes.length} lớp (${affected} HS).`, 'info');
    }
  };

  const applyQuickCombosForClasses = (targetClasses: string[], showSummary = false) => {
    const validTargets = targetClasses.filter((cls) => classes.includes(cls));
    if (validTargets.length === 0) return;

    const updatesByClass = new Map<string, string[]>();
    const nextErrors: Record<string, string[]> = {};
    const clearedErrors: string[] = [];
    let classesWithWarnings = 0;

    validTargets.forEach((cls) => {
      const raw = quickDrafts[cls] ?? '';
      const trimmed = raw.trim();
      if (!trimmed) {
        updatesByClass.set(cls, []);
        clearedErrors.push(cls);
        return;
      }
      const { matchedKeys, unrecognized } = parseQuickComboInput(trimmed, aliasIndex);
      updatesByClass.set(cls, matchedKeys);
      if (unrecognized.length > 0) {
        nextErrors[cls] = unrecognized;
        classesWithWarnings += 1;
      } else {
        clearedErrors.push(cls);
      }
    });

    updateState((prev) => {
      const nextStudents = prev.students.map((s) => {
        const matched = updatesByClass.get(s.className);
        if (!matched) return s;
        // Giữ nguyên các môn nằm ngoài bảng (vd: môn bắt buộc ở mục 1), thay thế đúng phần môn hiển thị trên bảng
        const preserved = parseSubjectsList(s.subjectCombo).filter(
          (subj) => !visibleNormSet.has(stripAccents(subj))
        );
        return {
          ...s,
          subjectCombo: formatSubjectsList([...preserved, ...matched]),
        };
      });

      const nextMatrix = { ...prev.classComboMatrix };
      validTargets.forEach((cls) => {
        const union = new Set<string>();
        nextStudents.forEach((s) => {
          if (s.className === cls) {
            parseSubjectsList(s.subjectCombo).forEach((sub) => union.add(sub));
          }
        });
        if (union.size > 0) nextMatrix[cls] = formatSubjectsList(union);
        else delete nextMatrix[cls];
      });

      return { ...prev, students: nextStudents, classComboMatrix: nextMatrix };
    });

    setQuickErrors((prev) => {
      const merged = { ...prev };
      clearedErrors.forEach((cls) => delete merged[cls]);
      Object.entries(nextErrors).forEach(([cls, list]) => {
        merged[cls] = list;
      });
      return merged;
    });

    setQuickDirty((prev) => {
      const merged = { ...prev };
      validTargets.forEach((cls) => {
        merged[cls] = false;
      });
      return merged;
    });

    if (showSummary) {
      if (classesWithWarnings > 0) {
        onNotify(
          `Đã cập nhật tổ hợp cho ${validTargets.length} lớp (${classesWithWarnings} lớp có từ khóa chưa nhận diện).`,
          'warning'
        );
      } else {
        onNotify(`Đã xác nhận và tick tổ hợp cho ${validTargets.length} lớp.`, 'success');
      }
    } else if (validTargets.length === 1) {
      const cls = validTargets[0];
      const matchedCount = (updatesByClass.get(cls) || []).length;
      const bad = nextErrors[cls];
      if (bad && bad.length > 0) {
        onNotify(
          `Lớp ${cls}: đã tick ${matchedCount} môn, chưa nhận diện: ${bad.join(', ')}.`,
          'warning'
        );
      }
    }
  };

  const handleConfirmAllQuickCombos = () => {
    const targets = classes.filter(
      (cls) => quickDirty[cls] || (quickDrafts[cls] || '').trim().length > 0
    );
    if (targets.length === 0) {
      onNotify('Hãy nhập tổ hợp cho ít nhất một lớp (vd: Lý Hóa Sinh Địa).', 'info');
      return;
    }
    applyQuickCombosForClasses(targets, true);
  };

  if (classes.length === 0) return null;

  const showQuickColumn = quickMode && !collapsible;

  const content = (
    <div className="card-body">
      {showQuickColumn && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--primary)]/20 bg-[#f0f7ff] px-3 py-2 text-[12.5px] text-[#1e3a5f]">
          <span>
            Nhập tên môn cách nhau bởi dấu cách, <strong>,</strong>, <strong>;</strong> hoặc <strong>/</strong> (không phân biệt hoa/thường hay dấu, vd: <em>ly hoa sinh dia</em>, <em>ktpl</em>, <em>cn</em>). Nhấn <strong>Enter</strong>, click ra ngoài ô nhập hoặc bấm <strong>Xác nhận tổ hợp</strong> để tự động tick.
          </span>
          <button
            type="button"
            onClick={handleConfirmAllQuickCombos}
            className="btn btn-primary btn-sm shrink-0"
          >
            <Check className="h-3.5 w-3.5" />
            Xác nhận tổ hợp
          </button>
        </div>
      )}
      <div className={`matrix-fit ${showQuickColumn ? 'matrix-quick-open' : ''}`}>
        <table className="data-table">
          <colgroup>
            <col style={{ width: '58px' }} />
            <col style={{ width: '44px' }} />
            {visibleSubjects.map((subj) => (
              <col key={subj.key} />
            ))}
            {allowAddCustomSubject && <col style={{ width: '88px' }} />}
            {showQuickColumn && <col style={{ width: '188px' }} />}
            <col style={{ width: '78px' }} />
          </colgroup>
          <thead>
            <tr>
              <th className="matrix-col-class">Lớp</th>
              <th className="matrix-col-size">Sĩ số</th>
              {visibleSubjects.map((subj) => {
                const allColChecked =
                  state.students.length > 0 &&
                  state.students.every((s) => parseSubjectsList(s.subjectCombo).includes(subj.key));
                return (
                  <th key={subj.key} className="text-center align-top" title={subj.label}>
                    <div className="flex flex-col items-center gap-0.5 px-0.5">
                      <div className="inline-flex max-w-full items-center justify-center gap-0.5">
                        <span className="truncate font-semibold leading-tight text-[var(--primary)]">
                          {subj.shortLabel}
                        </span>
                        {subj.isCustom && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomSubject(subj.key)}
                            title={`Xóa môn tự thêm "${subj.label}"`}
                            aria-label={`Xóa môn ${subj.label}`}
                            className="shrink-0 rounded p-0.5 text-[#64748b] hover:bg-[#fee2e2] hover:text-[#b91c1c]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleColumnAll(subj.key)}
                        className="text-[10px] font-medium leading-tight text-[var(--accent)] underline underline-offset-2 hover:text-[var(--primary)] whitespace-nowrap"
                        title={
                          allColChecked
                            ? `Bỏ chọn ${subj.label} ở tất cả lớp`
                            : `Chọn ${subj.label} cho tất cả lớp`
                        }
                      >
                        {allColChecked ? 'Bỏ' : 'Tất cả'}
                      </button>
                    </div>
                  </th>
                );
              })}
              {allowAddCustomSubject && (
                <th className="px-1 text-center align-middle">
                  <button
                    type="button"
                    onClick={() => {
                      setNewSubjectName('');
                      setAddModalOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded border border-[var(--primary)]/40 bg-[#f0f7ff] px-2 py-1 text-[11px] font-semibold text-[var(--primary)] transition-colors hover:bg-[var(--primary)] hover:text-white"
                    title="Thêm môn thi độc lập mới (có thời lượng & lịch thi riêng, đánh số phòng từ Phòng 01)"
                  >
                    <Plus className="h-3 w-3" />
                    Thêm môn
                  </button>
                </th>
              )}
              {showQuickColumn && (
                <th
                  className="border-l border-[var(--border)] px-2 text-left align-middle font-semibold text-[var(--primary)]"
                  title="Nhập nhanh danh sách môn tổ hợp cho từng lớp"
                >
                  Nhập nhanh tổ hợp
                </th>
              )}
              <th className="matrix-col-status" title="Trạng thái gắn môn">
                TT
              </th>
            </tr>
          </thead>
          <tbody>
            {classes.map((cls) => {
              const total = classTotals[cls] || 0;
              const bySub = classSubjectCounts[cls] || {};
              const assignedStudents = classAssignedStudentCounts[cls] || 0;
              const tickedSubjCount = visibleSubjects.filter((s) => (bySub[s.key] || 0) > 0).length;
              const isAllStudentsAssigned = total > 0 && assignedStudents === total;

              return (
                <tr key={cls}>
                  <td className="matrix-col-class font-semibold text-[var(--primary)]">{cls}</td>
                  <td className="matrix-col-size tabular-nums text-[var(--text-muted)]">{total}</td>
                  {visibleSubjects.map((subj) => {
                    const cnt = bySub[subj.key] || 0;
                    const isFull = total > 0 && cnt === total;
                    const isPartial = cnt > 0 && cnt < total;
                    return (
                      <td
                        key={`${cls}-${subj.key}`}
                        className={`matrix-cell-toggle text-center align-middle transition-colors ${
                          isFull
                            ? 'bg-[#eaf3ff] hover:bg-[#dcebff] hover:shadow-[inset_0_0_0_1.5px_#60a5fa]'
                            : isPartial
                              ? 'bg-[var(--accent-soft)] hover:shadow-[inset_0_0_0_1.5px_#5eead4]'
                              : 'hover:bg-[#eef5ff] hover:shadow-[inset_0_0_0_1.5px_#93c5fd]'
                        }`}
                      >
                        <label
                          className="flex h-full min-h-[48px] w-full cursor-pointer select-none flex-col items-center justify-center gap-0.5 px-2 py-2"
                          title={`${cls} · ${subj.label}: ${cnt}/${total} HS (bấm vào bất kỳ đâu trong ô để chọn/bỏ)`}
                        >
                          <input
                            type="checkbox"
                            checked={isFull}
                            ref={(el) => {
                              if (el) el.indeterminate = isPartial;
                            }}
                            onChange={(e) =>
                              handleToggleClassSubject(cls, subj.key, e.target.checked)
                            }
                            className="h-[16px] w-[16px] cursor-pointer accent-[var(--primary)]"
                          />
                          <span
                            className={`text-[10.5px] leading-none tabular-nums ${
                              isFull
                                ? 'font-semibold text-[var(--primary)]'
                                : isPartial
                                  ? 'font-medium text-[var(--accent-hover)]'
                                  : 'text-[#94a3b8]'
                            }`}
                          >
                            {cnt > 0 ? `${cnt}/${total}` : '—'}
                          </span>
                        </label>
                      </td>
                    );
                  })}
                  {allowAddCustomSubject && <td className="bg-[#f8fafc]/40" />}
                  {showQuickColumn && (
                    <td className="border-l border-[var(--border)] px-2 py-1.5 align-middle">
                      <input
                        type="text"
                        className={`form-control form-control-sm w-full px-2 text-[12px] ${
                          quickErrors[cls]?.length
                            ? 'border-[#d97706] focus:border-[#d97706]'
                            : ''
                        }`}
                        placeholder="vd: Lý Hóa Sinh Địa"
                        aria-label={`Nhập nhanh tổ hợp lớp ${cls}`}
                        value={quickDrafts[cls] ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setQuickDrafts((prev) => ({ ...prev, [cls]: val }));
                          setQuickDirty((prev) => ({ ...prev, [cls]: true }));
                          if (quickErrors[cls]) {
                            setQuickErrors((prev) => {
                              const next = { ...prev };
                              delete next[cls];
                              return next;
                            });
                          }
                        }}
                        onBlur={() => {
                          if (quickDirty[cls]) {
                            applyQuickCombosForClasses([cls], false);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            applyQuickCombosForClasses([cls], false);
                          }
                        }}
                      />
                      {quickErrors[cls]?.length ? (
                        <p className="mt-1 text-[10.5px] leading-tight text-[#b45309]">
                          Chưa nhận diện: {quickErrors[cls].join(', ')}
                        </p>
                      ) : null}
                    </td>
                  )}
                  <td className="matrix-col-status text-[11px] tabular-nums leading-tight">
                    {tickedSubjCount === 0 ? (
                      <span className="text-[var(--text-soft)]">Chưa gắn</span>
                    ) : isAllStudentsAssigned ? (
                      <span className="font-semibold text-[var(--accent-hover)]">
                        Đủ · {tickedSubjCount}m
                      </span>
                    ) : (
                      <span className="font-medium text-[var(--primary)]">
                        {assignedStudents}/{total} · {tickedSubjCount}m
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[12.5px] text-[var(--text-soft)]">
        Hiển thị {visibleSubjects.length} môn lựa chọn / tổ hợp (đã tự động ẩn các môn bắt buộc chung đã tick ở mục 1). Danh sách môn đã tick tự động đồng bộ sang bước xếp lịch thi.
      </p>
      <Modal
        open={addModalOpen}
        title="Thêm môn thi độc lập mới"
        onClose={() => setAddModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setAddModalOpen(false)}>
              Hủy
            </button>
            <button type="button" className="btn btn-primary" onClick={handleAddCustomSubject}>
              Thêm môn
            </button>
          </>
        }
      >
        <div className="form-group mb-2">
          <label>Tên môn thi</label>
          <input
            type="text"
            autoFocus
            className="form-control"
            placeholder="Ví dụ: Tiếng Pháp, Tiếng Hàn, Tiếng Trung, Âm nhạc..."
            value={newSubjectName}
            onChange={(e) => setNewSubjectName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCustomSubject();
              }
            }}
          />
        </div>
        <p className="text-[12.5px] leading-relaxed text-[#475569]">
          Môn thêm từ đây sẽ luôn được xem là <strong>một môn thi chính độc lập</strong>: có dòng nhập thời lượng riêng ở Bước 3, đánh số phòng từ <strong>Phòng 01</strong> cho từng khối 10/11/12, và xếp lịch thi riêng tuyệt đối không trùng giờ Tiếng Anh hay môn khác của cùng thí sinh.
        </p>
      </Modal>
    </div>
  );

  if (collapsible) {
    return (
      <details className="card" open={defaultOpen}>
        <summary className="card-header cursor-pointer list-none select-none">
          <h3>
            {title} ({classes.length} lớp · {activeSubjectsCount} môn đang chọn)
          </h3>
          <span className="text-[12.5px] text-[var(--text-soft)]">
            Bấm để mở/thu gọn
          </span>
        </summary>
        {content}
      </details>
    );
  }

  return (
    <div className="card">
      <div className="card-header">
        <h3>{title}</h3>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[12.5px] text-[var(--text-soft)] tabular-nums">
            {classes.length} lớp · {activeSubjectsCount} môn đang chọn
          </span>
          <button
            type="button"
            onClick={() => setQuickMode((v) => !v)}
            aria-pressed={quickMode}
            className={`btn btn-sm ${
              quickMode
                ? 'border-[var(--primary)] bg-[var(--primary)] text-white hover:bg-[var(--primary-hover)] hover:text-white'
                : ''
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" />
            Nhập nhanh tổ hợp
          </button>
        </div>
      </div>
      {content}
    </div>
  );
}
