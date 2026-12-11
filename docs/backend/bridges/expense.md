# Bridge: Tạm ứng và thanh toán (`EXPENSE`)

Cho web `nhan-su` và mobile. Thiết kế: `docs/modules/19-expense.md`. Phiếu yêu cầu: `docs/templates/expense/tam-ung-thanh-toan.md`.
Kế hoạch từng việc: `docs/templates/expense/ke-hoach-trien-khai.md`. Mọi response bọc `{ success, data }` như các module khác.

> **Module đang dựng.** Bản này có phần khung (V-04), danh mục khoản chi (V-07) và lập phiếu nháp kèm chứng từ (V-08). Gửi
> duyệt, chi tiền thêm dần ở các việc sau; mỗi lần thêm sẽ ghi vào mục "Nhật ký" cuối file. Web **chưa cần làm màn hình** cho
> tới khi có bàn giao `_fe-prompt-expense-1.md` (V-12).

---

## 1. Module và quyền

- Mã module `EXPENSE`, **bán riêng** (`defaultEnabled: false`), dùng thử do người vận hành đặt hạn. Công ty chưa được cấp:
  mọi route `/v1/me/expense/*` và `/v1/expense/*` trả 403 `MODULE_NOT_SUBSCRIBED`.
- **Ô trên lưới phân hệ:** server trả ô mã `exp` ("Tạm ứng và thanh toán", nhóm `OPERATIONS`, `module: 'EXPENSE'`) trong
  `GET /me/entitlements` (`docs/bridges/entitlements.md`). Client **chưa** có màn hình cho mã `exp` thì bỏ qua ô đó, nên chưa
  phải làm gì. Công ty chưa được cấp thì ô khoá (`locked: true`).
- **Chỉ xem** (`READ_ONLY`, gồm cả 14 ngày sau hạn): đọc được; ghi bị chặn, **trừ** xác nhận lần chi đã lên kế hoạch và thu hồi
  phiếu của mình (mục 19 phiếu, có từ V-16).
- Mỗi công ty dùng module độc lập; số hiệu phiếu đếm riêng từng công ty.

| Permission | Ai có mặc định | Dùng cho |
|---|---|---|
| `expense:read:all` | **Không ai** (ADMIN luôn có) | Xem mọi phiếu của công ty |
| `expense:review` | **Không ai** | Bước duyệt "Kế toán kiểm" |
| `expense:review:chief` | **Không ai** | Bước duyệt "Kế toán trưởng" |
| `expense:config` | **Không ai** | Cài đặt danh mục khoản chi, luồng duyệt, mẫu in |

Không vai trò nào được gán sẵn (chốt 10/12/2026): ADMIN tick cho đúng người ở màn Phân quyền, nhóm "Tạm ứng và thanh toán".
Lập, gửi, thu hồi phiếu của mình và duyệt bước được giao (trưởng phòng, giám đốc) không cần permission.

---

## 2. Endpoints

| Method | Path | Auth | Ghi chú |
|---|---|---|---|
| GET | `/v1/me/expense/capabilities` | JWT | Người gọi có quyền gì trong module, để ẩn hiện tab, nút |
| GET | `/v1/expense/categories` | JWT | Danh mục khoản chi cho ô chọn khi lập phiếu; người cấu hình xem cả danh mục đã ngừng |
| POST | `/v1/expense/categories` | `expense:config` | Thêm danh mục |
| PATCH | `/v1/expense/categories/:id` | `expense:config` | Đổi tên, thứ tự, ngừng dùng hoặc dùng lại |
| GET | `/v1/me/expense/requests` | JWT | Phiếu của tôi, gồm cả nháp |
| POST | `/v1/expense/requests` | JWT | Lập phiếu nháp tạm ứng hoặc đề nghị thanh toán |
| GET | `/v1/expense/requests` | JWT | Phiếu đã gửi mà người gọi được xem (không có nháp) |
| GET | `/v1/expense/requests/:id` | JWT, xem được phiếu | Chi tiết, kèm dòng và chứng từ |
| PATCH | `/v1/expense/requests/:id` | Người lập | Sửa phiếu nháp hoặc bị trả lại; gửi `lines` là thay cả bộ dòng |
| DELETE | `/v1/expense/requests/:id` | Người lập | Xoá phiếu nháp |
| POST | `/v1/expense/requests/:id/attachments` | Người lập | Đính kèm chứng từ (multipart) |
| PATCH | `/v1/expense/requests/:id/attachments/:attachmentId` | Người lập | Chuyển chứng từ sang dòng khác hoặc thành chứng từ chung |
| DELETE | `/v1/expense/requests/:id/attachments/:attachmentId` | Người lập | Gỡ chứng từ |
| GET | `/v1/expense/requests/:id/attachments/:attachmentId/url` | JWT, xem được phiếu | Link mở chứng từ, sống 1 giờ |

