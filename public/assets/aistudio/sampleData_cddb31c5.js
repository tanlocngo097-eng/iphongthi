/* ============================================================
   DỮ LIỆU MẪU THỬ NGHIỆM (sampleData.js)
   - 100 học sinh thuộc 5 lớp (12A1..12A5), có tên tiếng Việt
     chứa đủ trường hợp A, Ă, Â, Đ, Ê, Ô, Ơ, Ư để kiểm chứng sắp xếp
   - Có học sinh Khuyết tật (ưu tiên tầng 1), Miễn thi, đủ Tổ hợp môn
   - 16 giáo viên coi thi mẫu (kèm lớp chủ nhiệm/đang dạy)
   ============================================================ */

window.ExamApp = window.ExamApp || {};

window.ExamApp.sampleData = (function () {
  const { splitVietnameseName, sortStudentsVN, uid } = window.ExamApp.utils;

  // 100 họ tên thực tế (có đầy đủ chữ cái đặc thù tiếng Việt)
  const rawNames = [
    // 12A1 (20 em)
    { name: 'Nguyễn Hoài An', gender: 'Nam', dob: '12/03/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Trần Ngọc Ánh', gender: 'Nữ', dob: '25/07/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Lê Minh Ân', gender: 'Nam', dob: '04/11/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Phạm Gia Bảo', gender: 'Nam', dob: '18/01/2009', cls: '12A1', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Huỳnh Thanh Bình', gender: 'Nam', dob: '09/05/2009', cls: '12A1', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Võ Thị Cẩm', gender: 'Nữ', dob: '14/09/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Đặng Quốc Cường', gender: 'Nam', dob: '30/06/2009', cls: '12A1', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Bùi Mỹ Duyên', gender: 'Nữ', dob: '02/02/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Đỗ Tiến Đạt', gender: 'Nam', dob: '21/08/2009', cls: '12A1', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Ngô Minh Đức', gender: 'Nam', dob: '11/10/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Dương Bảo Giang', gender: 'Nữ', dob: '16/04/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)', disability: true, note: 'Khó khăn vận động' },
    { name: 'Lý Thu Hà', gender: 'Nữ', dob: '29/12/2009', cls: '12A1', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Trịnh Quang Hải', gender: 'Nam', dob: '07/07/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Phan Gia Hân', gender: 'Nữ', dob: '19/05/2009', cls: '12A1', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Vũ Trung Hiếu', gender: 'Nam', dob: '03/08/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Hoàng Khắc Huy', gender: 'Nam', dob: '28/03/2009', cls: '12A1', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Lâm Đăng Khoa', gender: 'Nam', dob: '15/06/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Trương Ngọc Lan', gender: 'Nữ', dob: '22/09/2009', cls: '12A1', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Mai Nhật Minh', gender: 'Nam', dob: '08/11/2009', cls: '12A1', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Châu Thảo Nguyên', gender: 'Nữ', dob: '13/01/2009', cls: '12A1', combo: 'KHTN 2 (Lý-Hóa-Tin)' },

    // 12A2 (20 em)
    { name: 'Nguyễn Văn Ăn', gender: 'Nam', dob: '05/04/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Lê Thị Ân', gender: 'Nữ', dob: '17/02/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Trần Hoàng Bách', gender: 'Nam', dob: '23/08/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Phạm Minh Châu', gender: 'Nữ', dob: '06/12/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Huỳnh Tấn Dũng', gender: 'Nam', dob: '27/05/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Võ Hoàng Đăng', gender: 'Nam', dob: '14/03/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Đặng Thành Đô', gender: 'Nam', dob: '09/09/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Bùi Thị Hằng', gender: 'Nữ', dob: '20/10/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Đỗ Ngọc Hậu', gender: 'Nam', dob: '01/07/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Ngô Phương Hoa', gender: 'Nữ', dob: '12/06/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Dương Quang Hưng', gender: 'Nam', dob: '24/01/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Lý Bảo Khang', gender: 'Nam', dob: '18/04/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Trịnh Thiên Kim', gender: 'Nữ', dob: '03/11/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Phan Tuấn Kiệt', gender: 'Nam', dob: '15/08/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Vũ Khánh Linh', gender: 'Nữ', dob: '29/03/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Hoàng Thành Long', gender: 'Nam', dob: '10/05/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)', exempt: true, note: 'Đạt giải QG - Miễn thi' },
    { name: 'Lâm Bảo Ngọc', gender: 'Nữ', dob: '07/09/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Trương Trọng Nhân', gender: 'Nam', dob: '22/02/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Mai Kiều Oanh', gender: 'Nữ', dob: '11/12/2009', cls: '12A2', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Châu Văn Ôn', gender: 'Nam', dob: '04/06/2009', cls: '12A2', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },

    // 12A3 (20 em)
    { name: 'Nguyễn Thúy An', gender: 'Nữ', dob: '13/05/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Trần Hữu Ân', gender: 'Nam', dob: '26/01/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Lê Hồng Cẩm', gender: 'Nữ', dob: '08/08/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Phạm Quốc Duy', gender: 'Nam', dob: '19/03/2009', cls: '12A3', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Huỳnh Hải Dương', gender: 'Nam', dob: '02/10/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Võ Thị Đào', gender: 'Nữ', dob: '15/07/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)', disability: true, note: 'Khiếm thị nhẹ - chỗ ngồi bàn đầu' },
    { name: 'Đặng Minh Đông', gender: 'Nam', dob: '28/11/2009', cls: '12A3', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Bùi Thị Em', gender: 'Nữ', dob: '05/02/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Đỗ Trường Giang', gender: 'Nam', dob: '16/09/2009', cls: '12A3', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Ngô Ngọc Giàu', gender: 'Nữ', dob: '21/04/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Dương Thanh Hằng', gender: 'Nữ', dob: '09/12/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Lý Văn Hiền', gender: 'Nam', dob: '12/06/2009', cls: '12A3', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Trịnh Mỹ Hương', gender: 'Nữ', dob: '25/03/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Phan Trọng Khôi', gender: 'Nam', dob: '03/07/2009', cls: '12A3', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Vũ Thị Lệ', gender: 'Nữ', dob: '17/10/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Hoàng Ngọc Mai', gender: 'Nữ', dob: '30/01/2009', cls: '12A3', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Lâm Thành Nam', gender: 'Nam', dob: '14/05/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Trương Yến Nhi', gender: 'Nữ', dob: '27/08/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Mai Minh Phát', gender: 'Nam', dob: '06/11/2009', cls: '12A3', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Châu Tấn Phong', gender: 'Nam', dob: '19/02/2009', cls: '12A3', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },

    // 12A4 (20 em)
    { name: 'Nguyễn Bảo Anh', gender: 'Nữ', dob: '01/04/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Trần Minh Ăng', gender: 'Nam', dob: '14/09/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Lê Thanh Bắc', gender: 'Nam', dob: '27/06/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Phạm Thùy Chi', gender: 'Nữ', dob: '09/03/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Huỳnh Tấn Đạt', gender: 'Nam', dob: '22/10/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Võ Minh Đức', gender: 'Nam', dob: '05/01/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Đặng Phương Dung', gender: 'Nữ', dob: '18/07/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Bùi Hải Hà', gender: 'Nữ', dob: '31/05/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Đỗ Gia Huy', gender: 'Nam', dob: '12/12/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Ngô Minh Khoa', gender: 'Nam', dob: '24/02/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Dương Trúc Ly', gender: 'Nữ', dob: '07/08/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Lý Hoàng Nam', gender: 'Nam', dob: '20/11/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Trịnh Kim Ngân', gender: 'Nữ', dob: '03/04/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Phan Minh Ơn', gender: 'Nam', dob: '16/09/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Vũ Hồng Phúc', gender: 'Nam', dob: '29/06/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Hoàng Thanh Phương', gender: 'Nữ', dob: '11/01/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Lâm Minh Quân', gender: 'Nam', dob: '23/07/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Trương Như Quỳnh', gender: 'Nữ', dob: '06/10/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Mai Thanh Sơn', gender: 'Nam', dob: '19/03/2009', cls: '12A4', combo: 'KHXH 1 (Sử-Địa-GDKTPL)', exempt: true, note: 'Bảo lưu - Miễn thi đợt này' },
    { name: 'Châu Bích Thảo', gender: 'Nữ', dob: '02/05/2009', cls: '12A4', combo: 'KHXH 2 (Sử-Địa-CN)' },

    // 12A5 (20 em)
    { name: 'Nguyễn Trường An', gender: 'Nam', dob: '15/02/2009', cls: '12A5', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Trần Kim Anh', gender: 'Nữ', dob: '28/08/2009', cls: '12A5', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Lê Văn Công', gender: 'Nam', dob: '10/05/2009', cls: '12A5', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Phạm Hoàng Danh', gender: 'Nam', dob: '23/11/2009', cls: '12A5', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Huỳnh Ngọc Điệp', gender: 'Nữ', dob: '05/03/2009', cls: '12A5', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Võ Thị Êm', gender: 'Nữ', dob: '18/06/2009', cls: '12A5', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Đặng Minh Hậu', gender: 'Nam', dob: '30/09/2009', cls: '12A5', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Bùi Thu Hương', gender: 'Nữ', dob: '13/01/2009', cls: '12A5', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Đỗ Quốc Khánh', gender: 'Nam', dob: '26/04/2009', cls: '12A5', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Ngô Bảo Lâm', gender: 'Nam', dob: '08/07/2009', cls: '12A5', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Dương Mỹ Linh', gender: 'Nữ', dob: '21/10/2009', cls: '12A5', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Lý Hoài Nhân', gender: 'Nam', dob: '04/12/2009', cls: '12A5', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Trịnh Tấn Tài', gender: 'Nam', dob: '17/02/2009', cls: '12A5', combo: 'KHTN 1 (Lý-Hóa-Sinh)', disability: true, note: 'Bệnh tim bẩm sinh - tầng 1' },
    { name: 'Phan Thanh Tâm', gender: 'Nữ', dob: '29/05/2009', cls: '12A5', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Vũ Minh Thắng', gender: 'Nam', dob: '12/08/2009', cls: '12A5', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Hoàng Huyền Trang', gender: 'Nữ', dob: '25/11/2009', cls: '12A5', combo: 'KHXH 2 (Sử-Địa-CN)' },
    { name: 'Lâm Thảo Uyên', gender: 'Nữ', dob: '07/03/2009', cls: '12A5', combo: 'KHTN 1 (Lý-Hóa-Sinh)' },
    { name: 'Trương Minh Ước', gender: 'Nam', dob: '19/06/2009', cls: '12A5', combo: 'KHXH 1 (Sử-Địa-GDKTPL)' },
    { name: 'Mai Anh Vũ', gender: 'Nam', dob: '02/09/2009', cls: '12A5', combo: 'KHTN 2 (Lý-Hóa-Tin)' },
    { name: 'Châu Hải Yến', gender: 'Nữ', dob: '15/12/2009', cls: '12A5', combo: 'KHXH 2 (Sử-Địa-CN)' },
  ];

  const rawProctors = [
    { fullName: 'Nguyễn Minh Tuấn', teachingClasses: ['12A1'], maxSessions: 3 },
    { fullName: 'Trần Thị Bích Ngọc', teachingClasses: ['12A2'], maxSessions: 3 },
    { fullName: 'Lê Hoàng Phương', teachingClasses: ['12A3'], maxSessions: 3 },
    { fullName: 'Phạm Thị Thu Thủy', teachingClasses: ['12A4'], maxSessions: 3 },
    { fullName: 'Huỳnh Quốc Dũng', teachingClasses: ['12A5'], maxSessions: 3 },
    { fullName: 'Võ Thị Hồng Hạnh', teachingClasses: ['12A1'], maxSessions: 3 },
    { fullName: 'Đặng Văn Hậu', teachingClasses: ['12A2'], maxSessions: 3 },
    { fullName: 'Bùi Thị Kim Loan', teachingClasses: ['12A3'], maxSessions: 3 },
    { fullName: 'Đỗ Thanh Sang', teachingClasses: ['12A4'], maxSessions: 3 },
    { fullName: 'Ngô Thị Mỹ Duyên', teachingClasses: ['12A5'], maxSessions: 3 },
    { fullName: 'Dương Minh Hải', teachingClasses: [], maxSessions: 3 },
    { fullName: 'Lý Thị Ngọc Lan', teachingClasses: [], maxSessions: 3 },
    { fullName: 'Trịnh Quốc Bảo', teachingClasses: ['12A1', '12A2'], maxSessions: 2 },
    { fullName: 'Phan Thị Thanh Trúc', teachingClasses: ['12A3', '12A4'], maxSessions: 2 },
    { fullName: 'Vũ Hoàng Khải', teachingClasses: [], maxSessions: 3 },
    { fullName: 'Hoàng Thị Tuyết Mai', teachingClasses: [], maxSessions: 3 },
  ];

  function getSampleStudents() {
    const list = rawNames.map((item, idx) => {
      const split = splitVietnameseName(item.name);
      return {
        id: uid('hs'),
        studentCode: 'NVH26' + String(idx + 1).padStart(3, '0'),
        fullName: split.fullName,
        lastName: split.lastName,
        firstName: split.firstName,
        dob: item.dob,
        gender: item.gender,
        className: item.cls,
        subjectCombo: item.combo,
        note: item.note || '',
        isExempt: Boolean(item.exempt),
        isDisability: Boolean(item.disability),
        roomId: '',
        sbd: '',
      };
    });
    return sortStudentsVN(list);
  }

  function getSampleProctors() {
    return rawProctors.map((p) => ({
      id: uid('gv'),
      fullName: p.fullName,
      teachingClasses: [...p.teachingClasses],
      maxSessions: p.maxSessions,
    }));
  }

  return {
    getSampleStudents,
    getSampleProctors,
  };
})();
