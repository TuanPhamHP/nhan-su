# Bàn giao FE: module Tạm ứng và thanh toán (`EXPENSE`), web `nhan-su` (V-13)

Soạn 14/12/2026 ở V-12 (BE nhánh `feat/expense-bridge-handoff-v12`). **Chưa giao.** Giao khi bắt đầu V-13 và BE V-12 đã vào
`develop`. Việc lớn, chia lô được (gợi ý cuối mục ④). Gộp cả việc nhỏ còn treo của phiếu đề xuất (ô đổi người duyệt, mục ④.F),
thay cho bàn giao riêng `_fe-prompt-general-request-reassign.md`.

## ① Repo, nhánh

- Repo: `/home/tuanpham/work/hr-system/nhan-su`, nhánh mới từ `develop`, ví dụ `feat/expense-web-v13`. Mỗi lô một commit.
- Push: `git push git@github.com:TuanPhamHP/nhan-su.git <nhánh>` (remote HTTPS không có credential). PR nhắm **develop**:
  `https://github.com/TuanPhamHP/nhan-su/compare/develop...<nhánh>?expand=1` (link `pull/new` mặc định nhắm main, đừng dùng).
- Backend chạy thử: sandbox của BE (`hr-system-be/scripts/smoke/expense/lib/sandbox.cjs`) hoặc `.118` khi V-12 đã deploy.

## ② Đọc trước

1. `nhan-su/CLAUDE.md`.
2. `docs/backend/bridges/expense.md`, **mục 3 "Tóm tắt cho web"** trước, rồi các mục 1, 2 (route, kiểu dữ liệu, mã lỗi, luật).
3. `docs/backend/bridges/general-requests.md` mục 2.4 (uỷ quyền, `warnings[]`) và hai mã `REQUEST_REASSIGN_TO_SELF`,
   `REQUEST_REASSIGN_TO_SUBMITTER`.
4. `docs/backend/bridges/fcm-notifications.md`, các dòng `EXPENSE_*`.
5. Type: khớp `../hr-system-be/docs/openapi.json` (bản sống), **không** dùng `nhan-su/docs/api-endpoint.json` (đã cũ).
6. Quy ước UI của dự án (đã bị góp ý nhiều lần, giữ đúng): chữ thuần Việt đời thường, không "task, approve, workflow"; ô nhập số
   tự định dạng `1.200.000` nhưng gửi số JSON; mô tả trang gom vào icon ⓘ cạnh tiêu đề, không để đoạn chữ dưới tiêu đề; ô chọn
   dùng `UiSelect`; mọi lỗi BE hiện toast đúng `error.message`, không trắng màn.

## ③ Thay đổi API (đã có trên BE)

Toàn bộ module là mới với web. Bảng dưới gom những gì web phải dùng; chi tiết kiểu dữ liệu ở bridge.

| Nhóm | Route | Ghi chú |
|---|---|---|
| Quyền | `GET /v1/me/expense/capabilities` | `readAll`, `review`, `reviewChief`, `config`, `reassign`, `setupIncomplete` (V-12) |
| Danh mục | `GET/POST /v1/expense/categories`, `PATCH /v1/expense/categories/:id` | Ghi cần `expense:config` |
| Phiếu | `GET /v1/me/expense/requests`, `GET/POST /v1/expense/requests`, `GET/PATCH/DELETE /v1/expense/requests/:id` | Sửa dòng gửi lại `id` dòng cũ; 422 `EXPENSE_LINES_REPLACE_UNCONFIRMED` thì hỏi xác nhận rồi gửi lại `replaceAll: true` |
| Chứng từ | `POST/PATCH/DELETE /v1/expense/requests/:id/attachments[/:attachmentId]`, `GET …/:attachmentId/url` | Link sống 1 giờ, xin lúc bấm |
| Gửi, duyệt | `GET …/approval-preview`, `PATCH …/submit`, `approve`, `reject`, `return`, `override`, `transfer`, `reassign`, `cancel` | Luôn gửi `stepOrder` = `currentStep.order` |
| Lần gửi | `GET …/submissions`, `GET …/submissions/:round` | Ảnh chụp và phần đổi so với lần trước |
| Giấy in | `GET …/print.pdf` | `fetch` kèm token, mở blob ở tab mới |
| Tài khoản (V-25) | `PATCH …/beneficiary` | Chỉ khi `canEditBeneficiary`; `note` bắt buộc |
| Hộp duyệt | `GET /v1/me/expense/approvals`; số đếm khoá `expenseRequests` ở `GET /v1/approval/counts` | |
| Cài đặt | `GET /v1/expense/flows`, `PUT /v1/expense/flows/:kind`, `GET /v1/expense/flows/setup-warnings` (V-12) | |
| Uỷ quyền (B23) | `POST /v1/approval-delegations` trả thêm `warnings[]` | Không chặn tạo |

