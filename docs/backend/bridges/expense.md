# Bridge: Tạm ứng và thanh toán (`EXPENSE`)

Cho web `nhan-su` và mobile. Thiết kế: `docs/modules/19-expense.md`. Phiếu yêu cầu: `docs/templates/expense/tam-ung-thanh-toan.md`.
Kế hoạch từng việc: `docs/templates/expense/ke-hoach-trien-khai.md`. Mọi response bọc `{ success, data }` như các module khác.

> **Module đang dựng.** Bản này có phần khung (V-04), danh mục khoản chi (V-07), lập phiếu nháp kèm chứng từ (V-08), gửi,
> duyệt qua engine phê duyệt (V-09), giấy in PDF (V-10), người nhận và tài khoản (V-25), luật người duyệt (V-26, V-27) và phần
> cấu hình, cảnh báo, thông báo phân quyền (V-12). Chi tiền, quyết toán thêm ở V-16, V-19; mỗi lần thêm ghi vào mục "Nhật ký"
> cuối file. **Web làm màn hình theo bàn giao `_fe-prompt-expense-1.md` (V-13).** Tóm tắt mọi thứ web cần ở mục 3.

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
| `expense:reassign` | **Không ai** | Đổi người duyệt của phiếu bị kẹt (V-09). Không dùng `request:reassign` của phiếu đề xuất |

Không vai trò nào được gán sẵn (chốt 10/12/2026): ADMIN tick cho đúng người ở màn Phân quyền, nhóm "Tạm ứng và thanh toán".
Lập, gửi, thu hồi phiếu của mình và duyệt bước được giao (trưởng phòng, giám đốc) không cần permission.

---

## 2. Endpoints

| Method | Path | Auth | Ghi chú |
|---|---|---|---|
| GET | `/v1/me/expense/capabilities` | JWT | Người gọi có quyền gì trong module, để ẩn hiện tab, nút; `setupIncomplete` cho chấm đỏ menu Cài đặt (V-12) |
| GET | `/v1/me/expense/beneficiary` | JWT | Tài khoản trong hồ sơ của chính người gọi, đã che số, để form tạm ứng hiện ngay khi mở (V-13) |
| GET | `/v1/expense/flows/setup-warnings` | `expense:config` | Bước theo quyền chưa ai được giao quyền (V-12) |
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
| GET | `/v1/expense/requests/:id/approval-preview` | Người lập | Chuỗi người duyệt nếu gửi ngay bây giờ |
| PATCH | `/v1/expense/requests/:id/submit` | Người lập | Gửi duyệt, hoặc nộp lại phiếu bị trả lại |
| PATCH | `/v1/expense/requests/:id/approve` | Người giữ lượt | Đồng ý ở bước hiện tại |
| PATCH | `/v1/expense/requests/:id/reject` | Người giữ lượt | Từ chối, phải ghi lý do |
| PATCH | `/v1/expense/requests/:id/return` | Người giữ lượt | Trả lại để bổ sung, phải ghi cần bổ sung gì |
| PATCH | `/v1/expense/requests/:id/override` | ADMIN | Duyệt thay bước hiện tại, phải ghi lý do |
| PATCH | `/v1/expense/requests/:id/transfer` | Người giữ lượt | Chuyển lượt của mình cho người khác |
| PATCH | `/v1/expense/requests/:id/reassign` | `expense:reassign`, xem được phiếu | Đổi người duyệt của phiếu bị kẹt |
| PATCH | `/v1/expense/requests/:id/beneficiary` | `expense:review` (ADMIN luôn được), xem được phiếu, không phải người lập | Kế toán sửa người nhận, tài khoản của phiếu tạm ứng (V-25) |
| PATCH | `/v1/expense/requests/:id/cancel` | Người lập | Thu hồi (cả khi module chỉ xem) |
| GET | `/v1/expense/requests/:id/submissions` | JWT, xem được phiếu | Các lần gửi |
| GET | `/v1/expense/requests/:id/submissions/:round` | JWT, xem được phiếu | Một lần gửi kèm phần đổi so với lần trước |
| GET | `/v1/expense/requests/:id/print.pdf` | JWT, xem được phiếu | Giấy in PDF (V-10) |
| GET | `/v1/me/expense/approvals` | JWT | Phiếu chờ tôi duyệt |
| GET | `/v1/expense/flows` | `expense:config` | Luồng duyệt của ba loại phiếu |
| PUT | `/v1/expense/flows/:kind` | `expense:config` | Lưu luồng duyệt một loại phiếu (phiên bản mới) |

### `GET /v1/me/expense/capabilities`

```typescript
interface ExpenseCapabilities {
  readAll: boolean;      // expense:read:all
  review: boolean;       // expense:review
  reviewChief: boolean;  // expense:review:chief
  config: boolean;       // expense:config
  reassign: boolean;     // expense:reassign (V-09)
  setupIncomplete: boolean; // V-12: có bước theo quyền chưa ai được giao quyền; chỉ true với người có expense:config,
                         // khi module bật. Web hiện chấm đỏ ở menu Cài đặt phiếu chi
}
```

ADMIN luôn nhận mọi cờ `true` (trừ `setupIncomplete`, theo cấu hình thật). Người khác nhận `true` đúng với mã được tick qua vai trò. Chỉ để client ẩn hiện giao diện:
API vẫn kiểm lại ở từng route, nên client không được coi `false` là "server sẽ không chặn".

| Tình huống | Kết quả |
|---|---|
| Không có token | 401 |
| Module chưa cấp / đã tắt / quá hạn hơn 14 ngày | 403 `MODULE_NOT_SUBSCRIBED` / `MODULE_SUSPENDED` / `MODULE_LAPSED` |
| Module chỉ xem hoặc quá hạn trong 14 ngày | 200 (route đọc) |
| Nhân viên chưa được tick mã nào | 200, mọi cờ `false` |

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
  beneficiaryDiffersFromProfile: boolean; // V-25: khác hồ sơ người lập, web tô nổi bật cho người duyệt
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
  // Tạm ứng (ADVANCE): bốn ô dưới bị bỏ qua, luôn lấy từ hồ sơ (V-25). Web ẩn ô nhập, hiện số của hồ sơ chỉ để xem.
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
  beneficiaryName?: string | null;   // bốn ô người nhận chỉ có tác dụng với đề nghị thanh toán; tạm ứng bị bỏ qua (V-25)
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
| Người được giao duyệt ở bất kỳ vòng nào, kể cả duyệt thay theo uỷ quyền (từ V-09) | Phiếu đó, kể cả bước chưa tới lượt |
| Người khác, kể cả HR không có `expense:read:all` | Không thấy; mở bằng id thì 404 |

