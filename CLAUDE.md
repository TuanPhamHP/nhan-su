# hr-system-fe

Đây là Web Admin cho HR System. Đọc toàn bộ file này trước khi sinh code. Web Admin dashboard cho HR System, dành cho HR, Admin, Manager. Consume API từ repo hr-system-api (/v1/...).

---

## ⚠️ CÁCH GÕ LỆNH — đọc trước khi chạy lệnh đầu tiên

Bản đầy đủ: **`../hr-system-be/docs/claude-command-style.md`**. Ba điều bắt buộc:

**1. Một lệnh một lần. KHÔNG `cd X && ...`, KHÔNG tiền tố biến môi trường, KHÔNG nối
`; echo $?`.** Luật cấp quyền khớp trên TOÀN BỘ chuỗi lệnh, nên `Bash(npm run *)` đã
được cho phép mà `cd /home/... && npm run build > /tmp/x 2>&1; echo $?` vẫn phải hỏi lại.

Sự cố thật ngày 2026-09-24: một yêu cầu → user phải bấm duyệt gần 30 lần, hầu hết do lỗi
này.

**Cần đổi sang repo kia (`hr-system-be`) thì làm một trong hai cách**, đừng gộp bằng `&&`
(đường dẫn tuyệt đối KHÔNG cứu được `npm run`, vì npm chạy theo thư mục hiện tại):

```bash
cd /home/tuanpham/work/hr-system/hr-system-be   # đứng riêng một lời gọi
npm run check -- --quick                         # rồi chạy trần; cwd đã giữ nguyên

npm --prefix /home/tuanpham/work/hr-system/hr-system-be run check   # hoặc gọn một lệnh
```

**2. Đọc/sửa file thì dùng công cụ Read / Edit / Write, đừng dùng `cat`, `sed -i`,
`printf >>`, hay `python3 - <<'PY'`.** Tìm file/tìm chuỗi thì vẫn dùng `find`/`grep`/`rg`
qua Bash (bản dựng này không có Glob/Grep).

**3. Kiểm tra trước khi giao code:**

```bash
npm run build                    # repo này không có eslint; build là cổng duy nhất
npm run shots:agent-chart        # chụp + đo tràn ngang khung chat (cần BE 3999 + Nuxt 4100)
```

Hướng dẫn dựng BE/Nuxt cho `shots:agent-chart` nằm ở đầu
`tests/e2e/agent-chart-shots.mjs`.

## Tech Stack

- **Framework:** Nuxt 4
- **Language:** TypeScript
- **Styling:** Tailwind CSS — @docs/conventions.md#tailwind
- **State Management:** Pinia
- **Package Manager:** Yarn

## Project Structure

1/ structure tổng quan

```
app/
├── assets/          # Static assets (images, fonts, global CSS)
├── components/      # Vue components (auto-imported)
├── composables/     # Composable functions (auto-imported)
├── layouts/         # Page layouts
├── middleware/      # Route middleware
├── pages/           # File-based routing
├── plugins/         # Nuxt plugins
├── services/        # API service layer
│   ├── http/        # HTTP client layer (fetch factory, typed fetchers)
│   │   ├── fetch.factory.ts   # Base fetch wrapper
│   │   ├── apikey.fetch.ts    # Fetch with API key auth
│   │   ├── auth.fetch.ts      # Fetch with Bearer token auth
│   │   ├── public.fetch.ts    # Unauthenticated fetch
│   │   └── types.ts           # Shared HTTP types
│   ├── auth.service.ts        # Auth API calls
│   ├── user.service.ts        # User API calls
│   ├── example.service.ts     # Example/reference service — đọc trước khi tạo service mới
│   └── index.ts               # Re-exports all services
└── stores/          # Pinia stores
    ├── auth.ts      # Auth state (user, token, permissions)
    ├── ui.ts        # UI state (previewRole — "view as" toggle)
    └── directory.ts # Global directory data (employees, departments, positions)
utils/               # Pure utility functions (non-Vue)
docs/                # Project documentation
```

2/ structure chi tiết