### `GET /v1/me/expense/capabilities`

```typescript
interface ExpenseCapabilities {
  readAll: boolean;      // expense:read:all
  review: boolean;       // expense:review
  reviewChief: boolean;  // expense:review:chief
  config: boolean;       // expense:config
}
```

ADMIN luôn nhận cả bốn `true`. Người khác nhận `true` đúng với mã được tick qua vai trò. Chỉ để client ẩn hiện giao diện:
API vẫn kiểm lại ở từng route, nên client không được coi `false` là "server sẽ không chặn".

| Tình huống | Kết quả |
|---|---|
| Không có token | 401 |
| Module chưa cấp / đã tắt / quá hạn hơn 14 ngày | 403 `MODULE_NOT_SUBSCRIBED` / `MODULE_SUSPENDED` / `MODULE_LAPSED` |
| Module chỉ xem hoặc quá hạn trong 14 ngày | 200 (route đọc) |
| Nhân viên chưa được tick mã nào | 200, cả bốn `false` |

### Danh mục khoản chi (V-07)

```typescript
interface ExpenseCategory {
  id: number;
  code: string;       // mã ổn định, không đổi được, VD "TRAVEL"; không cần hiện cho người dùng
  name: string;       // "Công tác phí"
  sortOrder: number;  // nhỏ đứng trước
  isActive: boolean;  // false là đã ngừng dùng
  createdAt: string;
  updatedAt: string;
}

// POST /v1/expense/categories
interface CreateExpenseCategoryBody {
  name: string;        // 2–100 ký tự
  code?: string;       // bỏ trống để máy chủ tự sinh từ tên ("Công tác phí" → CONG_TAC_PHI); chữ thường tự đổi in hoa
  sortOrder?: number;  // 0–9999, mặc định 0
}

// PATCH /v1/expense/categories/:id — mọi trường tuỳ chọn; gửi kèm `code` thì bị bỏ qua (mã không đổi được)
interface UpdateExpenseCategoryBody {
  name?: string;
  sortOrder?: number;
  isActive?: boolean;  // false là ngừng dùng
}
```

- `GET` trả mảng, xếp theo `sortOrder` rồi tên. Mặc định chỉ danh mục đang dùng.
- `GET ?includeInactive=true` kèm danh mục đã ngừng, **chỉ** với người có `expense:config` (ADMIN luôn có). Người khác gửi cờ
  này vẫn chỉ nhận danh mục đang dùng: màn cài đặt (UI-07) gửi cờ, ô chọn khi lập phiếu thì không.
- Không có xoá. Ngừng dùng thì danh mục không còn trong ô chọn khi lập phiếu mới; phiếu cũ vẫn giữ danh mục của nó.
- Công ty được cấp module đã có sẵn 6 danh mục: Công tác phí, Tiếp khách, Văn phòng phẩm, Mua sắm thiết bị, Dịch vụ thuê
  ngoài, Khác. Công ty đổi tên hay ngừng dùng thì lần seed sau không ghi đè.