Nháp chỉ người lập thấy, kể cả ADMIN. Giám đốc chỉ thấy phiếu mình được giao duyệt, trừ khi được tick `expense:read:all`.

**Danh sách:** `GET /v1/me/expense/requests` (tab "Phiếu của tôi") và `GET /v1/expense/requests` (tab "Phiếu cần xem", không
có nháp) cùng tham số `page`, `limit` (tối đa 100), `status`, `kind`, `categoryId`, `code`. `status` nhận một hoặc nhiều
trạng thái, cách nhau dấu phẩy hoặc lặp tham số, ví dụ tab "Đã xong" gọi `status=APPROVED,REJECTED,CANCELLED`; một giá trị sai
là 400. `code` so bằng cả số hiệu mới và số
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
| File hơn 10 MB | 413 `FILE_TOO_LARGE`, `details.maxBytes` = 10485760 (mã chung mọi route upload, [api-response-envelope.md](./api-response-envelope.md)) |
| Phiếu không có, đã xoá, hoặc người gọi không xem được | 404 `EXPENSE_REQUEST_NOT_FOUND` |
| Xem được phiếu nhưng không phải người lập mà sửa, xoá, đính kèm | 403 `EXPENSE_REQUEST_NOT_OWNER` |
| Sửa, đính kèm khi phiếu đang chờ duyệt hoặc đã xong; xoá phiếu không phải nháp | 409 `EXPENSE_REQUEST_NOT_EDITABLE` |
| Chứng từ không có trên phiếu này | 404 `EXPENSE_ATTACHMENT_NOT_FOUND` |
| Bỏ hết `id` dòng cũ ở phiếu bị trả lại, dòng cũ có chứng từ | 422 `EXPENSE_LINES_REPLACE_UNCONFIRMED` |
| Module chỉ xem | GET 200; POST, PATCH, DELETE 403 `MODULE_READ_ONLY` |

### Giới hạn độ dài từng ô (thêm 15/12/2026)

Máy chủ cắt khoảng trắng hai đầu rồi mới đếm; vượt giới hạn trả 400 kèm câu báo của ô đó. Web đặt `maxlength` theo bảng.

| Ô | Tối đa | Nguồn |
|---|---|---|
| Tiêu đề phiếu `title` (bắt buộc) | 200 ký tự | `CreateExpenseRequestDto` (`src/modules/expense/dto/expense-request.dto.ts`) |
| Mô tả `description` | 5000 ký tự | `CreateExpenseRequestDto`, `UpdateExpenseRequestDto` |
| Người nhận `beneficiaryName`, ngân hàng `bankName`, chi nhánh `bankBranch` | 150 ký tự mỗi ô | `CreateExpenseRequestDto`, `UpdateExpenseRequestDto`, `UpdateExpenseBeneficiaryDto` |
| Số tài khoản `bankAccountNumber` | 30 ký tự | như trên |
| Số dòng `lines` | 100 dòng | `CreateExpenseRequestDto` (`EXPENSE_MAX_LINES`) |
| Nội dung dòng `content` (bắt buộc) | 500 ký tự | `ExpenseLineInputDto` |
| Số hoá đơn `invoiceNumber` | 50 ký tự | `ExpenseLineInputDto` |
| Ghi chú dòng `note` | 500 ký tự | `ExpenseLineInputDto` |
| Số tiền một dòng `amount` | 0 đến 999.999.999.999.999 | `ExpenseLineInputDto` (`EXPENSE_MAX_AMOUNT`) |
| Lý do sửa tài khoản `note` (bắt buộc) | 500 ký tự | `UpdateExpenseBeneficiaryDto` |
| Ghi chú, lý do khi duyệt, từ chối, trả lại, duyệt thay, chuyển lượt, đổi người duyệt | 2000 ký tự | `ApproveExpenseDto`, `RejectExpenseDto`, `ReturnExpenseDto`, `OverrideExpenseDto`, `TransferExpenseDto`, `ReassignExpenseDto` (`src/modules/expense/dto/expense-approval.dto.ts`) |
| Tên danh mục `name` | 100 ký tự | `CreateExpenseCategoryDto` (`src/modules/expense/dto/expense-category.dto.ts`) |
| Mã danh mục `code` | 2 đến 30 ký tự, chữ in hoa không dấu, số, dấu gạch dưới, bắt đầu bằng chữ | `CreateExpenseCategoryDto` |
| Tên bước luồng duyệt `name` | 100 ký tự | `FlowStepDto` (`src/modules/approval-engine/dto/flow.dto.ts`) |
| Ô tìm số hiệu `code` | 30 ký tự | `QueryExpenseRequestDto` |
| Chứng từ | 10 MB mỗi file, 10 chứng từ mỗi phiếu | `EXPENSE_FILE_MAX_BYTES`, `EXPENSE_FILE_MAX_COUNT` (`src/modules/expense/utils/expense-file.util.ts`) |

### Gửi, duyệt (V-09)

Đi qua engine phê duyệt dùng chung với phiếu đề xuất, nên các khái niệm bước, lượt, uỷ quyền, dòng thời gian giống hệt
[general-requests.md](./general-requests.md). Luồng mặc định 4 bước: Trưởng phòng → Kế toán kiểm (`expense:review`) → Kế toán
trưởng (`expense:review:chief`) → Giám đốc, mỗi bước một người đồng ý là đủ. Người lập không bao giờ là người duyệt phiếu của
mình. Bước không tìm được ai thì engine giao quản lý trực tiếp của người lập, không có thì HR.

**Chi tiết phiếu thêm các trường** (mọi route ghi trả lại chi tiết sau khi làm):

