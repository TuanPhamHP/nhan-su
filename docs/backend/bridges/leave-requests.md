# Bridge Docs — Đơn nghỉ phép (`/v1/leave-requests`)

> Đọc [api-response-envelope.md](./api-response-envelope.md) trước nếu chưa rõ cách response được bọc trong `{ success, data }`.

---

## Endpoints

| Method | Path | Ai được gọi | Ghi chú |
|--------|------|-------------|---------|
| GET | `/v1/leave-requests/me` | `EMPLOYEE` | Đơn của bản thân (có phân trang) |
| GET | `/v1/leave-requests` | `HR`, `ADMIN`, `MANAGER` | Toàn bộ đơn (có filter) |
| GET | `/v1/approval/leave-requests` | Bất kỳ ai được assign làm approver | **Inbox** đơn chờ tôi duyệt — xem [approval.md](./approval.md) |
| GET | `/v1/approval/leave-requests/:id` | Approver của đơn / HR / ADMIN | Chi tiết (approver view) |
| GET | `/v1/leave-types/requestable` | Mọi user đã đăng nhập | Loại phép tôi được xin, kèm `form` để dựng form tạo đơn — xem [leave-types.md](./leave-types.md) |
| POST | `/v1/leave-requests/preview` | Mọi user đã đăng nhập | Preview split P/KL — **không tạo đơn** |
| POST | `/v1/leave-requests` | `EMPLOYEE` | Tạo đơn mới |
| PATCH | `/v1/leave-requests/:id/approve` | `HR`, `ADMIN`, `MANAGER` | Duyệt đơn |
| PATCH | `/v1/leave-requests/:id/reject` | `HR`, `ADMIN`, `MANAGER` | Từ chối đơn |
| PATCH | `/v1/leave-requests/:id/payroll-split` | `HR`, `ADMIN` | **Chỉnh tay** P/KL của đơn đã duyệt |
| PATCH | `/v1/leave-requests/:id/cancel` | `EMPLOYEE` (chính chủ) | Thu hồi → CANCELLED, giữ lịch sử |
| DELETE | `/v1/leave-requests/:id` | `EMPLOYEE` (chính chủ) | Xóa hẳn khỏi DB (hard delete) |

> **Lưu ý thứ tự route:** `/leave-requests/me` được khai báo trước `/leave-requests/:id`.  
> Nếu server trả 400 "Validation failed" khi gọi `/me`, kiểm tra lại thứ tự route phía client.

---

## Giới hạn lùi ngày khi tạo đơn

`startDate` được phép nằm trong quá khứ, nhưng có giới hạn:

| Role người tạo | Lùi tối đa |
|---|---|
| `EMPLOYEE`, `MANAGER`, `CHIEF`, `DIRECTOR` | **30 ngày** |
| `HR`, `ADMIN` | không giới hạn |

Vượt hạn → **400**:

```
Chỉ được tạo đơn nghỉ lùi tối đa 30 ngày (sớm nhất là 2026-08-10).
Đơn này lùi 45 ngày — vui lòng liên hệ HR để được hỗ trợ.
```

Mốc so sánh là **đầu ngày theo giờ VN**, không so giờ — nên tạo đơn cho hôm nay lúc 23:00
vẫn hợp lệ.

`POST /leave-requests/preview` **không chặn** — nó là máy tính, không phải cổng kiểm soát.
Nhưng nếu ngày vượt hạn, nó trả `warningMessage` báo trước để FE cảnh báo ngay khi user
chọn ngày, thay vì để họ điền xong form mới bị từ chối.

> **Chưa có đường HR tạo đơn hộ nhân viên.** `POST /leave-requests` luôn tạo đơn cho chính
> người gọi (`employeeId = actor.id`). Nên "liên hệ HR" hiện chỉ giải quyết được khi HR
> thao tác trên tài khoản của chính họ — chưa nhập bù được đơn cho người khác.

---

## Hình thức đơn — dựng theo `form` của loại phép (hotfix 14/12/2026)

`id` loại phép khác nhau giữa các công ty, `code` cố định theo catalog nhưng HR tạo được mã riêng. Vì vậy web và
mobile **không** rẽ nhánh form theo `id` hay `code`: mỗi loại phép trả kèm khối `form` cho biết phải hiện ô nào, gửi
trường nào. Chi tiết khối `form` và cách dựng: [leave-types.md](./leave-types.md) mục "Form tạo đơn".

Bảng hiện hành (server sinh, chỉ để đọc hiểu):