```
app/
├── assets/
├── components/
│   ├── common/               ← AppButton, AppInput, AppModal, AppTable, AppBadge
│   └── modules/
│       ├── employee/         ← EmployeeCard, EmployeeForm, EmployeeTable
│       ├── attendance/       ← AttendanceTable, CheckInStatus
│       ├── leave/            ← LeaveRequestForm, LeaveStatusBadge
│       ├── report/           ← AttendanceChart, DepartmentSummary
│       └── payroll/          ← PayslipCard
├── composables/
│   ├── useApi.ts             ← $fetch wrapper với auth header
│   ├── useAuth.ts            ← login, logout, currentUser, token
│   ├── useEmployee.ts
│   ├── useAttendance.ts
│   ├── useLeave.ts
│   ├── useReport.ts
│   └── usePayroll.ts
├── layouts/
│   ├── default.vue           ← layout quản trị (management sidebar + topbar)
│   ├── employee.vue          ← layout nhân viên (employee sidebar + topbar)
│   └── auth.vue              ← login page layout
├── middleware/
│   ├── auth.global.ts        ← redirect /login nếu chưa có token
│   └── role-layout.global.ts ← assign layout theo URL + role; block /management cho EMPLOYEE
├── pages/
│   ├── login.vue
│   ├── index.vue             ← Dashboard (tất cả roles)
│   ├── attendance/
│   │   ├── my.vue            ← chấm công cá nhân (tất cả roles)
│   │   └── check-in.vue      ← chỉ chuyển về my.vue; chấm công vào, ra chỉ trên app (09/12/2026)
│   ├── overtime/
│   │   ├── my.vue            ← OT cá nhân
│   │   └── create.vue
│   ├── violations/
│   │   └── my.vue
│   ├── business-trips/       ← shared: employee xem đơn cá nhân, management xem tất cả
│   ├── users/
│   │   └── leave-requests/    ← index.vue (list) + create.vue (tạo đơn nghỉ employee)
│   └── management/           ← TẤT CẢ pages quản trị — chỉ ADMIN/HR/MANAGER/CHIEF truy cập
│       ├── employees/         ← index, new, [id]
│       ├── departments/       ← index, new, [id]
│       ├── positions/, contracts/
│       ├── attendance/        ← overview chấm công toàn bộ
│       ├── leave/             ← quản lý tất cả đơn nghỉ
│       ├── overtime/, online-work/, violations/, business-trips/
│       ├── reports/, payroll/
│       ├── roles/, settings/  ← settings có sub-pages: shifts, holidays, locations
│       ├── system-logs/
│       └── notifications/     ← test.vue
├── types/
│   ├── api.types.ts          ← ApiResponse, PaginatedResponse
│   ├── employee.types.ts
│   ├── attendance.types.ts
│   ├── leave.types.ts
│   ├── payroll.types.ts
│   └── auth.types.ts
└── utils/
    ├── api.ts                ← base $fetch config
    ├── date.ts               ← format helpers dùng date-fns/vi
    └── format.ts             ← currency, số, status label
```

## Layouts & Roles

Hệ thống có 2 layout chính, được tự động assign bởi `role-layout.global.ts` middleware:

- **`default` layout** (management): ADMIN, HR, MANAGER, CHIEF — có AppSidebar đầy đủ
- **`employee` layout** (nhân viên): EMPLOYEE — có AppSidebarEmployee tối giản

### URL-based rule

- `/management/**` → luôn là `default` layout. EMPLOYEE bị block, redirect về `/`.
- Root paths (`/`, `/attendance/my`, v.v.) → layout theo role của user.

### "Xem theo vai trò khác"

Management user có thể click **"Xem giao diện nhân viên"** trong AppHeader user dropdown để preview layout nhân viên (dùng `useUiStore().previewAs('EMPLOYEE')`). Không thay đổi quyền API.

### Quyền truy cập theo URL prefix

| URL prefix | ADMIN | HR | MANAGER | CHIEF | EMPLOYEE |
|---|---|---|---|---|---|
| `/management/employees` | ✓ | ✓ | ✓ | ✓ | ✗ |
| `/management/attendance` | ✓ | ✓ | ✓ (team) | ✓ | ✗ |
| `/management/leave` | ✓ | ✓ | ✓ (team) | ✓ | ✗ |
| `/management/reports` | ✓ | ✓ | ✓ (team) | ✓ | ✗ |
| `/management/payroll` | ✓ | ✓ | ✗ | ✗ | ✗ |
| `/management/settings` | ✓ | ✓ | ✗ | ✗ | ✗ |
| `/management/roles`, `/management/system-logs` | ✓ | ✗ | ✗ | ✗ | ✗ |
| Root paths (`/`, `/attendance/my`, v.v.) | ✓ | ✓ | ✓ | ✓ | ✓ |

### Authorization model

- App có nhiều permissions. CRUD được role (vị trí), sau đó gán permissions cho role.
- 2 loại role: `default` (sửa được, không xóa), `custom` (sửa và xóa được).
- User — Role là many-to-many. User nhận tất cả permissions của các roles mình có.

