import type { Proctor, Student } from '../types/exam';
import { sortStudentsVN, splitVietnameseName, uid } from './utils';

const LAST_NAMES = [
  'Nguyễn', 'Trần', 'Lê', 'Phạm', 'Huỳnh', 'Hoàng', 'Phan', 'Vũ', 'Võ', 'Đặng',
  'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương', 'Lý', 'Trịnh', 'Lâm', 'Trương', 'Mai',
  'Châu', 'Đoàn', 'Tạ', 'Vương', 'Đinh',
];

const MIDDLE_MALE = [
  'Văn', 'Minh', 'Quốc', 'Gia', 'Hoàng', 'Thanh', 'Anh', 'Đức', 'Tuấn', 'Hữu',
  'Tấn', 'Nhật', 'Bảo', 'Ngọc', 'Quang', 'Trung', 'Tiến', 'Thành', 'Khắc', 'Đăng',
];

const MIDDLE_FEMALE = [
  'Thị', 'Ngọc', 'Minh', 'Phương', 'Thanh', 'Thu', 'Hoài', 'Mỹ', 'Khánh', 'Thúy',
  'Bảo', 'Bích', 'Thảo', 'Kim', 'Hải', 'Như', 'Yến', 'Huyền', 'Kiều', 'Lan',
];

const FIRST_MALE = [
  'An', 'Ăn', 'Ân', 'Bách', 'Bảo', 'Bình', 'Công', 'Cường', 'Dũng', 'Duy',
  'Dương', 'Đạt', 'Đăng', 'Đô', 'Đông', 'Đức', 'Hải', 'Hậu', 'Hiền', 'Hiếu',
  'Hùng', 'Hưng', 'Huy', 'Khang', 'Khánh', 'Khoa', 'Khôi', 'Kiệt', 'Lâm', 'Long',
  'Minh', 'Nam', 'Nhân', 'Ơn', 'Phát', 'Phong', 'Phúc', 'Quân', 'Sang', 'Sơn',
  'Tài', 'Thắng', 'Thịnh', 'Toàn', 'Trí', 'Trọng', 'Trung', 'Tuấn', 'Ước', 'Vũ',
];

const FIRST_FEMALE = [
  'An', 'Anh', 'Ánh', 'Ân', 'Cẩm', 'Châu', 'Chi', 'Dung', 'Duyên', 'Đào',
  'Điệp', 'Em', 'Êm', 'Giang', 'Giàu', 'Hà', 'Hạnh', 'Hằng', 'Hân', 'Hoa',
  'Hương', 'Lan', 'Lệ', 'Linh', 'Loan', 'Ly', 'Mai', 'My', 'Nga', 'Ngân',
  'Ngọc', 'Nguyên', 'Nhi', 'Nhung', 'Oanh', 'Phương', 'Quỳnh', 'Tâm', 'Thảo', 'Thúy',
  'Thủy', 'Tiên', 'Trang', 'Trinh', 'Trúc', 'Tuyết', 'Uyên', 'Vân', 'Vy', 'Yến',
];

const DISABILITY_NOTES = [
  'Khó khăn vận động — ưu tiên Tầng 1',
  'Khiếm thị nhẹ — ưu tiên Tầng 1',
  'Bệnh tim bẩm sinh — ưu tiên Tầng 1',
  'Hỗ trợ di chuyển — ưu tiên Tầng 1',
];

// Deterministic pseudo-random helper so sample data is stable and balanced
function seededPick<T>(arr: T[], seed: number): T {
  return arr[Math.abs(seed) % arr.length];
}

/**
 * Tạo đúng 1.000 học sinh mẫu trải đều Khối 10, 11, 12 (30 lớp):
 * - Khối 10: 10 lớp (10A1–10A10) = 334 HS (sinh năm 2011)
 * - Khối 11: 10 lớp (11A1–11A10) = 333 HS (sinh năm 2010)
 * - Khối 12: 10 lớp (12A1–12A10) = 333 HS (sinh năm 2009)
 * - Tổng: 1.000 HS dự thi (0 miễn thi để đối chiếu đủ 1.000 HS trước/sau chia phòng).
 * - Có sẵn 12 HS khuyết tật ưu tiên Tầng 1 (4 em mỗi khối) và phân bổ đều 4 tổ hợp môn.
 */