| Tình huống | Kết quả |
|---|---|
| Không có `expense:config` mà POST, PATCH | 403 |
| Tên trống, toàn khoảng trắng, quá 100 ký tự; `code` sai định dạng | 400 (`code`: chữ in hoa không dấu, số, `_`, bắt đầu bằng chữ, 2–30 ký tự) |
| Trùng tên danh mục khác (không phân biệt hoa thường, khoảng trắng thừa) | 409 `EXPENSE_CATEGORY_NAME_EXISTS` |
| Trùng mã | 409 `EXPENSE_CATEGORY_CODE_EXISTS` |
| PATCH id không có | 404 `EXPENSE_CATEGORY_NOT_FOUND` |
| Module chỉ xem | GET 200; POST, PATCH 403 `MODULE_READ_ONLY` |

### Phiếu nháp, dòng, chứng từ (V-08)

Hiện lập được **tạm ứng** (`ADVANCE`) và **đề nghị thanh toán** (`PAYMENT`). Quyết toán (`SETTLEMENT`) và trả tiền cho người
ngoài công ty (`beneficiaryKind: EXTERNAL`) chưa mở. Phiếu mới luôn là nháp; nút "Gửi duyệt" có từ V-09.

```typescript
type ExpenseKind = 'ADVANCE' | 'SETTLEMENT' | 'PAYMENT';
type ExpenseRequestStatus = 'DRAFT' | 'PENDING' | 'RETURNED' | 'REJECTED' | 'CANCELLED' | 'APPROVED';

interface ExpenseRequestListItem {
  id: number;
  kind: ExpenseKind;
  kindLabel: string;          // "Tạm ứng", "Đề nghị thanh toán"
  status: ExpenseRequestStatus;
  statusLabel: string;        // "Nháp", "Chờ duyệt", "Cần bổ sung", "Bị từ chối", "Đã thu hồi", "Đã duyệt"
  code: string | null;        // "DNTT-0001/2026", cấp khi gửi lần đầu; nháp là null, hiện "Nháp"
  legacyCode: string | null;  // số hiệu ở hệ thống cũ, chỉ phiếu chuyển sang
  title: string;
  amount: number;             // VND, máy chủ tự cộng từ các dòng; client không gửi
  category: { id: number; code: string; name: string };
  employee: { id: number; code: string; fullName: string } | null;  // người lập
  department: { id: number; name: string } | null;                   // phòng ghi trên phiếu
  paymentDeadline: string | null;  // "2026-12-20"
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ExpenseRequestDetail extends ExpenseRequestListItem {
  description: string | null;
  amountInWords: string;       // "Hai mươi hai triệu hai trăm nghìn không trăm linh năm đồng"
  beneficiaryKind: 'EMPLOYEE' | 'EXTERNAL';
  beneficiaryKindLabel: string;
  beneficiaryName: string | null;
  bankName: string | null;
  bankBranch: string | null;
  bankAccountNumber: string | null;
  round: number;
  returnedAt: string | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  cancelledAt: string | null;
  lines: ExpenseLine[];        // theo thứ tự
  attachments: ExpenseAttachment[];  // chứng từ chưa gỡ, cả chứng từ dòng và chứng từ chung
  canEdit: boolean;            // người gọi là người lập và phiếu đang nháp hoặc bị trả lại
}

interface ExpenseLine {
  id: number;                  // gửi lại id này khi sửa
  order: number;               // 1, 2, 3…
  content: string;
  invoiceNumber: string | null;
  amount: number;
  note: string | null;
}

interface ExpenseAttachment {
  id: number;
  lineId: number | null;       // null là chứng từ chung của phiếu
  fileName: string;
  mimeType: string;            // application/pdf, image/jpeg, image/png, image/webp
  size: number;                // byte
  uploadedById: number;
  createdAt: string;
}

// POST /v1/expense/requests
interface CreateExpenseRequestBody {
  kind: 'ADVANCE' | 'PAYMENT';
  categoryId: number;          // danh mục đang dùng
  title: string;               // tối đa 200 ký tự
  description?: string;        // tối đa 5000
  paymentDeadline?: string;    // "YYYY-MM-DD"
  beneficiaryName?: string;    // bỏ trống: chủ tài khoản trong hồ sơ, không có thì họ tên người lập
  bankName?: string;           // ba ô ngân hàng bỏ trống thì lấy từ hồ sơ của người lập
  bankBranch?: string;
  bankAccountNumber?: string;
  lines?: { content: string; invoiceNumber?: string; amount: number; note?: string }[];  // tối đa 100; nháp được chưa có dòng
}

// PATCH /v1/expense/requests/:id — mọi trường tuỳ chọn, không đổi được `kind`
interface UpdateExpenseRequestBody {
  categoryId?: number;
  title?: string;
  description?: string | null;       // null hoặc "" là xoá; tương tự paymentDeadline và bốn ô người nhận, ngân hàng
  paymentDeadline?: string | null;
  beneficiaryName?: string | null;
  bankName?: string | null;
  bankBranch?: string | null;
  bankAccountNumber?: string | null;
  lines?: { id?: number; content: string; invoiceNumber?: string; amount: number; note?: string }[];
  replaceAll?: boolean;              // xem "Sửa dòng" bên dưới
}
```