---

### Khi cần làm việc với api, Types

- Đọc file docs/api-endpoint.json để hiểu toàn bộ API shape.
  ⚠️ **Bản này chốt từ 04/08/2026 — đã cũ**, không có module trợ lý AI và các endpoint thêm
  sau đó. Bản sống là `../hr-system-be/docs/openapi.json` (BE tự ghi đè mỗi lần chạy
  `npm run start:dev`), hoặc `{API_HOST}/api/docs-json` khi server đang chạy. Khi hai bản
  lệch nhau thì tin bản của BE.
- Đọc các file bridge doc của backend để hiểu nghiệp vụ đồng bộ. Chúng nằm ở repo kia:
  `../hr-system-be/docs/bridges/` — **repo này KHÔNG có thư mục `docs/bridges/`**.
  Trợ lý AI: `../hr-system-be/docs/bridges/ai-agent.md`.

- Tạo toàn bộ types trong app/types/ dựa trên response schemas trong api-endpoint.json:

- api.types.ts: ApiResponse<T>, PaginatedResponse<T>
- employee.types.ts: EmployeeSummary, EmployeeDetail, CreateEmployeeDto, UpdateEmployeeDto
- attendance.types.ts
- leave.types.ts

## Mỗi type phải khớp chính xác với response schema trong openapi.json.

## Environment Variables

```env
NUXT_PUBLIC_API_KEY=     # API key gửi kèm mỗi request
NUXT_BASE_API_URL=       # Base URL của REST API external
```

Truy cập trong code:

- `useRuntimeConfig().public.apiKey`
- `useRuntimeConfig().baseApiUrl` (server-only)

## Common Commands

```bash
yarn dev          # Start dev server
yarn build        # Build for production
yarn preview      # Preview production build
yarn typecheck    # Run TypeScript check
```

## Non-Negotiable Rules

Những rule này LUÔN áp dụng, không có ngoại lệ:

### Vue / Nuxt

- Luôn dùng `<script setup lang="ts">` — không dùng Options API, không dùng `defineComponent`
- Import type riêng: `import type { Foo } from '...'`
- Không dùng `any` — dùng `unknown` nếu chưa rõ type

### Component Import — QUAN TRỌNG

Nuxt chỉ auto-import đáng tin cậy cho `common/`, `ui/`, `layout/`. Components trong `modules/` **phải import thủ công** — dùng auto-import name (`ModulesXxxYyy`) sẽ gây lỗi runtime "Failed to resolve component".

```ts
// ✅ Đúng — explicit import cho mọi component trong components/modules/
import RoleCreateModal from '~/components/modules/role/RoleCreateModal.vue';
import EmployeeStatusBadge from '~/components/modules/employee/EmployeeStatusBadge.vue';
```

```vue
<!-- ❌ Sai — KHÔNG dùng auto-import name cho modules/ -->
<ModulesRoleRoleCreateModal />
<ModulesEmployeeEmployeeStatusBadge />
```

### API & Services

- Không gọi `$fetch` / `fetch` trực tiếp trong component, composable, store
- Mọi API call đi qua `app/services/` — xem `example.service.ts` để hiểu pattern
- Service mới phải được re-export trong `services/index.ts`

### Input ngày giờ và chọn file — KHÔNG dùng element native

Các loại input dưới đây **luôn** dùng component dùng chung, **không bao giờ** viết
`<input type="date">`, `<input type="datetime-local">` hay `<input type="file">` trần:

| Cần gì | Dùng | Giá trị `v-model` |
|---|---|---|
| Một ngày | `<UiDatePicker>` | `YYYY-MM-DD` (hoặc `undefined` khi trống) |
| Khoảng ngày | `<UiDateRangePicker>` | `fromDate` / `toDate`, cùng dạng |
| Ngày + giờ | `<UiDateTimePickerV2>` | ISO 8601 |
| Chọn / kéo thả file | `<UiFileDropzone>` | `File`, hoặc `File[]` khi `multiple` |

```vue
<!-- ✅ Đúng -->
<UiDatePicker v-model="purchaseDate" label="Ngày mua" :error="errors.purchaseDate" />
<UiFileDropzone v-model="file" accept=".xlsx" :max-size-mb="10" />
```

```vue
<!-- ❌ Sai -->
<input v-model="purchaseDate" type="date" class="..." />
<input type="file" accept=".xlsx" @change="onFileChange" />
```

