export interface ExamMeta {
  systemName: string;
  department: string;
  school: string;
  examName: string;
  schoolYear: string;
  examDate: string;
  location: string;
  preparerName: string;
  signerTitle: string;
  signerSubTitle?: string;
  signerName: string;
  schoolLogoDataUrl?: string;
}

export interface Student {
  id: string;
  studentCode: string;
  fullName: string;
  lastName: string;
  firstName: string;
  dob: string;
  gender: string;
  className: string;
  subjectCombo: string;
  note: string;
  isExempt: boolean;
  isDisability: boolean;
  needsGroundFloor?: boolean;
  otherLanguages?: string[];
  extraSubjects?: string[];
  roomId: string;
  sbd: string;
}

export type FillOrder = 'zigzag' | 'zigzag_row' | 'vertical' | 'horizontal';

export interface RoomLayout {
  aisles: number;
  desksPerAisle: number;
  seatsPerDesk: number;
  fillOrder: FillOrder;
  seats: Array<string | null>;
}

export interface Room {
  id: string;
  name: string;
  floor: number;
  capacity: number;
  comboLabel: string;
  studentIds: string[];
  layout: RoomLayout | null;
  shift?: SessionPeriod;
  sessionSlot?: string;
  overflowed?: boolean;
}

export type AllocationRule = 'alphabet' | 'mixed' | 'combo';
export type SbdMode = 'continuous' | 'per_room';
export type RemainderPlacement = 'start' | 'end';
export type GradeKey = '10' | '11' | '12';
export type GradeShiftsMap = Record<GradeKey, SessionPeriod>;

export interface ShiftRoomRange {
  from?: number;
  to?: number;
}

export type GradeShiftRoomRanges = Partial<
  Record<SessionPeriod, Partial<Record<GradeKey, ShiftRoomRange>>>
>;

export type AllocationSortType = 'first_letter' | 'last_letter';
export type AllocationDirection = 'asc' | 'desc';

export interface AllocationCriteria {
  byName: boolean;
  byCode: boolean;
  antiCheatSpread: boolean;
  prioritizeFloor1: boolean;
  separateGrades: boolean;
  separateFrench: boolean;
}

export interface RoomConfig {
  rule: AllocationRule;
  sbdPrefix: string;
  sbdDigits: number;
  sbdMode: SbdMode;
  sbdStart: number;
  includeRoomInSbd: boolean;
  prioritizeFloor1: boolean;
  remainderPlacement: RemainderPlacement;
  availableRoomCount?: number;
  maxPerRoom?: number;
  gradeShifts?: GradeShiftsMap;
  shiftRoomRanges?: GradeShiftRoomRanges;
  sortType?: AllocationSortType;
  sortDirection?: AllocationDirection;
  randomShuffle?: boolean;
  randomShuffleSeed?: number;
  criteria?: AllocationCriteria;
  autoAssignProctors?: boolean;
}

export type ViewDirection = 'proctor' | 'door';

export interface SeatingViewConfig {
  selectedRoomId: string;
  viewDirection: ViewDirection;
  defaultAisles: number;
  defaultDesksPerAisle: number;
  defaultSeatsPerDesk: number;
  defaultFillOrder: FillOrder;
  avoidSameClassAdjacent?: boolean;
}

export interface Proctor {
  id: string;
  fullName: string;
  teachingClasses: string[];
  maxSessions: number;
  role?: ProctorDutyRole;
  note?: string;
}

export type SessionPeriod = 'Sáng' | 'Chiều';

export interface ExamSession {
  id: string;
  name: string;
  examDate: string;
  period: SessionPeriod;
  slotLabel: string;
  subject: string;
  startTime: string;
  endTime?: string;
  durationMin: number;
  comboFilter: string;
  grade?: GradeKey;
  handoutTime?: string;
  roomCount?: number;
}

export interface SubjectRoom {
  id: string;
  roomNumber: number;
  roomName: string;
  floor: number;
  capacity: number;
  studentIds: string[];
  sbdRange: string;
  layout?: RoomLayout | null;
}

export interface SubjectRoomPlan {
  id: string;
  grade: GradeKey;
  subject: string;
  isCompulsory: boolean;
  isNoteForeignLang?: boolean;
  totalStudents: number;
  rooms: SubjectRoom[];
}

export interface AutoScheduleConfig {
  startDate: string; // yyyy-mm-dd
  endDate: string; // yyyy-mm-dd
  morningSlots: number;
  afternoonSlots: number;
  maxSubjectsPerDayPerGrade: number;
  availableRooms: number;
  staggerGrades: boolean;
  handoutLeadMin: number;
  subjectDurations: Record<string, number>;
  deptExamKeys?: string[]; // danh sách `${grade}::${subject}` thi Đề Sở (mặc định còn lại là Đề trường)
  skipSundays?: boolean; // mặc định true: không xếp lịch thi vào Chủ Nhật
  separateNoteLanguageSchedule?: boolean; // Luồng A: tách lịch thi riêng cho ngoại ngữ ghi trong cột Ghi chú (không trùng giờ Tiếng Anh)
}