```typescript
interface ExpenseRequestDetail {
  // ... các trường ở V-08
  currentStep: {
    order: number;           // gửi lại làm `stepOrder` khi duyệt
    name: string;            // "Kế toán kiểm"
    dueAt: string | null;
    overdue: boolean;
    approvers: { id: number; fullName: string }[];  // người đang giữ lượt
  } | null;                  // null khi phiếu không chờ duyệt
  steps: RequestStep[];      // các bước của vòng mới nhất, như phiếu đề xuất (status, assignments, basis, dueAt…)
  timeline: TimelineEntry[]; // mọi vòng, cũ trước; action SUBMIT/RESUBMIT/APPROVE/REJECT/RETURN/OVERRIDE/TRANSFER/REASSIGN/CANCEL…
  canSubmit: boolean;        // người lập, nháp hoặc bị trả lại
  canDelete: boolean;        // người lập, nháp
  canCancel: boolean;        // người lập; bị trả lại, hoặc chờ duyệt mà chưa ai đồng ý ở vòng này
  canApprove: boolean;       // người gọi đang giữ lượt, và có quyền của bước nếu bước theo quyền (V-26); false thêm khi ADMIN
                             // ở bước theo quyền mà adminApprovedStep khác null (V-27)
  canReject: boolean;        // như canApprove nhưng không xét giới hạn của ADMIN (từ chối không tính); canReturn cùng giá trị
  canReturn: boolean;
  canTransfer: boolean;      // người gọi đang giữ lượt, kể cả khi thiếu quyền của bước (để giao lại)
  canOverride: boolean;      // ADMIN, phiếu đang chờ, không phải phiếu của mình: hiện nút "Duyệt thay"
  canOverrideApprove: boolean; // như canOverride, và chưa đồng ý bằng quyền quản trị ở bước khác (V-27); false thì
                             // hộp duyệt thay chỉ còn "Từ chối", "Trả lại"
  adminApprovedStep: { order: number; name: string } | null; // chỉ ADMIN: bước khác mà người gọi đã đồng ý bằng quyền
                             // quản trị trên phiếu này (V-27); null khi không có
  canReassign: boolean;      // có expense:reassign, phiếu đang chờ, không phải phiếu của mình
  canEditBeneficiary: boolean; // V-25: hiện nút "Sửa tài khoản nhận tiền" (tạm ứng; chờ duyệt, bị trả lại, đã duyệt;
                             // expense:review hoặc ADMIN; không phải người lập)
}
```

**Gửi:** `PATCH …/submit`, không có body. Cần ít nhất một dòng và tổng lớn hơn 0. Lần đầu máy chủ cấp số hiệu
`TU-0001/2026` (tạm ứng) hoặc `DNTT-0001/2026` (đề nghị thanh toán), đếm riêng từng loại, theo năm giờ Việt Nam, và ghi phòng
hiện tại của người lập vào phiếu. Từ đó phiếu giữ phòng này: nhân viên chuyển phòng rồi nộp lại thì bước trưởng phòng vẫn
theo phòng cũ (phòng cũ đổi trưởng phòng thì giao người mới; phòng cũ giải thể hoặc không còn trưởng phòng thì giao quản lý
trực tiếp, không có thì HR). Nộp lại phiếu bị trả lại giữ số hiệu, mở vòng mới và duyệt lại từ bước đầu. Nên gọi
`GET …/approval-preview` trước để hiện chuỗi người duyệt; nó trả các bước kèm người duyệt, `basis` (vì sao người này), `skipped`.

**Duyệt:** body như phiếu đề xuất, để nút duyệt nhanh trong thông báo dùng chung:

```typescript
// PATCH …/approve
{ stepOrder?: number; note?: string }
// PATCH …/reject — lý do bắt buộc, gửi `note` hoặc `rejectNote`
{ stepOrder?: number; note?: string; rejectNote?: string }
// PATCH …/return — cần bổ sung gì, bắt buộc
{ stepOrder?: number; note: string }
// PATCH …/override — chỉ ADMIN, lý do từ 5 ký tự
{ stepOrder?: number; decision: 'APPROVE' | 'REJECT' | 'RETURN'; note: string }
// PATCH …/transfer — người đang giữ lượt chuyển cho người khác
{ toEmployeeId: number; note?: string }
// PATCH …/reassign — đổi người duyệt của phiếu bị kẹt
{ fromEmployeeId: number; toEmployeeId: number; note: string }
```

Luôn gửi `stepOrder` là `currentStep.order` đang hiện trên màn. Hai người cùng bước bấm cùng lúc thì một người nhận 409
`REQUEST_NOT_PENDING`: tải lại chi tiết và báo "phiếu vừa được người khác xử lý". Đổi người duyệt dùng quyền `expense:reassign`,
không vai trò nào có sẵn (ADMIN tick cho đúng người; `request:reassign` của phiếu đề xuất không mở quyền này). Người gọi vẫn
phải xem được phiếu, nên thường cần thêm `expense:read:all`. Không đổi sang chính mình (người đổi không tự nhận lượt rồi tự
duyệt khoản chi), không đổi sang người lập.

**Bước theo quyền (V-26).** Bước "Kế toán kiểm" (`expense:review`), "Kế toán trưởng" (`expense:review:chief`), và mọi bước công
ty cấu hình kiểu `PERMISSION`, chỉ người có đúng quyền đó hoặc ADMIN mới đồng ý, từ chối, trả lại được, và chỉ những người đó
mới nhận được lượt khi chuyển lượt hay đổi người duyệt. Người giữ lượt mà thiếu quyền thì `canApprove`, `canReject`,
`canReturn` là false, `canTransfer` vẫn true: web ẩn ba nút quyết định, chỉ để "Chuyển lượt" (và "Đổi người duyệt" khi
`canReassign`). Ô chọn người nhận nên gợi ý người có quyền; chọn sai thì máy chủ trả 403 `EXPENSE_RECEIVER_PERMISSION_REQUIRED`
kèm câu tiếng Việt, hiện nguyên câu đó. Bước Trưởng phòng, Giám đốc không theo quyền nên không đổi.

**Người duyệt nghỉ việc (V-26).** Người đang giữ lượt nghỉ việc hoặc bị khoá thì lượt chuyển cho **người điều phối** (người có
`expense:reassign`), không có ai thì cho ADMIN; trước V-26 là HR. Người nhận được thông báo `NAVIGATE_ONLY` "… cần bạn giao
người duyệt" (không có nút duyệt nhanh), mở phiếu rồi đổi người duyệt. Ở bước theo quyền họ không bấm duyệt được (cờ như trên);
ở bước Trưởng phòng, Giám đốc thì vẫn bấm được, đây là giới hạn đã biết. Dòng thời gian có dòng `REASSIGN` không người làm, ghi
chú "Người duyệt đã nghỉ việc, hệ thống chuyển cho người điều phối để giao lại người duyệt".

