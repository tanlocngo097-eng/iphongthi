let data = [];

let examSchedule = {
    "10": [],
    "11": [],
    "12": []
};

// ==========================================
// CHUẨN HÓA VĂN BẢN
// ==========================================

function normalizeText(value) {
    return String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "D")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
}

// ==========================================
// ESCAPE HTML
// ==========================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

// ==========================================
// TÊN MÔN HIỂN THỊ
// ==========================================

function getDisplaySubjectName(key) {
    if (
        key === "Giáo dục kinh tế và pháp luật" ||
        key === "GDKT&PL"
    ) {
        return "GDKT&PL";
    }

    return key;
}

// ==========================================
// LẤY LỊCH THI
// ==========================================

function getSubjectSchedule(subjectName, className) {
    const gradeMatch = String(className || "")
        .trim()
        .match(/^(10|11|12)/);

    if (!gradeMatch) return null;

    const grade = gradeMatch[1];
    const schedules = examSchedule[grade] || [];

    return schedules.find(item =>
        normalizeText(item.subject) === normalizeText(subjectName)
    ) || null;
}

// ==========================================
// LẤY SỐ PHÒNG
// ==========================================

function getRoom(value) {
    if (typeof value === "string" || typeof value === "number") {
        return String(value).trim();
    }

    if (value && typeof value === "object" && value.room != null) {
        return String(value.room).trim();
    }

    return "";
}

// ==========================================
// ĐỌC DỮ LIỆU HỌC SINH VÀ LỊCH THI
// ==========================================

async function loadExamData() {
    const result = document.getElementById("result");

    try {
        const [studentResponse, scheduleResponse] = await Promise.all([
            fetch("./examData.json"),
            fetch("./schedule.json")
        ]);

        if (!studentResponse.ok) {
            throw new Error("Không đọc được examData.json");
        }

        if (!scheduleResponse.ok) {
            throw new Error("Không đọc được schedule.json");
        }

        const [studentJSON, scheduleJSON] = await Promise.all([
            studentResponse.json(),
            scheduleResponse.json()
        ]);

        data = Array.isArray(studentJSON)
            ? studentJSON
            : studentJSON.students || [];

        examSchedule = scheduleJSON;

        if (result) {
            result.innerHTML = "";
        }
    } catch (error) {
        console.error(error);

        if (result) {
            result.innerHTML = `
                <div class="not-found">
                    Không đọc được dữ liệu học sinh hoặc lịch thi.
                    Vui lòng tải lại trang sau.
                </div>
            `;
        }
    }
}

// ==========================================
// ĐỊNH DẠNG NGÀY THI
// ==========================================

function formatDate(dateString) {
    if (!dateString) return "Chưa cập nhật";

    const match = String(dateString).match(
        /^(\d{4})-(\d{2})-(\d{2})$/
    );

    if (!match) return dateString;

    return `${match[3]}/${match[2]}/${match[1]}`;
}

// ==========================================
// KHÓA SẮP XẾP NGÀY VÀ GIỜ THI
// ==========================================

// Hỗ trợ "dd/mm/yyyy" và "yyyy-mm-dd" → "yyyymmdd"
function getDateSortKey(dateString) {
    const text = String(dateString || "").trim();

    let match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);

    if (match) {
        return match[3] + match[2].padStart(2, "0") + match[1].padStart(2, "0");
    }

    match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (match) {
        return match[1] + match[2] + match[3];
    }

    return "99999999";
}

// Hỗ trợ "7 giờ 25", "13 giờ 25", "07:30" → "hhmm"
function getTimeSortKey(timeString) {
    const match = String(timeString || "").match(/(\d{1,2})\D+(\d{1,2})/);

    if (!match) return "9999";

    return match[1].padStart(2, "0") + match[2].padStart(2, "0");
}

// ==========================================
// HIỂN THỊ KẾT QUẢ CỦA MỘT HỌC SINH
// ==========================================

