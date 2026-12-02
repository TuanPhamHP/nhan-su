# Bàn giao web: đợt làm chặt Phê duyệt (27/11/2026)

Bàn giao P3 của RULE #2 cho phần web (`nhan-su`). Contract đầy đủ ở `docs/bridges/general-requests.md` (đã chép sang
`nhan-su/docs/backend/bridges/general-requests.md`, `diff` rỗng), đọc **mục 0** trước. Thiết kế:
`docs/modules/16-approval.md` mục "Đợt làm chặt".

## ① Repo, nhánh

- Web: worktree `/home/tuanpham/work/hr-system/.worktrees/fe-approval-hardening`, nhánh `feat/approval-hardening` (từ
  `origin/develop` 1b2828b). Không commit, không push; người điều phối review rồi commit qua cổng bảo mật.
- Backend để thử: sandbox dùng một lần đang chạy ở `http://127.0.0.1:3200/v1` (code của nhánh
  `feat/approval-hardening` phía backend). Tài khoản và id trong `/home/tuanpham/work/hr-system/.sandbox-hardening/sandbox-h.json`
  (`people.<khoá>.email`, `password`). CORS đã mở cho `http://localhost:4040`, `4041`.

## ② Đọc trước

`nhan-su/CLAUDE.md` (trong worktree), `docs/backend/bridges/general-requests.md` (mục 0, 2, 4, 6, 7, 8), file này.

## ③ Thay đổi API

Không thêm, bỏ route. Thay đổi:

| Chỗ | Thay đổi |
|---|---|
| `PATCH /general-requests/templates/:id` | Đổi `fields` làm hỏng điều kiện luồng → 409 `TEMPLATE_FLOW_CONDITION_BROKEN`, `error.errors[]` là danh sách câu theo bước |
| `POST`, `PATCH /templates` | `category` chỉ 5 nhóm (`PROPOSAL`, `PURCHASE`, `REWARD`, `BUSINESS_TRIP`, `OTHER`); `fields[].key` `^[A-Za-z0-9_]{1,50}$`, ≤50 trường |
| `PUT /templates/:id/flow` | Kiểu người duyệt mới `PERMISSION` với `approver.permission` (mã quyền). Giá trị điều kiện phải đúng kiểu trường (số, `YYYY-MM-DD`, có/không chỉ `=`/`!=`, lựa chọn có trong trường, vai trò có thật) → sai là 400 `APPROVAL_FLOW_INVALID` |
| Xem trước, gửi phiếu | Trường dùng làm điều kiện để trống thì **giữ bước** (xem trước hiện bước đó, không còn "bỏ qua") |
| Chi tiết phiếu | `canReassign` false với người gửi. `POST /:id/print` trả thêm `printFields` (trường lúc gửi), `printTemplate` là bản chụp lúc gửi |
| `GET /v1/approval-delegations` | Mỗi dòng thêm `state` (`UPCOMING`/`ACTIVE`/`EXPIRED`), `stateLabel`, `canCancel` |
| Mã lỗi mới | `REQUEST_SELF_REASSIGN` 403, `REQUEST_SELF_APPROVE` 403, `REQUEST_TRANSFER_HOLDER` 400, `TEMPLATE_FLOW_CONDITION_BROKEN` 409, `APPROVAL_DELEGATION_CYCLE` 409; `REQUEST_NOTE_REQUIRED` 400 cũng trả cho ghi chú toàn khoảng trắng ở trả lại, duyệt thay, đổi người duyệt |
| `GET /v1/permissions` (đã có) | Danh sách quyền để chọn ở kiểu `PERMISSION` |

## ④ Việc phải làm, theo file

Đường dẫn tính từ `app/`. Số trong ngoặc là mục của bảng chênh lệch P0.

