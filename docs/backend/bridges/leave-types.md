# Bridge Docs — Loại phép (`/v1/leave-types`)

> Form tạo đơn dựng theo khối `form` của từng loại phép (hotfix 14/12/2026), xem mục "Form tạo đơn" bên dưới và
> [leave-requests.md](./leave-requests.md) mục "Hình thức đơn". **Không** rẽ nhánh theo `id` (khác nhau giữa các công ty).

---

## Endpoints

| Method | Path | Ai được gọi | Ghi chú |
|--------|------|-------------|---------|
| GET | `/v1/leave-types` | Mọi user đã đăng nhập | Chỉ trả loại đang `isActive = true`, sắp xếp A–Z, kèm `form` |
| GET | `/v1/leave-types/requestable` | Mọi user đã đăng nhập | **Màn tạo đơn dùng endpoint này.** Chỉ loại người gọi được xin (đã lọc theo diện lao động), kèm `form` |
| POST | `/v1/leave-types` | `HR`, `ADMIN` | Tạo loại phép mới |
| PATCH | `/v1/leave-types/:id` | `HR`, `ADMIN` | Cập nhật thông tin loại phép |
| PATCH | `/v1/leave-types/:id/deactivate` | `HR`, `ADMIN` | Tắt loại phép (soft delete) |

---

## TypeScript Types

```typescript
// types/leave.types.ts

// Mã cố định theo catalog, giống nhau ở mọi công ty. HR tạo được mã riêng, nên client KHÔNG được giả định danh sách đóng.
export type LeaveTypeCode = 'ANNUAL' | 'UNPAID' | 'HALF_DAY' | 'LATE' | 'EARLY' | 'WELFARE' | string;

export interface LeaveMinutesField {
  field: 'lateMinutes' | 'earlyMinutes'; // tên trường gửi lên POST /v1/leave-requests
  label: string;                          // "Số phút đi muộn"
  min: number;                            // 1
  max: number;                            // 120
}

/** Cách dựng form tạo đơn (hotfix 14/12/2026). Dựng form theo khối này, không theo `code`. */
export interface LeaveTypeForm {
  dateMode: 'RANGE' | 'SINGLE';          // RANGE: từ ngày, đến ngày. SINGLE: một ngày, gửi endDate = startDate
  halfDayPeriod: 'REQUIRED' | 'NONE';    // REQUIRED: bắt chọn MORNING / AFTERNOON. NONE: không hiện, không gửi
  minutes: LeaveMinutesField | null;     // có thì hiện ô số phút (bắt buộc); null: không có ô phút
  reasonRequired: true;                  // lý do luôn bắt buộc
  countsDays: boolean;                   // false: đơn không tính ngày nghỉ (totalDays = 0), như đi muộn, về sớm
  hint: string;                          // một câu hướng dẫn hiện dưới ô chọn loại phép
}

export interface LeaveType {
  id: number;            // khác nhau giữa các công ty: chỉ dùng để gửi leaveTypeId
  name: string;
  code: LeaveTypeCode;
  daysPerYear: number | null;  // null = loại phép không giới hạn số ngày (HALF_DAY, LATE, EARLY)
  isPaid: boolean;
  isActive: boolean;
  form: LeaveTypeForm;
}

// Request DTOs
export interface CreateLeaveTypeDto {
  name: string;              // tối thiểu 2 ký tự, tối đa 100
  code: string;              // chỉ A-Z, số, dấu gạch dưới; bắt đầu bằng chữ hoa; tối đa 20 ký tự
  daysPerYear?: number | null; // nguyên dương nếu có giới hạn; null/bỏ trống = không giới hạn
  isPaid: boolean;
  isActive?: boolean;        // default true
}

export type UpdateLeaveTypeDto = Partial<CreateLeaveTypeDto>;
```

---

## GET /v1/leave-types — Danh sách loại phép

Trả tất cả loại phép đang active, sắp xếp theo tên A–Z.

**Response:** `ApiSuccess<LeaveType[]>` — mảng thẳng, không có `meta` phân trang.

```json
{
  "success": true,
  "data": [
    { "id": 3, "name": "Đi muộn",     "code": "LATE",     "daysPerYear": null, "isPaid": true, "isActive": true },
    { "id": 1, "name": "Nghỉ cả ngày","code": "ANNUAL",   "daysPerYear": 12,   "isPaid": true, "isActive": true },
    { "id": 2, "name": "Nghỉ nửa ngày","code": "HALF_DAY","daysPerYear": null, "isPaid": true, "isActive": true },
    { "id": 4, "name": "Về sớm",      "code": "EARLY",    "daysPerYear": null, "isPaid": true, "isActive": true }
  ]
}
```

---

Mỗi phần tử có thêm `form` (xem mục "Form tạo đơn"). Màn danh sách, chi tiết đơn dùng endpoint này; màn **tạo đơn** dùng
`/requestable`.

---

## GET /v1/leave-types/requestable — Loại phép tôi được xin (hotfix 14/12/2026)

