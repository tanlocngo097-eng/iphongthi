import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Download,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ExamState,
  Proctor,
  ProctorColumnMapping,
  ProctorDutyRole,
  SpreadsheetWorkbook,
  Student,
  StudentColumnMapping,
} from '../types/exam';
import { getSampleProctors, getSampleStudents } from '../lib/sampleData';
import { formatParsedNoteSummary, parseStudentNoteTags } from '../lib/noteTags';
import {
  compareVN,
  detectProctorColumnMapping,
  detectStudentColumnMapping,
  downloadExcel,
  formatDateVN,
  getGradeFromClass,
  joinVietnameseName,
  looksLikeHeaderRow,
  looksLikeProctorHeaderRow,
  normalizeSpaces,
  parseClassList,
  parsePastedTable,
  parseProctorDutyRole,
  readSpreadsheetFile,
  sanitizeProctorName,
  sortStudentsVN,
  splitVietnameseName,
  stripAccents,
  uid,
} from '../lib/utils';
import { EXAM_SUBJECTS, parseSubjectsList } from '../lib/storage';
import { SubjectMatrixCard } from './SubjectMatrixCard';
import { Modal, type ConfirmRequest } from './ToastAndModal';

interface Props {
  state: ExamState;
  updateState: (updater: (prev: ExamState) => ExamState, saveMsg?: string) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onConfirm: (req: ConfirmRequest) => void;
  onGoStep: (step: number) => void;
}

function detectHeaderRowIdx(sheetRows: unknown[][]): number {
  for (let i = 0; i < Math.min(10, sheetRows.length); i += 1) {
    if (looksLikeHeaderRow(sheetRows[i])) return i;
  }
  return -1;
}

function buildMappingForSheet(
  rows: unknown[][],
  headerRowIdx: number
): StudentColumnMapping {
  if (headerRowIdx >= 0 && rows[headerRowIdx]) {
    return detectStudentColumnMapping(rows[headerRowIdx]);
  }
  const sample = rows.slice(0, 20);
  const colCount = Math.max(1, ...sample.map((r) => r.length));
  let genderCol = -1;
  let noteCol = -1;
  if (colCount > 2) {
    const col2Values = sample
      .map((r) => stripAccents(String(r[2] ?? '').trim()))
      .filter(Boolean);
    const looksLikeGender =
      col2Values.length > 0 &&
      col2Values.filter((v) => v === 'nam' || v === 'nu' || v === 'm' || v === 'f').length >=
        col2Values.length * 0.6;
    if (looksLikeGender) {
      genderCol = 2;
      noteCol = colCount > 3 ? 3 : -1;
    } else {
      noteCol = 2;
    }
  }
  return {
    studentCode: -1,
    fullName: 0,
    lastName: -1,
    firstName: -1,
    dob: -1,
    className: colCount > 1 ? 1 : -1,
    gender: genderCol,
    subjectCombo: -1,
    note: noteCol,
  };
}

function detectProctorHeaderRowIdx(sheetRows: unknown[][]): number {
  for (let i = 0; i < Math.min(10, sheetRows.length); i += 1) {
    if (looksLikeProctorHeaderRow(sheetRows[i])) return i;
  }
  return -1;
}

function buildProctorMappingForSheet(
  rows: unknown[][],
  headerRowIdx: number
): ProctorColumnMapping {
  if (headerRowIdx >= 0 && rows[headerRowIdx]) {
    return detectProctorColumnMapping(rows[headerRowIdx]);
  }
  const sample = rows.slice(0, 20);
  const colCount = Math.max(1, ...sample.map((r) => r.length));
  const firstColIsStt =
    sample.length > 0 &&
    sample.filter((r) => /^\d+$/.test(normalizeSpaces(r[0]))).length >=
      Math.max(1, sample.length * 0.6);

  if (firstColIsStt && colCount >= 2) {
    return {
      fullName: 1,
      lastName: -1,
      firstName: -1,
      role: colCount > 2 ? 2 : -1,
      note: colCount > 3 ? 3 : -1,
      teachingClasses: -1,
      maxSessions: -1,
    };
  }
  return {
    fullName: 0,
    lastName: -1,
    firstName: -1,
    role: colCount > 1 ? 1 : -1,
    note: colCount > 2 ? 2 : -1,
    teachingClasses: -1,
    maxSessions: -1,
  };
}