1. **Nhãn vai trò ở màn sửa luồng (A1, nặng nhất).** `types/general-request.types.ts:554` `FLOW_ROLE_LABELS` lấy đúng
   nhãn máy chủ: ADMIN "Quản trị hệ thống", HR "Nhân sự", DIRECTOR "Giám đốc", MANAGER "Quản lý", CHIEF "Tổng giám đốc",
   EMPLOYEE "Nhân viên". Lựa chọn kiểu `ROLE` ghi rõ "Mọi người có vai trò …", để không ai nhầm với "Trưởng phòng của
   người gửi" (kiểu `DEPARTMENT_HEAD`). Màn `pages/management/settings/request-types/[id]/flow.vue` dòng ~69, ~260.
2. **Giá trị điều kiện thành ô chọn (D2).** `flow.vue` ~255–264, ~594–611 và câu tóm tắt `utils/general-request.utils.ts`
   ~127–139: `submitter.role` → `UiSelect` vai trò; `submitter.departmentId` → `UiSelect` phòng ban (searchable); trường
   `checkbox` → Có/Không; trường `select` → lựa chọn của trường (op `in` chọn nhiều); trường `date` → ô chọn ngày của dự án
   (`UiSingleDatePicker`/`UiDatePicker`, xem cái đang dùng ở `create.vue`); trường số giữ `UiNumberInput`. Câu tóm tắt hiện
   tên chứ không mã. Dùng `UiSelect` **như API hiện có**; không sửa `components/ui/Select.vue` (lô ô chọn khác đang nâng cấp
   nó song song).
3. **Bước có cả hai nhóm điều kiện (D2).** `flow.vue` ~157–179: bước có `all` và `any` thì giữ cả hai khi hiện và khi sửa.
4. **Người khác vừa lưu luồng (D2).** `flow.vue` ~303–307: 409 `APPROVAL_FLOW_CHANGED` thì không ghi đè bản đang sửa; báo
   câu đời thường, cho "Tải bản mới" và "Lưu đè bằng bản của tôi" (gọi lại với `expectedVersion` mới).
5. **Kiểu "Người có quyền" (B5).** Thêm vào danh sách kiểu người duyệt, chọn quyền bằng `UiSelect` searchable lấy từ
   `GET /v1/permissions` (hiện tên quyền). Bước có sẵn kiểu này phải hiện đúng ("Người có quyền: <tên quyền>").
6. **Loại phiếu (A2, D7).** `components/modules/general-request/TemplateFormModal.vue`, `TemplateFieldsBuilder.vue`:
   409 `TEMPLATE_FLOW_CONDITION_BROKEN` → hiện danh sách `error.errors[]` ngay trong form kèm đường tới "Sửa luồng duyệt";
   mở form thì **sao chép sâu** `fields` (bấm Huỷ không được giữ thay đổi chưa lưu); đổi khoá hoặc xoá một trường **đã có**
   thì cảnh báo trước ("Phiếu cũ, mẫu in và luồng duyệt đang dùng trường này"); chữ tiếng Anh "HTML Template in",
   "Preview" và các câu "Tên mẫu", "Danh mục", "Vui lòng…" đổi cho thống nhất "loại phiếu", "nhóm"; tiền tố số hiệu tự viết
   hoa. **Không** sửa ô chọn nhóm (`<select>` dòng ~162): lô ô chọn đang đổi đúng ô này sang `UiSelect` đủ 5 nhóm.
7. **Tự lưu nháp lần đầu (A5).** `pages/general-requests/create.vue` ~221–227, ~695–708: tiêu đề có từ 3 ký tự thì tự tạo
   nháp (`ensureDraft`), để khối đính kèm hiện ngay.
8. **Mở đúng tab, đúng phiếu khi đang ở trang (D3).** `pages/general-requests/index.vue` ~89–93, ~269–287: theo dõi
   `route.query` (`tab`, `id`), không chỉ đọc lúc mở trang. Bấm "Chờ tôi duyệt" ở menu hay bấm thông báo khi đang ở trang
   phải mở đúng.