**Số tiền** là số nguyên đồng, từ 0 tới 999.999.999.999.999 (`amount` của dòng và tổng). Ô nhập tự định dạng `1.200.000`
nhưng gửi lên số JSON `1200000`. Tổng và `amountInWords` do máy chủ tính, client hiện nguyên.

**Ai xem được phiếu nào:**

| Người gọi | Thấy |
|---|---|
| Người lập | Mọi phiếu của mình, kể cả nháp |
| Trưởng phòng | Phiếu đã gửi của phòng mình làm trưởng (phòng ghi trên phiếu) |
| Có `expense:read:all` (ADMIN luôn có) | Mọi phiếu đã gửi |
| Người khác, kể cả HR không có `expense:read:all` | Không thấy; mở bằng id thì 404 |

Nháp chỉ người lập thấy, kể cả ADMIN. Người duyệt được giao thêm vào phạm vi ở V-09.

**Danh sách:** `GET /v1/me/expense/requests` (tab "Phiếu của tôi") và `GET /v1/expense/requests` (tab "Phiếu cần xem", không
có nháp) cùng tham số `page`, `limit` (tối đa 100), `status`, `kind`, `categoryId`, `code`. `code` so bằng cả số hiệu mới và số
hiệu ở hệ thống cũ, không phân biệt hoa thường, bỏ khoảng trắng hai đầu; nửa số hiệu không khớp. Trả `{ data, meta }` như mọi
danh sách, mới nhất trước.

**Sửa dòng:** gửi `lines` là gửi **cả bộ** dòng sau khi sửa, theo thứ tự muốn hiện.

| Dòng gửi lên | Máy chủ làm |
|---|---|
| Có `id` của dòng đang có trên phiếu | Sửa tại chỗ, giữ `id`, chứng từ của dòng giữ nguyên |
| Không có `id` | Thêm dòng mới |
| Dòng đang có mà không gửi | Xoá dòng; chứng từ của dòng bị gỡ (muốn giữ thì chuyển nó đi trước, xem bên dưới) |
| `id` của phiếu khác, hoặc gửi một `id` hai lần | 400 `EXPENSE_LINE_NOT_IN_REQUEST` |

Client **luôn gửi lại `id`** của dòng cũ. Phiếu bị trả lại mà bộ gửi lên không còn `id` cũ nào, trong khi dòng cũ có chứng từ,
thì máy chủ trả **422 `EXPENSE_LINES_REPLACE_UNCONFIRMED`** và không lưu gì. `message` đã viết sẵn cho người dùng, ví dụ "Lưu như
vậy sẽ thay toàn bộ dòng và gỡ 3 chứng từ đang gắn với dòng cũ. Bạn xác nhận để tiếp tục.": hiện hộp xác nhận với câu này, người
dùng đồng ý thì gửi lại đúng body kèm `replaceAll: true`. Phiếu nháp chưa gửi lần nào không bị chặn.

