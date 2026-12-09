# Bridge Docs — Chấm công (`/v1/attendance`)

> Đọc [api-response-envelope.md](./api-response-envelope.md) trước nếu chưa rõ cách response được bọc trong `{ success, data }`.  
> Xem [attendance-overview.md](./attendance-overview.md) để hiểu big picture.

---

## Endpoints

| Method | Path | Ai được gọi | Ghi chú |
|--------|------|-------------|---------|
| POST | `/v1/attendance/check-in` | `EMPLOYEE`, **chỉ app điện thoại** | Multipart — ảnh selfie + GPS. Gọi từ trình duyệt → 403 `ATTENDANCE_APP_ONLY` |
| POST | `/v1/attendance/check-out` | `EMPLOYEE`, **chỉ app điện thoại** | Multipart — ảnh selfie. Gọi từ trình duyệt → 403 `ATTENDANCE_APP_ONLY` |
| GET | `/v1/attendance/check-attendance` | `EMPLOYEE` | Kiểm tra GPS + ca trước khi check-in |
| GET | `/v1/attendance/me/stats` | `EMPLOYEE` | Thống kê chấm công theo tháng |
| GET | `/v1/attendance/photo-url` | Mọi user đã đăng nhập, chỉ với ảnh của bản ghi mình được xem | Presigned URL ảnh check-in/check-out từ S3 |
| GET | `/v1/attendance/today-info` | `EMPLOYEE` | Thông tin hôm nay: ca, địa điểm, bản ghi |
| GET | `/v1/attendance/statuses` | Mọi user đã đăng nhập | Danh sách trạng thái chấm công kèm nhãn tiếng Việt |
| GET | `/v1/attendance/me` | `EMPLOYEE` | Lịch sử chấm công cá nhân (có phân trang) |
| GET | `/v1/attendance` | `ADMIN`, `HR`, `MANAGER`, `CHIEF` | Toàn bộ chấm công (có phân trang + filter) |
| PATCH | `/v1/attendance/:id` | `ADMIN`, `HR` | Chỉnh sửa thủ công bản ghi |
| GET | `/v1/attendance/face/settings` | Mọi user đã đăng nhập | Công ty có bật chấm công bằng khuôn mặt không |
| PUT | `/v1/attendance/face/settings` | Quyền `attendance:face:setting` (mặc định chỉ ADMIN) | Bật hoặc tắt cho cả công ty |
| GET | `/v1/attendance/face/me` | Mọi user đã đăng nhập | Khuôn mặt của tôi: đã đăng ký chưa, ảnh, số lượt thử còn lại |
| POST | `/v1/attendance/face/me` | Mọi user đã đăng nhập | Tự đăng ký khuôn mặt lần đầu (multipart `photo` + `consent`) |
| GET | `/v1/attendance/face/employees` | Quyền `attendance:face:manage` (HR) | Nhân viên đang làm và ngày đăng ký khuôn mặt |
| GET | `/v1/attendance/face/employees/:employeeId` | Quyền `attendance:face:manage` | Khuôn mặt của một nhân viên (ảnh đã ký) |
| DELETE | `/v1/attendance/face/employees/:employeeId` | Quyền `attendance:face:manage` | Xoá hẳn để nhân viên đăng ký lại |