export interface AutoScheduleEntry {
  id: string;
  date: string; // dd/mm/yyyy
  weekday: string;
  period: SessionPeriod;
  slotIndex: number;
  grade: GradeKey;
  subject: string;
  durationMin: number;
  handoutTime: string; // 07g25
  startTime: string; // 07g30
  endTime: string; // 09g00
  roomCount: number;
  note?: string;
}

export type ProctorDutyRole = 'Phó CT' | 'Thư ký' | 'Khảo thí' | 'Phách' | 'Giám thị';
export type ProctorShiftMark = 'ĐH' | 'x' | 'HĐ' | '';

export interface ShiftProctorConfig {
  deputyPerShift: number; // Phó CT điều hành [ĐH] / ca
  proctorsPerShift: number; // Giám thị coi [x] / ca
  corridorPerShift: number; // Giám thị hành lang [HĐ] / ca
  secretaryPerShift: number; // Thư ký [x] / ca
  examOfficeCount: number; // Số GV Khảo thí (gộp ô ngang)
  codingCount: number; // Số GV Phách (gộp ô ngang)
}

export interface ShiftProctorAssignmentRow {
  stt: number;
  proctorId: string;
  fullName: string;
  role: ProctorDutyRole;
  mergedTask?: string; // Dùng cho Khảo thí / Phách ("Chuẩn bị ấn chỉ, phách", "In sao đề", "Phách")
  marks: Record<string, ProctorShiftMark>; // key: `${DD/MM/YYYY}_${Sáng|Chiều}`
  totalShifts: number;
}

export interface ShiftProctorPlan {
  dates: string[]; // Danh sách ngày DD/MM/YYYY sắp xếp tăng dần
  activeShifts: Record<string, { morning: boolean; afternoon: boolean }>;
  rows: ShiftProctorAssignmentRow[];
  totals: Record<string, { dh: number; coi: number; hd: number }>; // key: `${DD/MM/YYYY}_${Sáng|Chiều}`
}

export interface ProctorConfig {
  proctorsPerRoom: 1 | 2;
  sessions: ExamSession[];
}

export type AssignmentsMap = Record<string, Record<string, string[]>>;

export type ReportType =
  | 'room_list'
  | 'submission_form'
  | 'seating_chart'
  | 'proctor_table'
  | 'exam_schedule';

export type PaperSize = 'A4' | 'A3';
export type Orientation = 'portrait' | 'landscape';

export interface ExportConfig {
  reportType: ReportType;
  paperSize: PaperSize;
  orientation: Orientation;
  scopeRoomId: string;
  scopeGrade?: string;
  scopeSubject?: string;
  scopeClass: string;
  showNotesInNotice: boolean;
}

export type FloorMapFileKind = 'image' | 'pdf' | 'excel' | 'other';

export interface FloorMapSheetPreview {
  name: string;
  rows: string[][];
}

export interface FloorMapConfig {
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  fileKind?: FloorMapFileKind;
  fileDataUrl?: string;
  pdfPageImages?: string[];
  pdfPageCount?: number;
  excelSheets?: FloorMapSheetPreview[];
  note?: string;
  attachToLookup?: boolean;
  skipped?: boolean;
}

export interface ExamState {
  version: string;
  currentStep: number;
  meta: ExamMeta;
  subjectCombos: string[];
  classComboMatrix: Record<string, string>;
  students: Student[];
  rooms: Room[];
  roomConfig: RoomConfig;
  seatingView: SeatingViewConfig;
  proctors: Proctor[];
  proctorConfig: ProctorConfig;
  assignments: AssignmentsMap;
  exportConfig: ExportConfig;
  compulsorySubjects?: string[];
  customSubjects?: string[]; // Luồng B: các môn độc lập do người dùng bấm "+ Thêm môn" ở Bước 2
  subjectRoomPlans?: SubjectRoomPlan[];
  autoScheduleConfig?: AutoScheduleConfig;
  autoSchedule?: AutoScheduleEntry[];
  shiftProctorConfig?: ShiftProctorConfig;
  shiftProctorPlan?: ShiftProctorPlan;
  floorMap?: FloorMapConfig;
  updatedAt: string;
}

export interface LookupRecord {
  sbd: string;
  studentCode: string;
  fullName: string;
  dob: string;
  className: string;
  subjectCombo: string;
  roomName: string;
  floor: number | string;
  seat?: string;
  note: string;
  isExempt: boolean;
}

export interface SpreadsheetWorkbook {
  sheetNames: string[];
  sheets: Record<string, unknown[][]>;
}

export interface StudentColumnMapping {
  studentCode: number;
  fullName: number;
  lastName: number;
  firstName: number;
  dob: number;
  gender: number;
  className: number;
  subjectCombo: number;
  note: number;
}

export interface ProctorColumnMapping {
  fullName: number;
  lastName: number;
  firstName: number;
  role: number;
  note: number;
  teachingClasses: number;
  maxSessions: number;
}

export interface ExcelSheetDef {
  name: string;
  rows: (string | number | null | undefined)[][];
  colWidths?: number[];
  merges?: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }>;
}