Cờ trên chi tiết phiếu, **web dùng nguyên, không tự suy luật**: `canEdit`, `canSubmit`, `canDelete`, `canCancel`, `canApprove`,
`canReject`, `canReturn`, `canTransfer`, `canOverride`, `canOverrideApprove`, `adminApprovedStep`, `canReassign`,
`canEditBeneficiary`, `beneficiaryDiffersFromProfile`. Mã lỗi 403 hay gặp: `EXPENSE_STEP_PERMISSION_REQUIRED`,
`EXPENSE_RECEIVER_PERMISSION_REQUIRED`, `EXPENSE_ADMIN_STEP_LIMIT`, `EXPENSE_RECEIVER_ADMIN_STEP_LIMIT`,
`EXPENSE_BENEFICIARY_SELF_EDIT`; 409 `REQUEST_NOT_PENDING` (người khác vừa xử lý, tải lại chi tiết).

Thông báo: `refType: 'expense_request'` mở `/tam-ung-thanh-toan?id={refId}`; `EXPENSE_REQUEST_PENDING` có nút duyệt nhanh
(`APPROVE_REJECT`, endpoint `/v1/expense/requests/{id}/approve`, `/reject`); `EXPENSE_REVIEWER_GRANTED` (`refType: 'role'`) mở
`/management/roles`.

## ④ File, màn hình phải làm

| Lô | Màn | Đường dẫn, file | Việc |
|---|---|---|---|
| A | Khung | `app/composables/useModuleAccess.ts` | Thêm `EXPENSE: ['/tam-ung-thanh-toan', '/management/expense']` vào `MODULE_ROUTES` để ẩn menu khi module tắt; ô lưới phân hệ mã `exp` trỏ `/tam-ung-thanh-toan` |
| A | Trang chính | `app/pages/tam-ung-thanh-toan/index.vue` (mới), `app/services/expense.service.ts`, `app/types/expense.types.ts` (mới) | Nhận `?id=` (mở chi tiết) và `?tab=cho-duyet`; nằm ngoài `/management` vì người duyệt có vai trò EMPLOYEE |
| B | UI-01 Phiếu của tôi | trong trang chính | Tab Nháp, Đang duyệt, Cần bổ sung, Đã xong; lọc số hiệu (cả số cũ) |
| B | UI-02 Lập, sửa phiếu | component mới trong `app/components/modules/expense/` | Chọn loại; **tạm ứng ẩn bốn ô người nhận, ngân hàng, chỉ hiện số của hồ sơ để xem (V-25)**; đề nghị thanh toán nhập tự do; dòng, chứng từ, số tiền bằng chữ; xem trước người duyệt; 422 thay dòng thì hỏi xác nhận |
| C | UI-03 Chi tiết | component mới | Dòng, chứng từ, các bước, dòng thời gian (`actionLabel`, người làm, ghi chú; có `AMEND` "Sửa phiếu"); lần gửi và phần đổi; nút theo cờ; **`beneficiaryDiffersFromProfile` thì tô nổi bật khối tài khoản**; **`canEditBeneficiary` thì có nút "Sửa tài khoản nhận tiền"** (hộp: bốn ô + lý do; phiếu chờ duyệt, đã duyệt thì hỏi "Phiếu sẽ quay lại duyệt từ bước đầu. Bạn sửa tài khoản?"); in PDF |
| C | Duyệt thay (ADMIN) | trong chi tiết | `adminApprovedStep` khác null: hộp duyệt thay ẩn "Đồng ý", hiện câu "Bạn đã đồng ý bằng quyền quản trị ở bước {name} của phiếu này nên không đồng ý thay được bước khác"; nút "Đồng ý" thường theo `canApprove` |
| D | UI-04 Tab "Phiếu chi" | `app/pages/management/approval/index.vue` và trang chờ duyệt của nhân viên nếu có | Danh sách `GET /v1/me/expense/approvals`, số đếm `expenseRequests`; bấm mở `/tam-ung-thanh-toan?id=` |
| E | UI-07 Cài đặt | `app/pages/management/expense/settings.vue` (mới) | Danh mục (thêm, đổi tên, ngừng dùng); luồng ba loại phiếu (dùng lại editor luồng của phiếu đề xuất nếu được, không có kiểu "người gửi tự chọn"); **khung cảnh báo trên cùng từ `setup-warnings`, nút "Mở màn Phân quyền"**; menu Cài đặt có chấm đỏ khi `setupIncomplete` |
| F | Uỷ quyền | `app/components/modules/profile/ProfileApprovalDelegations.vue` | Sau khi lưu, hiện từng `warnings[].message` (khung vàng, không chặn); thêm câu cố định "Uỷ quyền chỉ áp cho bước tới lượt sau khi tạo; phiếu đang chờ bạn lúc này vẫn ở hộp duyệt của bạn, muốn giao thì chuyển lượt." |
| F | Phiếu đề xuất: ô đổi người duyệt | `app/components/modules/general-request/RequestActionModal.vue` (`choices`, dòng ~126), `app/pages/general-requests/[id].vue` | Với `reassign` và `transfer`: bỏ thêm **người gửi** và **người đang thao tác** khỏi danh sách (hiện chỉ bỏ người đang giữ lượt). Chi tiết ở `_fe-prompt-general-request-reassign.md` |