Cùng dạng với `GET /v1/leave-types`, nhưng chỉ gồm loại **người gọi** được xin, đã lọc theo diện lao động
(`employmentType`). Hiện chỉ chính thức (`FULL_TIME`) và bán thời gian (`PART_TIME`) xin được `ANNUAL`, `HALF_DAY`,
`WELFARE`; thử việc, học việc, thực tập, cộng tác viên không thấy ba loại này. Loại HR tự tạo thì mọi diện đều xin được.

Client **không** tự viết luật diện lao động nữa: ô chọn loại phép của màn tạo đơn lấy đúng danh sách này. Gọi lại khi
mở màn tạo đơn (diện lao động của nhân viên có thể đổi).

```json
{
  "success": true,
  "data": [
    {
      "id": 7, "name": "Đi muộn", "code": "LATE", "daysPerYear": null, "isPaid": true, "isActive": true,
      "form": {
        "dateMode": "SINGLE", "halfDayPeriod": "NONE",
        "minutes": { "field": "lateMinutes", "label": "Số phút đi muộn", "min": 1, "max": 120 },
        "reasonRequired": true, "countsDays": false,
        "hint": "Chọn một ngày và số phút đi muộn, tối đa 120 phút. Lâu hơn thì xin nghỉ nửa ngày."
      }
    },
    {
      "id": 2, "name": "Nghỉ nửa ngày", "code": "HALF_DAY", "daysPerYear": null, "isPaid": true, "isActive": true,
      "form": {
        "dateMode": "SINGLE", "halfDayPeriod": "REQUIRED", "minutes": null,
        "reasonRequired": true, "countsDays": true,
        "hint": "Chọn một ngày và buổi nghỉ. Nghỉ nửa ngày tính 0,5 ngày, trừ vào phép năm."
      }
    }
  ]
}
```

| HTTP | Khi nào |
|---|---|
| 200 | Thành công (mảng có thể rỗng) |
| 401 | Chưa đăng nhập |
| 404 | Nhân viên của phiên không tồn tại hoặc đã nghỉ việc |

---

## Form tạo đơn (`form`)

Bảng hiện hành, do server sinh từ `code`. Client chỉ đọc `form`, không chép bảng này vào code:

| `code` | `dateMode` | `halfDayPeriod` | `minutes` | `countsDays` |
|---|---|---|---|---|
| `ANNUAL` Phép năm | `RANGE` | `NONE` | `null` | `true` |
| `UNPAID` Nghỉ không lương | `RANGE` | `NONE` | `null` | `true` |
| `WELFARE` Chế độ | `RANGE` | `NONE` | `null` | `true` |
| `HALF_DAY` Nghỉ nửa ngày | `SINGLE` | `REQUIRED` | `null` | `true` |
| `LATE` Đi muộn | `SINGLE` | `NONE` | `lateMinutes` 1–120 | `false` |
| `EARLY` Về sớm | `SINGLE` | `NONE` | `earlyMinutes` 1–120 | `false` |
| Mã HR tự tạo | `RANGE` | `NONE` | `null` | `true` |

Cách dựng:

1. `dateMode = RANGE`: hai ô ngày bắt đầu, kết thúc (kết thúc ≥ bắt đầu). `SINGLE`: một ô ngày, gửi `endDate = startDate`.
2. `halfDayPeriod = REQUIRED`: thêm ô chọn buổi (Buổi sáng `MORNING`, Buổi chiều `AFTERNOON`), bắt buộc.
3. `minutes` khác `null`: thêm ô số nguyên tên `minutes.label`, trong `[min, max]`, gửi vào trường `minutes.field`.
4. Ô lý do luôn có, bắt buộc.
5. `countsDays = false`: không gọi preview, không hiện số ngày (đơn tính 0 ngày). `true`: hiện số ngày từ
   `POST /v1/leave-requests/preview` (client không tự đếm, vì không biết ca làm).
6. Hiện `hint` dưới ô chọn loại phép.

Chỉ gửi trường mà `form` yêu cầu. Server bỏ qua số phút không đúng loại, nhưng client cũng đừng gửi.

---

## POST /v1/leave-types — Tạo loại phép (HR/Admin)

```json
{
  "name": "Nghỉ thai sản",
  "code": "MATERNITY",
  "daysPerYear": 180,
  "isPaid": true
}
```

**Response 201:** `ApiSuccess<LeaveType>`

**Lỗi có thể gặp:**

| HTTP | Mô tả |
|------|-------|
| 409 | `code` đã tồn tại |
| 400 | Validation thất bại (code sai format, name quá ngắn...) |

---

## PATCH /v1/leave-types/:id — Cập nhật (HR/Admin)

Tất cả fields đều optional — chỉ gửi fields muốn thay đổi.

```json
{ "name": "Phép năm", "daysPerYear": 14 }
```

**Response 200:** `ApiSuccess<LeaveType>`

> Nếu đổi `code` sang một code đã tồn tại → 409.

---

## PATCH /v1/leave-types/:id/deactivate — Tắt loại phép (HR/Admin)

Không cần body. Set `isActive = false` — loại phép bị ẩn khỏi `GET /leave-types` nhưng vẫn còn trong DB.