**Quản trị viên đồng ý thay tối đa một bước (V-27).** Mỗi ADMIN chỉ **đồng ý** bằng quyền quản trị ở **một bước** trên một
phiếu, tính mọi vòng; vòng sau đồng ý lại đúng bước cũ thì được. "Bằng quyền quản trị" là duyệt thay (`PATCH …/override`,
quyết định lượt của người khác), hoặc đồng ý ở bước theo quyền (ADMIN luôn có tên ở bước "Kế toán kiểm", "Kế toán trưởng").
Từ chối, trả lại không tính. ADMIN giữ lượt ở bước Trưởng phòng, Giám đốc như người thường (VD ADMIN là giám đốc, hay được
chuyển lượt) thì không tính. ADMIN còn được gán một vai trò khác vai trò Admin mặc định mang `expense:review` /
`expense:review:chief` thì là người duyệt thường ở bước đòi đúng mã đó (V-27a): đồng ý không tính, không có thông báo, nhận
lượt được. Web làm theo cờ:

- `adminApprovedStep` khác null: trong hộp "Duyệt thay" hiện câu "Bạn đã đồng ý bằng quyền quản trị ở bước {name} của phiếu
  này nên không đồng ý thay được bước khác"; `canOverrideApprove` false, "Từ chối", "Trả lại" vẫn hiện. Nút "Đồng ý" thường
  theo `canApprove` (false ở bước theo quyền, trừ khi ADMIN có mã riêng của bước).
- Bấm cũ (cờ chưa tải lại) thì máy chủ trả 403 `EXPENSE_ADMIN_STEP_LIMIT` kèm câu tiếng Việt, hiện nguyên câu đó.
- Chuyển lượt, đổi người duyệt ở bước theo quyền cho một ADMIN đã đồng ý bằng quyền quản trị ở bước khác: 403
  `EXPENSE_RECEIVER_ADMIN_STEP_LIMIT`.

Mỗi lần ADMIN đồng ý bằng quyền quản trị, người được tick `expense:review:chief` (kể cả ADMIN có vai trò kế toán trưởng riêng) nhận thông báo `NAVIGATE_ONLY` "Thông tin:
Quản trị viên duyệt thay {loại}" (type `EXPENSE_REQUEST_ADMIN_APPROVED`), kèm email và push; không ai được tick thì các ADMIN
khác nhận, trừ chính người vừa duyệt thay.

**Người nhận, tài khoản (V-25).** Tạm ứng luôn trả vào tài khoản trong hồ sơ của người lập: form lập, sửa phiếu tạm ứng ẩn bốn
ô người nhận, ngân hàng (máy chủ bỏ qua nếu có gửi), chỉ hiện số của hồ sơ để xem (lấy ở `GET /v1/me/expense/beneficiary`, mô tả dưới); lần gửi đầu máy chủ chép lại từ hồ sơ. Đề
nghị thanh toán nhập tự do như cũ. Chi tiết có `beneficiaryDiffersFromProfile`: true thì tô nổi bật khối tài khoản cho người
duyệt, kèm câu "Tài khoản nhận tiền khác hồ sơ của người lập". Ảnh chụp lần gửi mới có cùng cờ ở `snapshot.request`.

**Tài khoản hồ sơ đã che (V-13, 15/12/2026).** `GET /v1/me/expense/beneficiary` trả tài khoản trong hồ sơ của chính người
gọi, không nhận tham số nên không xem được của người khác:

```typescript
interface ExpenseProfileBeneficiary {
  hasAccount: boolean;                    // false: hồ sơ chưa có số tài khoản, web nhắc bổ sung ở hồ sơ
  bankName: string | null;                // "Vietcombank"
  bankAccountHolder: string | null;       // "NGUYEN THI LAN"
  bankAccountNumberMasked: string | null; // "****5667": chỉ 4 số cuối, số ngắn hơn 5 ký tự che hết
}
```

Không có số đầy đủ, chi nhánh cũng không trả. Muốn xem đủ số thì vào hồ sơ (`POST /v1/me/profile/private`, cần nhập lại mật
khẩu); web đặt link "Sửa trong hồ sơ" cạnh khối này. Sau khi lưu nháp, chi tiết phiếu vẫn trả bốn trường đầy đủ như cũ cho
người lập.

Kế toán sửa tài khoản phiếu tạm ứng khi `canEditBeneficiary`:

```typescript
// PATCH …/beneficiary — trả chi tiết phiếu sau khi sửa
{
  beneficiaryName?: string | null;   // ô không gửi giữ nguyên; null hoặc "" là xoá trắng
  bankName?: string | null;
  bankBranch?: string | null;
  bankAccountNumber?: string | null;
  note: string;                      // lý do, bắt buộc, tối đa 500 ký tự
}
```

Phiếu chờ duyệt hoặc đã duyệt thì sau khi sửa quay lại duyệt từ bước đầu (vòng mới, `round` tăng, `status: PENDING`): web hỏi
xác nhận trước khi gửi, câu như "Phiếu sẽ quay lại duyệt từ bước đầu. Bạn sửa tài khoản?". Phiếu bị trả lại thì chỉ ghi, người
lập nộp lại như thường. Lỗi: 400 `EXPENSE_BENEFICIARY_UNCHANGED` (bốn ô y như cũ), 403 `EXPENSE_BENEFICIARY_SELF_EDIT` (phiếu
của chính mình), 409 `EXPENSE_BENEFICIARY_NOT_EDITABLE` (đề nghị thanh toán, phiếu từ chối, đã thu hồi); hiện nguyên câu máy
chủ trả. Người lập nhận thông báo `NAVIGATE_ONLY` "Kế toán đã sửa tài khoản nhận tiền" (type
`EXPENSE_REQUEST_BENEFICIARY_CHANGED`), kèm email và push; thông báo ghi ngân hàng mới và 4 số cuối tài khoản dạng `****1234`,
không bao giờ có số đầy đủ (V-25b).

Dòng thời gian của vòng mới (V-25b): ngay trước dòng `RESUBMIT` ("Nộp lại", đứng tên người lập) có một dòng `action: 'AMEND'`,
`actionLabel: 'Sửa phiếu'`, `actor` là kế toán, `note` là "{kế toán} sửa tài khoản: {lý do} → duyệt lại từ đầu". Web hiện như
các dòng khác (người làm, nhãn, ghi chú); không cần xử lý riêng. Bị trả lại thì không mở vòng nên không có dòng này.
Vòng cũ (đang chờ duyệt) kết thúc bằng một dòng `action: 'CANCEL'`, `actionLabel: 'Đóng vòng (sửa tài khoản)'`, `actor` là kế
toán, `note` "Đóng vòng vì kế toán sửa tài khoản nhận tiền.". Đây không phải người lập thu hồi phiếu (thu hồi thật vẫn có nhãn
"Thu hồi"); dòng ghi trước 16/12/2026 có nhãn "Đóng vòng".