function showStudentResult(student) {
    const result = document.getElementById("result");

    if (!result || !student) return;

    const subjects = [];

    for (const key in student) {
        if (["sbd", "hoTen", "lop"].includes(key)) {
            continue;
        }

        const room = getRoom(student[key]);

        if (!room) continue;

        const displayName = getDisplaySubjectName(key);
        const schedule = getSubjectSchedule(key, student.lop);

        subjects.push({
            key,
            room,
            displayName,
            schedule
        });
    }

    // Sắp xếp theo ngày thi, sau đó theo giờ thi.
    subjects.sort((a, b) =>
        getDateSortKey(a.schedule?.date).localeCompare(
            getDateSortKey(b.schedule?.date)
        ) ||
        getTimeSortKey(a.schedule?.time).localeCompare(
            getTimeSortKey(b.schedule?.time)
        )
    );

    let subjectHTML = "";

    for (const subject of subjects) {
        let scheduleHTML = "";

        if (subject.schedule) {
            scheduleHTML = `
                <div class="exam-time">
                    📅 ${escapeHTML(formatDate(subject.schedule.date))}<br>
                    🕒 ${escapeHTML(
                        subject.schedule.time || "Chưa cập nhật"
                    )}
                </div>
            `;
        }

        subjectHTML += `
            <div class="item">
                <span>${escapeHTML(subject.displayName)}</span><br>
                <strong>📍 Phòng ${escapeHTML(subject.room)}</strong>
                ${scheduleHTML}
            </div>
        `;
    }

    if (!subjectHTML) {
        subjectHTML = `
            <div class="not-found">
                Chưa có thông tin phòng thi của học sinh này.
            </div>
        `;
    }

    result.innerHTML = `
        <div class="card">
            <div class="badge">
                SBD ${escapeHTML(student.sbd)}
            </div>

            <div class="student-heading">
                <h2>${escapeHTML(student.hoTen || "")}</h2>

                <span class="class-badge">
                    ${escapeHTML(student.lop || "")}
                </span>
            </div>

            <div class="grid">
                ${subjectHTML}
            </div>
        </div>
    `;
}

// ==========================================
// HIỂN THỊ DANH SÁCH KHI TRÙNG HỌ TÊN
// ==========================================

function showStudentChoices(students) {
    const result = document.getElementById("result");

    if (!result) return;

    result.innerHTML = `
        <div class="card duplicate-card">
            <div class="duplicate-heading">
                <div>
                    <h2>🔎 Chà Chà... tìm thấy có người trùng tên rồi nè !</h2>
                    <p>Hãy chọn đúng thông tin lớp học của bạn nhé !</p>
                </div>
            </div>

            <div class="student-choices">
                ${students.map((student, index) => `
                    <button
                        type="button"
                        class="student-choice"
                        data-student-index="${index}"
                    >
                        <div class="choice-info">
                            <strong class="choice-name">
                                ${escapeHTML(student.hoTen || "Chưa có họ tên")}
                            </strong>

                            <div class="choice-details">
                                <span>SBD: ${escapeHTML(student.sbd || "Chưa có")}</span>
                                <span class="choice-separator">·</span>
                                <span>Lớp ${escapeHTML(student.lop || "Chưa có")}</span>
                            </div>
                        </div>
                    </button>
                `).join("")}
            </div>
        </div>
    `;

    result.querySelectorAll(".student-choice").forEach(button => {
        button.addEventListener("click", () => {
            const index = Number(button.dataset.studentIndex);
            const student = students[index];

            if (student) {
                showStudentResult(student);
            }
        });
    });
}

// ==========================================
// TRA CỨU BẰNG SBD HOẶC HỌ VÀ TÊN
// ==========================================

function search() {
    const input = document.getElementById("searchInput");
    const result = document.getElementById("result");

    if (!input || !result) return;

    const query = input.value.trim();

    result.innerHTML = "";

    if (!query) {
        result.innerHTML = `
            <div class="not-found">
                Vui lòng nhập số báo danh hoặc họ và tên.
            </div>
        `;
        return;
    }

    if (data.length === 0) {
        result.innerHTML = `
            <div class="not-found">
                Dữ liệu chưa tải xong. Vui lòng thử lại sau.
            </div>
        `;
        return;
    }

    // Ưu tiên tìm chính xác theo SBD.
    const studentBySBD = data.find(student =>
        String(student.sbd || "").trim() === query
    );

    if (studentBySBD) {
        showStudentResult(studentBySBD);
        return;
    }

    // Nếu không khớp SBD, tìm theo họ tên.
    const normalizedQuery = normalizeText(query);

    const matchingStudents = data.filter(student =>
        normalizeText(student.hoTen) === normalizedQuery
    );

    if (matchingStudents.length === 1) {
        showStudentResult(matchingStudents[0]);
        return;
    }

    if (matchingStudents.length > 1) {
        showStudentChoices(matchingStudents);
        return;
    }

    // Không tìm thấy kết quả.
    result.innerHTML = `
        <div class="not-found">
            Không tìm thấy học sinh phù hợp.
            <br>
            Hãy kiểm tra lại SBD hoặc họ và tên.
        </div>
    `;
}