export function getSampleStudents(): Student[] {
  const gradeSpecs: Array<{ grade: number; birthYear: number; total: number; classes: number }> = [
    { grade: 10, birthYear: 2011, total: 334, classes: 10 },
    { grade: 11, birthYear: 2010, total: 333, classes: 10 },
    { grade: 12, birthYear: 2009, total: 333, classes: 10 },
  ];

  // Các vị trí HS khuyết tật trải đều trong từng khối (mỗi khối 4 em -> 12 em tổng cộng)
  const disabilityOffsets = new Set([12, 95, 188, 275]);

  const list: Student[] = [];
  let seq = 0;

  for (const spec of gradeSpecs) {
    const baseSize = Math.floor(spec.total / spec.classes);
    const extra = spec.total % spec.classes;
    let gradeIdx = 0;

    for (let c = 0; c < spec.classes; c += 1) {
      const className = `${spec.grade}A${c + 1}`;
      const size = baseSize + (c < extra ? 1 : 0);

      for (let i = 0; i < size; i += 1) {
        seq += 1;
        gradeIdx += 1;
        const isFemale = (seq + c * 3 + i) % 2 === 1;
        const ho = seededPick(LAST_NAMES, seq * 7 + c * 11 + spec.grade);
        const dem = seededPick(
          isFemale ? MIDDLE_FEMALE : MIDDLE_MALE,
          seq * 13 + i * 5 + spec.grade * 3
        );
        const ten = seededPick(
          isFemale ? FIRST_FEMALE : FIRST_MALE,
          seq * 17 + c * 19 + i * 7
        );
        const fullName = `${ho} ${dem} ${ten}`;
        const split = splitVietnameseName(fullName);

        const day = String(((seq * 7 + i * 3) % 28) + 1).padStart(2, '0');
        const month = String(((seq * 5 + c) % 12) + 1).padStart(2, '0');
        const dob = `${day}/${month}/${spec.birthYear}`;

        const isDisability = disabilityOffsets.has(gradeIdx);
        const note = isDisability ? seededPick(DISABILITY_NOTES, gradeIdx + spec.grade) : '';

        list.push({
          id: uid('hs'),
          studentCode: `NVH${String(spec.grade)}${String(seq).padStart(4, '0')}`,
          fullName: split.fullName,
          lastName: split.lastName,
          firstName: split.firstName,
          dob,
          gender: isFemale ? 'Nữ' : 'Nam',
          className,
          subjectCombo: '',
          note,
          isExempt: false,
          isDisability,
          roomId: '',
          sbd: '',
        });
      }
    }
  }

  return sortStudentsVN(list);
}

/**
 * Tạo 90 giáo viên coi thi mẫu (tách biệt hoàn toàn khỏi học sinh, không dính mã/lớp trong tên)
 * Đủ cho 1.000 HS chia phòng 24 HS/phòng (~42 phòng × 2 GT = 84 vị trí/ca).
 */
export function getSampleProctors(): Proctor[] {
  const allClasses: string[] = [];
  for (const grade of [10, 11, 12]) {
    for (let c = 1; c <= 10; c += 1) {
      allClasses.push(`${grade}A${c}`);
    }
  }

  const list: Proctor[] = [];
  for (let i = 0; i < 90; i += 1) {
    const isFemale = i % 2 === 1;
    const ho = seededPick(LAST_NAMES, i * 11 + 3);
    const dem = seededPick(isFemale ? MIDDLE_FEMALE : MIDDLE_MALE, i * 7 + 5);
    const ten = seededPick(isFemale ? FIRST_FEMALE : FIRST_MALE, i * 13 + 9);

    // 60 GV có lớp chủ nhiệm/dạy (tham khảo), 30 GV tự do không ràng buộc
    const teachingClasses =
      i < 60 ? [allClasses[i % allClasses.length]] : [];

    list.push({
      id: uid('gv'),
      fullName: `${ho} ${dem} ${ten}`,
      teachingClasses,
      maxSessions: 4,
    });
  }
  return list;
}