**Response 200:** `ApiSuccess<LeaveType>` (isActive = false)

**400** nếu loại phép đã bị tắt trước đó.

> Để bật lại: dùng `PATCH /:id` với `{ "isActive": true }`.

---

## Ý nghĩa từng field

| Field | Mô tả |
|---|---|
| `id` | Khác nhau giữa các công ty. Chỉ dùng để gửi `leaveTypeId`, không dùng để nhận biết loại |
| `code` | Định danh kỹ thuật, cố định theo catalog ở mọi công ty; HR tạo được mã riêng. Hiển thị, lọc thì dùng được; **dựng form thì dùng `form`** |
| `form` | Cách dựng form tạo đơn (hotfix 14/12/2026), xem mục "Form tạo đơn" |
| `daysPerYear` | Số ngày phép tối đa mỗi năm; `null` = không giới hạn, không kiểm tra balance |
| `isPaid` | `true` = nghỉ có hưởng lương (hiển thị badge) |
| `isActive` | `false` = ẩn khỏi danh sách (GET trả về chỉ active) |

---

## Dựng form theo `form` (thay cho rẽ nhánh theo `code`, từ 14/12/2026)

```typescript
const selectedType = ref<LeaveType | null>(null);
const f = computed(() => selectedType.value?.form ?? null);

const singleDate     = computed(() => f.value?.dateMode === 'SINGLE');       // một ô ngày, gửi endDate = startDate
const showHalfDay    = computed(() => f.value?.halfDayPeriod === 'REQUIRED');
const minutesField   = computed(() => f.value?.minutes ?? null);             // { field, label, min, max } | null
const showDayCount   = computed(() => f.value?.countsDays === true);         // gọi preview lấy số ngày

// body gửi lên POST /v1/leave-requests
const body = {
  leaveTypeId: selectedType.value!.id,
  startDate,
  endDate: singleDate.value ? startDate : endDate,
  reason,
  ...(showHalfDay.value && { halfDayPeriod }),
  ...(minutesField.value && { [minutesField.value.field]: minutes }),
};
```

Loại HR tự tạo có `form` như phép năm (`RANGE`), nên form vẫn dựng đúng dù client chưa từng biết mã đó.

---

## Composable — useLeaveTypes

```typescript
// composables/useLeaveTypes.ts
import type { LeaveType, CreateLeaveTypeDto, UpdateLeaveTypeDto } from '~/types/leave.types';

export function useLeaveTypes() {
  const { get, post, patch } = useFetch();

  /** Tất cả role: danh sách loại phép đang active (màn danh sách, chi tiết, bộ lọc) */
  const fetchLeaveTypes = () =>
    get<LeaveType[]>('/v1/leave-types');

  /** Màn tạo đơn: loại phép tôi được xin, kèm form */
  const fetchRequestableLeaveTypes = () =>
    get<LeaveType[]>('/v1/leave-types/requestable');

  /** HR/Admin: tạo loại phép mới */
  const createLeaveType = (dto: CreateLeaveTypeDto) =>
    post<LeaveType>('/v1/leave-types', dto);

  /** HR/Admin: cập nhật thông tin loại phép */
  const updateLeaveType = (id: number, dto: UpdateLeaveTypeDto) =>
    patch<LeaveType>(`/v1/leave-types/${id}`, dto);

  /** HR/Admin: tắt loại phép (ẩn khỏi danh sách) */
  const deactivateLeaveType = (id: number) =>
    patch<LeaveType>(`/v1/leave-types/${id}/deactivate`);

  return { fetchLeaveTypes, fetchRequestableLeaveTypes, createLeaveType, updateLeaveType, deactivateLeaveType };
}
```

---

## Seed data mặc định

Mọi công ty có sẵn 6 loại phép từ catalog `src/tenancy/bootstrap/leave-type-catalog.ts` (cùng `code`, `id` khác nhau):

| `code` | `name` | `daysPerYear` | Ghi chú |
|---|---|---|---|
| `ANNUAL` | Phép năm | `12` | Trừ ngày phép, kiểm tra số dư |
| `UNPAID` | Nghỉ không lương | `null` | Ký hiệu `KL` |
| `HALF_DAY` | Nghỉ nửa ngày | `null` | 0,5 ngày, trừ vào phép năm |
| `LATE` | Đi muộn | `null` | Không trừ ngày phép |
| `EARLY` | Về sớm | `null` | Không trừ ngày phép |
| `WELFARE` | Chế độ | `null` | Có lương |

---

## Edge cases

| Tình huống | Kết quả |
|---|---|
| Tắt loại phép đang có đơn PENDING | Cho phép — đơn hiện tại vẫn xử lý được, chỉ ẩn khỏi form tạo mới |
| Đổi `daysPerYear` từ có giới hạn → null | Balance cũ vẫn còn trong DB; đơn mới sẽ không kiểm tra balance |
| `code` chứa chữ thường hoặc ký tự đặc biệt | 400 Validation failed |
| Bật lại loại phép đã tắt | `PATCH /:id` với `{ "isActive": true }` |