**Chứng từ:** `POST …/attachments` dạng `multipart/form-data`, trường `file`, thêm `lineId` nếu là chứng từ của một dòng (bỏ
trống là chứng từ chung). Nhận PDF, JPG, PNG, WebP, kiểm theo nội dung file chứ không theo đuôi; tối đa 10 MB mỗi file, 10 chứng
từ mỗi phiếu. Response không có link: bấm xem thì gọi `GET …/attachments/:attachmentId/url` lấy `{ url, fileName, mimeType,
expiresIn: 3600 }` rồi mở `url` (PDF và ảnh mở thẳng trên trình duyệt). Gỡ chứng từ là xoá mềm: người lập vẫn mở được bằng id;
người khác chỉ mở được chứng từ đã gỡ nếu nó từng nằm trong một lần gửi (để xem lại các lần gửi trước), còn gỡ trước khi gửi thì
404. `PATCH …/attachments/:attachmentId` với `{ lineId: number | null }` chuyển chứng từ sang dòng khác của chính phiếu hoặc
thành chứng từ chung.

| Tình huống | Kết quả |
|---|---|
| Thiếu trường, sai kiểu, số tiền âm hoặc có phần lẻ, quá 100 dòng, ngày sai | 400 (`message` tiếng Việt theo từng ô) |
| `kind: 'SETTLEMENT'` | 400 `EXPENSE_KIND_NOT_AVAILABLE` |
| `beneficiaryKind: 'EXTERNAL'` | 400 `EXPENSE_BENEFICIARY_NOT_AVAILABLE` |
| Danh mục không có hoặc đã ngừng | 400 `EXPENSE_CATEGORY_UNAVAILABLE` |
| Tổng vượt 999.999.999.999.999 | 400 `EXPENSE_AMOUNT_TOO_LARGE` |
| Không có file / sai loại / đã đủ 10 chứng từ | 400 `EXPENSE_FILE_REQUIRED` / `EXPENSE_FILE_TYPE` / `EXPENSE_FILE_LIMIT` |
| File hơn 10 MB | 413 |
| Phiếu không có, đã xoá, hoặc người gọi không xem được | 404 `EXPENSE_REQUEST_NOT_FOUND` |
| Xem được phiếu nhưng không phải người lập mà sửa, xoá, đính kèm | 403 `EXPENSE_REQUEST_NOT_OWNER` |
| Sửa, đính kèm khi phiếu đang chờ duyệt hoặc đã xong; xoá phiếu không phải nháp | 409 `EXPENSE_REQUEST_NOT_EDITABLE` |
| Chứng từ không có trên phiếu này | 404 `EXPENSE_ATTACHMENT_NOT_FOUND` |
| Bỏ hết `id` dòng cũ ở phiếu bị trả lại, dòng cũ có chứng từ | 422 `EXPENSE_LINES_REPLACE_UNCONFIRMED` |
| Module chỉ xem | GET 200; POST, PATCH, DELETE 403 `MODULE_READ_ONLY` |

---

## 3. Nhật ký

| Ngày | Việc | Thay đổi |
|---|---|---|
| 10/12/2026 | V-04 | Mã module `EXPENSE`, ô `exp`, bốn permission, `GET /v1/me/expense/capabilities` |
| 11/12/2026 | V-07 | `GET/POST /v1/expense/categories`, `PATCH /v1/expense/categories/:id`; 6 danh mục và 3 luồng duyệt mặc định có sẵn |
| 11/12/2026 | V-08 | Lập, sửa, xoá phiếu nháp tạm ứng và đề nghị thanh toán; dòng; chứng từ; số tiền bằng chữ; `GET /v1/me/expense/requests`, `/v1/expense/requests/*` |
