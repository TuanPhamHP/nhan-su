# Bàn giao FE: ô đổi người duyệt phiếu đề xuất bỏ chính mình và người gửi

Soạn 11/12/2026 sau PR lõi BE #124 (`fix/general-request-reassign-guard`, đã vào develop `0749ed4`). **Chưa giao, chưa làm.**
Việc nhỏ, chỉ sửa web `nhan-su`. **Từ 14/12/2026 gộp vào bàn giao V-13 `_fe-prompt-expense-1.md` (mục ④, lô F); giao cùng
bản đó, không giao riêng.** Nội dung dưới vẫn là chi tiết của việc này.

## ① Repo, nhánh

- Repo: `/home/tuanpham/work/hr-system/nhan-su`, nhánh mới từ `develop`, ví dụ `fix/general-request-reassign-choices`.
- Push: `git push git@github.com:TuanPhamHP/nhan-su.git <nhánh>` (remote HTTPS không có credential).

## ② Đọc trước

1. `nhan-su/CLAUDE.md`.
2. `docs/backend/bridges/general-requests.md`: bảng "Từ đợt làm chặt" (hai dòng `PATCH /:id/reassign` mới) và bảng mã lỗi
   (`REQUEST_REASSIGN_TO_SELF`, `REQUEST_REASSIGN_TO_SUBMITTER`). Bản này đã khớp BE (nhan-su PR #43).
3. File này.

## ③ Thay đổi API (đã có trên BE, không đổi request hay response)

| Route | Trước | Từ 11/12/2026 |
|---|---|---|
| `PATCH /v1/general-requests/:id/reassign`, `toEmployeeId` là chính người gọi | Đi qua: người có `request:reassign` tự nhận lượt rồi tự duyệt | 400 `REQUEST_REASSIGN_TO_SELF` |
| Như trên, `toEmployeeId` là người gửi phiếu | 400 `REQUEST_SELF_APPROVER` (từ engine) | 400 `REQUEST_REASSIGN_TO_SUBMITTER` |
| `PATCH /v1/general-requests/:id/transfer` cho người gửi hoặc cho chính mình | 400 `REQUEST_SELF_APPROVER` / `REQUEST_TRANSFER_SAME` | Không đổi |

Body, response giữ nguyên. `message` của lỗi đã là câu tiếng Việt cho người dùng.

## ④ File phải sửa

| File | Sửa gì |
|---|---|
| `app/components/modules/general-request/RequestActionModal.vue` | `choices` (dòng ~126) hiện chỉ bỏ người đang giữ lượt (`fromEmployeeId`). Với `kind === 'reassign'` và `kind === 'transfer'`: bỏ thêm **người gửi** (`request.employee.id`) và **người đang thao tác** (id của người dùng hiện tại). Modal chưa biết người dùng hiện tại: thêm prop `actorId: number`, hoặc đọc `useAuth().user` ngay trong modal; chọn một cách, ghi lý do trong báo cáo |
| `app/pages/general-requests/[id].vue` | Nếu chọn cách prop: truyền id người dùng hiện tại (trang đã có `const { user } = useAuth()` và dùng `user.value?.id` ở dòng ~245) |
| Xử lý lỗi của modal | Hai mã mới hiện `message` của server bằng toast như các mã 400 khác. Kiểm modal không trắng màn hay đóng mất khi gặp 400 |

Không đổi nhãn, không đổi bố cục modal.

## ⑤ Scenario FE phải smoke (bấm thật, kèm ảnh chụp)

| # | Vai | Thao tác | Mong đợi |
|---|---|---|---|
| 1 | HR có `request:reassign`, không phải người gửi | Mở "Đổi người duyệt" phiếu của NV khác | Ô "Người duyệt mới" không có tên HR đó, không có tên người gửi, không có người đang giữ lượt |
| 2 | Như 1 | Chọn một người khác, ghi lý do, xác nhận | Thành công, phiếu hiện người duyệt mới |
| 3 | Người đang giữ lượt | Mở "Chuyển lượt duyệt" | Ô người nhận không có chính mình, không có người gửi |
| 4 | Gọi thẳng API đổi sang người gửi (Swagger hoặc sửa tạm request) | – | Web nhận 400 `REQUEST_REASSIGN_TO_SUBMITTER`, nếu lỗi tới modal thì hiện toast đúng câu của server |
| 5 | Màn hẹp (điện thoại) | Mở hai modal trên | Danh sách lọc đúng như trên |

Thêm test vitest cho hàm lọc (nếu tách ra hàm thuần) ở `tests/`, như `tests/approval-4a.test.ts`.

## ⑥ Báo lại

- File đã sửa, kèm `file:line`.
- Bảng smoke theo mẫu `# | Vai | Thao tác | Mong đợi | Thực tế | ✓/✗`, **có ảnh chụp** từng scenario.
- `npm --prefix /home/tuanpham/work/hr-system/nhan-su run build` và `npx vitest run`: exit code thật. `package.json` không có
  script `typecheck`, đừng báo "typecheck pass".
- Chỗ nào bridge doc lệch với hành vi thật của BE.

## ⑦ Giới hạn

- Không sửa repo BE `hr-system-be`.
- Không tự workaround ở FE nếu contract BE sai: ghi lại và báo, sửa ở BE.
- Không làm thêm việc ngoài ô chọn người của hai modal này.