**Vì sao:** input native hiển thị mỗi trình duyệt một kiểu (Chrome ép `mm/dd/yyyy` kể cả
khi máy đặt tiếng Việt), không theo được theme sáng/tối, không có chỗ gắn nhãn và lỗi, và
với file thì không kéo thả được, không xem được tên và dung lượng đã chọn. Các component
dùng chung đã lo sẵn những thứ đó, kể cả kiểm định dạng và dung lượng file.

### Styling

- **Tailwind CSS là mặc định** — dùng utility classes cho mọi styling
- **Không dùng `<style scoped>`** trừ 2 trường hợp duy nhất:
  1. Override style của third-party component với `:deep()`
  2. CSS animation phức tạp không có sẵn trong Tailwind (ví dụ: `@keyframes shimmer`)
- Khi muốn viết scoped CSS → dừng lại, thử viết bằng Tailwind trước

### Pinia Store

- Luôn dùng Setup Store — không dùng Options Store (`state: () => ({})`)
- Dùng `storeToRefs()` khi destructure state/getters
- Store chỉ chứa state + actions gọi service — không chứa UI logic

### Global Directory Data (employees / departments / positions)

Khi cần danh sách nhân viên, phòng ban, vị trí để hiển thị trong dropdown/select, **luôn dùng `useDirectoryStore`** (`app/stores/directory.ts`) — không fetch riêng lẻ trong page/component.

```ts
const directoryStore = useDirectoryStore();
const { employees, departments, positions, loading } = storeToRefs(directoryStore);

// Gọi load() một lần — store tự guard không fetch lại nếu đã loaded
await directoryStore.load();
```

- Store fetch với `pagination: false` — lấy toàn bộ records, không dùng `limit: N`
- `load()` idempotent: gọi nhiều lần trên nhiều trang không gây re-fetch
- Wrap `load()` trong `try/catch` + `toast.error` ở nơi gọi — store không tự handle lỗi UI
- Dùng `directoryStore.reset()` khi cần force reload (ví dụ sau khi tạo/xóa department)

### Data Flow

- Logic tái sử dụng → composable; shared state → store

### Forms

- Dùng vee-validate cho mọi form có validation — không tự viết validation logic
- Xem pattern: @docs/forms.md

### Toast / Notifications

- Dùng useToast() để hiển thị thông báo — không dùng alert()
- Gọi toast ở component/composable sau action, không gọi trong store
- Xem pattern: @docs/forms.md#toast

### Hướng dẫn theo tính năng (guide tour)

Tab "Hướng dẫn" dính mép phải liệt kê hướng dẫn từng bước của **phân hệ đang mở**, lọc theo quyền;
chọn một cái thì chuyển tới đúng trang rồi chạy tour. Tài liệu đầy đủ, kèm checklist và danh mục
hiện có: **`docs/frontend/feature-guides.md` — ĐỌC HẾT trước khi thêm hoặc sửa hướng dẫn.**

Mỗi hướng dẫn mới phải có đủ 5 phần, thiếu một phần là chưa xong:

1. Tour ở `app/tours/<phân-hệ>-<trang>.ts`: `XxxTourContext` + `xxxTour(ctx): TourDefinition`,
   một việc, 3–6 bước.
2. Mốc `data-tour="<tiền-tố-trang>-<phần>"` trên từng phần tử được trỏ; danh sách dài chỉ gắn mốc
   cho phần tử đầu tiên.
3. Trang đích đăng ký bằng `useGuideTour('<tourId>', () => xxxTour(ctx))`. Tour không tự bật cho
   người mới (tắt bằng cờ `AUTO_START_TOURS` trong `useTour.ts`): người dùng tự mở từ tab Hướng dẫn.
4. Một dòng trong `FEATURE_GUIDES` (`app/config/feature-guides.ts`), có `access` chép từ mục menu
   dẫn tới trang đó trong `app-modules.ts` rồi siết thêm nếu việc cần quyền cao hơn quyền xem trang.
   Phân hệ nhiều mục menu (Hồ sơ & Hợp đồng) thì đặt `group` bằng tên mục menu để danh sách thành
   cây `Nhân viên > …`.
5. Cập nhật bảng ở mục 7 của `docs/frontend/feature-guides.md`: thêm hướng dẫn và các mốc
   `data-tour` mới.

Quy tắc khi viết:

- Bước nào phụ thuộc quyền, dữ liệu hay trạng thái thì có `when` (truyền hàm). Thiếu điều kiện
  tiên quyết (chưa có dữ liệu, không phải trưởng phòng…) thì thêm bước không `target` giải thích
  và chỉ đường. Không để tour trỏ vào nút người dùng không có, hay còn 0 bước với nhóm quyền nào.