9. **Xem trước bị lỗi không khoá ô chọn (D…).** `components/modules/general-request/FlowPreviewPanel.vue` ~65–75: hiện lỗi
   phía trên các bước đã tải, vẫn cho đổi người đã chọn.
10. **In (A9).** Bản in dùng `printFields` trong response của `POST /:id/print` để định dạng số, ngày, ở cả danh sách
    (`index.vue` ~313–322) và chi tiết (`[id].vue` ~186). In từ danh sách phải giống in từ chi tiết.
11. **Hộp chuyển lượt, đổi người (D4).** `components/modules/general-request/RequestActionModal.vue` ~126: danh sách bỏ
    chính mình và người gửi (chuyển lượt), bỏ người gửi (đổi người). ~212: 403 `REQUEST_NOT_ASSIGNEE` xử lý như xung đột
    (đóng hộp, tải lại phiếu, báo câu dễ hiểu).
12. **Tab Tra cứu (D3).** `index.vue` ~857–896: thêm giao diện thẻ cho điện thoại. Ô chọn Người gửi, Người duyệt
    (~803–818) và trường nguồn nhân viên ở `create.vue` ~606 bật `searchable`, nhãn kèm mã nhân viên để phân biệt trùng tên.
13. **Lỗi tải không hiện thành "trống" (D5).** `GeneralRequestApprovalTab.vue` ~38–41, `create.vue` ~104–113 và ~487–492,
    `RequestComments.vue` ~50–53: lỗi thì hiện câu lỗi và nút Thử lại; tab "Của tôi" có lọc trạng thái mà rỗng thì câu
    phải nói theo bộ lọc.
14. **Số đếm (D5).** `stores/approval.ts` ~27–29: sau khi duyệt, số đếm phải cập nhật (không trả lại lời gọi đang chạy từ
    trước thao tác); `index.vue` ~280–293 bỏ gọi trùng, danh sách chờ rỗng thì số về 0.
15. **Tải lại êm (D5).** `pages/general-requests/[id].vue` ~77–79: đã có phiếu thì tải lại không hiện khung chờ, giữ vị trí
    cuộn.
16. **Uỷ quyền (C).** `components/modules/profile/ProfileApprovalDelegations.vue`: hiện `stateLabel`, chỉ có nút huỷ khi
    `canCancel`; huỷ phải hỏi lại; ô ngày kết thúc tối đa 90 ngày từ ngày bắt đầu; sửa câu "nhờ phòng nhân sự lập giúp"
    (máy chủ chỉ cho tự lập uỷ quyền của mình); 409 `APPROVAL_DELEGATION_CYCLE` hiện nguyên câu máy chủ.
17. **Nộp lại (A…).** `create.vue` ~318–322: nộp lại mà người dùng không đổi người đã chọn thì **không** gửi
    `pickedApprovers` (máy chủ giữ lựa chọn vòng trước, kể cả bước "duyệt lần lượt" nhiều người).
18. **Chữ (D6).** Mô tả trang đưa vào biểu tượng ⓘ cạnh tiêu đề (quy ước dự án): `flow.vue` ~325–330,
    `pages/management/approval/index.vue` ~883–888 (bỏ chữ "đơn từ", gạch ngang dài). Thống nhất "Huỷ"; "Duyệt thay" (không
    "Quyết định thay"); "Chuyển người duyệt" theo nhãn dòng thời gian của máy chủ; menu bỏ ký tự "&"
    (`config/app-modules.ts:420`); câu không tìm thấy phiếu (`[id].vue` ~293) nhắc cả trưởng phòng.
19. **Cờ từ máy chủ.** Nút đổi người duyệt chỉ theo `canReassign` (máy chủ đã tắt với người gửi). Các mã lỗi mới ở mục ③
    hiện nguyên `error.message` của máy chủ.

## ⑤ Smoke web phải chạy (bấm thật trên sandbox, gửi ảnh chụp)