**Một người duyệt nhiều bước (B20, giữ nguyên).** Người giữ lượt của bước kế đều vừa đồng ý ở bước trước thì bước kế tự qua.
Dòng thời gian có dòng `AUTO_APPROVE` ("Tự duyệt vì vừa đồng ý ở bước trước"), từ V-27 `detail` là tên người đó; giấy in ghi
bước đó với tên người và có ô ký mang tên người đó.

**Thu hồi:** `PATCH …/cancel`, không có body. Được khi phiếu bị trả lại, hoặc đang chờ duyệt mà chưa ai đồng ý ở vòng này.
Phiếu nháp thì xoá bằng `DELETE`. Vẫn thu hồi được khi module ở chế độ chỉ xem; người đang giữ lượt nhận thông báo.

**Hộp chờ duyệt:** `GET /v1/me/expense/approvals` trả `{ data: ExpensePendingItem[] }`, hạn gần nhất trước. Mỗi phần tử là
`ExpenseRequestListItem` cộng `myStep: { order, name, dueAt, overdue, onBehalfOf }` (`onBehalfOf` khác null khi duyệt thay
theo uỷ quyền). Số đếm cùng nghĩa ở `expenseRequests` của `GET /v1/approval/counts` ([approval.md](./approval.md)).

**Lần gửi:** mỗi lần gửi lưu một ảnh chụp không sửa được. `GET …/submissions` trả
`{ round, submittedAt, owner, triggeredBy, submittedBy }[]`; `GET …/submissions/:round` trả thêm `snapshot`, `diff`. `owner` là
người lập phiếu. `triggeredBy` là người thao tác làm mở lần gửi: người lập khi gửi, nộp lại; kế toán khi sửa tài khoản làm phiếu
duyệt lại (V-25b), nên web ghi "Kế toán X sửa tài khoản" thay vì "X gửi". `submittedBy` giữ cho client cũ, cùng giá trị
`triggeredBy` (thêm 16/12/2026).

```typescript
interface ExpenseSubmission {
  round: number;
  submittedAt: string;
  owner: { id: number; code: string; fullName: string } | null;
  triggeredBy: { id: number; code: string; fullName: string } | null;
  submittedBy: { id: number; code: string; fullName: string } | null;   // cũ, = triggeredBy
  snapshot: {
    schemaVersion: 1;
    ownerId?: number;          // vắng ở ảnh chụp trước 16/12/2026
    triggeredById?: number;    // vắng ở ảnh chụp trước 16/12/2026
    request: { kind; code; title; description; categoryId; categoryName; amount: string; paymentDeadline;
               departmentId; departmentName; beneficiaryKind; beneficiaryName; bankName; bankBranch; bankAccountNumber;
               beneficiaryDiffersFromProfile?: boolean };   // vắng ở ảnh chụp trước V-25
    lines: { lineId: number; order: number; content: string; invoiceNumber: string | null; amount: string; note: string | null }[];
    attachments: { attachmentId: number; lineId: number | null; fileName: string; mimeType: string; size: number }[];
  };
  diff: {                    // null ở vòng 1
    request: { field: string; before: string | number | null; after: string | number | null }[];
    lines: { added: SnapshotLine[]; removed: SnapshotLine[]; changed: { lineId: number; changes: FieldChange[] }[] };
    attachments: { added: SnapshotAttachment[]; removed: SnapshotAttachment[];
                   moved: { attachmentId: number; fileName: string; fromLineId: number | null; toLineId: number | null }[] };
  } | null;
}
```

Số tiền trong ảnh chụp là chuỗi (`"1200000"`). Ảnh chụp không có link file: mở chứng từ của vòng cũ bằng
`GET …/attachments/:attachmentId/url`, kể cả chứng từ đã gỡ sau đó.

**Các trường có thể có trong phần đổi** (nguồn `REQUEST_FIELDS`, `LINE_FIELDS` ở
`src/modules/expense/utils/expense-submission-diff.util.ts`). `ownerId`, `triggeredById`, `code`, `kind`,
`beneficiaryDiffersFromProfile` không bao giờ có.

| Ở đâu | `field` | Kiểu `before`, `after` | Nhãn gợi ý cho web |
|---|---|---|---|
| `diff.request` | `title` | chuỗi | Tiêu đề |
| | `description` | chuỗi, null | Mô tả |
| | `categoryId` | số (id) | ẩn, hiện bằng dòng `categoryName` |
| | `categoryName` | chuỗi | Danh mục |
| | `amount` | chuỗi số VND | Tổng tiền |
| | `paymentDeadline` | chuỗi `YYYY-MM-DD`, null | Hạn thanh toán |
| | `departmentId` | số, null | ẩn, hiện bằng dòng `departmentName` |
| | `departmentName` | chuỗi, null | Phòng |
| | `beneficiaryKind` | mã `EMPLOYEE` | ẩn (hiện chỉ có một giá trị) |
| | `beneficiaryName` | chuỗi, null | Người nhận |
| | `bankName` | chuỗi, null | Ngân hàng |
| | `bankBranch` | chuỗi, null | Chi nhánh |
| | `bankAccountNumber` | chuỗi, null | Số tài khoản |
| `diff.lines.changed[].changes` | `order` | số | Thứ tự |
| | `content` | chuỗi | Nội dung |
| | `invoiceNumber` | chuỗi, null | Số hoá đơn |
| | `amount` | chuỗi số VND | Số tiền |
| | `note` | chuỗi, null | Ghi chú |

**Luồng duyệt (cài đặt):** `GET /v1/expense/flows` trả `{ kind, kindLabel, version, steps }[]` cho `ADVANCE`, `PAYMENT`,
`SETTLEMENT`. `PUT /v1/expense/flows/:kind` nhận `{ steps, expectedVersion }` cùng dạng với luồng phiếu đề xuất. Trường
dùng được trong điều kiện: `amountVnd` (số, VD bước Giám đốc chỉ khi `amountVnd >= 10000000`), `categoryId` (id danh mục,
so như lựa chọn), `submitter.departmentId`, `submitter.role`. Không nhận kiểu người duyệt `SUBMITTER_PICK`. Lưu là thêm
phiên bản mới: phiếu đang chờ duyệt giữ chuỗi đã tính lúc gửi. Mỗi bước trả về có thêm `order`. Sau lần lưu đầu tiên,
bước không có hạn hay không có điều kiện mang `slaHours: null`, `condition: null`, còn luồng mặc định chưa từng lưu thì
vắng hai trường này, nên web coi null và vắng là như nhau.