Gợi ý chia lô: A + B (lập, gửi) trước, rồi C + D (duyệt), E, F. Mỗi lô build, smoke, chụp ảnh rồi mới sang lô sau.

## ⑤ Scenario FE phải smoke (bấm thật, mọi vai, kèm ảnh chụp)

| # | Vai | Thao tác | Mong đợi |
|---|---|---|---|
| 1 | Công ty chưa cấp module | Mở web | Không có menu, ô `exp` khoá; gõ `/tam-ung-thanh-toan` thì bị chặn như module khác |
| 2 | Nhân viên | Lập tạm ứng | Không có ô nhập tài khoản; thấy số hồ sơ; gửi được, có số hiệu `TU-…` |
| 3 | Nhân viên | Lập đề nghị thanh toán trả tài khoản khác hồ sơ | Lưu đúng số đã nhập |
| 4 | Nhân viên | Sửa phiếu bị trả lại, bỏ hết dòng cũ còn chứng từ | Hộp xác nhận với câu server; đồng ý thì lưu |
| 5 | Trưởng phòng | Mở thông báo, duyệt bước 1 | Mở đúng phiếu; duyệt xong phiếu sang bước 2 |
| 6 | Kế toán (`expense:review`) | Xem đề nghị thanh toán khác hồ sơ | Khối tài khoản tô nổi bật |
| 7 | Kế toán | Sửa tài khoản tạm ứng đang chờ duyệt | Hỏi xác nhận; sau đó phiếu về bước 1, dòng thời gian có "Sửa phiếu" trước "Nộp lại" |
| 8 | Người giữ lượt thiếu quyền của bước (người điều phối) | Mở phiếu | Không có Đồng ý, Từ chối, Trả lại; còn Chuyển lượt, Đổi người duyệt |
| 9 | ADMIN đã duyệt thay bước 1 | Mở phiếu ở bước 2 | Hộp duyệt thay không có Đồng ý, có câu giải thích |
| 10 | ADMIN | Bấm nút cũ chưa tải lại | Toast đúng câu 403 `EXPENSE_ADMIN_STEP_LIMIT` |
| 11 | Hai người cùng bước | Bấm duyệt gần như cùng lúc | Người sau thấy toast "phiếu vừa được người khác xử lý" và màn tải lại |
| 12 | Người có `expense:config` | Công ty chưa tick kế toán | Chấm đỏ ở menu Cài đặt; màn Cài đặt có khung cảnh báo hai dòng; tick quyền rồi tải lại thì hết |
| 13 | Nhân viên thường | Mở Cài đặt | Không thấy menu; gõ đường dẫn thì bị chặn, không trắng màn |
| 14 | Kế toán | Uỷ quyền cho nhân viên không có quyền | Lưu được, hiện cảnh báo |
| 15 | HR có `request:reassign` | Đổi người duyệt phiếu đề xuất | Ô người nhận không có chính mình, người gửi, người đang giữ lượt |
| 16 | Màn hẹp (điện thoại) | Lập phiếu, chi tiết, cài đặt | Không vỡ bố cục |
| 17 | Mọi màn | Đang tải, danh sách rỗng, phân trang | Có trạng thái tải, rỗng có chữ, phân trang chạy |

Thêm vitest cho hàm thuần (lọc người, định dạng số, ánh xạ trạng thái) ở `tests/`.

## ⑥ Báo lại

- File đã sửa, kèm `file:line`, tách theo lô.
- Bảng smoke `# | Vai | Thao tác | Mong đợi | Thực tế | ✓/✗`, **ảnh chụp từng scenario** (user yêu cầu), lỗi ghi rõ ứng với ảnh nào.
- `npm --prefix /home/tuanpham/work/hr-system/nhan-su run build`, `npx vitest run`: exit code thật. `package.json` không có
  script `typecheck`, đừng báo "typecheck pass".
- Mọi chỗ bridge doc lệch hành vi thật của BE.

## ⑦ Giới hạn

- Không sửa repo BE `hr-system-be`.
- Không tự workaround ở FE một contract BE sai, không tự suy luật duyệt từ vai trò: dùng cờ `can*` của server. Contract sai thì
  ghi lại và báo, sửa ở BE.
- Chưa làm: chi tiền, quyết toán, sổ tạm ứng (UI-05, UI-06; chờ V-16, V-19), mẫu in trong Cài đặt, app mobile (V-15).