export function Step1Students({
  state,
  updateState,
  onNotify,
  onConfirm,
  onGoStep,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const gvFileRef = useRef<HTMLInputElement>(null);
  const PAGE_SIZE = 50;

  // Filters & pagination
  const [search, setSearch] = useState('');
  const [filterClass, setFilterClass] = useState('ALL');
  const [filterCombo, setFilterCombo] = useState('ALL');
  const [filterSpecial, setFilterSpecial] = useState<'ALL' | 'NORMAL' | 'DISABILITY' | 'EXEMPT'>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkCombo, setBulkCombo] = useState('');
  const [page, setPage] = useState(1);

  // Quick GV paste modal
  const [gvPasteOpen, setGvPasteOpen] = useState(false);
  const [gvPasteText, setGvPasteText] = useState('');
  const [gvPasteAutoHeader, setGvPasteAutoHeader] = useState(true);
  const [gvPasteMode, setGvPasteMode] = useState<'append' | 'replace'>('append');

  // GV column mapper modal state
  const [gvMapperOpen, setGvMapperOpen] = useState(false);
  const [gvMapperSource, setGvMapperSource] = useState('');
  const [gvMapperWorkbook, setGvMapperWorkbook] = useState<SpreadsheetWorkbook | null>(null);
  const [gvMapperSheet, setGvMapperSheet] = useState('');
  const [gvMapperHeaderIdx, setGvMapperHeaderIdx] = useState(-1);
  const [gvMapperMapping, setGvMapperMapping] = useState<ProctorColumnMapping>({
    fullName: 1,
    lastName: -1,
    firstName: -1,
    role: 2,
    note: 3,
    teachingClasses: -1,
    maxSessions: -1,
  });
  const [gvMapperMode, setGvMapperMode] = useState<'append' | 'replace'>('append');

  // Modals
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [combosModalOpen, setCombosModalOpen] = useState(false);
  const [combosDraft, setCombosDraft] = useState('');
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteAutoHeader, setPasteAutoHeader] = useState(true);
  const [pasteMode, setPasteMode] = useState<'append' | 'replace'>('append');

  // Column mapper modal state
  const [mapperOpen, setMapperOpen] = useState(false);
  const [mapperSource, setMapperSource] = useState('');
  const [mapperWorkbook, setMapperWorkbook] = useState<SpreadsheetWorkbook | null>(null);
  const [mapperSheet, setMapperSheet] = useState('');
  const [mapperHeaderIdx, setMapperHeaderIdx] = useState(-1);
  const [mapperMapping, setMapperMapping] = useState<StudentColumnMapping>({
    studentCode: -1,
    fullName: 0,
    lastName: -1,
    firstName: -1,
    dob: -1,
    gender: -1,
    className: -1,
    subjectCombo: -1,
    note: -1,
  });
  const [mapperMode, setMapperMode] = useState<'append' | 'replace'>('append');
  const [mergeTrailingNoteCols, setMergeTrailingNoteCols] = useState(true);

  // Student form draft
  const [formDraft, setFormDraft] = useState({
    studentCode: '',
    fullName: '',
    dob: '',
    gender: 'Nam',
    className: '',
    subjectCombo: '',
    note: '',
    isDisability: false,
    isExempt: false,
  });

  const classes = useMemo(
    () => [...new Set(state.students.map((s) => s.className).filter(Boolean))].sort(compareVN),
    [state.students]
  );

  const classCounts = useMemo(() => {
    const map: Record<string, number> = {};
    state.students.forEach((s) => {
      const k = s.className || '';
      map[k] = (map[k] || 0) + 1;
    });
    return map;
  }, [state.students]);

  const filtered = useMemo(() => {
    const q = stripAccents(search);
    return state.students.filter((s) => {
      if (filterClass !== 'ALL' && s.className !== filterClass) return false;
      if (filterCombo !== 'ALL') {
        if (filterCombo === '__EMPTY__') {
          if (s.subjectCombo) return false;
        } else if (
          s.subjectCombo !== filterCombo &&
          !parseSubjectsList(s.subjectCombo).includes(filterCombo)
        ) {
          return false;
        }
      }
      if (filterSpecial === 'EXEMPT' && !s.isExempt) return false;
      if (filterSpecial === 'DISABILITY' && !s.isDisability) return false;
      if (filterSpecial === 'NORMAL' && (s.isExempt || s.isDisability)) return false;
      if (q) {
        const hay = stripAccents(
          `${s.fullName} ${s.studentCode} ${s.className} ${s.subjectCombo} ${s.note} ${s.sbd}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.students, search, filterClass, filterCombo, filterSpecial]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pagedStudents = useMemo(
    () => filtered.slice(pageStart, pageStart + PAGE_SIZE),
    [filtered, pageStart]
  );

  useEffect(() => {
    setPage(1);
  }, [search, filterClass, filterCombo, filterSpecial]);

  const allCount = state.students.length;
  const exemptCount = useMemo(() => state.students.filter((s) => s.isExempt).length, [state.students]);
  const disabilityCount = useMemo(
    () => state.students.filter((s) => s.isDisability).length,
    [state.students]
  );
  const eligibleCount = allCount - exemptCount;
  const activeCombosCount = useMemo(
    () => new Set(state.students.map((s) => s.subjectCombo).filter(Boolean)).size,
    [state.students]
  );
  const allFilteredSelected =
    pagedStudents.length > 0 && pagedStudents.every((s) => selectedIds.has(s.id));

  const openMapper = (
    wb: SpreadsheetWorkbook,
    label: string,
    defaultMode: 'append' | 'replace' = 'append',
    autoHeader = true
  ) => {
    const firstSheet = wb.sheetNames[0];
    const rows = wb.sheets[firstSheet] || [];
    const headerIdx = autoHeader ? detectHeaderRowIdx(rows) : -1;
    setMapperWorkbook(wb);
    setMapperSource(label);
    setMapperSheet(firstSheet);
    setMapperHeaderIdx(headerIdx);
    setMapperMapping(buildMappingForSheet(rows, headerIdx));
    setMapperMode(defaultMode);
    setMergeTrailingNoteCols(true);
    setMapperOpen(true);
  };

  const handleFileChange = async (file: File) => {
    try {
      const wb = await readSpreadsheetFile(file);
      openMapper(wb, file.name, state.students.length === 0 ? 'replace' : 'append', true);
    } catch (err) {
      onNotify(
        `Lỗi đọc file: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  };

  const handleConfirmPaste = () => {
    const rows = parsePastedTable(pasteText);
    if (!rows.length) {
      onNotify('Vui lòng dán dữ liệu trước khi kiểm tra cột.', 'warning');
      return;
    }
    setPasteModalOpen(false);
    openMapper(
      { sheetNames: ['Dữ liệu dán'], sheets: { 'Dữ liệu dán': rows } },
      'Dữ liệu dán',
      pasteMode,
      pasteAutoHeader
    );
  };

  const handleConfirmImport = () => {
    if (!mapperWorkbook) return;
    if (
      mapperMapping.fullName === -1 &&
      mapperMapping.firstName === -1 &&
      mapperMapping.lastName === -1
    ) {
      onNotify('Vui lòng chọn ít nhất cột "Họ và tên" (hoặc "Họ đệm" + "Tên").', 'warning');
      return;
    }

    const rows = mapperWorkbook.sheets[mapperSheet] || [];
    const colCount = Math.max(1, ...rows.slice(0, 30).map((r) => r.length));
    const usedCols = new Set<number>(
      Object.values(mapperMapping).filter((idx) => typeof idx === 'number' && idx >= 0)
    );
    const extraNoteCols: number[] = [];
    if (mergeTrailingNoteCols && mapperMapping.note >= 0) {
      for (let ci = mapperMapping.note + 1; ci < colCount; ci += 1) {
        if (!usedCols.has(ci)) extraNoteCols.push(ci);
      }
    }

    const dataStart = mapperHeaderIdx >= 0 ? mapperHeaderIdx + 1 : 0;
    const imported: Student[] = [];
    const discoveredCombos = new Set<string>(state.subjectCombos);

    for (let i = dataStart; i < rows.length; i += 1) {
      const r = rows[i];
      if (!r || r.every((cell) => String(cell ?? '').trim() === '')) continue;

      let rawName = '';
      if (mapperMapping.fullName >= 0) {
        rawName = normalizeSpaces(r[mapperMapping.fullName]);
      } else {
        const ho = mapperMapping.lastName >= 0 ? normalizeSpaces(r[mapperMapping.lastName]) : '';
        const ten =
          mapperMapping.firstName >= 0 ? normalizeSpaces(r[mapperMapping.firstName]) : '';
        rawName = joinVietnameseName(ho, ten);
      }
      if (!rawName) continue;

      const nameNorm = stripAccents(rawName);
      if (nameNorm.startsWith('tong cong') || nameNorm.startsWith('tong so')) continue;

      const split = splitVietnameseName(rawName);
      const className =
        mapperMapping.className >= 0
          ? normalizeSpaces(r[mapperMapping.className]).toUpperCase()
          : '';
      const noteParts: string[] = [];
      if (mapperMapping.note >= 0) {
        const primaryNote = normalizeSpaces(r[mapperMapping.note]);
        if (primaryNote) noteParts.push(primaryNote);
        extraNoteCols.forEach((ci) => {
          const extraVal = normalizeSpaces(r[ci]);
          if (extraVal) noteParts.push(extraVal);
        });
      }
      const note = noteParts.join(', ');
      const tags = parseStudentNoteTags(note);
      let comboRaw =
        mapperMapping.subjectCombo >= 0
          ? normalizeSpaces(r[mapperMapping.subjectCombo])
          : '';
      if (!comboRaw && className && state.classComboMatrix[className]) {
        comboRaw = state.classComboMatrix[className];
      }
      if (comboRaw) discoveredCombos.add(comboRaw);

      imported.push({
        id: uid('hs'),
        studentCode:
          mapperMapping.studentCode >= 0
            ? normalizeSpaces(r[mapperMapping.studentCode])
            : '',
        fullName: split.fullName,
        lastName: split.lastName,
        firstName: split.firstName,
        dob: mapperMapping.dob >= 0 ? formatDateVN(r[mapperMapping.dob]) : '',
        gender: mapperMapping.gender >= 0 ? normalizeSpaces(r[mapperMapping.gender]) : '',
        className,
        subjectCombo: comboRaw,
        note,
        isExempt: tags.isExempt,
        isDisability: tags.needsGroundFloor,
        needsGroundFloor: tags.needsGroundFloor,
        otherLanguages: tags.otherLanguages,
        extraSubjects: tags.extraSubjects,
        roomId: '',
        sbd: '',
      });
    }

    if (!imported.length) {
      onNotify('Không có dòng học sinh hợp lệ nào để nhập.', 'warning');
      return;
    }

    updateState((prev) => ({
      ...prev,
      subjectCombos: [...discoveredCombos],
      students: sortStudentsVN(
        mapperMode === 'replace' ? imported : prev.students.concat(imported)
      ),
      rooms: mapperMode === 'replace' ? [] : prev.rooms,
      assignments: mapperMode === 'replace' ? {} : prev.assignments,
      classComboMatrix: mapperMode === 'replace' ? {} : prev.classComboMatrix,
    }));

    if (mapperMode === 'replace') {
      setSelectedIds(new Set());
    }
    setMapperOpen(false);
    setPasteText('');
    onNotify(`Đã nhập ${imported.length} học sinh và sắp xếp chuẩn tiếng Việt.`, 'success');
  };

  const openGvMapper = (
    wb: SpreadsheetWorkbook,
    label: string,
    defaultMode: 'append' | 'replace' = 'append',
    autoHeader = true
  ) => {
    const firstSheet = wb.sheetNames[0];
    const rows = wb.sheets[firstSheet] || [];
    const headerIdx = autoHeader ? detectProctorHeaderRowIdx(rows) : -1;
    setGvMapperWorkbook(wb);
    setGvMapperSource(label);
    setGvMapperSheet(firstSheet);
    setGvMapperHeaderIdx(headerIdx);
    setGvMapperMapping(buildProctorMappingForSheet(rows, headerIdx));
    setGvMapperMode(defaultMode);
    setGvMapperOpen(true);
  };

  const handleImportProctorFile = async (file: File) => {
    try {
      const wb = await readSpreadsheetFile(file);
      openGvMapper(wb, file.name, state.proctors.length === 0 ? 'replace' : 'append', true);
    } catch (err) {
      onNotify(
        `Lỗi đọc file giáo viên: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  };

  const handleConfirmGvPaste = () => {
    const rows = parsePastedTable(gvPasteText);
    if (!rows.length) {
      onNotify('Vui lòng dán dữ liệu giáo viên trước khi kiểm tra cột.', 'warning');
      return;
    }
    setGvPasteOpen(false);
    openGvMapper(
      { sheetNames: ['Dữ liệu dán'], sheets: { 'Dữ liệu dán': rows } },
      'Dữ liệu dán',
      gvPasteMode,
      gvPasteAutoHeader
    );
  };

  const handleConfirmGvImport = () => {
    if (!gvMapperWorkbook) return;
    if (
      gvMapperMapping.fullName === -1 &&
      gvMapperMapping.firstName === -1 &&
      gvMapperMapping.lastName === -1
    ) {
      onNotify('Vui lòng chọn ít nhất cột "Họ và tên" (hoặc "Họ đệm" + "Tên").', 'warning');
      return;
    }

    const rows = gvMapperWorkbook.sheets[gvMapperSheet] || [];
    const dataStart = gvMapperHeaderIdx >= 0 ? gvMapperHeaderIdx + 1 : 0;
    const imported: Proctor[] = [];

    for (let i = dataStart; i < rows.length; i += 1) {
      const r = rows[i];
      if (!r || r.every((cell) => String(cell ?? '').trim() === '')) continue;

      let rawName = '';
      if (gvMapperMapping.fullName >= 0) {
        rawName = normalizeSpaces(r[gvMapperMapping.fullName]);
      } else {
        const ho =
          gvMapperMapping.lastName >= 0 ? normalizeSpaces(r[gvMapperMapping.lastName]) : '';
        const ten =
          gvMapperMapping.firstName >= 0 ? normalizeSpaces(r[gvMapperMapping.firstName]) : '';
        rawName = joinVietnameseName(ho, ten);
      }
      if (!rawName) continue;

      const nameNorm = stripAccents(rawName);
      if (
        nameNorm.startsWith('tong cong') ||
        nameNorm.startsWith('tong so') ||
        nameNorm.startsWith('so pho ct') ||
        nameNorm.startsWith('so giam thi')
      ) {
        continue;
      }

      const cleanName = sanitizeProctorName(rawName);
      if (!cleanName) continue;

      const rawRole = gvMapperMapping.role >= 0 ? normalizeSpaces(r[gvMapperMapping.role]) : '';
      const role: ProctorDutyRole | undefined = rawRole
        ? parseProctorDutyRole(rawRole) || 'Giám thị'
        : undefined;
      const note = gvMapperMapping.note >= 0 ? normalizeSpaces(r[gvMapperMapping.note]) : '';
      const classCell =
        gvMapperMapping.teachingClasses >= 0
          ? String(r[gvMapperMapping.teachingClasses] ?? '')
          : '';
      const maxCell =
        gvMapperMapping.maxSessions >= 0 ? String(r[gvMapperMapping.maxSessions] ?? '') : '';

      imported.push({
        id: uid('gv'),
        fullName: cleanName,
        teachingClasses: parseClassList(classCell),
        maxSessions: Math.max(0, Number.parseInt(maxCell, 10) || 0),
        ...(role ? { role } : {}),
        ...(note ? { note } : {}),
      });
    }

    if (!imported.length) {
      onNotify('Không có dòng giáo viên hợp lệ nào để nhập.', 'warning');
      return;
    }

    updateState((prev) => ({
      ...prev,
      proctors: gvMapperMode === 'replace' ? imported : prev.proctors.concat(imported),
      assignments: gvMapperMode === 'replace' ? {} : prev.assignments,
      shiftProctorPlan: gvMapperMode === 'replace' ? undefined : prev.shiftProctorPlan,
    }));

    const roleCounts: Partial<Record<ProctorDutyRole, number>> = {};
    imported.forEach((p) => {
      if (p.role) roleCounts[p.role] = (roleCounts[p.role] || 0) + 1;
    });
    const roleSummary = (['Phó CT', 'Thư ký', 'Khảo thí', 'Phách', 'Giám thị'] as ProctorDutyRole[])
      .filter((k) => (roleCounts[k] || 0) > 0)
      .map((k) => `${roleCounts[k]} ${k}`)
      .join(', ');

    setGvMapperOpen(false);
    setGvPasteText('');
    onNotify(
      `Đã nhập ${imported.length} giáo viên coi thi${roleSummary ? ` (${roleSummary})` : ''}.`,
      'success'
    );
  };

  const handleDownloadGvTemplate = () => {
    try {
      downloadExcel(
        [
          {
            name: 'DanhSachGV',
            rows: [
              ['STT', 'Họ và tên', 'Nhiệm vụ', 'Ghi chú'],
              [1, 'Phan Hữu Long', 'Phó CT', ''],
              [2, 'Võ Thị Cát', 'Thư ký', ''],
              [3, 'Lưu Nhật Sơn', 'Khảo thí', 'Chuẩn bị ấn chỉ, phách'],
              [4, 'Lý Trung Huy', 'Khảo thí', 'In sao đề'],
              [5, 'Lưu Thành Luân', 'Phách', 'Phách'],
              [6, 'Trần Gia Đức', 'Giám thị', ''],
            ],
            colWidths: [8, 28, 16, 28],
          },
        ],
        'iPhongThi_Mau_Danh_Sach_GV.xlsx'
      );
      onNotify('Đã tải xuống file mẫu danh sách giáo viên.', 'success');
    } catch (err) {
      onNotify(
        `Không thể tải file mẫu GV: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  };

  const handleLoadSampleProctors = () => {
    updateState((prev) => ({
      ...prev,
      proctors: getSampleProctors(),
      assignments: {},
    }));
    onNotify('Đã nạp 90 giáo viên coi thi mẫu (tách biệt khỏi HS).', 'success');
  };

  const handleLoadSample = () => {
    const doLoad = () => {
      updateState((prev) => ({
        ...prev,
        students: getSampleStudents(),
        proctors: getSampleProctors(),
        rooms: [],
        assignments: {},
        classComboMatrix: {},
      }));
      setSelectedIds(new Set());
      setSearch('');
      setFilterClass('ALL');
      setFilterCombo('ALL');
      setFilterSpecial('ALL');
      setPage(1);
      onNotify('Đã nạp 1.000 HS mẫu (Khối 10–12, 30 lớp) và 90 giáo viên coi thi mẫu.', 'success');
    };

    if (state.students.length > 0) {
      onConfirm({
        title: 'Nạp dữ liệu mẫu 1.000 HS',
        message:
          'Thao tác này sẽ thay thế danh sách hiện tại bằng 1.000 học sinh mẫu (30 lớp khối 10–12, có sẵn HS khó khăn trong di chuyển ưu tiên Tầng 1) và 90 giáo viên coi thi mẫu. Bạn có muốn tiếp tục?',
        confirmLabel: 'Nạp dữ liệu mẫu',
        onConfirm: doLoad,
      });
    } else {
      doLoad();
    }
  };

  const handleDownloadTemplate = () => {
    try {
      downloadExcel(
        [
          {
            name: 'DanhSachHS',
            rows: [
              ['Họ và tên', 'Lớp đang học', 'Giới tính', 'Ghi chú'],
              ['Nguyễn Hoài An', '12A1', 'Nam', ''],
              ['Trần Ngọc Ánh', '12A1', 'Nữ', ''],
              ['Lê Minh Ân', '12A2', 'Nam', 'Khó khăn trong di chuyển'],
              ['Đỗ Tiến Đạt', '12A3', 'Nam', 'Khó khăn trong di chuyển'],
            ],
            colWidths: [26, 14, 12, 26],
          },
        ],
        'iPhongThi_Mau_Danh_Sach_HS.xlsx'
      );
      onNotify('Đã tải xuống file mẫu Excel.', 'success');
    } catch (err) {
      onNotify(
        `Không thể tải file mẫu: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  };

  const openAddStudentModal = () => {
    setEditingStudent(null);
    setFormDraft({
      studentCode: '',
      fullName: '',
      dob: '',
      gender: 'Nam',
      className: '',
      subjectCombo: '',
      note: '',
      isDisability: false,
      isExempt: false,
    });
    setStudentModalOpen(true);
  };

  const openEditStudentModal = (s: Student) => {
    setEditingStudent(s);
    setFormDraft({
      studentCode: s.studentCode,
      fullName: s.fullName,
      dob: s.dob,
      gender: s.gender,
      className: s.className,
      subjectCombo: s.subjectCombo,
      note: s.note,
      isDisability: s.isDisability,
      isExempt: s.isExempt,
    });
    setStudentModalOpen(true);
  };

  const handleSaveStudent = () => {
    const rawName = normalizeSpaces(formDraft.fullName);
    const className = normalizeSpaces(formDraft.className).toUpperCase();
    if (!rawName) {
      onNotify('Vui lòng nhập Họ và tên học sinh.', 'warning');
      return;
    }
    const split = splitVietnameseName(rawName);
    const cleanedNote = normalizeSpaces(formDraft.note);
    const noteTags = parseStudentNoteTags(cleanedNote);
    const needsFloor1 = Boolean(formDraft.isDisability || noteTags.needsGroundFloor);
    const exemptFlag = Boolean(formDraft.isExempt || noteTags.isExempt);
    updateState((prev) => {
      if (editingStudent) {
        const nextStudents = prev.students.map((s) =>
          s.id === editingStudent.id
            ? {
                ...s,
                studentCode: normalizeSpaces(formDraft.studentCode),
                fullName: split.fullName,
                lastName: split.lastName,
                firstName: split.firstName,
                dob: formatDateVN(formDraft.dob),
                gender: formDraft.gender,
                className,
                subjectCombo: formDraft.subjectCombo,
                note: cleanedNote,
                isDisability: needsFloor1,
                needsGroundFloor: needsFloor1,
                otherLanguages: noteTags.otherLanguages,
                extraSubjects: noteTags.extraSubjects,
                isExempt: exemptFlag,
                roomId: exemptFlag ? '' : s.roomId,
                sbd: exemptFlag ? '' : s.sbd,
              }
            : s
        );
        const nextRooms = exemptFlag
          ? prev.rooms.map((r) => ({
              ...r,
              studentIds: r.studentIds.filter((id) => id !== editingStudent.id),
              layout: r.layout
                ? {
                    ...r.layout,
                    seats: r.layout.seats.map((id) =>
                      id === editingStudent.id ? null : id
                    ),
                  }
                : null,
            }))
          : prev.rooms;
        return { ...prev, students: sortStudentsVN(nextStudents), rooms: nextRooms };
      }
      const newStudent: Student = {
        id: uid('hs'),
        studentCode: normalizeSpaces(formDraft.studentCode),
        fullName: split.fullName,
        lastName: split.lastName,
        firstName: split.firstName,
        dob: formatDateVN(formDraft.dob),
        gender: formDraft.gender,
        className,
        subjectCombo: formDraft.subjectCombo,
        note: cleanedNote,
        isDisability: needsFloor1,
        needsGroundFloor: needsFloor1,
        otherLanguages: noteTags.otherLanguages,
        extraSubjects: noteTags.extraSubjects,
        isExempt: exemptFlag,
        roomId: '',
        sbd: '',
      };
      return { ...prev, students: sortStudentsVN([...prev.students, newStudent]) };
    });
    setStudentModalOpen(false);
    onNotify(editingStudent ? 'Đã cập nhật học sinh.' : 'Đã thêm học sinh mới.', 'success');
  };

  const removeStudentsByIds = (ids: Set<string>) => {
    updateState((prev) => ({
      ...prev,
      students: prev.students.filter((s) => !ids.has(s.id)),
      rooms: prev.rooms.map((r) => ({
        ...r,
        studentIds: r.studentIds.filter((id) => !ids.has(id)),
        layout: r.layout
          ? {
              ...r.layout,
              seats: r.layout.seats.map((id) => (id && ids.has(id) ? null : id)),
            }
          : null,
      })),
    }));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  };

  const mapperRows = mapperWorkbook?.sheets[mapperSheet] || [];
  const mapperColCount = Math.max(1, ...mapperRows.slice(0, 30).map((r) => r.length));
  const mapperHeaderRow = mapperHeaderIdx >= 0 ? mapperRows[mapperHeaderIdx] || [] : [];
  const mapperSampleRow = mapperRows[mapperHeaderIdx >= 0 ? mapperHeaderIdx + 1 : 0] || [];
  const mapperDataStart = mapperHeaderIdx >= 0 ? mapperHeaderIdx + 1 : 0;
  const mapperPreview = mapperRows.slice(mapperDataStart, mapperDataStart + 5);
  const mapperTrailingNoteCols = (() => {
    if (mapperMapping.note < 0) return [] as number[];
    const used = new Set<number>(
      Object.values(mapperMapping).filter((idx) => typeof idx === 'number' && idx >= 0)
    );
    const cols: number[] = [];
    for (let ci = mapperMapping.note + 1; ci < mapperColCount; ci += 1) {
      if (!used.has(ci)) cols.push(ci);
    }
    return cols;
  })();
  const mapperPreviewTagSummaries = mapperPreview.map((r) => {
    if (mapperMapping.note < 0) return '';
    const parts: string[] = [];
    const primary = normalizeSpaces(r[mapperMapping.note]);
    if (primary) parts.push(primary);
    if (mergeTrailingNoteCols) {
      mapperTrailingNoteCols.forEach((ci) => {
        const extraVal = normalizeSpaces(r[ci]);
        if (extraVal) parts.push(extraVal);
      });
    }
    return formatParsedNoteSummary(parseStudentNoteTags(parts.join(', ')));
  });
  const hasAnyPreviewTags = mapperPreviewTagSummaries.some(Boolean);

  const renderColSelect = (field: keyof StudentColumnMapping, label: string) => (
    <div className="form-group" key={field}>
      <label>{label}</label>
      <select
        className="form-control form-control-sm"
        value={mapperMapping[field]}
        onChange={(e) =>
          setMapperMapping((prev) => ({
            ...prev,
            [field]: Number.parseInt(e.target.value, 10),
          }))
        }
      >
        <option value={-1}>— Không dùng —</option>
        {Array.from({ length: mapperColCount }, (_, i) => {
          const text = mapperHeaderRow[i]
            ? `Cột ${i + 1}: ${String(mapperHeaderRow[i])}`
            : `Cột ${i + 1} (${String(mapperSampleRow[i] ?? '').slice(0, 18)})`;
          return (
            <option key={i} value={i}>
              {text}
            </option>
          );
        })}
      </select>
    </div>
  );

  const pastePreviewCount = useMemo(() => {
    const rows = parsePastedTable(pasteText);
    if (!rows.length) return null;
    return {
      rows: rows.length,
      cols: Math.max(...rows.map((r) => r.length)),
    };
  }, [pasteText]);

  const gvMapperRows = gvMapperWorkbook?.sheets[gvMapperSheet] || [];
  const gvMapperColCount = Math.max(1, ...gvMapperRows.slice(0, 30).map((r) => r.length));
  const gvMapperHeaderRow = gvMapperHeaderIdx >= 0 ? gvMapperRows[gvMapperHeaderIdx] || [] : [];
  const gvMapperSampleRow = gvMapperRows[gvMapperHeaderIdx >= 0 ? gvMapperHeaderIdx + 1 : 0] || [];
  const gvMapperDataStart = gvMapperHeaderIdx >= 0 ? gvMapperHeaderIdx + 1 : 0;
  const gvMapperPreview = gvMapperRows.slice(gvMapperDataStart, gvMapperDataStart + 5);

  const renderGvColSelect = (field: keyof ProctorColumnMapping, label: string) => (
    <div className="form-group" key={field}>
      <label>{label}</label>
      <select
        className="form-control form-control-sm"
        value={gvMapperMapping[field]}
        onChange={(e) =>
          setGvMapperMapping((prev) => ({
            ...prev,
            [field]: Number.parseInt(e.target.value, 10),
          }))
        }
      >
        <option value={-1}>— Không dùng —</option>
        {Array.from({ length: gvMapperColCount }, (_, i) => {
          const text = gvMapperHeaderRow[i]
            ? `Cột ${i + 1}: ${String(gvMapperHeaderRow[i])}`
            : `Cột ${i + 1} (${String(gvMapperSampleRow[i] ?? '').slice(0, 18)})`;
          return (
            <option key={i} value={i}>
              {text}
            </option>
          );
        })}
      </select>
    </div>
  );

  const gvPastePreviewCount = useMemo(() => {
    const rows = parsePastedTable(gvPasteText);
    if (!rows.length) return null;
    return {
      rows: rows.length,
      cols: Math.max(...rows.map((r) => r.length)),
    };
  }, [gvPasteText]);

  return (
    <div className="flex flex-col gap-5">
      {/* Header action bar (giữ tiêu đề gọn dưới hero App.tsx) */}
      <div className="notice-bar mb-0">
        <div className="min-w-0">
          <p className="font-medium text-[var(--primary)]">
            Nhập danh sách Học sinh và Giáo viên coi thi (tách biệt hoàn toàn dữ liệu).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleLoadSample}
            className="btn btn-accent btn-sm"
          >
            Nạp dữ liệu mẫu (1.000 HS)
          </button>
          <button
            type="button"
            disabled={eligibleCount === 0}
            onClick={() => onGoStep(2)}
            className="btn btn-primary btn-sm"
            title={
              eligibleCount === 0
                ? 'Cần nhập ít nhất 1 học sinh dự thi để tiếp tục'
                : 'Sang bước chọn môn thi'
            }
          >
            Tiếp tục: Chọn môn thi
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Xếp dọc 1 cột thoáng mắt: A. Học sinh -> B. Giáo viên coi thi */}
      <div className="flex flex-col gap-4">
        <div className="card">
          <div className="card-header">
            <h3>1. Danh sách Học sinh (thí sinh)</h3>
            <span className="text-[13px] text-[var(--text-soft)] tabular-nums">
              Đã nhập: <strong className="text-[var(--text)]">{allCount} HS</strong> · {classes.length} lớp
            </span>
          </div>
          <div className="card-body">
            <p className="mb-3 text-[13px] text-[var(--text-muted)]">
              Hỗ trợ file SMAS, vnEdu (.xlsx, .xls, .csv) hoặc dán bảng trực tiếp — tự tách Họ đệm &amp; Tên chuẩn tiếng Việt.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="btn btn-primary"
              >
                <Upload className="h-4 w-4" />
                Tải Excel / CSV HS
              </button>
              <button
                type="button"
                onClick={() => setPasteModalOpen(true)}
                className="btn"
              >
                <ClipboardPaste className="h-4 w-4" />
                Dán DS HS
              </button>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="btn"
              >
                <Download className="h-4 w-4" />
                Tải file mẫu
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleFileChange(f);
                }}
              />
            </div>
            <div className="mt-3 rounded-md border border-[#dbeafe] bg-[#f8fbff] px-3 py-2 text-[12px] leading-relaxed text-[#334155]">
              <p className="mb-1">
                • Nếu có ít thí sinh dự thi ngoại ngữ khác (vd: <strong>Tiếng Pháp, Tiếng Trung, Tiếng Hàn, Tiếng Nhật...</strong>), vui lòng điền tên môn ngoại ngữ đó (vd: <em>Tiếng Pháp</em>) vào ô <strong>Ghi chú</strong> của học sinh.
              </p>
              <p>
                • Nếu muốn môn ngoại ngữ đó có lịch thi riêng không trùng với Tiếng Anh: trường hợp ít học sinh vẫn nhập ở cột <strong>Ghi chú</strong>; trường hợp số lượng học sinh nhiều, hãy bấm nút <strong>[+ Thêm môn]</strong> ở Bước 2 để hệ thống tách thành môn độc lập và xếp lịch thi riêng không trùng với Tiếng Anh.
              </p>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3>2. Danh sách Giáo viên coi thi (tách biệt khỏi HS)</h3>
            <span className="text-[13px] text-[var(--text-soft)] tabular-nums">
              Đã nhập: <strong className="text-[var(--text)]">{state.proctors.length} GV</strong>
            </span>
          </div>
          <div className="card-body">
            <p className="mb-3 text-[13px] text-[var(--text-muted)]">
              Hỗ trợ file Excel/CSV (<strong>Họ và tên | Nhiệm vụ | Ghi chú</strong>) hoặc dán bảng trực tiếp — tách biệt hoàn toàn khỏi danh sách học sinh.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => gvFileRef.current?.click()}
                className="btn btn-primary"
              >
                <Upload className="h-4 w-4" />
                Tải Excel / CSV GV
              </button>
              <button
                type="button"
                onClick={() => {
                  setGvPasteMode(state.proctors.length === 0 ? 'replace' : 'append');
                  setGvPasteOpen(true);
                }}
                className="btn"
              >
                <ClipboardPaste className="h-4 w-4" />
                Dán DS GV
              </button>
              <button
                type="button"
                onClick={handleDownloadGvTemplate}
                className="btn"
              >
                <Download className="h-4 w-4" />
                Tải file mẫu
              </button>
              <button
                type="button"
                onClick={handleLoadSampleProctors}
                className="btn"
              >
                Nạp 90 GV mẫu
              </button>
              <input
                ref={gvFileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleImportProctorFile(f);
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="stats-strip">
        <div className="stat-cell">
          <span className="stat-label">Tổng học sinh</span>
          <span className="stat-value">{allCount}</span>
          <span className="stat-note">{classes.length} lớp khác nhau</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Đủ điều kiện dự thi</span>
          <span className="stat-value text-[var(--primary)]">{eligibleCount}</span>
          <span className="stat-note">Sẽ được xếp phòng &amp; SBD</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Ưu tiên Tầng 1 (khó khăn di chuyển)</span>
          <span className="stat-value text-[var(--accent)]">{disabilityCount}</span>
          <span className="stat-note">Tự ưu tiên phòng tầng 1</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Miễn thi</span>
          <span className={`stat-value ${exemptCount > 0 ? 'text-[#475569]' : ''}`}>
            {exemptCount}
          </span>
          <span className="stat-note">Loại khỏi danh sách phòng thi</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Tổ hợp môn (GDPT 2018)</span>
          <span className="stat-value">{activeCombosCount}</span>
          <span className="stat-note">Trên {state.subjectCombos.length} tổ hợp đã cấu hình</span>
        </div>
      </div>

      {/* Ẩn danh sách lớp/học sinh/giám thị ở bước trung gian; chỉ hiển thị khi xuất biểu mẫu ở Bước 8 */}
      <div className="flex justify-end">
        <button
          type="button"
          disabled={eligibleCount === 0}
          onClick={() => onGoStep(2)}
          className="btn btn-primary whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          Tiếp tục: Chọn môn thi
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Modal: Dán từ Excel/Sheets */}
      <Modal
        open={pasteModalOpen}
        title="Dán danh sách từ Excel / Google Sheets"
        onClose={() => setPasteModalOpen(false)}
        wide
        footer={
          <>
            <button type="button" className="btn" onClick={() => setPasteModalOpen(false)}>
              Hủy
            </button>
            <button type="button" className="btn btn-primary" onClick={handleConfirmPaste}>
              Kiểm tra cột &amp; Nhập
            </button>
          </>
        }
      >
        <div className="mb-3 rounded-md border border-[var(--border)] bg-[#f4f6f9] p-3 text-[12.5px] leading-relaxed text-[#334155]">
          <strong>Hướng dẫn nhanh:</strong> Chọn và sao chép (Ctrl+C) các dòng trong Excel / Google
          Sheets rồi dán (Ctrl+V) vào ô bên dưới. Chỉ cần các thông tin cơ bản theo thứ tự:{' '}
          <span className="font-mono text-[12px]">Họ tên | Lớp | Nam/Nữ</span> (có thể kèm cột{' '}
          <span className="font-mono text-[12px]">Ghi chú</span> nếu có HS khó khăn trong di chuyển).
        </div>
        <div className="form-group">
          <label>Dữ liệu sao chép từ bảng</label>
          <textarea
            className="form-control min-h-[190px] font-mono text-[12.5px]"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'Nguyễn Văn An\t12A1\tNam\nTrần Thị Bình\t12A1\tNữ'}
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-5 text-[13px]">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={pasteAutoHeader}
              onChange={(e) => setPasteAutoHeader(e.target.checked)}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Tự nhận diện nếu dòng đầu là tiêu đề cột</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="pasteMode"
              checked={pasteMode === 'append'}
              onChange={() => setPasteMode('append')}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Nối thêm</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="pasteMode"
              checked={pasteMode === 'replace'}
              onChange={() => setPasteMode('replace')}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Thay thế toàn bộ</span>
          </label>
        </div>
        {pastePreviewCount && (
          <p className="mt-2.5 text-[12.5px] font-medium text-[var(--accent)]">
            Đã nhận diện {pastePreviewCount.rows} dòng × tối đa {pastePreviewCount.cols} cột.
          </p>
        )}
      </Modal>

      {/* Modal: Ghép cột dữ liệu */}
      <Modal
        open={mapperOpen}
        title={`Ghép cột dữ liệu — ${mapperSource}`}
        onClose={() => setMapperOpen(false)}
        wide
        footer={
          <>
            <button type="button" className="btn" onClick={() => setMapperOpen(false)}>
              Hủy
            </button>
            <button type="button" className="btn btn-primary" onClick={handleConfirmImport}>
              Xác nhận nhập &amp; Sắp xếp
            </button>
          </>
        }
      >
        {mapperWorkbook && (
          <>
            <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {mapperWorkbook.sheetNames.length > 1 && (
                <div className="form-group mb-0">
                  <label>Chọn sheet Excel</label>
                  <select
                    className="form-control form-control-sm"
                    value={mapperSheet}
                    onChange={(e) => {
                      const name = e.target.value;
                      const rows = mapperWorkbook.sheets[name] || [];
                      const hIdx = detectHeaderRowIdx(rows);
                      setMapperSheet(name);
                      setMapperHeaderIdx(hIdx);
                      setMapperMapping(buildMappingForSheet(rows, hIdx));
                    }}
                  >
                    {mapperWorkbook.sheetNames.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="form-group mb-0">
                <label>Dòng tiêu đề</label>
                <select
                  className="form-control form-control-sm"
                  value={mapperHeaderIdx}
                  onChange={(e) => {
                    const hIdx = Number.parseInt(e.target.value, 10);
                    setMapperHeaderIdx(hIdx);
                    setMapperMapping(buildMappingForSheet(mapperRows, hIdx));
                  }}
                >
                  <option value={-1}>Không có tiêu đề (dữ liệu từ dòng 1)</option>
                  {mapperRows.slice(0, 10).map((r, i) => (
                    <option key={i} value={i}>
                      Dòng {i + 1}: {r.slice(0, 4).map((c) => String(c ?? '')).join(' | ').slice(0, 52)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
              {renderColSelect('fullName', '1. Họ và tên')}
              {renderColSelect('className', '2. Lớp đang học')}
              {renderColSelect('note', '3. Ghi chú (Tầng 1 / NN khác)')}
              {renderColSelect('gender', 'Giới tính (Nam / Nữ — tùy chọn)')}
            </div>

            {mapperTrailingNoteCols.length > 0 && (
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#bfdbfe] bg-[#eff6ff] px-3 py-1.5 text-[12.5px] text-[#1e3a8a]">
                <input
                  type="checkbox"
                  checked={mergeTrailingNoteCols}
                  onChange={(e) => setMergeTrailingNoteCols(e.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                <span>
                  Tự động gộp thêm {mapperTrailingNoteCols.map((ci) => `Cột ${ci + 1}`).join(', ')} vào trường <strong>Ghi chú</strong> (nối bằng dấu <code>, </code>)
                </span>
              </label>
            )}

            <div className="mt-2.5 rounded-md border border-[var(--border)] bg-[#f8fafc] px-3 py-2 text-[12.5px] leading-relaxed text-[#334155]">
              <strong>Hướng dẫn cột Ghi chú:</strong> Có thể ghi nhiều nhãn ngăn cách bằng dấu phẩy hoặc nhiều cột phía sau (vd: <em>khó khăn trong di chuyển | Tiếng Hoa</em>). Ghi <em>Khó khăn trong di chuyển</em> để ưu tiên xếp phòng Tầng 1 cho mọi môn thi; ghi tên ngoại ngữ khác (<em>Tiếng Pháp, Tiếng Trung, Tiếng Hoa, Tiếng Hàn, Tiếng Nhật, Tiếng Đức, Tiếng Nga...</em>) để tách phòng riêng khỏi Tiếng Anh (nếu số lượng nhiều hoặc muốn môn độc lập, bấm <strong>[+ Thêm môn]</strong> ở Bước 2).
            </div>

            <details className="mt-2.5 rounded-md border border-[var(--border)] bg-white px-3 py-2">
              <summary className="cursor-pointer text-[12.5px] font-medium text-[var(--primary)]">
                Tùy chọn cột bổ sung (nếu file tách Họ đệm / Tên hoặc có sẵn Mã HS, Tổ hợp)
              </summary>
              <div className="mt-2.5 grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-3">
                {renderColSelect('lastName', 'Họ đệm (nếu tách cột)')}
                {renderColSelect('firstName', 'Tên (nếu tách cột)')}
                {renderColSelect('studentCode', 'Mã học sinh (tùy chọn)')}
                {renderColSelect('subjectCombo', 'Tổ hợp / Môn tự chọn (tùy chọn)')}
                {renderColSelect('dob', 'Ngày sinh (tùy chọn)')}
              </div>
            </details>

            <div className="my-3 flex flex-wrap items-center gap-5 text-[13px]">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="mapperMode"
                  checked={mapperMode === 'replace'}
                  onChange={() => setMapperMode('replace')}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                <span>Thay thế danh sách hiện tại</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="mapperMode"
                  checked={mapperMode === 'append'}
                  onChange={() => setMapperMode('append')}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                <span>Nối thêm vào danh sách hiện có</span>
              </label>
            </div>

            <p className="mb-1.5 text-[12px] font-semibold text-[var(--primary)]">
              Xem trước {mapperPreview.length} dòng đầu (tổng khoảng{' '}
              {Math.max(0, mapperRows.length - mapperDataStart)} dòng dữ liệu):
            </p>
            <div className="max-h-48 overflow-auto rounded-md border border-[var(--border)]">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-10 text-center">#</th>
                    {Array.from({ length: mapperColCount }, (_, i) => (
                      <th key={i}>Cột {i + 1}</th>
                    ))}
                    {hasAnyPreviewTags && <th>Nhận diện</th>}
                  </tr>
                </thead>
                <tbody>
                  {mapperPreview.map((r, ri) => (
                    <tr key={ri}>
                      <td className="text-center text-[#64748b]">{mapperDataStart + ri + 1}</td>
                      {Array.from({ length: mapperColCount }, (_, ci) => (
                        <td key={ci}>
                          {r[ci] instanceof Date
                            ? formatDateVN(r[ci])
                            : String(r[ci] ?? '')}
                        </td>
                      ))}
                      {hasAnyPreviewTags && (
                        <td className="text-[12px] font-medium text-[var(--primary)]">
                          {mapperPreviewTagSummaries[ri]
                            ? `Nhận diện: ${mapperPreviewTagSummaries[ri]}`
                            : '—'}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Modal>

      {/* Modal: Thêm / Sửa học sinh */}
      <Modal
        open={studentModalOpen}
        title={editingStudent ? 'Chỉnh sửa thông tin học sinh' : 'Thêm học sinh mới'}
        onClose={() => setStudentModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setStudentModalOpen(false)}>
              Hủy
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSaveStudent}>
              Lưu
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2">
          <div className="form-group">
            <label>Họ và tên *</label>
            <input
              type="text"
              className="form-control"
              value={formDraft.fullName}
              onChange={(e) => setFormDraft((p) => ({ ...p, fullName: e.target.value }))}
              placeholder="Ví dụ: Nguyễn Minh Ân"
            />
          </div>
          <div className="form-group">
            <label>Lớp *</label>
            <input
              type="text"
              className="form-control"
              value={formDraft.className}
              onChange={(e) => setFormDraft((p) => ({ ...p, className: e.target.value }))}
              placeholder="Ví dụ: 12A1"
            />
          </div>
          <div className="form-group">
            <label>Mã học sinh</label>
            <input
              type="text"
              className="form-control"
              value={formDraft.studentCode}
              onChange={(e) => setFormDraft((p) => ({ ...p, studentCode: e.target.value }))}
              placeholder="VD: NVH26001"
            />
          </div>
          <div className="form-group">
            <label>Ngày sinh</label>
            <input
              type="text"
              className="form-control"
              value={formDraft.dob}
              onChange={(e) => setFormDraft((p) => ({ ...p, dob: e.target.value }))}
              placeholder="dd/mm/yyyy"
            />
          </div>
          <div className="form-group">
            <label>Giới tính</label>
            <select
              className="form-control"
              value={formDraft.gender}
              onChange={(e) => setFormDraft((p) => ({ ...p, gender: e.target.value }))}
            >
              <option value="Nam">Nam</option>
              <option value="Nữ">Nữ</option>
              <option value="">Khác / Trống</option>
            </select>
          </div>
          <div className="form-group">
            <label>Tổ hợp môn (GDPT 2018)</label>
            <select
              className="form-control"
              value={formDraft.subjectCombo}
              onChange={(e) => setFormDraft((p) => ({ ...p, subjectCombo: e.target.value }))}
            >
              <option value="">— Chưa chọn —</option>
              {state.subjectCombos.map((cb) => (
                <option key={cb} value={cb}>
                  {cb}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="form-group mt-1">
          <label>Ghi chú</label>
          <input
            type="text"
            className="form-control"
            value={formDraft.note}
            onChange={(e) => setFormDraft((p) => ({ ...p, note: e.target.value }))}
            placeholder="Ví dụ: Khiếm thị nhẹ, ngồi bàn đầu..."
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-6 text-[13px]">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={formDraft.isDisability}
              onChange={(e) => setFormDraft((p) => ({ ...p, isDisability: e.target.checked }))}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Khó khăn trong di chuyển (ưu tiên xếp tầng 1)</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={formDraft.isExempt}
              onChange={(e) => setFormDraft((p) => ({ ...p, isExempt: e.target.checked }))}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Miễn thi (không xếp phòng)</span>
          </label>
        </div>
      </Modal>

      {/* Modal: Quản lý tổ hợp môn */}
      <Modal
        open={combosModalOpen}
        title="Quản lý danh sách Tổ hợp / Môn tự chọn (GDPT 2018)"
        onClose={() => setCombosModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCombosModalOpen(false)}>
              Hủy
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const lines = [
                  ...new Set(
                    combosDraft
                      .split('\n')
                      .map((l) => normalizeSpaces(l))
                      .filter(Boolean)
                  ),
                ];
                updateState((prev) => ({ ...prev, subjectCombos: lines }));
                setCombosModalOpen(false);
                onNotify('Đã cập nhật danh sách tổ hợp môn.', 'success');
              }}
            >
              Lưu danh sách
            </button>
          </>
        }
      >
        <p className="mb-2 text-[13px] text-[#475569]">
          Mỗi dòng là một tổ hợp môn hoặc môn thi tự chọn (ví dụ: <em>KHTN 1 (Lý-Hóa-Sinh)</em>,{' '}
          <em>KHXH 1 (Sử-Địa-GDKTPL)</em>).
        </p>
        <textarea
          className="form-control min-h-[180px]"
          value={combosDraft}
          onChange={(e) => setCombosDraft(e.target.value)}
        />
      </Modal>

      {/* Modal: Dán nhanh DS Giáo viên coi thi */}
      <Modal
        open={gvPasteOpen}
        title="Dán danh sách giáo viên từ Excel / Google Sheets"
        onClose={() => setGvPasteOpen(false)}
        wide
        footer={
          <>
            <button type="button" className="btn" onClick={() => setGvPasteOpen(false)}>
              Hủy
            </button>
            <button type="button" className="btn btn-primary" onClick={handleConfirmGvPaste}>
              Kiểm tra cột &amp; Nhập
            </button>
          </>
        }
      >
        <div className="mb-3 rounded-md border border-[var(--border)] bg-[#f4f6f9] p-3 text-[12.5px] leading-relaxed text-[#334155]">
          <strong>Hướng dẫn nhanh:</strong> Chọn và sao chép (Ctrl+C) các dòng trong Excel / Google
          Sheets rồi dán (Ctrl+V) vào ô bên dưới. Hỗ trợ thứ tự:{' '}
          <span className="font-mono text-[12px]">STT | Họ và tên | Nhiệm vụ | Ghi chú</span> (hoặc
          chỉ cần cột <span className="font-mono text-[12px]">Họ và tên</span>).
        </div>
        <div className="form-group">
          <label>Dữ liệu sao chép từ bảng</label>
          <textarea
            className="form-control min-h-[190px] font-mono text-[12.5px]"
            value={gvPasteText}
            onChange={(e) => setGvPasteText(e.target.value)}
            placeholder={
              '1\tPhan Hữu Long\tPhó CT\t\n2\tVõ Thị Cát\tThư ký\t\n3\tLưu Nhật Sơn\tKhảo thí\tChuẩn bị ấn chỉ, phách\n4\tTrần Gia Đức\tGiám thị\t'
            }
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-5 text-[13px]">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={gvPasteAutoHeader}
              onChange={(e) => setGvPasteAutoHeader(e.target.checked)}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Tự nhận diện nếu dòng đầu là tiêu đề cột</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="gvPasteMode"
              checked={gvPasteMode === 'append'}
              onChange={() => setGvPasteMode('append')}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Nối thêm</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="gvPasteMode"
              checked={gvPasteMode === 'replace'}
              onChange={() => setGvPasteMode('replace')}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Thay thế toàn bộ</span>
          </label>
        </div>
        {gvPastePreviewCount && (
          <p className="mt-2.5 text-[12.5px] font-medium text-[var(--accent)]">
            Đã nhận diện {gvPastePreviewCount.rows} dòng × tối đa {gvPastePreviewCount.cols} cột.
          </p>
        )}
      </Modal>

      {/* Modal: Ghép cột dữ liệu giáo viên */}
      <Modal
        open={gvMapperOpen}
        title={`Ghép cột dữ liệu giáo viên — ${gvMapperSource}`}
        onClose={() => setGvMapperOpen(false)}
        wide
        footer={
          <>
            <button type="button" className="btn" onClick={() => setGvMapperOpen(false)}>
              Hủy
            </button>
            <button type="button" className="btn btn-primary" onClick={handleConfirmGvImport}>
              Xác nhận nhập giáo viên
            </button>
          </>
        }
      >
        {gvMapperWorkbook && (
          <>
            <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {gvMapperWorkbook.sheetNames.length > 1 && (
                <div className="form-group mb-0">
                  <label>Chọn sheet Excel</label>
                  <select
                    className="form-control form-control-sm"
                    value={gvMapperSheet}
                    onChange={(e) => {
                      const name = e.target.value;
                      const rows = gvMapperWorkbook.sheets[name] || [];
                      const hIdx = detectProctorHeaderRowIdx(rows);
                      setGvMapperSheet(name);
                      setGvMapperHeaderIdx(hIdx);
                      setGvMapperMapping(buildProctorMappingForSheet(rows, hIdx));
                    }}
                  >
                    {gvMapperWorkbook.sheetNames.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="form-group mb-0">
                <label>Dòng tiêu đề</label>
                <select
                  className="form-control form-control-sm"
                  value={gvMapperHeaderIdx}
                  onChange={(e) => {
                    const hIdx = Number.parseInt(e.target.value, 10);
                    setGvMapperHeaderIdx(hIdx);
                    setGvMapperMapping(buildProctorMappingForSheet(gvMapperRows, hIdx));
                  }}
                >
                  <option value={-1}>Không có tiêu đề (dữ liệu từ dòng 1)</option>
                  {gvMapperRows.slice(0, 10).map((r, i) => (
                    <option key={i} value={i}>
                      Dòng {i + 1}: {r.slice(0, 4).map((c) => String(c ?? '')).join(' | ').slice(0, 52)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-3">
              {renderGvColSelect('fullName', '1. Họ và tên')}
              {renderGvColSelect('role', '2. Nhiệm vụ (Phó CT / Thư ký / ...)')}
              {renderGvColSelect('note', '3. Ghi chú (công việc gộp ô)')}
            </div>

            <div className="mt-2.5 rounded-md border border-[var(--border)] bg-[#f8fafc] px-3 py-2 text-[12.5px] leading-relaxed text-[#334155]">
              <strong>Hướng dẫn cột Nhiệm vụ &amp; Ghi chú:</strong> Hệ thống tự nhận diện các vai trò:{' '}
              <strong>Phó CT</strong>, <strong>Thư ký</strong>, <strong>Khảo thí</strong>,{' '}
              <strong>Phách</strong>, <strong>Giám thị</strong> (nếu bỏ trống sẽ tự phân theo số lượng cấu hình ở Bước 5). Với{' '}
              <strong>Khảo thí / Phách</strong>, nội dung cột <strong>Ghi chú</strong> (ví dụ:{' '}
              <em>Chuẩn bị ấn chỉ, phách</em>, <em>In sao đề</em>, <em>Phách</em>) sẽ hiển thị trực tiếp ở ô gộp ngang trong bảng phân công.
            </div>

            <details className="mt-2.5 rounded-md border border-[var(--border)] bg-white px-3 py-2">
              <summary className="cursor-pointer text-[12.5px] font-medium text-[var(--primary)]">
                Tùy chọn cột bổ sung (nếu file tách Họ đệm / Tên hoặc có Lớp CN, Số buổi tối đa)
              </summary>
              <div className="mt-2.5 grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
                {renderGvColSelect('lastName', 'Họ đệm (nếu tách cột)')}
                {renderGvColSelect('firstName', 'Tên (nếu tách cột)')}
                {renderGvColSelect('teachingClasses', 'Lớp CN / dạy (tùy chọn)')}
                {renderGvColSelect('maxSessions', 'Số buổi tối đa (tùy chọn)')}
              </div>
            </details>

            <div className="my-3 flex flex-wrap items-center gap-5 text-[13px]">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="gvMapperMode"
                  checked={gvMapperMode === 'replace'}
                  onChange={() => setGvMapperMode('replace')}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                <span>Thay thế danh sách hiện tại</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="gvMapperMode"
                  checked={gvMapperMode === 'append'}
                  onChange={() => setGvMapperMode('append')}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                <span>Nối thêm vào danh sách hiện có</span>
              </label>
            </div>

            <p className="mb-1.5 text-[12px] font-semibold text-[var(--primary)]">
              Xem trước {gvMapperPreview.length} dòng đầu (tổng khoảng{' '}
              {Math.max(0, gvMapperRows.length - gvMapperDataStart)} dòng dữ liệu):
            </p>
            <div className="max-h-48 overflow-auto rounded-md border border-[var(--border)]">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-10 text-center">#</th>
                    {Array.from({ length: gvMapperColCount }, (_, i) => (
                      <th key={i}>Cột {i + 1}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {gvMapperPreview.map((r, ri) => (
                    <tr key={ri}>
                      <td className="text-center text-[#64748b]">{gvMapperDataStart + ri + 1}</td>
                      {Array.from({ length: gvMapperColCount }, (_, ci) => (
                        <td key={ci}>
                          {r[ci] instanceof Date
                            ? formatDateVN(r[ci])
                            : String(r[ci] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