- Bước đầu đưa trang về đúng trạng thái (chuyển thẻ, mở phần thu gọn) qua `onEnter`.
- `mode: 'click'` chỉ dùng để mở khung mà bước sau trỏ vào, kèm `action`; tour có `onEnd` đóng
  khung. Tour không gọi API và không ghi dữ liệu.
- Trỏ bằng `[data-tour="..."]`, không bằng class hay cấu trúc DOM.
- Trong `body` và `action`, tên nút, thẻ, cột, khối, ô nhập hay trạng thái viết đúng chữ trên giao
  diện và in đậm bằng `**Tên nút**` (VD `'Bấm **Tải file mẫu** rồi điền.'`), không dùng ngoặc kép.
  Hộp hướng dẫn chỉ hiểu cú pháp này, không nhận HTML.
- **Sửa giao diện một trang có mốc `data-tour` thì giữ nguyên mốc trên phần tử tương ứng.** Mất
  mốc thì tour bỏ qua bước đó sau 4 giây mà không báo lỗi. Tra mốc của từng trang ở mục 7 tài liệu
  trên.
- Kiểm tra: `npm run build`, rồi chạy thử bằng tài khoản từng nhóm quyền, khi đang ở trang khác và
  khi dữ liệu rỗng.

## Checklist trước khi submit code

- [ ] API calls qua composable, không gọi `$fetch` trực tiếp trong component
- [ ] Types trong `types/` khớp với response shape từ API
- [ ] Form validation dùng vee-validate + zod
- [ ] Date/time hiển thị qua `utils/date.ts` (date-fns + locale vi)
- [ ] Ô nhập ngày dùng `UiDatePicker` / `UiDateRangePicker` / `UiDateTimePickerV2`, ô chọn file dùng `UiFileDropzone` — không có `<input type="date">` hay `<input type="file">` trần
- [ ] Currency/số hiển thị qua `utils/format.ts`
- [ ] Không hardcode API URL — dùng `runtimeConfig`
- [ ] Route có role restriction → có middleware check
- [ ] Không lưu token thủ công vào localStorage
- [ ] Components trong `modules/` được **explicit import**, không dùng auto-import name
- [ ] Sửa trang có mốc `data-tour` thì mốc vẫn còn trên đúng phần tử; thêm hướng dẫn mới thì đủ 5 phần ở mục "Hướng dẫn theo tính năng"

### Checklist Notification

- [ ] `targetUrl` đã được set đúng theo `NotificationUrlBuilder` trên backend
- [ ] `actionType = 'APPROVE_REJECT'` cho các event tạo đơn gửi đến approver
- [ ] `actionType = 'NAVIGATE_ONLY'` cho các event kết quả gửi đến employee
- [ ] `actionType = null` cho các notification thuần informational (VD: ATTENDANCE)
- [ ] `actionPayload` có đủ `approveEndpoint` + `rejectEndpoint` + `label` khi `actionType = 'APPROVE_REJECT'`

---

## KHÔNG được làm

- Gọi `$fetch` trực tiếp trong component hay page
- Hardcode API base URL
- Tự ý thêm UI library mới (shadcn, headlessui...) không hỏi trước
- Dùng `any` type
- Bỏ qua form validation trước khi submit
- Tự format date bằng string manipulation — dùng date-fns
- Tự format tiền bằng string concatenation — dùng `Intl.NumberFormat`
- Dùng `<input type="date">`, `<input type="datetime-local">` hay `<input type="file">` trần — xem mục "Input ngày giờ và chọn file"
- Dùng auto-import name (`ModulesXxxYyy`) cho components trong `components/modules/` — phải explicit import

## Documentation

- Conventions & naming: @docs/conventions.md
- Architecture & data flow: @docs/architecture.md
- API service layer: @docs/api.md
- Component patterns: @docs/components.md
- Forms & notifications: @docs/forms.md
- api endpoints: @docs/api-enpoint.json
- backend bridges: `../hr-system-be/docs/bridges/` (ở repo backend, không phải repo này)
- front-end docs: @docs/frontend/nuxt-conventions.md
- Hướng dẫn theo tính năng (guide tour), checklist thêm hướng dẫn cho phân hệ: `docs/frontend/feature-guides.md`
- Realtime / WebSocket rules: @docs/realtime-websocket.md
- Code review checklist: @docs/review.md