// ==========================================
// NHẤN NÚT TRA CỨU HOẶC ENTER
// ==========================================

const searchInput = document.getElementById("searchInput");
const searchBtn = document.getElementById("searchBtn");

if (searchBtn) {
    searchBtn.addEventListener("click", function () {
        search();
    });
}

if (searchInput) {
    searchInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            search();
        }
    });
}

// ==========================================
// TẢI DỮ LIỆU KHI MỞ TRANG
// ==========================================

loadExamData();

// ==========================================
// SƠ ĐỒ PHÒNG THI
// ==========================================

let roomPlanList = [];

async function loadRoomPlans() {
    try {
        const response = await fetch("./roomPlans.json");

        if (!response.ok) return;

        roomPlanList = await response.json();

        if (!Array.isArray(roomPlanList)) {
            roomPlanList = [];
        }

        addRoomPlanButtons();
    } catch (error) {
        console.error("Không tải được sơ đồ phòng thi:", error);
    }
}

// Tạo nút sơ đồ trong kết quả tra cứu
function addRoomPlanButtons() {
    if (roomPlanList.length === 0) return;

    const cards = document.querySelectorAll("#result .card");

    cards.forEach(card => {
        if (card.querySelector(".room-plan-button")) return;

        const button = document.createElement("button");

        button.type = "button";
        button.className = "room-plan-button";
        button.textContent = "→ Sơ đồ phòng thi";

        button.addEventListener("click", openRoomPlanViewer);

        card.appendChild(button);
    });
}

// Tạo trình xem sơ đồ
function openRoomPlanViewer() {
    let viewer = document.getElementById("roomPlanViewer");

    if (!viewer) {
        viewer = document.createElement("div");
        viewer.id = "roomPlanViewer";
        viewer.className = "room-plan-viewer";

        document.body.appendChild(viewer);
    }

    viewer.innerHTML = "";

    const panel = document.createElement("div");
    panel.className = "room-plan-panel";

    const heading = document.createElement("h2");
    heading.textContent = "SƠ ĐỒ PHÒNG THI";

    const backButton = document.createElement("button");
    backButton.textContent = "← Quay lại tra cứu";
    backButton.className = "room-plan-back";

    backButton.onclick = () => {
        viewer.style.display = "none";
    };

    panel.append(heading, backButton);

    // Nếu có nhiều sơ đồ, cho phép lựa chọn
    const select = document.createElement("select");
    select.className = "room-plan-select";

    roomPlanList.forEach((plan, index) => {
        const option = document.createElement("option");
        option.value = index;
        option.textContent = plan.name;
        select.appendChild(option);
    });

    const content = document.createElement("div");
    content.className = "room-plan-content";

    function displayPlan(index) {
        const plan = roomPlanList[index];

        if (!plan) return;

        content.innerHTML = "";

        const extension = plan.name.split(".").pop().toLowerCase();

        if (extension === "pdf") {
            const frame = document.createElement("iframe");

            frame.src = plan.url + "#toolbar=0&navpanes=0&scrollbar=0";
            frame.title = plan.name;

            content.appendChild(frame);
        } else {
            const img = document.createElement("img");

            img.src = plan.url;
            img.alt = plan.name;

            content.appendChild(img);
        }
    }

    select.addEventListener("change", () => {
        displayPlan(Number(select.value));
    });

    panel.append(select, content);
    viewer.appendChild(panel);

    displayPlan(0);

    viewer.style.display = "flex";
}

// Theo dõi kết quả tìm kiếm được tạo ra
const roomPlanObserver = new MutationObserver(() => {
    addRoomPlanButtons();
});

const resultElement = document.getElementById("result");

if (resultElement) {
    roomPlanObserver.observe(resultElement, {
        childList: true,
        subtree: true
    });
}

// Tải danh sách sơ đồ
loadRoomPlans();