| `code` | Tên | Ô phải hiện (`form`) | Body gửi thêm | `totalDays` |
|---|---|---|---|---|
| `ANNUAL` | Phép năm | `RANGE` | `startDate` ≤ `endDate` | Số ngày người gửi **có ca** trong khoảng, trừ ngày lễ (xem dưới) |
| `UNPAID` | Nghỉ không lương | `RANGE` | `startDate` ≤ `endDate` | Như `ANNUAL`; `leaveCode` luôn `'KL'` |
| `WELFARE` | Chế độ | `RANGE` | `startDate` ≤ `endDate` | Như `ANNUAL` |
| `HALF_DAY` | Nghỉ nửa ngày | `SINGLE` + `halfDayPeriod: REQUIRED` | `endDate = startDate`, `halfDayPeriod` (`MORNING`/`AFTERNOON`) | `0.5`, trừ phép năm |
| `LATE` | Đi muộn | `SINGLE` + `minutes.field = lateMinutes` | `endDate = startDate`, `lateMinutes` 1–**120** | `0`, không trừ phép |
| `EARLY` | Về sớm | `SINGLE` + `minutes.field = earlyMinutes` | `endDate = startDate`, `earlyMinutes` 1–**120** | `0`, không trừ phép |
| Mã HR tự tạo | (tên HR đặt) | `RANGE` | `startDate` ≤ `endDate` | Như `ANNUAL` |

### Quy trình dựng form tạo đơn (web và mobile)

1. Mở màn tạo đơn: gọi `GET /v1/leave-types/requestable`. Ô chọn loại phép chỉ hiện danh sách này (đã lọc theo diện
   lao động, client không tự lọc).
2. Người dùng chọn loại: dựng form theo `selected.form` (ô ngày theo `dateMode`, ô buổi khi `halfDayPeriod = REQUIRED`,
   ô số phút khi `minutes` khác null, ô lý do luôn có, câu `hint`).
3. `form.countsDays = true`: gọi `POST /v1/leave-requests/preview` để hiện số ngày, phần có lương, không lương. `false`:
   bỏ qua preview.
4. Gửi `POST /v1/leave-requests` với `leaveTypeId = selected.id` và đúng các trường `form` yêu cầu.

### Server kiểm gì (từ 14/12/2026)