`npm run build` và `npx vitest run` trong worktree phải xanh (in exit code). Chạy web bằng `.env.local` của worktree
(`NUXT_PUBLIC_BASE_API_URL=http://127.0.0.1:3200/v1`, không commit file này), `npm run start:local -- --port 4040`. Dùng
Playwright có sẵn trong `node_modules` (không cài gói mới) chụp máy tính 1280 và điện thoại 390×844, lưu ở
`/home/tuanpham/work/hr-system/.sandbox-hardening/shots/<ca>-<màn>.png`.

| # | Ca | Mong đợi |
|---|---|---|
| F-01 | Màn sửa luồng, kiểu "theo vai trò" | Nhãn khớp máy chủ, lựa chọn ghi "Mọi người có vai trò …" |
| F-02 | Điều kiện theo vai trò, phòng ban, có/không, lựa chọn, ngày | Ô chọn đúng loại, câu tóm tắt hiện tên; lưu được; giá trị sai kiểu không gõ được |
| F-03 | Mở bước có cả hai nhóm điều kiện (tạo qua API) rồi lưu | Hai nhóm còn nguyên |
| F-04 | Hai tab cùng sửa một luồng, tab sau lưu | Báo người khác vừa lưu, không mất bản đang sửa, lưu đè được |
| F-05 | Kiểu "Người có quyền" | Chọn quyền, lưu, mở lại hiện đúng; xem trước ra đúng người |
| F-06 | Loại phiếu: đổi khoá trường đang dùng trong điều kiện | Hiện lỗi theo bước, có đường tới Sửa luồng; bấm Huỷ rồi mở lại không còn thay đổi |
| F-07 | Tạo phiếu mới, gõ tiêu đề | Tự lưu nháp, khối đính kèm hiện, đính kèm được |
| F-08 | Đang ở trang Phiếu đề xuất, bấm "Chờ tôi duyệt" ở menu, bấm thông báo của một phiếu | Mở đúng tab, đúng phiếu |
| F-09 | In từ danh sách và từ chi tiết | Hai bản in giống nhau, số và ngày định dạng đúng |
| F-10 | Hộp chuyển lượt, đổi người | Không có mình, người gửi; người khác vừa duyệt thì hộp đóng, phiếu tải lại |
| F-11 | Lỗi tải (tắt mạng hoặc chặn route trong Playwright) ở tab chờ duyệt, tạo phiếu, bình luận | Câu lỗi và nút Thử lại |
| F-12 | Uỷ quyền: tạo, danh sách có trạng thái, huỷ hỏi lại, uỷ ngược lại | Đúng trạng thái, không có nút huỷ khi đã hết hạn (tạo dòng hết hạn bằng API không được thì ghi rõ), lỗi vòng hiện câu máy chủ |
| F-13 | Tab Tra cứu ở 390px | Thẻ, không cuộn ngang |
| F-14 | Số đếm ở menu và tab sau khi duyệt | Cập nhật ngay |
| F-15 | Người gửi là HR mở phiếu của mình | Không có nút đổi người duyệt |
| F-16 | Nộp lại phiếu bị trả lại mà không đổi người | Không gửi `pickedApprovers`, phiếu đi đúng người cũ |

Mọi vai trò cần thiết: HR (`hr`, `hr2`), quản lý (`mkd`), nhân viên (`kd1`), quản trị (`admin`).

## ⑥ Báo lại

File đã sửa (nhóm theo màn, một dòng mỗi file), bảng smoke `# | Màn | Vai | Ca | Mong đợi | Thực tế | ✓/✗` kèm exit code
build và vitest, đường dẫn ảnh cho từng ca (ảnh nào ứng với lỗi nào nếu còn), chỗ contract lệch với bridge doc.

## ⑦ Giới hạn

Không sửa repo backend. Không tự vá ở web một contract sai: thấy sai thì dừng mục đó và báo. Không sửa
`components/ui/Select.vue`, `components/ui/SelectInput.vue` và ô chọn nhóm của `TemplateFormModal.vue` (lô ô chọn). Không
cài gói mới. Không đụng database thật, chỉ sandbox ở mục ①.