**Thông báo:** `refType: 'expense_request'`, `refId` là id phiếu. Người tới lượt nhận thông báo `APPROVE_REJECT` (nút duyệt
nhanh gọi `/v1/expense/requests/{id}/approve`, `/reject`); người điều phối nhận lượt của người nghỉ việc nhận `NAVIGATE_ONLY`
(V-26); người có `expense:review:chief` nhận `NAVIGATE_ONLY` khi ADMIN đồng ý bằng quyền quản trị (V-27, type
`EXPENSE_REQUEST_ADMIN_APPROVED`); người lập nhận kết quả. Web mở `/tam-ung-thanh-toan?id={id}`, hộp
chờ duyệt ở `/tam-ung-thanh-toan?tab=cho-duyet`: màn hình V-12 phải nhận hai đường này. Nội dung ở
`docs/notifications/notification-content-map.md`. Mobile chưa có màn hình thì mở danh sách thông báo như `refType` lạ khác.

| Tình huống | Kết quả |
|---|---|
| Gửi phiếu chưa có dòng / tổng 0 | 400 `EXPENSE_REQUEST_NO_LINES` / `EXPENSE_REQUEST_ZERO_AMOUNT` |
| Gửi lần đầu khi danh mục của phiếu đã ngừng dùng | 400 `EXPENSE_CATEGORY_UNAVAILABLE` |
| Gửi phiếu đang chờ duyệt hoặc đã xong | 409 `EXPENSE_REQUEST_NOT_EDITABLE` |
| Từ chối, trả lại, đổi người duyệt không ghi lý do | 400 `EXPENSE_NOTE_REQUIRED` |
| Không giữ lượt ở bước hiện tại | 403 `REQUEST_NOT_ASSIGNEE` |
| Giữ lượt nhưng thiếu quyền của bước theo quyền (đồng ý, từ chối, trả lại) | 403 `EXPENSE_STEP_PERMISSION_REQUIRED` |
| Chuyển lượt, đổi người duyệt cho người thiếu quyền của bước theo quyền | 403 `EXPENSE_RECEIVER_PERMISSION_REQUIRED` |
| ADMIN đồng ý (duyệt, hoặc duyệt thay "Đồng ý") khi đã đồng ý bằng quyền quản trị ở bước khác của phiếu | 403 `EXPENSE_ADMIN_STEP_LIMIT` |
| Chuyển lượt, đổi người duyệt bước theo quyền cho ADMIN đã đồng ý bằng quyền quản trị ở bước khác | 403 `EXPENSE_RECEIVER_ADMIN_STEP_LIMIT` |
| Tự quyết phiếu của mình | 403 `REQUEST_SELF_APPROVE` |
| `stepOrder` khác bước hiện tại, hoặc người khác vừa quyết định | 409 `REQUEST_NOT_PENDING` |
| Quyết định khi phiếu không còn chờ duyệt | 409 `EXPENSE_REQUEST_NOT_PENDING` |
| Duyệt thay mà không phải ADMIN / phiếu của chính mình | 403 `EXPENSE_OVERRIDE_FORBIDDEN` / `EXPENSE_SELF_OVERRIDE` |
| Chuyển lượt cho người lập / cho chính người đang giữ / người nhận đã nghỉ | 400 `REQUEST_SELF_APPROVER` / `REQUEST_TRANSFER_SAME` / `REQUEST_TRANSFER_INVALID` |
| Đổi người duyệt trên phiếu của chính mình / sang chính mình / sang người lập | 403 `EXPENSE_SELF_REASSIGN` / 400 `EXPENSE_REASSIGN_TO_SELF` / 400 `EXPENSE_REASSIGN_TO_SUBMITTER` |
| Thu hồi khi đã có người đồng ý ở vòng này | 409 `REQUEST_ALREADY_IN_PROGRESS` |
| Thu hồi phiếu nháp hoặc phiếu đã kết thúc | 409 `EXPENSE_REQUEST_NOT_CANCELLABLE` |
| Lần gửi không có | 404 `EXPENSE_SUBMISSION_NOT_FOUND` |
| Lưu luồng có `SUBMITTER_PICK` / sai cấu trúc / `expectedVersion` cũ | 400 `EXPENSE_FLOW_PICK_NOT_SUPPORTED` / 400 `APPROVAL_FLOW_INVALID` / 409 `APPROVAL_FLOW_CHANGED` |
| Module chỉ xem | Xem 200; gửi, duyệt, chuyển, lưu luồng 403 `MODULE_READ_ONLY`; thu hồi vẫn được |

### Giấy in (V-10)

`GET /v1/expense/requests/:id/print.pdf` trả thẳng file PDF khổ A4, không bọc `{ success, data }`: `Content-Type:
application/pdf`, `Content-Disposition: inline; filename="DNTT-0001-2026.pdf"` (dấu `/` của số hiệu thành `-`, nháp là
`NHAP-<id>.pdf`), `Cache-Control: no-store`. Lỗi vẫn là JSON như các route khác. Phạm vi xem giống hệt chi tiết phiếu: nháp chỉ
người lập in được, người khác nhận 404. Module chỉ xem vẫn in được. In không ghi nhật ký, không đổi gì trong database.

Web gọi bằng `fetch` kèm token rồi mở blob ở tab mới (thẻ `<a href>` thường không gửi được token). Mobile tải về rồi mở bằng trình
xem PDF của máy.

Nội dung giấy in:

- Logo và tên công ty. Logo chỉ in khi là PNG hoặc JPEG; logo WebP thì giấy in chỉ có tên.
- Tiêu đề theo loại phiếu ("GIẤY ĐỀ NGHỊ TẠM ỨNG", "GIẤY ĐỀ NGHỊ THANH TOÁN"), số hiệu, số cũ nếu có, ngày gửi lần đầu (nháp
  thì ngày lập).
- Người đề nghị, phòng ban, danh mục, nội dung, thời hạn thanh toán, người nhận tiền, ngân hàng, số tài khoản; bảng dòng có tổng
  và số tiền bằng chữ.