- Loại có `dateMode = SINGLE` mà `endDate ≠ startDate`: **400** ("Đi muộn chỉ áp dụng cho 1 ngày", "Về sớm chỉ áp dụng
  cho 1 ngày", hoặc "Loại phép này chỉ chọn 1 ngày…").
- `HALF_DAY` thiếu `halfDayPeriod`: **400** "Vui lòng chọn buổi nghỉ (sáng hoặc chiều)". **Mới**: trước bản vá server
  nhận đơn và tính cả ngày, trừ sai phép năm.
- `LATE`/`EARLY` thiếu số phút: **400**; quá 120 phút: **400** (gợi ý chuyển sang nghỉ nửa ngày).
- Thử việc, thực tập… xin `ANNUAL`/`HALF_DAY`/`WELFARE`: **403**.
- Trường không thuộc loại phép (ví dụ `lateMinutes` gửi kèm `ANNUAL`, `earlyMinutes` kèm `LATE`) bị **bỏ qua**, không lưu
  và không báo lỗi, để bản app cũ không hỏng. Client mới chỉ gửi đúng trường `form` yêu cầu.
- Nghỉ nửa ngày **chỉ** qua loại `HALF_DAY` (người dùng chốt 14/12/2026). Server vẫn nhận `halfDayPeriod` kèm loại
  `RANGE` (đơn thành nửa ngày) để bản app cũ không hỏng, nhưng `form` của các loại đó là `NONE`: client mới không hiện ô
  buổi, không gửi.
- `preview` không bắt các trường trên (nó là máy tính, gọi được khi form chưa điền xong).

### Mobile

- Lưu `leaveTypeId` theo `id` trả về của chính công ty đang đăng nhập; **không** hard-code id, không mang id sang công ty
  khác (người dùng nhiều công ty có id khác nhau).
- Dựng form hoàn toàn theo `form`. Gặp mã lạ (loại HR tự tạo) vẫn dựng đúng vì `form` đã có.
- Hiển thị đơn đã tạo (danh sách, chi tiết): đọc `leaveType.name`, `totalDays`, `halfDayPeriod`, `lateMinutes`,
  `earlyMinutes` của đơn; trường nào null thì không hiện. Nhãn buổi: `MORNING` "Buổi sáng", `AFTERNOON` "Buổi chiều".
- Lỗi 400/403 trả `error.message` tiếng Việt: hiện thẳng cho người dùng.

### Cách tính số ngày nghỉ (`totalDays`)

Từ bản vá 18/11/2026, số ngày nghỉ **tính theo ca của chính người gửi**, không theo thứ trong tuần:

- Ngày nào người đó có ca thì tính, **kể cả thứ Bảy, Chủ nhật** (công ty làm cả tuần, ca T7 online…). Ngày không có
  ca thì không tính. "Có ca" theo đúng lịch ca: lịch gán cho đúng ngày đó trước, không có thì ca mặc định theo
  ngày làm việc của khuôn ca.
- Ngày lễ không tính dù có ca.
- Người **chưa được xếp ca nào** (không có ca mặc định, không có lịch trong khoảng) thì đếm thứ Hai đến thứ Sáu như
  trước, để phép vẫn bị trừ.
- Khoảng không có ngày nào có ca thì `totalDays = 0`; đơn vẫn tạo được như trước.
- Đơn tạo trước bản vá giữ nguyên `totalDays` đã lưu, không tính lại.

Ví dụ: ca T2–CN nghỉ thứ Bảy, Chủ nhật → 2; ca T2–T6 nghỉ từ thứ Sáu tới thứ Hai → 2; ca T2–T7 nghỉ thứ Bảy → 1.

**FE và mobile:** không tự đếm ngày (bỏ cuối tuần) trên client nữa, vì client không biết ca của từng người. Hiện số
ngày bằng `totalDays` của `POST /v1/leave-requests/preview`.

**Chọn form:** theo `form` của loại phép, xem mục "Quy trình dựng form tạo đơn" ở trên (bản cũ rẽ nhánh theo `code` đã thay ngày 14/12/2026).

---

## Người duyệt — Approval Routing

Khi employee tạo đơn, server tự xác định `assignedApprover` theo thứ tự ưu tiên:

1. **`employee.managerId`** (line manager trực tiếp) — ưu tiên cao nhất
2. **`employee.department.managerId`** (trưởng phòng) — nếu không có line manager hoặc line manager INACTIVE
3. **Fallback HR/ADMIN** — nếu không tìm được cả 2; email gửi đồng loạt cho tất cả HR/ADMIN đang ACTIVE

> Trưởng phòng tự xin nghỉ → server dùng `managerId` của trưởng phòng đó (leo lên manager cấp trên).  
> Không có manager nào → HR nhận đơn.

Email notification:
- Có `assignedApprover` → gửi cho approver, CC cho HR/ADMIN
- Fallback → gửi riêng cho từng HR/ADMIN, không CC

---

## Split P/KL — Nghỉ phép hưởng lương và không lương

Áp dụng **chỉ với loại ANNUAL**. Khi tạo đơn, server tự tính split dựa vào số dư phép còn lại (`leaveBalance.totalDays - leaveBalance.usedDays`) và ghi vào `paidDays`, `unpaidDays`, `leaveCode`.

### Kịch bản A — Hết phép (remaining = 0)

```
Còn lại: 0 ngày   |  Xin: 3 ngày
─────────────────────────────────
paidDays   = 0
unpaidDays = 3
leaveCode  = 'KL'
warningMessage = 'Số dư phép năm của bạn đã hết. Đơn này sẽ tự động chuyển thành Nghỉ không lương.'
```

### Kịch bản B — Hết phép giữa chừng (0 < remaining < totalDays)

```
Còn lại: 1 ngày   |  Xin: 3 ngày
─────────────────────────────────
paidDays   = 1    → ngày hưởng lương
unpaidDays = 2    → ngày không lương
leaveCode  = 'P+KL'
warningMessage = 'Số dư phép năm còn lại 1 ngày. 1 ngày đầu hưởng lương (P), 2 ngày còn lại không hưởng lương (KL).'
```

### Kịch bản C — Đủ phép (remaining ≥ totalDays)

```
Còn lại: 5 ngày   |  Xin: 3 ngày
─────────────────────────────────
paidDays   = 3
unpaidDays = 0
leaveCode  = 'P'
warningMessage = null
remainingAfter = 2
```

> **Lưu ý:**
> - ANNUAL không còn trả lỗi `LEAVE_INSUFFICIENT_BALANCE` — đơn luôn được tạo, server tự split.
> - UNPAID luôn `leaveCode = 'KL'`, `paidDays = 0`, không check balance.
> - HALF_DAY / LATE / EARLY luôn `leaveCode = 'P'` (không trừ ngày phép hoặc isPaid = true).
> - Khi approve: backend trừ `paidDays` vào `usedDays` (không phải `totalDays`).
> - Khi cancel đơn đã APPROVED: backend hoàn trả đúng `paidDays` vào balance.

### POST /v1/leave-requests/preview — Preview split trước khi submit

Body giống `CreateLeaveRequestDto` nhưng **`reason` không bắt buộc** (từ hotfix 14/12/2026; trước đó thiếu lý do là 400
"Lý do không được để trống."). Không tạo đơn, chỉ tính toán và trả về kết quả. `currentBalance` là `null` với loại phép
không dùng quỹ phép (không lương, chế độ, loại tự tạo…): khi đó không hiện thẻ chia P/KL.

**Ví dụ request:**
```json
{
  "leaveTypeId": 1,
  "startDate": "2026-06-02",
  "endDate": "2026-06-04"
}
```

**Response 201:** `ApiSuccess<LeavePreviewResponse>` (POST nên server trả 201; client coi mọi mã 2xx là thành công)
```json
{
  "success": true,
  "data": {
    "totalDays": 3,
    "paidDays": 1,
    "unpaidDays": 2,
    "leaveCode": "P+KL",
    "warningMessage": "Số dư phép năm còn lại 1 ngày. 1 ngày đầu hưởng lương (P), 2 ngày còn lại không hưởng lương (KL).",
    "remainingAfter": 0,
    "currentBalance": 1
  }
}
```

**Pattern gọi preview trước khi submit:**
```typescript
// Gọi preview khi user chọn ngày xong, trước khi bấm "Gửi đơn"
const preview = ref<LeavePreviewResponse | null>(null);

async function onDateChanged() {
  if (!form.leaveTypeId || !form.startDate || !form.endDate) return;
  preview.value = await previewRequest(form);
}

// Hiển thị warning nếu có split
// preview.value?.warningMessage → hiển thị banner cảnh báo
// preview.value?.leaveCode      → hiển thị badge "P" / "KL" / "P+KL"
```

---

## TypeScript Types

```typescript
// types/leave.types.ts

export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type HalfDayPeriod = 'MORNING' | 'AFTERNOON';

export interface LeaveEmployeeRef {
  id: number;
  fullName: string;
  employeeCode: string;
}

export interface LeaveTypeRef {
  id: number;
  name: string;
  code: 'ANNUAL' | 'HALF_DAY' | 'LATE' | 'EARLY' | string;
}

export interface ApprovedByRef {
  id: number;
  fullName: string;
}

export interface AssignedApproverRef {
  id: number;
  fullName: string;
  email: string;
}

export interface TimelineActor {
  id: number;
  fullName: string;
  position: string | null;  // tên chức vụ, null nếu chưa gán
}

export interface LeaveTimeline {
  submittedAt: string;                        // ISO 8601 — thời điểm tạo đơn
  submittedBy: TimelineActor;                 // người tạo đơn
  reviewedAt: string | null;                  // thời điểm approve/reject/cancel; null khi PENDING
  reviewedBy: TimelineActor | null;           // người xử lý; null khi PENDING
  action: 'APPROVED' | 'REJECTED' | 'CANCELLED' | null;  // null khi PENDING
}

export interface LeaveRequest {
  id: number;
  employee: LeaveEmployeeRef;
  leaveType: LeaveTypeRef;
  startDate: string;            // "YYYY-MM-DD"
  endDate: string;              // "YYYY-MM-DD"
  totalDays: number;            // 0 với LATE/EARLY, 0.5 với HALF_DAY; ANNUAL/UNPAID: số ngày có ca, trừ ngày lễ (có thể 0)
  paidDays: number;             // số ngày hưởng lương (P)
  unpaidDays: number;           // số ngày không hưởng lương (KL)
  leaveCode: 'P' | 'KL' | 'P+KL' | null;  // null với đơn cũ trước khi deploy tính năng này
  reason: string | null;
  status: LeaveStatus;
  halfDayPeriod: HalfDayPeriod | null;  // chỉ có khi code = HALF_DAY
  lateMinutes: number | null;           // chỉ có khi code = LATE (tối đa 120 phút)
  earlyMinutes: number | null;          // chỉ có khi code = EARLY (tối đa 120 phút)
  approvedBy: ApprovedByRef | null;
  approvedAt: string | null;            // ISO 8601 full datetime
  rejectNote: string | null;
  assignedApprover: AssignedApproverRef | null;  // người được server chỉ định duyệt khi tạo đơn
  createdAt: string;                    // ISO 8601 full datetime
  // Computed fields — dùng để điều khiển hiển thị button
  canBeRevoked: boolean;    // true khi status === PENDING → hiện nút "Thu hồi"
  canBeRemoved: boolean;    // true khi status === PENDING → hiện nút "Xóa"
  timeline: LeaveTimeline | null;
}

// Request DTOs
export interface CreateLeaveRequestDto {
  leaveTypeId: number;
  startDate: string;              // "YYYY-MM-DD"
  endDate: string;                // "YYYY-MM-DD"
  reason?: string;
  halfDayPeriod?: HalfDayPeriod;  // bắt buộc nếu code = HALF_DAY
  lateMinutes?: number;           // bắt buộc nếu code = LATE (1–120)
  earlyMinutes?: number;          // bắt buộc nếu code = EARLY (1–120)
}

// Preview — dùng cùng body với CreateLeaveRequestDto, không tạo đơn
export interface LeavePreviewResponse {
  totalDays: number;              // số ngày người gửi có ca trong khoảng startDate–endDate, trừ ngày lễ
  paidDays: number;               // số ngày hưởng lương (P)
  unpaidDays: number;             // số ngày không hưởng lương (KL)
  leaveCode: 'P' | 'KL' | 'P+KL';
  warningMessage: string | null;  // null nếu đủ balance; có nội dung nếu split hoặc hết phép
  remainingAfter: number;         // số ngày phép còn lại sau khi trừ (0 nếu KL hoặc P+KL)
  currentBalance: number | null;  // số dư hiện tại trước khi submit; null với loại không có balance
}

export interface RejectLeaveRequestDto {
  rejectNote: string;             // tối thiểu 1 ký tự
}

export interface QueryLeaveRequestParams {
  page?: number;          // default 1
  limit?: number;         // default 20, max 100
  employeeId?: number;    // chỉ HR/Manager dùng
  departmentId?: number;  // chỉ HR/Manager dùng
  status?: LeaveStatus;
  leaveTypeId?: number;
  startDate?: string;     // "YYYY-MM-DD" — lọc đơn bắt đầu từ ngày này
  endDate?: string;       // "YYYY-MM-DD" — lọc đơn kết thúc trước ngày này
}
```

---

## Computed fields — canBeRevoked và canBeRemoved

Hai fields này do backend tính sẵn, frontend không cần tự suy ra:

| Field | Giá trị `true` khi | Nút tương ứng | API gọi |
|---|---|---|---|
| `canBeRevoked` | `status === 'PENDING'` | "Thu hồi" | `PATCH /:id/cancel` |
| `canBeRemoved` | `status === 'PENDING'` | "Xóa" | `DELETE /:id` |

Hiện tại cả hai cùng logic (`PENDING`), nhưng được tách riêng để sau này có thể diverge (ví dụ ADMIN có thể remove đơn REJECTED, employee không thể).

**Pattern dùng trong template:**
```vue
<button v-if="leave.canBeRevoked" @click="revokeRequest(leave.id)">Thu hồi</button>
<button v-if="leave.canBeRemoved" @click="removeRequest(leave.id)">Xóa</button>
```

---

## Xóa vs Thu hồi — khác nhau quan trọng

| Hành động | API | Kết quả DB | Xuất hiện trong lịch sử | Điều kiện |
|---|---|---|---|---|
| **Xóa** | `DELETE /:id` | Hard delete — xóa hẳn record | Không | Chỉ khi `PENDING` + chính chủ |
| **Thu hồi** | `PATCH /:id/cancel` | Soft — set `status = CANCELLED` | Có (có timeline) | Chỉ khi `PENDING` + chính chủ |

Khi thu hồi: backend stamp `approvedAt` (thời điểm thu hồi) và `approvedById` (chính người thu hồi) để timeline hiển thị đúng.

---

## Timeline field — cách render

`timeline` luôn có trong response (không null nếu employee tồn tại). Dùng để vẽ timeline phê duyệt.

### PENDING — chờ xử lý
```json
{
  "timeline": {
    "submittedAt": "2026-05-19T07:30:00.000Z",
    "submittedBy": { "id": 4, "fullName": "Nguyễn Văn An", "position": "Software Engineer" },
    "reviewedAt": null,
    "reviewedBy": null,
    "action": null
  }
}
```

### APPROVED — đã duyệt
```json
{
  "timeline": {
    "submittedAt": "2026-05-19T07:30:00.000Z",
    "submittedBy": { "id": 4, "fullName": "Nguyễn Văn An", "position": "Software Engineer" },
    "reviewedAt": "2026-05-19T09:15:00.000Z",
    "reviewedBy": { "id": 3, "fullName": "Lê Văn Manager", "position": "CTO" },
    "action": "APPROVED"
  }
}
```

### REJECTED — từ chối
```json
{
  "timeline": {
    "submittedAt": "2026-05-19T07:30:00.000Z",
    "submittedBy": { "id": 4, "fullName": "Nguyễn Văn An", "position": "Software Engineer" },
    "reviewedAt": "2026-05-19T10:00:00.000Z",
    "reviewedBy": { "id": 2, "fullName": "Trần Thị HR", "position": "HR Manager" },
    "action": "REJECTED"
  }
}
```

### CANCELLED — thu hồi (chính chủ)
```json
{
  "timeline": {
    "submittedAt": "2026-05-19T07:30:00.000Z",
    "submittedBy": { "id": 4, "fullName": "Nguyễn Văn An", "position": "Software Engineer" },
    "reviewedAt": "2026-05-19T08:00:00.000Z",
    "reviewedBy": { "id": 4, "fullName": "Nguyễn Văn An", "position": "Software Engineer" },
    "action": "CANCELLED"
  }
}
```

> Lưu ý: CANCELLED — `reviewedBy` là chính người nộp đơn (họ tự thu hồi).

**Gợi ý render:**
```typescript
const timelineSteps = computed(() => {
  if (!leave.timeline) return [];
  const steps = [
    { label: 'Đã nộp', at: leave.timeline.submittedAt, by: leave.timeline.submittedBy, done: true },
  ];
  if (leave.timeline.action) {
    const labelMap = { APPROVED: 'Đã duyệt', REJECTED: 'Từ chối', CANCELLED: 'Thu hồi' };
    steps.push({
      label: labelMap[leave.timeline.action],
      at: leave.timeline.reviewedAt,
      by: leave.timeline.reviewedBy,
      done: true,
    });
  } else {
    steps.push({ label: 'Chờ duyệt', at: null, by: null, done: false });
  }
  return steps;
});
```

---

## GET /v1/leave-requests/me — Đơn của tôi

**Query params:** `?status=PENDING&leaveTypeId=1&page=1&limit=20`

**Response:** `ApiPaginated<LeaveRequest>`

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "employee": { "id": 4, "fullName": "Nguyễn Văn An", "employeeCode": "EMP004" },
      "leaveType": { "id": 1, "name": "Nghỉ cả ngày", "code": "ANNUAL" },
      "startDate": "2026-06-02",
      "endDate": "2026-06-04",
      "totalDays": 3,
      "reason": "Nghỉ phép năm",
      "status": "PENDING",
      "halfDayPeriod": null,
      "lateMinutes": null,
      "earlyMinutes": null,
      "approvedBy": null,
      "approvedAt": null,
      "rejectNote": null,
      "createdAt": "2026-05-19T07:30:00.000Z",
      "canBeRevoked": true,
      "canBeRemoved": true,
      "timeline": {
        "submittedAt": "2026-05-19T07:30:00.000Z",
        "submittedBy": { "id": 4, "fullName": "Nguyễn Văn An", "position": "Software Engineer" },
        "reviewedAt": null,
        "reviewedBy": null,
        "action": null
      }
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

---

## GET /v1/leave-requests — Toàn bộ đơn (HR/Admin/Manager)

**Query params:** `?employeeId=4&departmentId=1&status=PENDING&leaveTypeId=1&startDate=2026-06-01&endDate=2026-06-30&page=1&limit=20`

Tất cả params đều optional. Response shape giống `/me`.

---

## POST /v1/leave-requests — Tạo đơn

### Ví dụ: Nghỉ cả ngày (ANNUAL)
```json
{
  "leaveTypeId": 1,
  "startDate": "2026-06-02",
  "endDate": "2026-06-04",
  "reason": "Nghỉ phép năm"
}
```

### Ví dụ: Nghỉ nửa ngày buổi sáng (HALF_DAY)
```json
{
  "leaveTypeId": 2,
  "startDate": "2026-06-02",
  "endDate": "2026-06-02",
  "halfDayPeriod": "MORNING"
}
```

### Ví dụ: Đi muộn 30 phút (LATE)
```json
{
  "leaveTypeId": 3,
  "startDate": "2026-06-02",
  "endDate": "2026-06-02",
  "lateMinutes": 30,
  "reason": "Kẹt xe"
}
```

### Ví dụ: Về sớm 45 phút (EARLY)
```json
{
  "leaveTypeId": 4,
  "startDate": "2026-06-02",
  "endDate": "2026-06-02",
  "earlyMinutes": 45
}
```

**Response 201:** `ApiSuccess<LeaveRequest>`

**Lỗi có thể gặp:**

| HTTP | Mô tả |
|------|-------|
| 400 | `lateMinutes` / `earlyMinutes` bắt buộc theo code; LATE/EARLY chỉ 1 ngày; `endDate` < `startDate` |
| 400 | `LEAVE_INSUFFICIENT_BALANCE` — hết ngày phép (chỉ với loại phép tuỳ chỉnh có `daysPerYear`, không áp dụng với ANNUAL — ANNUAL tự split P/KL) |
| 400 | `halfDayPeriod` được set nhưng ca ngày đó **không có `breakStartTime`/`breakEndTime`** → *"Ca làm việc của ngày này không hỗ trợ nghỉ nửa ngày vì chưa cấu hình giờ nghỉ trưa"* |
| 400 | `halfDayPeriod` được set nhưng ngày đó **không có ca** (employee thiếu `defaultShift` và không có schedule) → *"Không tìm thấy ca làm việc cho ngày này"* |
| **403** | **Nhân viên không được phép xin loại phép này theo `employmentType`** — xem mục "Employment Policy" bên dưới |
| 409 | `LEAVE_OVERLAP` — đã có đơn PENDING/APPROVED **trùng buổi** (xem §"Overlap semantics" bên dưới) |
| 404 | Loại phép không tồn tại |

### Employment Policy — chặn 403 theo loại nhân viên

Áp dụng cho cả `POST /v1/leave-requests` **và** `POST /v1/leave-requests/preview` (preview cũng throw sớm để tránh FE cho user nhập tiếp rồi mới báo lỗi ở submit).

Rule chốt cứng trong `EmploymentPolicyService`, KHÔNG lấy từ DB — muốn đổi phải deploy code:

| LeaveType `code` | Employment types được xin |
|---|---|
| `ANNUAL` (Phép năm) | `FULL_TIME`, `PART_TIME` |
| `HALF_DAY` (Nghỉ nửa ngày) | `FULL_TIME`, `PART_TIME` |
| `WELFARE` (Chế độ) | `FULL_TIME`, `PART_TIME` |
| `UNPAID`, `LATE`, `EARLY`, loại mới HR tạo | Tất cả 6 loại |

Vi phạm → HTTP **403** với body:
```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "Thực tập sinh không được phép xin loại phép \"Phép năm\"."
  }
}
```

Label trong message = `FULL_TIME → Nhân viên chính thức`, `PROBATION → Thử việc`, `APPRENTICE → Học việc`, `INTERN → Thực tập sinh`, `PART_TIME → Bán thời gian`, `CONTRACTOR → Cộng tác viên`.

**FE nên chủ động lọc dropdown** loại phép theo `employmentType` của user để tránh 403 khi submit (BE là hàng rào cuối, FE có thể dùng bảng rule trên để hide options client-side).

### Overlap semantics (409 CONFLICT)

Overlap **KHÔNG** chặn theo ngày trùng thuần túy — mà theo **buổi (slot AM/PM)**:

| Đơn cũ \ Đơn mới | Full-day | Half-MORNING | Half-AFTERNOON | LATE | EARLY |
|------------------|:--------:|:------------:|:--------------:|:----:|:-----:|
| **Full-day**     | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Half-MORNING** | ❌ | ❌ | ✅ | ❌ | ✅ |
| **Half-AFTERNOON**| ❌ | ✅ | ❌ | ✅ | ❌ |
| **LATE**         | ❌ | ❌ | ✅ | ❌ | ✅ |
| **EARLY**        | ❌ | ✅ | ❌ | ✅ | ❌ |

Ví dụ cho phép (✅):
- `LATE` sáng 16/07 + `EARLY` chiều 16/07 — 2 slot khác nhau
- Half-MORNING (nghỉ sáng) 16/07 + `EARLY` (về sớm chiều) 16/07

Ví dụ chặn (❌):
- 2 `LATE` cùng ngày (không thể đi muộn 2 lần)
- Full-day 15–17/07 + `LATE` 16/07

Message 409 sẽ nêu rõ loại phép, buổi, và khoảng ngày của đơn cũ để user hiểu:
```json
{
  "success": false,
  "error": {
    "code": "CONFLICT",
    "message": "Bạn đã có đơn \"Phép năm\" đã được duyệt ngày 2026-07-16 (buổi sáng) trùng buổi với đơn này."
  }
}
```

Chi tiết đầy đủ tại [`docs/leave-request-rules.md`](../leave-request-rules.md).

---

## PATCH /v1/leave-requests/:id/approve

Không cần body. Chỉ `HR`, `ADMIN`, `MANAGER` gọi được.

Nếu leaveType có `daysPerYear` (ANNUAL) → backend tự trừ `usedDays` trong `leave_balances` bằng transaction.

Nếu `halfDayPeriod` được set → backend tự tạo `EffectiveShiftOverride` cho ngày đó.

**Response 200:** `ApiSuccess<LeaveRequest>` (status = `APPROVED`)

**400** nếu đơn không ở PENDING:
```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Chỉ có thể duyệt đơn đang chờ xử lý" } }
```

---

## PATCH /v1/leave-requests/:id/reject

**Request body:**
```json
{ "rejectNote": "Không đủ nhân sự trong thời gian này" }
```

**Response 200:** `ApiSuccess<LeaveRequest>` (status = `REJECTED`)

---

## PATCH /v1/leave-requests/:id/payroll-split — Chỉnh tay P/KL (HR/Admin)

Ghi đè `paidDays` / `unpaidDays` / `leaveCode` của một đơn **đã duyệt**.

Dùng khi kết quả tính tự động không đúng. Trường hợp thực tế: hệ thống chỉ có dữ liệu
nghỉ phép từ cuối tháng 5/2026, nên `accruedDays` trên sổ quỹ chưa phản ánh đủ lịch sử —
`LeaveSplitService` cắt đơn thành `KL` trong khi HR biết nhân sự vẫn còn phép.

**Request body:**
```json
{
  "leaveCode": "P",
  "note": "HR xác nhận nhân sự còn phép năm, số dư trên hệ thống chưa cập nhật"
}
```

| Field | Ràng buộc |
|---|---|
| `leaveCode` | **Bắt buộc**, một trong `P` / `KL` / `P+KL` |
| `paidDays` | Chỉ dùng khi `leaveCode = "P+KL"`; phải > 0 và < `totalDays` của đơn |
| `note` | **Bắt buộc**, tối thiểu 10 ký tự — thao tác ảnh hưởng công lương nên cần dấu vết |

Bạn chọn **ký hiệu**, hệ thống suy ra số ngày:

| `leaveCode` | `paidDays` | `unpaidDays` |
|---|---|---|
| `P` | = `totalDays` | 0 |
| `KL` | 0 | = `totalDays` |
| `P+KL` | lấy từ body | `totalDays − paidDays` |

Không nhận `paidDays`/`unpaidDays` trực tiếp cho `P` và `KL` — làm vậy sẽ có lúc badge nói
một đằng, tiền trả một nẻo.

> **Ký hiệu trong bảng công KHÔNG đọc cột `leaveCode`.** Nó suy từ `paidDays`. Cột
> `leaveCode` chỉ là badge trên danh sách đơn. Đó là lý do endpoint này nhận ký hiệu rồi
> quy ra số, chứ không ghi thẳng ký hiệu — ghi thẳng thì bảng công không đổi gì cả.

**Response 200:** `ApiSuccess<LeaveRequest>` với giá trị mới.

### Ba điều cần biết trước khi dùng

**Không đụng tới `usedDays` của quỹ.** Sổ quỹ cập nhật riêng qua
`POST /v1/leave-balances/recalculate`, hoặc HR tự sửa. Sau khi chỉnh tay, số dư phép của
nhân sự sẽ không khớp với phần lương đã trả cho tới khi đồng bộ lại.

**Sẽ bị ghi đè nếu chạy lại `recalculate-requests`.** Endpoint đó tính lại toàn bộ đơn từ
`accruedDays`, không biết đơn nào đã được chỉnh tay. Nếu sau này chạy nó cho cùng nhân sự
và cùng tháng, giá trị chỉnh tay quay về giá trị tự động. Chỉ chạy lại sau khi số dư quỹ
đã được sửa cho đúng.

**Mọi lần chỉnh đều ghi log** dưới action `leave_request.override_payroll_split`, kèm
`before` / `after` / `note`. Tra qua `GET /v1/system-logs?action=leave_request.override_payroll_split`.

---

## PATCH /v1/leave-requests/:id/cancel — Thu hồi

Không cần body. Chỉ chính chủ (EMPLOYEE owner) gọi được.

- Set status → `CANCELLED`
- Stamp `approvedAt` + `approvedById` để timeline hiển thị
- Không hoàn trả `leaveBalance` (đơn PENDING chưa bị trừ)

**Response 200:** `ApiSuccess<LeaveRequest>` (status = `CANCELLED`)

---

## DELETE /v1/leave-requests/:id — Xóa hẳn

Không cần body. Chỉ chính chủ gọi được. Chỉ xóa được khi `status === PENDING`.

**Response 204 No Content**

**400** nếu không phải PENDING:
```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Chỉ được xóa đơn đang chờ duyệt" } }
```

---

## Composable — useLeaveRequests

```typescript
// composables/useLeaveRequests.ts
import type {
  LeaveRequest,
  CreateLeaveRequestDto,
  RejectLeaveRequestDto,
  QueryLeaveRequestParams,
} from '~/types/leave.types';

export function useLeaveRequests() {
  const { get, list, post, patch, del } = useFetch();

  /** EMPLOYEE: lấy đơn của bản thân */
  const fetchMyRequests = (params?: QueryLeaveRequestParams) =>
    list<LeaveRequest>('/v1/leave-requests/me', { params });

  /** HR/Admin/Manager: lấy toàn bộ đơn */
  const fetchAllRequests = (params?: QueryLeaveRequestParams) =>
    list<LeaveRequest>('/v1/leave-requests', { params });

  /** EMPLOYEE: tạo đơn mới */
  const submitRequest = (dto: CreateLeaveRequestDto) =>
    post<LeaveRequest>('/v1/leave-requests', dto);

  /**
   * Duyệt đơn — 403 nếu user không phải assignedApprover và không có role HR/ADMIN.
   * MANAGER chỉ duyệt được đơn mà mình là assignedApprover; HR/ADMIN bypass check này.
   */
  const approveRequest = (id: number) =>
    patch<LeaveRequest>(`/v1/leave-requests/${id}/approve`);

  /**
   * Từ chối đơn — cùng điều kiện quyền với approveRequest.
   */
  const rejectRequest = (id: number, dto: RejectLeaveRequestDto) =>
    patch<LeaveRequest>(`/v1/leave-requests/${id}/reject`, dto);

  /** EMPLOYEE (chính chủ): thu hồi → CANCELLED, giữ lịch sử */
  const revokeRequest = (id: number) =>
    patch<LeaveRequest>(`/v1/leave-requests/${id}/cancel`);

  /** EMPLOYEE (chính chủ): xóa hẳn khỏi DB */
  const removeRequest = (id: number) =>
    del(`/v1/leave-requests/${id}`);

  return {
    fetchMyRequests,
    fetchAllRequests,
    submitRequest,
    approveRequest,
    rejectRequest,
    revokeRequest,
    removeRequest,
  };
}
```

---

## Edge cases

| Tình huống | Kết quả |
|---|---|
| EMPLOYEE gọi `GET /leave-requests` (không phải `/me`) | 403 Forbidden |
| Tạo đơn LATE mà không truyền `lateMinutes` | 400 Bad Request |
| Tạo đơn LATE với `startDate !== endDate` | 400 Bad Request |
| `halfDayPeriod` được set nhưng `startDate !== endDate` | 400 Bad Request |
| Đơn ANNUAL với leaveType.daysPerYear=null (không giới hạn) | Không kiểm tra balance, tạo được |
| Thu hồi đơn đã APPROVED | 400 — chỉ được thu hồi PENDING |
| Xóa đơn đã CANCELLED | 400 — chỉ được xóa PENDING |
| Trùng buổi với đơn đã APPROVED | 409 CONFLICT (kiểm tra theo slot AM/PM — xem bảng ma trận ở trên) |
| Trùng ngày nhưng **khác buổi** (VD LATE + EARLY) | Cho phép — không conflict |
| Trùng ngày với đơn đã CANCELLED / REJECTED | Cho phép (đã huỷ không còn chiếm slot) |
| Half-day với ca `breakStartTime === null` (ca linh hoạt, ca đêm) | 400 — ca không hỗ trợ nghỉ nửa ngày |
| employee không có manager + dept không có manager | Đơn tạo được, `assignedApprover = null`, email gửi cho tất cả HR/ADMIN |
| manager bị INACTIVE | Server bỏ qua line manager, fallback sang trưởng phòng hoặc HR |
| trưởng phòng tự xin nghỉ | Server dùng `managerId` của trưởng phòng đó (leo lên cấp trên) |
| HR duyệt thay manager | Hợp lệ — role HR/ADMIN bypass `assignedApprover` check |
| ANNUAL với balance = 0 | `leaveCode = 'KL'`, `paidDays = 0` — đơn vẫn được tạo, không báo lỗi |
| ANNUAL với balance < totalDays | `leaveCode = 'P+KL'`, split tự động theo số dư còn lại |
| UNPAID | `leaveCode = 'KL'`, `paidDays = 0`, không check balance |
| Khi approve đơn ANNUAL | Backend trừ `paidDays` vào `usedDays`, không phải `totalDays` |