> Mục [Chấm công bằng khuôn mặt](#chấm-công-bằng-khuôn-mặt-23112026) ở cuối file mô tả luồng màn hình và mã lỗi.

> **Lưu ý thứ tự route:** `/attendance/check-attendance`, `/attendance/me/stats`, `/attendance/photo-url`, `/attendance/today-info`, `/attendance/me` đều được khai báo **trước** `/attendance/:id` trong controller.

---

## TypeScript Types

```typescript
// types/attendance.types.ts
export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'HALF_DAY' | 'ON_LEAVE' | 'HOLIDAY';

export interface AttendanceLocationDto {
  id: number;
  name: string;
}

export interface AttendanceShiftDto {
  id: number;
  name: string;
  checkInTime: string;    // "HH:mm" — giờ bắt đầu ca gốc (UTC)
  checkOutTime: string;   // "HH:mm" — giờ kết thúc ca gốc (UTC)
}

export interface AttendanceEmployeeDto {
  id: number;
  fullName: string;
  employeeCode: string;
}

export type AttendanceWorkType = 'OFFLINE' | 'ONLINE_APPROVED' | 'ONLINE_T7' | null;

export interface AttendanceViolationRef {
  id: number;
  type: 'FORGOT_CHECKIN' | 'LATE' | 'EARLY';
  typeLabel: string;  // "Quên chấm công" | "Đi muộn" | "Về sớm"
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reason: string;
  createdAt: string;  // ISO 8601
}

export interface AttendanceRecordDetail {
  id: number;
  date: string;                      // "YYYY-MM-DD"
  checkInAt: string | null;          // ISO 8601 full datetime
  checkOutAt: string | null;         // ISO 8601 full datetime
  checkInPhotoUrl: string | null;    // S3 URL ảnh selfie check-in (dùng /photo-url để lấy presigned)
  checkOutPhotoUrl: string | null;   // S3 URL ảnh selfie check-out
  checkInFaceResult: AttendanceFaceResult | null;  // null = lúc chấm công ty đang tắt nhận diện khuôn mặt
  checkInFaceResultLabel: string | null;           // "Khớp" | "Không khớp, nhân viên vẫn xác nhận"
  checkInFaceScore: number | null;                 // độ giống 0..1, từ 0,363 là khớp; null khi không thấy mặt
  checkOutFaceResult: AttendanceFaceResult | null;
  checkOutFaceResultLabel: string | null;
  checkOutFaceScore: number | null;
  isLocked: boolean;                 // true = bị lock, không tự sửa được
  lockReason: string | null;         // "AUTO_MIDNIGHT" | "HR_LOCKED"
  missingType: string | null;        // "MISSING_CHECKOUT" | "MISSING_CHECKIN"
  lateMinutes: number;
  earlyMinutes: number;
  status: AttendanceStatus;
  isManual: boolean;                 // true nếu HR chỉnh sửa thủ công
  note: string | null;
  workType: AttendanceWorkType;      // null = offline bình thường; 'ONLINE_APPROVED' = WFH được duyệt
  distance: number | null;           // khoảng cách GPS khi check-in (mét). null nếu: isManual, hoặc shift.requiresLocationCheck=false
  effectiveStart: string | null;     // ISO 8601 epoch-based — xem ghi chú ⚠️ bên dưới
  effectiveEnd: string | null;       // ISO 8601 epoch-based — xem ghi chú ⚠️ bên dưới
  isHalfDay: boolean;                // true nếu ngày này có EffectiveShiftOverride
  location: AttendanceLocationDto | null;
  shift: AttendanceShiftDto | null;
  employee: AttendanceEmployeeDto | null;
  violationRequests: AttendanceViolationRef[];  // danh sách đơn vi phạm liên quan bản ghi này
}

export interface TimeWindowDto {
  from: string;  // "HH:MM" — giờ bắt đầu window (giờ Việt Nam)
  to: string;    // "HH:MM" — giờ kết thúc window (giờ Việt Nam)
}

// GET /attendance/check-attendance
export interface CheckAttendanceResponseDto {
  id: number | null;             // ID địa điểm. null nếu ca remote (requiresLocationCheck=false) và nhân viên không gán vị trí
  name: string | null;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number | null;
  distance: number | null;       // khoảng cách (mét). null khi remote + không có vị trí
  isInRange: boolean;            // true nếu distance <= radius. **Luôn true** nếu ca remote (requiresLocationCheck=false)
  isAvailableShift: boolean;     // true nếu có ca hôm nay
  canCheckIn: boolean;           // validation tổng hợp (GPS nếu cần + time window + chưa check-in + chưa lock)
  canCheckOut: boolean;          // validation tổng hợp (GPS nếu cần + time window + chưa check-out + chưa lock)
  requiresLocationCheck: boolean; // false → FE bỏ qua isInRange/distance để gate UI, không xin GPS permission
  checkInWindow: TimeWindowDto | null;
  checkOutWindow: TimeWindowDto | null;
  faceRequired: boolean;         // công ty đang bật chấm công bằng khuôn mặt
  faceRegistered: boolean;       // faceRequired=true mà false → đưa sang bước đăng ký trước khi mở camera chấm công
  faceAttemptsLeft: number;      // số lần còn được thử lại khi không khớp trong hôm nay (0..5)
}

// MATCHED = khớp; CONFIRMED_MISMATCH = máy báo không khớp nhưng nhân viên bấm "Vẫn xác nhận"
export type AttendanceFaceResult = 'MATCHED' | 'CONFIRMED_MISMATCH';

// GET /attendance/me/stats
export interface AttendanceStatsResponseDto {
  year: number;
  month: number;
  workedDays: number;         // số ngày đã chấm công (PRESENT + LATE)
  totalWorkingDays: number;   // tổng số ngày làm việc trong tháng (trừ T7/CN/lễ)
  remainingDays: number;      // totalWorkingDays - workedDays
  onTimeDays: number;         // số ngày đúng giờ (PRESENT)
  onTimeRate: number;         // % đúng giờ = onTimeDays / workedDays * 100
  lateTimes: number;          // số lần đi muộn
  annualLeaveBalance: number; // số ngày phép năm còn lại
  annualLeaveUsed: number;    // số ngày phép năm đã dùng
}

// GET /attendance/today-info
export interface TodayShiftDto {
  id: number;
  name: string;
  checkInTime: string;            // "HH:mm" UTC
  checkOutTime: string;           // "HH:mm" UTC
  isOnline: boolean;              // true → ca online tự ghi PRESENT, FE ẩn nút check-in
  requiresLocationCheck: boolean; // false → FE bỏ qua xin GPS permission, gửi check-in không cần lat/long thật
  requireCheckIn: boolean;        // false → FE ẩn nút check-in (ca chỉ check-out)
  requireCheckOut: boolean;       // false → FE ẩn nút check-out (ca chỉ check-in)
}

export interface TodayLocationDto {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

export interface TodayRecordDto {
  id: number;
  checkInAt: string | null;   // ISO 8601
  checkOutAt: string | null;  // ISO 8601
  status: AttendanceStatus;
  isLocked: boolean;
}

export interface TodayInfoResponseDto {
  date: string;              // "YYYY-MM-DD"
  isHoliday: boolean;        // true nếu ngày lễ
  hasShift: boolean;         // true nếu có ca hôm nay
  shift: TodayShiftDto | null;
  locations: TodayLocationDto[];
  todayRecord: TodayRecordDto | null;  // null nếu chưa check-in
}

// Query params
export interface AttendanceStatsQueryParams {
  year: number;    // bắt buộc, >= 2020
  month: number;   // bắt buộc, 1–12
}

export interface CheckAttendanceQueryParams {
  latitude: number;   // bắt buộc
  longitude: number;  // bắt buộc
}

// POST /check-in — multipart/form-data (không phải JSON)
// Dùng FormData: append('photo', file), append('latitude', '21.0285'), append('longitude', '105.8542')

// PATCH /:id request body
export interface ManualEditAttendanceDto {
  checkInAt?: string;   // ISO 8601
  checkOutAt?: string;  // ISO 8601
  note?: string;
}

// Query params cho GET /me và GET /
export interface QueryAttendanceParams {
  pagination?: boolean; // default true — false = trả toàn bộ bản ghi, bỏ qua phân trang (chỉ áp dụng cho GET /me)
  page?: number;         // default 1
  limit?: number;        // default 20, max 100
  date?: string;         // "YYYY-MM-DD" — lọc đúng ngày
  startDate?: string;    // "YYYY-MM-DD"
  endDate?: string;      // "YYYY-MM-DD"
  employeeId?: number;
  departmentId?: number;
  status?: AttendanceStatus;
  faceResult?: AttendanceFaceResult; // chỉ GET /attendance: bản ghi có check-in HOẶC check-out mang kết quả này
}
```

> **Check-in và check-out đều là `multipart/form-data`.** Không set `Content-Type` khi dùng `FormData` — để browser tự set boundary.

### ⚠️ Quan trọng: `effectiveStart` và `effectiveEnd`

`effectiveStart`/`effectiveEnd` là giờ **thực tế** khi nhân viên có nửa ngày phép. Chúng được lưu dạng `TIME WITHOUT TIME ZONE` trong PostgreSQL (`@db.Time`) và trả về dưới dạng **ISO 8601 epoch-based** — tức là phần date luôn là `1970-01-01`, chỉ phần giờ là có nghĩa.

```typescript
// ✅ Đúng — dùng getUTCHours() / getUTCMinutes()
const start = new Date(record.effectiveStart!);
const hour = start.getUTCHours();    // ví dụ: 12 (12:00 trưa UTC)
const min  = start.getUTCMinutes();  // ví dụ: 0
const display = `${String(hour).padStart(2,'0')}:${String(min).padStart(2,'0')}`; // "12:00"

// ❌ Sai — getHours() phụ thuộc timezone của browser
const hour = new Date(record.effectiveStart!).getHours(); // kết quả sai nếu browser không ở UTC
```

| Field | Ví dụ giá trị | Ý nghĩa |
|-------|---------------|---------|
| `effectiveStart` | `"1970-01-01T12:00:00.000Z"` | Bắt đầu làm lúc 12:00 UTC (nghỉ sáng → làm từ trưa) |
| `effectiveEnd` | `"1970-01-01T17:00:00.000Z"` | Kết thúc lúc 17:00 UTC |
| `shift.checkInTime` | `"08:00"` | Giờ vào ca gốc — không thay đổi dù có nửa ngày phép |

Khi `isHalfDay: true`, dùng `effectiveStart`/`effectiveEnd` để hiển thị "Ca rút gọn" thay vì `shift.checkInTime`/`shift.checkOutTime`.

---

## Chấm công vào, ra chỉ trên app điện thoại (09/12/2026)

- Web **không còn** màn Check-in / Check-out: bỏ mục menu, mở `/attendance/check-in` thì chuyển về "Chấm công của tôi"
  (`/attendance/my`). Các màn xem (`GET /attendance/me`, `today-info`, `check-attendance`, `me/stats`) giữ nguyên.
- `POST /attendance/check-in`, `POST /attendance/check-out` từ chối request có header `Origin`, `Sec-Fetch-Mode` hoặc
  `Sec-Fetch-Site` (trình duyệt luôn gửi, JavaScript không gỡ được) → 403
  `{ code: "ATTENDANCE_APP_ONLY", message: "Chấm công vào, ra chỉ làm trên app điện thoại. Bạn mở app HR System để chấm công." }`.
  Lần bị chặn không tính vào giới hạn 5 lần mỗi ngày.
- **Mobile không phải sửa gì**: HTTP client gốc của Dart (`Dart/x (dart:io)`) không gửi các header này. Nếu sau này app
  chuyển sang thư viện HTTP tự gắn `Origin` (hoặc chạy bản Flutter web) thì sẽ bị chặn, phải báo BE.
- Giới hạn: gọi thẳng API bằng công cụ ngoài trình duyệt (curl, Postman) kèm token thì vẫn qua, vì app chưa có chữ ký
  thiết bị.

## Flow check-in từ góc nhìn frontend

```
Mobile lấy GPS + chụp ảnh selfie
    │
    ├─ Khuyến nghị: kiểm tra accuracy < 100m trước khi gửi
    │   (server không validate accuracy — chỉ validate vị trí và bán kính)
    │
    ▼
POST /v1/attendance/check-in  (multipart/form-data)
  photo     = <File JPG/PNG ≤ 5MB>
  latitude  = 21.0285
  longitude = 105.8542
    │
    ├─ 400 "Ảnh check-in là bắt buộc"
    ├─ 400 "Chỉ chấp nhận ảnh JPG hoặc PNG"
    ├─ 400 "Ảnh không được vượt quá 5MB"
    ├─ 400 "Vị trí hiện tại không nằm trong bán kính địa điểm chấm công được phép"
    ├─ 400 "Không có ca làm việc hôm nay"
    ├─ 400 "Chưa đến giờ chấm công" | "Đã hết giờ check-in. Vui lòng tạo phiếu giải trình"
    ├─ 400 "Ca làm việc hôm nay không yêu cầu check-in" (ca có requireCheckIn=false)
    ├─ 400 "Bản ghi chấm công đã bị khóa. Vui lòng tạo đơn bù công."
    ├─ 400 "Đã check-out, không thể check-in lại trong ngày."
    │       (check-in lần 2 sau khi đã check-out)
    ├─ 400 FACE_NOT_REGISTERED | FACE_NOT_MATCHED | FACE_NOT_DETECTED | FACE_ATTEMPTS_EXCEEDED
    │       (chỉ khi công ty bật nhận diện khuôn mặt, xem mục cuối file)
    ├─ 503 FACE_ENGINE_UNAVAILABLE (máy chủ thiếu mô hình khuôn mặt)
    │
    └─ 201 Created → AttendanceRecordDetail
    │       (check-in mới hoặc overwrite check-in cũ nếu vẫn trong window)
           ├─ isHalfDay: false → hiển thị ca bình thường
           └─ isHalfDay: true  → hiển thị "Ca rút gọn" (getUTCHours())
```

---

## POST /v1/attendance/check-in — Check-in

**Content-Type:** `multipart/form-data`

| Field | Type | Bắt buộc | Mô tả |
|-------|------|----------|-------|
| `photo` | File | ✓ | Ảnh selfie, JPG hoặc PNG, tối đa 5MB |
| `latitude` | number | ✓ | Vĩ độ GPS |
| `longitude` | number | ✓ | Kinh độ GPS |
| `confirmFaceMismatch` | boolean | — | `true` khi nhân viên bấm "Vẫn xác nhận" sau lỗi khuôn mặt (xem mục khuôn mặt) |

**Response 201 — check-in thành công:**
```json
{
  "success": true,
  "data": {
    "id": 101,
    "date": "2026-05-18",
    "checkInAt": "2026-05-18T08:05:00.000Z",
    "checkOutAt": null,
    "checkInPhotoUrl": "https://bucket.s3.ap-southeast-1.amazonaws.com/attendance/check-in/2026/05/18/uuid.jpg",
    "checkOutPhotoUrl": null,
    "isLocked": false,
    "lockReason": null,
    "missingType": null,
    "lateMinutes": 5,
    "earlyMinutes": 0,
    "status": "LATE",
    "isManual": false,
    "note": null,
    "distance": 42,
    "effectiveStart": null,
    "effectiveEnd": null,
    "isHalfDay": false,
    "location": { "id": 1, "name": "Văn phòng Hà Nội" },
    "shift": { "id": 1, "name": "Ca sáng", "checkInTime": "08:00", "checkOutTime": "17:00" },
    "employee": { "id": 4, "fullName": "Nguyễn Văn An", "employeeCode": "EMP004" }
  }
}
```

**Response 201 — `isHalfDay: true` (nghỉ sáng):** Giống trên nhưng `effectiveStart: "1970-01-01T12:00:00.000Z"`, `effectiveEnd: "1970-01-01T17:00:00.000Z"`, `isHalfDay: true`.

> `shift.checkInTime` vẫn là `"08:00"` — giờ ca gốc, không đổi dù có nửa ngày phép.

**Response 400 — bản ghi bị lock:**
```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Bản ghi chấm công đã bị khóa. Vui lòng tạo đơn bù công." } }
```

**Response 400 — đã check-out, không thể check-in lại:**
```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Đã check-out, không thể check-in lại trong ngày." } }
```

> **Overwrite check-in trong window:** Nếu nhân viên đã check-in nhưng chưa check-out và vẫn trong khung giờ hợp lệ (`checkInWindow`), check-in mới sẽ **ghi đè** bản ghi cũ (cập nhật ảnh, thời gian, `lateMinutes`). Server không trả 409 trong trường hợp này.

---

## POST /v1/attendance/check-out — Check-out

**Content-Type:** `multipart/form-data`

| Field | Type | Bắt buộc | Mô tả |
|-------|------|----------|-------|
| `photo` | File | ✓ | Ảnh selfie, JPG hoặc PNG, tối đa 5MB |
| `latitude` | number | ✓ | Vĩ độ GPS hiện tại |
| `longitude` | number | ✓ | Kinh độ GPS hiện tại |
| `confirmFaceMismatch` | boolean | — | `true` khi nhân viên bấm "Vẫn xác nhận" sau lỗi khuôn mặt (xem mục khuôn mặt) |

Server lấy `checkOutAt = thời điểm nhận request`.

**Response 200:** `ApiSuccess<AttendanceRecordDetail>` (shape giống check-in, `checkOutAt` và `checkOutPhotoUrl` được điền)

**400** nếu chưa check-in:
```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Chưa check-in" } }
```

**400** nếu đã check-out rồi:
```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Đã check-out rồi" } }
```

**400** nếu ngoài khung giờ check-out (mặc định 60p trước → 60p sau giờ tan ca):
```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Chưa đến giờ check-out. Sớm nhất có thể check-out lúc HH:MM." } }
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Đã quá giờ check-out (sau HH:MM). Vui lòng tạo phiếu giải trình." } }
```

**400** nếu ca không yêu cầu check-out (`requireCheckOut: false`):
```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Ca làm việc hôm nay không yêu cầu check-out" } }
```

**400** nếu bản ghi bị lock:
```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "Bản ghi chấm công đã bị khóa. Vui lòng tạo đơn bù công." } }
```

---

## GET /v1/attendance/me — Lịch sử cá nhân

**Query params:** `?page=1&limit=20&startDate=2026-05-01&endDate=2026-05-31&status=LATE`

Truyền `?pagination=false` để lấy toàn bộ bản ghi (không phân trang). Khi đó response không có `meta`:
```json
{ "success": true, "data": [...] }
```

**Response mặc định (có phân trang):** `ApiPaginated<AttendanceRecordDetail>`

---

## GET /v1/attendance/statuses — Danh sách trạng thái

Trả về tất cả các giá trị `AttendanceStatus` kèm nhãn tiếng Việt. Dùng để render dropdown filter.

**Response 200:**
```json
{
  "success": true,
  "data": [
    { "value": "PRESENT",  "label": "Có mặt" },
    { "value": "ABSENT",   "label": "Vắng mặt" },
    { "value": "LATE",     "label": "Đi muộn" },
    { "value": "HALF_DAY", "label": "Nửa ngày" },
    { "value": "ON_LEAVE", "label": "Nghỉ phép" },
    { "value": "HOLIDAY",  "label": "Ngày nghỉ lễ" }
  ]
}
```

**TypeScript type:**
```typescript
export interface AttendanceStatusItem {
  value: AttendanceStatus;
  label: string;
}
```

---

## GET /v1/attendance — Toàn bộ (HR/Admin)

Chỉ `ADMIN` và `HR` được gọi.

**Query params:** `?page=1&limit=20&employeeId=4&departmentId=1&startDate=2026-05-01&endDate=2026-05-31&status=LATE`

**Response:** `ApiPaginated<AttendanceRecordDetail>` — shape giống `/me`

---

## PATCH /v1/attendance/:id — Chỉnh sửa thủ công

Dành cho HR/Admin. Bản ghi sau khi sửa có `isManual: true`, `isLocked: false` (tự động unlock), `distance: null`.

**Request body:**
```json
{
  "checkInAt": "2026-05-18T08:05:00.000Z",
  "checkOutAt": "2026-05-18T17:30:00.000Z",
  "note": "Nhân viên quên check-in, đã xác nhận qua email"
}
```

Tất cả fields đều optional — có thể chỉ cập nhật `checkOutAt` nếu muốn.

**Response 200:** `ApiSuccess<AttendanceRecordDetail>`

**404** nếu bản ghi không tồn tại:
```json
{ "success": false, "error": { "code": "NOT_FOUND", "message": "Bản ghi chấm công không tồn tại" } }
```

---

## Composable — useAttendance

```typescript
// composables/useAttendance.ts
import type {
  AttendanceRecordDetail,
  ManualEditAttendanceDto,
  QueryAttendanceParams,
} from '~/types/attendance.types';
import type { ApiPaginated } from '~/types/api.types';

export function useAttendance() {
  const { get, patch } = useFetch();

  // check-in: multipart/form-data — không set Content-Type thủ công
  const checkIn = (params: { latitude: number; longitude: number }, photo: File) => {
    const form = new FormData();
    form.append('photo', photo);
    form.append('latitude', String(params.latitude));
    form.append('longitude', String(params.longitude));
    return fetch('/v1/attendance/check-in', { method: 'POST', body: form });
  };

  // check-out: multipart/form-data
  const checkOut = (photo: File) => {
    const form = new FormData();
    form.append('photo', photo);
    return fetch('/v1/attendance/check-out', { method: 'POST', body: form });
  };

  const checkAttendance = (params: CheckAttendanceQueryParams) =>
    get<CheckAttendanceResponseDto | null>('/v1/attendance/check-attendance', { params });

  const fetchMyStats = (params: AttendanceStatsQueryParams) =>
    get<AttendanceStatsResponseDto>('/v1/attendance/me/stats', { params });

  const getPhotoUrl = (fileUrl: string) =>
    get<{ presignedUrl: string }>('/v1/attendance/photo-url', { params: { fileUrl } });

  const fetchTodayInfo = () =>
    get<TodayInfoResponseDto>('/v1/attendance/today-info');

  const fetchMyHistory = (params?: QueryAttendanceParams) =>
    get<ApiPaginated<AttendanceRecordDetail>>('/v1/attendance/me', { params });

  const fetchAll = (params?: QueryAttendanceParams) =>
    get<ApiPaginated<AttendanceRecordDetail>>('/v1/attendance', { params });

  const manualEdit = (id: number, dto: ManualEditAttendanceDto) =>
    patch<AttendanceRecordDetail>(`/v1/attendance/${id}`, dto);

  const fetchStatuses = () =>
    get<AttendanceStatusItem[]>('/v1/attendance/statuses');

  return {
    checkIn, checkOut,
    checkAttendance,
    fetchMyStats,
    getPhotoUrl,
    fetchTodayInfo,
    fetchMyHistory, fetchAll, manualEdit,
    fetchStatuses,
  };
}
```

---

## GET /v1/attendance/check-attendance — Kiểm tra GPS trước khi check-in

Dùng để kiểm tra xem nhân viên có đang trong bán kính địa điểm được phép chấm công không, và có ca đang hoạt động không. **Không tạo bản ghi — chỉ đọc.** Gọi trước khi hiện nút "Check-in" để cung cấp feedback tức thì.

**Query params:** `?latitude=21.0285&longitude=105.8542`

**Response 200:** `ApiSuccess<CheckAttendanceResponseDto | null>`
- Trả về `null` nếu không có địa điểm nào được cấu hình.

```json
{
  "success": true,
  "data": {
    "id": 1,
    "name": "Văn phòng Hà Nội",
    "latitude": 21.0285,
    "longitude": 105.8542,
    "radiusMeters": 100,
    "distance": 42,
    "isInRange": true,
    "isAvailableShift": true,
    "canCheckIn": true,
    "canCheckOut": false,
    "checkInWindow": { "from": "07:30", "to": "09:30" },
    "checkOutWindow": { "from": "16:00", "to": "18:00" }
  }
}
```

> `checkInWindow` / `checkOutWindow` luôn được trả về khi có ca (kể cả khi `canCheckIn`/`canCheckOut` là `false`) — dùng để hiển thị thông báo "Check-in từ HH:MM đến HH:MM" trước khi nhân viên vào window.

**Pattern dùng trên mobile:**
```typescript
// Kiểm tra trước khi enable nút check-in
const status = await checkAttendance({ latitude, longitude });
if (!status) {
  showError('Chưa cấu hình địa điểm chấm công');
} else if (!status.isInRange) {
  showError(`Bạn đang cách ${status.distance}m — vượt quá ${status.radiusMeters}m cho phép`);
} else if (status.canCheckIn) {
  enableCheckInButton();
  if (status.checkInWindow) {
    showInfo(`Khung giờ check-in: ${status.checkInWindow.from} – ${status.checkInWindow.to}`);
  }
} else if (status.canCheckOut) {
  enableCheckOutButton();
} else if (status.checkInWindow) {
  showInfo(`Check-in mở lúc ${status.checkInWindow.from}`);
} else {
  showError('Ngoài khung giờ ca làm việc');
}
```

---

## GET /v1/attendance/me/stats — Thống kê chấm công

**Query params:** `?year=2026&month=5` (cả hai bắt buộc)

**Response 200:** `ApiSuccess<AttendanceStatsResponseDto>`

```json
{
  "success": true,
  "data": {
    "year": 2026,
    "month": 5,
    "workedDays": 18,
    "totalWorkingDays": 22,
    "remainingDays": 4,
    "onTimeDays": 15,
    "onTimeRate": 83.33,
    "lateTimes": 3,
    "annualLeaveBalance": 9,
    "annualLeaveUsed": 3
  }
}
```

| Field | Ý nghĩa |
|-------|---------|
| `workedDays` | Số ngày PRESENT + LATE trong tháng |
| `totalWorkingDays` | Số ngày làm việc lý thuyết (trừ T7/CN/lễ) |
| `remainingDays` | `totalWorkingDays - workedDays` |
| `onTimeRate` | `onTimeDays / workedDays * 100` — `0` nếu chưa làm ngày nào |
| `annualLeaveBalance` | Số ngày phép năm còn lại (lấy từ leave_balances) |
| `annualLeaveUsed` | Số ngày phép năm đã dùng trong năm |

---

## GET /v1/attendance/photo-url — Presigned URL ảnh

Ảnh check-in/check-out lưu trên S3 với private ACL. Để hiển thị, cần lấy presigned URL có thời hạn.

**Query params:** `?fileUrl=https://bucket.s3.amazonaws.com/attendance/.../uuid.jpg`

`fileUrl` là giá trị lấy từ `checkInPhotoUrl` hoặc `checkOutPhotoUrl` của `AttendanceRecordDetail`. Các danh sách chấm
công đã trả hai trường này ở dạng link đã ký, nên gửi lại chính link đã ký đó cũng được: server chỉ đọc đường dẫn của
URL, tra ra bản ghi chấm công chứa ảnh rồi ký lại ảnh của bản ghi đó.

**Ai được ký ảnh nào (từ 26/11/2026).** Route này không còn ký một URL bất kỳ. Server chỉ ký khi URL là ảnh check-in hoặc
check-out của một bản ghi chấm công, và người gọi được xem bản ghi đó theo cùng luật với danh sách chấm công:

| Người gọi | Ký được ảnh của |
|---|---|
| Mọi vai trò | Bản ghi của chính mình |
| `HR`, `ADMIN`, `DIRECTOR` | Mọi bản ghi trong công ty |
| `MANAGER`, `CHIEF` | Bản ghi của nhân viên cùng phòng ban |

| HTTP | `error.code` | Khi nào |
|---|---|---|
| 400 | – | Thiếu `fileUrl`, chuỗi không phải URL, hoặc host không phải bucket của hệ thống |
| 403 | `ATTENDANCE_PHOTO_FORBIDDEN` | URL đúng là ảnh chấm công nhưng người gọi không được xem bản ghi đó |
| 404 | `ATTENDANCE_PHOTO_NOT_FOUND` | URL không phải ảnh của bản ghi chấm công nào (file loại khác, ảnh minh chứng bù công, ảnh của công ty khác) |

Ảnh minh chứng bù công và giải trình không đi qua route này. Chúng đã được ký sẵn trong response của chính đơn đó.

**Response 200:** `ApiSuccess<{ presignedUrl: string }>`

```json
{
  "success": true,
  "data": {
    "presignedUrl": "https://bucket.s3.amazonaws.com/attendance/.../uuid.jpg?X-Amz-Algorithm=...&X-Amz-Expires=3600&..."
  }
}
```

**Lưu ý:**
- Presigned URL có thời hạn ~1 giờ. Không cache lâu dài — lấy lại khi cần hiển thị.
- Không gọi S3 URL trực tiếp — sẽ bị `403 Access Denied`.

```typescript
// Dùng trong img src
const { presignedUrl } = await getPhotoUrl(record.checkInPhotoUrl!);
imgSrc.value = presignedUrl;
```

---

## GET /v1/attendance/today-info — Thông tin hôm nay

Lấy toàn bộ thông tin cần thiết cho màn hình chấm công: ca hiện tại, danh sách địa điểm, và bản ghi hôm nay (nếu đã check-in).

**Response 200:** `ApiSuccess<TodayInfoResponseDto>`

```json
{
  "success": true,
  "data": {
    "date": "2026-05-27",
    "isHoliday": false,
    "hasShift": true,
    "shift": {
      "id": 1,
      "name": "Ca sáng",
      "checkInTime": "08:00",
      "checkOutTime": "17:00",
      "isOnline": false,
      "requiresLocationCheck": true,
      "requireCheckIn": true,
      "requireCheckOut": true
    },
    "locations": [
      {
        "id": 1,
        "name": "Văn phòng Hà Nội",
        "latitude": 21.0285,
        "longitude": 105.8542,
        "radiusMeters": 100
      }
    ],
    "todayRecord": {
      "id": 204,
      "checkInAt": "2026-05-27T01:05:00.000Z",
      "checkOutAt": null,
      "status": "PRESENT",
      "isLocked": false
    }
  }
}
```

**Logic hiển thị trên màn hình chấm công:**

```typescript
const info = await fetchTodayInfo();

if (info.isHoliday) {
  // Hiển thị "Hôm nay nghỉ lễ"
} else if (!info.hasShift) {
  // Hiển thị "Không có ca hôm nay"
} else if (info.shift?.isOnline) {
  // Ca online — ẩn cả 2 nút, hiển thị "Hệ thống sẽ tự ghi công cuối ngày"
} else if (!info.todayRecord || !info.todayRecord.checkInAt) {
  // Chưa check-in → hiển thị nút "Check-in" NẾU ca có requireCheckIn=true, ẩn nếu false
  if (info.shift?.requireCheckIn) showCheckInButton();
  else showInfo('Ca hôm nay không yêu cầu check-in');
} else if (!info.todayRecord.checkOutAt) {
  // Đã check-in → hiển thị nút "Check-out" NẾU ca có requireCheckOut=true, ẩn nếu false
  if (info.shift?.requireCheckOut) showCheckOutButton();
  else showInfo('Ca hôm nay không yêu cầu check-out — đã hoàn tất');
} else {
  // Đã check-out → hiển thị trạng thái hoàn thành
}
```

---

## workType — badge trạng thái làm việc

Field `workType` trong `AttendanceRecordDetail` cho biết hình thức làm việc trong ngày đó:

| `workType` | Badge hiển thị | Nguồn gốc |
|------------|----------------|-----------|
| `null` | _(không hiển thị)_ | Offline bình thường |
| `'ONLINE_APPROVED'` | 🟢 Badge "Online" | Đơn WFH được duyệt (`/online-work-requests`) |
| `'ONLINE_T7'` | 🟠 Badge "Online T7" | Làm online ngày thứ 7 |
| `'OFFLINE'` | ⚫ Badge "Offline" | Khai báo offline rõ ràng |

---

## violationRequests — đơn vi phạm liên kết

`violationRequests` là mảng các đơn bù công/vi phạm được tạo cho bản ghi chấm công này.

```typescript
// Hiển thị badge trên bản ghi
const hasPendingViolation = record.violationRequests.some(v => v.status === 'PENDING');
const hasApprovedViolation = record.violationRequests.some(v => v.status === 'APPROVED');
```

Mảng rỗng `[]` nếu không có đơn vi phạm nào. Chi tiết về đơn vi phạm xem tại [violation-requests.md](./violation-requests.md).

---

## Bản ghi bị lock (`isLocked: true`)

Khi `isLocked: true`, nhân viên **không thể** tự check-in hoặc check-out vào bản ghi đó:

- **Check-in khi bản ghi bị lock:** → 400 `"Bản ghi chấm công đã bị khóa. Vui lòng tạo đơn bù công."`
- **Check-out khi bản ghi bị lock:** → 400 `"Bản ghi chấm công đã bị khóa. Vui lòng tạo đơn bù công."`

**Nguồn gốc lock:**

| `lockReason` | Nguyên nhân |
|-------------|-------------|
| `AUTO_MIDNIGHT` | Cron 00:05 HCM — record ngày hôm qua chưa hoàn chỉnh |
| `HR_LOCKED` | HR/Admin lock thủ công (dự kiến tương lai) |

**`missingType`:**

| Giá trị | Ý nghĩa |
|---------|---------|
| `MISSING_CHECKOUT` | Đã check-in nhưng quên check-out |
| `null` | Không check-in cả ngày (vắng) |

**Hiển thị trên UI:** Khi `isLocked: true`, thay thế nút check-in/check-out bằng nút "Tạo đơn bù công" → điều hướng sang flow `/v1/makeup-attendance`.

Xem chi tiết tại [makeup-attendance.md](./makeup-attendance.md).

---

## Edge cases

| Tình huống | Kết quả |
|-----------|---------|
| Check-in lần 2, chưa check-out, **trong window** | 201 — overwrite check-in cũ (ảnh + thời gian mới) |
| Check-in lần 2, chưa check-out, **ngoài window** | 400 từ validation time window |
| Check-in sau khi đã check-out | 400 `"Đã check-out, không thể check-in lại trong ngày."` |
| Check-in khi bản ghi đã lock | 400 `"Bản ghi chấm công đã bị khóa. Vui lòng tạo đơn bù công."` |
| Check-out khi chưa check-in | 400 Bad Request |
| Check-out khi bản ghi đã lock | 400 `"Bản ghi chấm công đã bị khóa. Vui lòng tạo đơn bù công."` |
| Check-out lần 2 trong ngày | 400 Bad Request |
| GPS accuracy > 100m | Server không validate — frontend nên tự kiểm tra `coords.accuracy < 100` trước khi gọi |
| `isHalfDay: true` | `effectiveStart`/`effectiveEnd` khác giờ ca gốc — hiển thị "Ca rút gọn", không dùng `shift.checkInTime/checkOutTime` |
| Parse `effectiveStart`/`effectiveEnd` | Dùng `new Date(val).getUTCHours()` — **không** dùng `getHours()` |
| `distance: null` | Bản ghi được edit thủ công (`isManual: true`) HOẶC ca có `requiresLocationCheck: false` (remote toàn thời gian) |
| `location: null` + `distance: null` khi check-in thủ công | Ca có `shift.requiresLocationCheck = false` — server không validate GPS |
| `EMPLOYEE` gọi `GET /attendance` | 403 Forbidden |
| `EMPLOYEE` gọi `PATCH /attendance/:id` | 403 Forbidden |
| Lọc `?date=X` kết hợp `startDate`/`endDate` | Nên dùng một trong hai, không nên kết hợp |
| Không truyền `page`/`limit` | Mặc định `page=1`, `limit=20` |
| `status: "ABSENT"` | Bản ghi vắng — `checkInAt` và `checkOutAt` đều `null` |
| `workType: 'ONLINE_APPROVED'` | Nhân viên có đơn WFH COMPLETED ngày đó — không cần check-in từ văn phòng |
| `violationRequests: []` | Không có vi phạm — bình thường |
| `GET /check-attendance` trả `null` | Không có địa điểm nào được cấu hình trong hệ thống |
| `GET /check-attendance` trả `canCheckIn: false` | GPS ngoài bán kính, ngoài time window, đã check-in/out, hoặc bị lock |
| `GET /check-attendance` trả `checkInWindow: null` | Không có ca hôm nay hoặc ca online — không cần check-in thủ công |
| `GET /check-attendance` — hiển thị window khi chưa đến giờ | `canCheckIn: false` nhưng `checkInWindow` vẫn có → dùng để hiện "Check-in từ HH:MM" |
| `GET /me?pagination=false` | Response chỉ có `data`, không có `meta` |
| `GET /me/stats` tháng chưa kết thúc | `workedDays` tính đến hôm nay; `totalWorkingDays` vẫn tính cả tháng |
| `GET /photo-url` với URL hết hạn | Lấy presigned URL mới — không cache. Gửi lại link đã hết hạn vẫn được, server chỉ đọc đường dẫn |
| `GET /photo-url` với ảnh của người mình không được xem | 403 `ATTENDANCE_PHOTO_FORBIDDEN` — ẩn ô ảnh, không thử lại |
| `GET /photo-url` với URL không phải ảnh chấm công | 404 `ATTENDANCE_PHOTO_NOT_FOUND` — route này chỉ dành cho `checkInPhotoUrl`, `checkOutPhotoUrl` |
| `GET /today-info` ngày lễ | `isHoliday: true`, `hasShift: false`, `shift: null` |
| `MANAGER`/`CHIEF` gọi `GET /attendance` | 200 OK — xem tất cả (MANAGER scope theo phòng ban) |
| Check-in khi ca có `requireCheckIn=false` | 400 `"Ca làm việc hôm nay không yêu cầu check-in"` |
| Check-out khi ca có `requireCheckOut=false` | 400 `"Ca làm việc hôm nay không yêu cầu check-out"` |
| Check-out sau `shiftEnd + 60p` (default) | 400 `"Đã quá giờ check-out (sau HH:MM). Vui lòng tạo phiếu giải trình."` — window sau default là **60p**, không phải 120p như trước |
| Ca có `checkOutWindowEnd=30` → check-out sau `shiftEnd + 30p` | 400 window closed — dùng cửa sổ HR cài trên ca |

---

## Chấm công bằng khuôn mặt (23/11/2026)

Nghiệp vụ đầy đủ ở `docs/modules/03-attendance.md` mục 8. Phần này là hợp đồng cho web và mobile.

**Tóm tắt.** Công ty bật tắt bằng một công tắc (mặc định tắt). Khi bật, **server** so ảnh selfie đang gửi lên ở
check-in và check-out với khuôn mặt nhân viên đã đăng ký. Client không chạy mô hình nào, chỉ chụp ảnh như hiện tại và
gửi đúng các API sẵn có. Khi tắt, mọi thứ chạy như trước. Bản ghi cũ không bị tính lại khi đổi công tắc.

### Luồng màn hình chấm công (web và mobile giống nhau)

```
Mở màn chấm công
  │
  ▼
GET /v1/attendance/check-attendance?latitude&longitude   (đã gọi sẵn để kiểm GPS)
  │
  ├─ faceRequired=false ─────────────► luồng cũ, không đổi gì
  │
  ├─ faceRequired=true, faceRegistered=false
  │       ► màn "Đăng ký khuôn mặt" (bước bắt buộc trước khi chụp chấm công)
  │           ô đồng ý: "Tôi đồng ý cho công ty dùng ảnh khuôn mặt của tôi để chấm công"
  │           camera trước, khung oval hướng dẫn: nhìn thẳng, đủ sáng, chỉ một người
  │           POST /v1/attendance/face/me  (photo, consent=true)
  │             ├─ 201 → quay lại màn chấm công, mở camera chấm công luôn
  │             ├─ 400 FACE_NOT_DETECTED | FACE_MULTIPLE | FACE_TOO_SMALL | FACE_IMAGE_INVALID → hiện message, chụp lại
  │             ├─ 400 FACE_CONSENT_REQUIRED → chưa tick ô đồng ý
  │             └─ 409 FACE_ALREADY_REGISTERED → gọi lại check-attendance (đã đăng ký ở máy khác)
  │
  └─ faceRequired=true, faceRegistered=true ─► chụp và gửi như cũ
          POST /v1/attendance/check-in (hoặc check-out)  photo, latitude, longitude
            ├─ 201/200 → thành công như cũ; bản ghi có checkInFaceResult='MATCHED'
            ├─ 400 FACE_NOT_MATCHED | FACE_NOT_DETECTED  (error.errors[0].attemptsLeft = số lượt còn lại)
            │     hộp thoại: message của server + hai nút
            │       [Chụp lại]       (ẩn khi attemptsLeft = 0)
            │       [Vẫn xác nhận]   → gửi lại đúng ảnh vừa chụp + confirmFaceMismatch=true
            │                          → 201/200, bản ghi mang CONFIRMED_MISMATCH để HR xem lại
            ├─ 400 FACE_ATTEMPTS_EXCEEDED → chỉ còn nút [Vẫn xác nhận]
            ├─ 400 FACE_NOT_REGISTERED → công ty vừa bật hoặc HR vừa xoá khuôn mặt: sang màn đăng ký
            └─ 503 FACE_ENGINE_UNAVAILABLE → toast lỗi máy chủ, cho thử lại sau
```

- `confirmFaceMismatch` là ô multipart, gửi chuỗi `"true"`. Không gửi trường này ở lần chụp đầu.
- "Vẫn xác nhận" phải gửi **lại chính ảnh vừa chụp**, không mở camera mới.
- Lần bị từ chối vì khuôn mặt không tính vào giới hạn 5 lần gọi check-in/check-out mỗi ngày (lỗi 429). Giới hạn riêng
  là **5 lần sai mỗi ngày, gộp check-in và check-out**; `faceAttemptsLeft` ở check-attendance và `attemptsLeft` ở
  `GET /face/me` cho biết số lượt còn lại.
- Ảnh có nhiều người thì server lấy mặt to nhất, nên đồng nghiệp đứng phía sau không làm hỏng lượt chấm.
- Từ 27/11/2026, ảnh chỉ thấy một phần khuôn mặt (mũi, miệng hay một bên mắt nằm ngoài mép ảnh) được coi như không
  thấy mặt. Server trả `FACE_NOT_DETECTED` với message "Chưa thấy trọn khuôn mặt. Bạn đưa cả khuôn mặt vào khung rồi
  chụp lại." Khi chấm công, lần đó vẫn trừ một lượt như ảnh không có mặt, và "Vẫn xác nhận" cho `CONFIRMED_MISMATCH`
  với điểm null. Ảnh mất phần trán vẫn được so bình thường. Client không phải sửa gì vì chỉ cần hiện `message`.
- Web: khi bật khuôn mặt, nên bỏ đường chọn ảnh từ thư viện (input file) ở bước chấm công nếu camera dùng được. Server
  không phân biệt được ảnh chụp lúc đó hay ảnh cũ, nên đây chỉ là chặn ở giao diện.

### GET /v1/attendance/face/settings · PUT (quyền `attendance:face:setting`)

```typescript
export interface FaceSettingsResponseDto {
  enabled: boolean;
  updatedAt: string | null; // ISO, null = chưa từng bật
}
// PUT body
export interface UpdateFaceSettingsDto {
  enabled: boolean;
}
```

PUT đổi từ tắt sang bật thì server gửi thông báo N-F1 cho người chưa đăng ký. PUT cùng giá trị cũ thì không làm gì.
403 khi thiếu quyền. Nên hỏi xác nhận trước khi bật: "Từ lúc bật, mọi nhân viên phải đăng ký khuôn mặt trước lần chấm
công tới."

### GET /v1/attendance/face/me · POST (multipart)

```typescript
export interface MyFaceStatusResponseDto {
  enabled: boolean;          // công ty đang bật
  registered: boolean;
  registeredAt: string | null;
  photoUrl: string | null;   // ảnh đăng ký, link đã ký 1 giờ, hiển thị thẳng
  attemptsLeft: number;      // 0..5, số lần còn được sai hôm nay
}
```

POST nhận `photo` (JPG/PNG ≤ 5MB) và `consent` (`"true"`). Trả `201 MyFaceStatusResponseDto`. Lỗi ở bảng dưới. Không có
API tự xoá: muốn đăng ký lại thì nhờ HR.

### GET /v1/attendance/face/employees · GET/DELETE `/employees/:employeeId` (quyền `attendance:face:manage`)

```typescript
export interface FaceStatusItemDto {
  employeeId: number;
  fullName: string;
  employeeCode: string;
  department: { id: number; name: string } | null;
  registeredAt: string | null; // null = chưa đăng ký
}
export interface EmployeeFaceResponseDto {
  employeeId: number;
  registered: boolean;
  registeredAt: string | null;
  consentAt: string | null;    // lúc nhân viên đồng ý
  photoUrl: string | null;     // link đã ký 1 giờ
}
```

DELETE trả 204, xoá hẳn vector và ảnh, gửi N-F2 cho nhân viên. 404 `FACE_NOT_REGISTERED` khi người đó chưa có khuôn mặt,
404 khi không có nhân viên. Nên hỏi xác nhận: "Xoá khuôn mặt của {tên}? Người này phải đăng ký lại trước lần chấm công tới."

### HR xem lại lượt "Vẫn xác nhận"

`GET /v1/attendance?faceResult=CONFIRMED_MISMATCH` (kèm các bộ lọc cũ). Mỗi bản ghi có `checkInFaceResultLabel`,
`checkOutFaceResultLabel` để hiện nhãn, và ảnh selfie ký như cũ qua `/v1/attendance/photo-url`. So với ảnh đăng ký lấy ở
`GET /v1/attendance/face/employees/:employeeId`.

### Mã lỗi

Mọi lỗi theo envelope `{ success: false, error: { code, message, errors? } }`. `message` đã là câu tiếng Việt cho
người dùng, hiện thẳng.

| `error.code` | HTTP | Ở đâu | `error.errors` |
|---|---|---|---|
| `FACE_NOT_REGISTERED` | 400 | check-in, check-out | – |
| `FACE_NOT_MATCHED` | 400 | check-in, check-out | `[{ attemptsLeft }]` |
| `FACE_NOT_DETECTED` | 400 | check-in, check-out (kèm `attemptsLeft`), đăng ký; cả khi mặt không lọt trọn trong ảnh | `[{ attemptsLeft }]` khi chấm công |
| `FACE_ATTEMPTS_EXCEEDED` | 400 | check-in, check-out | `[{ attemptsLeft: 0 }]` |
| `FACE_MULTIPLE` | 400 | đăng ký | – |
| `FACE_TOO_SMALL` | 400 | đăng ký | – |
| `FACE_IMAGE_INVALID` | 400 | đăng ký, chấm công | – |
| `FACE_CONSENT_REQUIRED` | 400 | đăng ký | – |
| `FACE_ALREADY_REGISTERED` | 409 | đăng ký | – |
| `FACE_NOT_REGISTERED` | 404 | HR xoá người chưa đăng ký | – |
| `FACE_TOO_MANY_REQUESTS` | 429 | đăng ký, chấm công: quá 20 lần so mặt trong 60 giây của cùng một người | – |
| `FACE_ENGINE_UNAVAILABLE` | 503 | mọi chỗ cần so mặt | – |

`FACE_TOO_MANY_REQUESTS` khác 429 cũ "Đã vượt quá số lần check-in cho phép trong ngày" (không có mã `FACE_`): chỉ cần
hiện message, chờ một phút là gửi lại được.

### Thông báo

`ATTENDANCE_FACE_ENABLED` (N-F1) và `ATTENDANCE_FACE_RESET` (N-F2), category `ATTENDANCE`, `refType: 'attendance_face'`,
`targetUrl: '/attendance/check-in'`. Mobile mở màn chấm công. Nội dung ở `docs/notifications/notification-content-map.md`.