- Quá trình duyệt của vòng mới nhất: mỗi bước ghi người **đã bấm** và thời điểm, kết quả kèm lý do. Duyệt thay theo uỷ quyền và
  quản trị viên quyết định thay đều ghi rõ. Người cùng bước không cần duyệt nữa và lượt đã chuyển cho người khác không được in.
  Bước đang chờ ghi người đang giữ lượt; bước sau ghi "Chưa tới lượt"; bước bỏ qua ghi lý do. Bước tự qua theo B20 ghi tên người
  vừa đồng ý ở bước trước và "Tự duyệt vì vừa đồng ý ở bước trước" (V-27).
- Ô ký: người đề nghị và mỗi bước một ô, in sẵn tên người đã đồng ý ở bước đó. Bước tự qua theo B20 cũng có ô, mang tên người
  đã đồng ý ở bước trước.
- Phiếu chưa duyệt xong có dấu chìm chéo trang (NHÁP, ĐANG DUYỆT, CẦN BỔ SUNG, BỊ TỪ CHỐI, ĐÃ THU HỒI) và dòng "Phiếu chưa duyệt
  xong, chưa dùng để chi". Phiếu đã duyệt không có dấu chìm.
- Chân trang: giờ in, người in, số trang.

### Cấu hình, uỷ quyền, phân quyền (V-12)

**Cảnh báo cấu hình.** `GET /v1/expense/flows/setup-warnings` (`expense:config`) trả mảng; rỗng khi đủ người hoặc module không ở
trạng thái bật. Mỗi phần tử là một mã quyền mà luồng tạm ứng, đề nghị thanh toán dùng ở bước kiểu `PERMISSION` nhưng chưa người
đang làm việc nào có qua vai trò riêng (vai trò Admin mặc định tick sẵn mọi mã nên không tính). Khi đó bước chỉ quản trị viên
duyệt được, mà mỗi quản trị viên chỉ đồng ý thay một bước trên một phiếu (V-27).

```typescript
interface ExpenseSetupWarning {
  permission: string;          // 'expense:review:chief'
  permissionName: string;      // 'Duyệt bước kế toán trưởng của phiếu chi'
  usedIn: { kind: 'ADVANCE' | 'PAYMENT'; kindLabel: string; stepName: string }[];
  message: string;             // câu tiếng Việt, hiện nguyên
}
```

Màn Cài đặt (luồng duyệt) hiện khung cảnh báo trên cùng, mỗi phần tử một dòng `message`, kèm nút "Mở màn Phân quyền"
(`/management/roles`). Menu Cài đặt có chấm đỏ khi `capabilities.setupIncomplete`. Không chặn thao tác nào. Tải lại cảnh báo sau
khi lưu luồng (đổi mã quyền của bước thì cảnh báo đổi theo).

**Uỷ quyền (B23).** `POST /v1/approval-delegations` trả thêm `warnings[]` (mô tả kiểu ở `general-requests.md` mục 2.4). Phiếu chi
cho hai loại dòng: theo phiếu (`targetId`, `targetCode`, `stepName`: người được uỷ quyền thiếu quyền của bước đang đợi người uỷ
quyền ở phiếu đó) và theo mã (`targetId: null`: người uỷ quyền có `expense:review` / `expense:review:chief`, người nhận không có).
Người nhận là ADMIN (V-12b, 15/12/2026) chỉ tính mã qua vai trò riêng, không tính vai trò Admin mặc định: thiếu thì vẫn có hai
loại dòng trên, `message` nói đồng ý ở bước đó sẽ tính là duyệt thay, mỗi quản trị viên tối đa một bước trên một phiếu. Dạng
dòng không đổi. Uỷ quyền vẫn tạo; web hiện cảnh báo, không chặn.

**Thông báo N-11.** Khi có người mới được cấp `expense:review` / `expense:review:chief` qua một vai trò, kế toán trưởng và các
ADMIN (trừ người thao tác, người vừa được cấp) nhận thông báo `NAVIGATE_ONLY` "Thông tin: Có người được cấp quyền kế toán"
(type `EXPENSE_REVIEWER_GRANTED`, `refType: 'role'`, `targetUrl: '/management/roles'`), kèm email và push. Nhân viên chuyển tới
từ công ty khác mà vai trò được gán có mã này cũng báo ở công ty nhận, người thao tác ghi "Hệ thống (chuyển công ty)" (V-12b).
Web chỉ mở đường dẫn, không cần màn mới.

---

## 3. Tóm tắt cho web (V-13)

| Việc | Lấy từ đâu | Ghi chú |
|---|---|---|
| Đường dẫn | `/tam-ung-thanh-toan?id={id}` (chi tiết), `/tam-ung-thanh-toan?tab=cho-duyet` (hộp chờ duyệt) | Thông báo phiếu chi mở hai đường này; nằm ngoài `/management` vì người duyệt có vai trò EMPLOYEE |
| Tab, nút theo quyền | `GET /v1/me/expense/capabilities` | `config` mở Cài đặt; `setupIncomplete` chấm đỏ; `reassign` cho nút đổi người duyệt |
| Lập, sửa tạm ứng | V-25 | Ẩn bốn ô người nhận, ngân hàng; hiện số của hồ sơ chỉ để xem |
| Người duyệt thấy tài khoản khác hồ sơ | `beneficiaryDiffersFromProfile` | Tô nổi bật khối tài khoản |
| Kế toán sửa tài khoản tạm ứng | `canEditBeneficiary`, `PATCH …/beneficiary` | Hỏi xác nhận khi phiếu chờ duyệt, đã duyệt (duyệt lại từ đầu) |
| Nút đồng ý, từ chối, trả lại | `canApprove`, `canReject`, `canReturn` | Theo quyền bước (V-26) và giới hạn ADMIN (V-27); không tự suy |
| Chuyển lượt, đổi người duyệt | `canTransfer`, `canReassign` | Bấm sai người thì hiện câu 403 server trả |
| Duyệt thay (ADMIN) | `canOverride`, `canOverrideApprove`, `adminApprovedStep` | `adminApprovedStep` khác null: hộp duyệt thay chỉ còn từ chối, trả lại, kèm câu giải thích |
| Dòng thời gian | `timeline[]` | Hiện `actionLabel`, người làm, ghi chú; có cả `AMEND` ("Sửa phiếu", V-25b) |
| Cảnh báo cấu hình | `GET /v1/expense/flows/setup-warnings` | Khung trên cùng màn Cài đặt |
| Uỷ quyền | `warnings[]` của `POST /v1/approval-delegations` | Màn Uỷ quyền đã có (trang hồ sơ), hiện cảnh báo sau khi lưu |

---

## 4. Nhật ký

| Ngày | Việc | Thay đổi |
|---|---|---|
| 10/12/2026 | V-04 | Mã module `EXPENSE`, ô `exp`, bốn permission, `GET /v1/me/expense/capabilities` |
| 11/12/2026 | V-07 | `GET/POST /v1/expense/categories`, `PATCH /v1/expense/categories/:id`; 6 danh mục và 3 luồng duyệt mặc định có sẵn |
| 11/12/2026 | V-08 | Lập, sửa, xoá phiếu nháp tạm ứng và đề nghị thanh toán; dòng; chứng từ; số tiền bằng chữ; `GET /v1/me/expense/requests`, `/v1/expense/requests/*` |
| 11/12/2026 | V-09 | Gửi, duyệt, trả lại, từ chối, duyệt thay, chuyển, đổi người duyệt, thu hồi; số hiệu `TU-`, `DNTT-`; ảnh chụp lần gửi và phần đổi; hộp chờ duyệt `GET /v1/me/expense/approvals`, khoá `expenseRequests`; luồng `GET/PUT /v1/expense/flows`; chi tiết thêm `currentStep`, `steps`, `timeline`, cờ `can*`; người được giao duyệt xem được phiếu; thông báo `refType: expense_request`; quyền mới `expense:reassign`, `GET /v1/me/expense/capabilities` thêm `reassign` |
| 11/12/2026 | V-10 | Giấy in `GET /v1/expense/requests/:id/print.pdf`: người duyệt thật của vòng mới nhất, dấu chìm khi chưa duyệt xong, logo công ty |
| 11/12/2026 | V-26 | Bước theo quyền: chỉ người có quyền hoặc ADMIN quyết định, nhận lượt; `canApprove`, `canReject`, `canReturn` tính thêm quyền của bước, `canTransfer` giữ theo người giữ lượt; 403 `EXPENSE_STEP_PERMISSION_REQUIRED`, `EXPENSE_RECEIVER_PERMISSION_REQUIRED`. Người duyệt nghỉ việc thì lượt về người điều phối (`expense:reassign`), không có thì ADMIN, thông báo `NAVIGATE_ONLY` |
| 11/12/2026 | V-27 | ADMIN đồng ý bằng quyền quản trị tối đa một bước trên phiếu (mọi vòng; từ chối, trả lại không tính): chi tiết thêm `canOverrideApprove`, `adminApprovedStep`, `canApprove` xét thêm giới hạn; 403 `EXPENSE_ADMIN_STEP_LIMIT`, `EXPENSE_RECEIVER_ADMIN_STEP_LIMIT`; thông báo `EXPENSE_REQUEST_ADMIN_APPROVED` cho người có `expense:review:chief` (không có thì ADMIN khác). Dòng `AUTO_APPROVE` có `detail` là tên người; giấy in ghi bước tự qua và ô ký của bước đó |
| 14/12/2026 | V-27a | ADMIN còn được gán vai trò khác vai trò Admin mặc định mang `expense:review` / `expense:review:chief` là người duyệt thường ở bước đòi mã đó: `canApprove` true, không tính giới hạn, không có thông báo `EXPENSE_REQUEST_ADMIN_APPROVED`, nhận lượt được; ADMIN có vai trò kế toán trưởng riêng cũng nhận thông báo đó khi ADMIN khác duyệt thay. Không đổi trường nào |
| 14/12/2026 | V-25 | Tạm ứng: bốn ô người nhận, ngân hàng khi lập, sửa bị bỏ qua, luôn lấy từ hồ sơ. Route mới `PATCH /v1/expense/requests/:id/beneficiary` cho kế toán, ADMIN (lý do bắt buộc; chờ duyệt, đã duyệt thì duyệt lại từ đầu). Chi tiết thêm `beneficiaryDiffersFromProfile`, `canEditBeneficiary`; ảnh chụp lần gửi thêm `beneficiaryDiffersFromProfile`. Thông báo mới `EXPENSE_REQUEST_BENEFICIARY_CHANGED` cho người lập |
| 14/12/2026 | V-25b | Thông báo, email `EXPENSE_REQUEST_BENEFICIARY_CHANGED` ghi ngân hàng mới và `****1234`. Dòng thời gian có loại hành động mới `AMEND` ("Sửa phiếu") ngay trước dòng nộp lại của vòng mở vì kế toán sửa tài khoản |
| 14/12/2026 | V-12 | `GET /v1/expense/flows/setup-warnings`; capabilities thêm `setupIncomplete`; `POST /v1/approval-delegations` thêm `warnings[]`; thông báo mới `EXPENSE_REVIEWER_GRANTED` (`refType: 'role'`). Thêm mục 3 tóm tắt cho web; bàn giao `_fe-prompt-expense-1.md` |
| 15/12/2026 | V-12b | Uỷ quyền cho ADMIN không có mã kế toán qua vai trò riêng vẫn có `warnings[]` (câu duyệt thay). N-11 gửi cả khi nhân viên chuyển tới từ công ty khác. Rà Swagger mọi route phiếu chi với response thật: hai danh sách khai đúng `{ data, meta }`, ảnh chụp lần gửi và phần đổi có đủ trường, bước luồng duyệt có `slaHours`, `condition` null được, PDF khai kiểu file, route có `:id` khai 400 khi id không phải số; bridge thêm `beneficiaryDiffersFromProfile` ở `snapshot.request` và câu về null của bước luồng. Không đổi response nào |
| 15/12/2026 | V-13 (hỗ trợ web) | `status` của hai danh sách phiếu nhận nhiều trạng thái (`A,B` hoặc lặp tham số), để tab "Đã xong" gọi một lần. Một giá trị vẫn như cũ |
| 15/12/2026 | V-13 (contract) | Route mới `GET /v1/me/expense/beneficiary` (tài khoản hồ sơ đã che). File quá cỡ trả 413 `FILE_TOO_LARGE` kèm `details.maxBytes` ở mọi route upload. Bảng giới hạn độ dài từng ô kèm DTO nguồn |
| 16/12/2026 | V-13 (sau lô C) | Lần gửi có `owner` (người lập), `triggeredBy` (người thao tác); ảnh chụp mới lưu `ownerId`, `triggeredById`; `submittedBy` giữ, cùng giá trị `triggeredBy`. Dòng vòng cũ bị đóng khi kế toán sửa tài khoản có nhãn "Đóng vòng (sửa tài khoản)" thay cho "Thu hồi". Bảng các `field` có thể có trong phần đổi |
