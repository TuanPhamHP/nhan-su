# Bridge: Công việc và KPI (`TASKS`), lô 1 và lô 2

Cho web `nhan-su` và mobile. Thiết kế: `docs/modules/18-tasks.md`. Phiếu yêu cầu: `docs/templates/tasks/quan-ly-cong-viec.md`.
Lô 1 là **lõi công việc**: dự án và thành viên, công việc và việc con, danh sách kiểm tra, vòng đời và nghiệm thu, đổi hạn,
huỷ, người theo dõi, bình luận nhắc tên, file, Việc của tôi, danh sách, bảng việc kéo thả, thông báo N-01 đến N-08, nhắc hạn
J-02, J-03 và kênh thời gian thực `/tasks`. **Lô 2** (mục 12 trở đi): nhóm việc, đợt và việc chờ xếp, việc định kỳ, phụ
thuộc và biểu đồ tiến độ, lịch, báo cáo tiến độ và xuất Excel, cảnh báo nghỉ việc, dự án mẫu. KPI (lô 3) ở
`docs/bridges/kpi.md`. **Sửa sau thử nghiệm người dùng 27/11/2026** (mục 23 trở đi): rút lại báo xong, phiếu xin dời hạn,
đặt hạn lần đầu không cần lý do, trưởng phòng xem dự án có người phòng mình, tóm tắt Việc của phòng, thông báo mới, mã dự
án có chữ số, báo cáo tách việc chưa có hạn. **Danh sách dạng cây** (23/12/2026, mục 36): `tree=true` cho trang một dự án, lọc
giai đoạn, đợt gồm việc con.

Mọi response bọc `{ success, data }` (danh sách thêm `meta { page, limit, total, totalPages }`), lỗi là
`{ success: false, error: { code, message, details? } }` như các module khác. `message` là câu tiếng Việt đời thường, hiện
thẳng cho người dùng được.

---

## 1. Module, ô phân hệ, quyền

- Mã module `TASKS`, **bán riêng** (`defaultEnabled: false`). Chưa được cấp: mọi route 403 `MODULE_NOT_SUBSCRIBED`; bị tắt:
  403 `MODULE_SUSPENDED`; hết thời gian dùng thử: `MODULE_EXPIRED`/`MODULE_LAPSED` như module khác.
- **Chỉ xem** (`READ_ONLY`): mọi GET dùng được; mọi POST, PATCH, DELETE 403 `MODULE_READ_ONLY` (Q-25), kể cả báo xong,
  nghiệm thu, bình luận. `GET /approval/counts` trả `taskReviews: 0`.
- **Ô trên lưới phân hệ:** `GET /me/entitlements` trả ô mã `tsk` ("Công việc và KPI", nhóm `OPERATIONS`, `module: 'TASKS'`).
  Web thêm `TASKS` vào `ModuleCode`, `MODULE_ROUTES` (`/cong-viec`), thêm `tsk` vào `APP_MODULES` và bỏ `TSK`, `PER` khỏi
  `PLANNED_MODULES`; mobile thêm `tsk` vào bảng mã → màn hình. Công ty chưa được cấp thì ô khoá.
- **Không có permission cho thao tác thường** (Q-07, Q-20): ai cũng giao việc cho bất kỳ ai, ai cũng tạo dự án. Server quyết
  theo vai trên từng việc và trả sẵn cho giao diện (mục 3). Mã `task:report` (DIRECTOR mặc định, ADMIN luôn có) mở báo cáo
  mọi phòng (mục 16).

### 1.1 Ai xem được việc (thiết kế mục 3.1)

Một việc xem được khi người xem: là ADMIN hoặc DIRECTOR; hoặc là người giao, người thực hiện, người nghiệm thu, người theo
dõi của việc (hoặc của việc cha nếu là việc con); hoặc là thành viên dự án của việc (cả ba vai); hoặc là trưởng phòng
(`Department.managerId`) của phòng **hiện tại** của người thực hiện; hoặc (từ 27/11/2026) là trưởng phòng của một thành
viên dự án: người này xem cả dự án ở vai Người xem, chỉ đọc (mục 24). HR không có quyền xem riêng.

Danh sách, bảng việc, số đếm đều lọc bằng đúng điều kiện này. Mở chi tiết việc không xem được thì 404 `TASK_NOT_VISIBLE`,
`error.details` chỉ có `{ code, assignerName }` để hiện "Bạn không xem được việc này, người giao là …" (UI-02); không lộ
tiêu đề.

### 1.2 Ai làm được gì (thiết kế mục 3.2)

| Thao tác | Ai được |
|---|---|
| Sửa tiêu đề, mô tả, ưu tiên, điểm, ngày bắt đầu | Người giao, quản lý dự án, ADMIN |
| Đổi người thực hiện, người nghiệm thu, đổi hạn, huỷ | Như trên, thêm trưởng phòng của **người giao** |
| Bắt đầu, báo xong, về Chưa làm | Người thực hiện |
| Rút lại báo xong (`withdraw`, mục 23) | Người thực hiện, khi việc đang Chờ nghiệm thu |
| Xin dời hạn (mục 25) | Người thực hiện không tự đổi hạn được (`permissions.requestDue`) |
| Duyệt, từ chối phiếu xin dời hạn | Ai đổi được hạn (`permissions.changeDue`) |
| Nghiệm thu, trả lại | Người nghiệm thu; thay được bởi trưởng phòng của người giao, quản lý dự án, ADMIN (BR-06) |
| Tự đóng (`self_close`) | Người thực hiện khi chính họ là người giao (việc tự giao) |
| Mở lại việc đã hoàn thành | Người nghiệm thu, quản lý dự án, ADMIN |
| Danh sách kiểm tra, thêm việc con | Người giao, người thực hiện, quản lý dự án, trưởng phòng của người giao, ADMIN |
| Thêm, bỏ người theo dõi người khác | Như trên, thêm người nghiệm thu. Ai xem được việc cũng tự theo dõi, tự bỏ theo dõi được |
| Bình luận, tải file | Ai xem được việc, trừ Người xem của dự án (trừ khi chính họ là người giao, làm, nghiệm thu) |
| Đổi thứ tự trên bảng chung của dự án | Thành viên dự án vai Quản lý, Thành viên; ADMIN |
| Đổi thứ tự trên bảng Việc của tôi (`board=my`) | Chính người đó |

Giao diện **không tự tính** các luật này: dùng `allowedActions`, `columnRules`, `permissions` server trả kèm mỗi việc.

---

## 2. Dữ liệu và nhãn

| Trường | Mã | Nhãn (server trả kèm `…Label`) |
|---|---|---|
| `status` | `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`, `CANCELLED` | Chưa làm, Đang làm, Chờ nghiệm thu, Hoàn thành, Đã huỷ |
| `priority` | `LOW`, `NORMAL`, `HIGH`, `URGENT` | Thấp, Bình thường, Cao, Gấp |
| `source` | `SELF`, `ASSIGNED`, `RECURRING` | Tự tạo cho mình, Được giao, Việc định kỳ |
| vai trong dự án | `MANAGER`, `MEMBER`, `VIEWER` | Quản lý dự án, Thành viên, Người xem |
| trạng thái dự án | `ACTIVE`, `CLOSED` | Đang chạy, Đã đóng |

- **Số hiệu** (`code`): `<mã dự án>-<số>` (`HQ-12`) hoặc `CV-<số>` với việc lẻ. Số tăng nguyên tử, hai người tạo cùng lúc
  không trùng.
- **Điểm khối lượng** `points: number | null`: **không bắt buộc** (sửa 26/11/2026, thay BR-12, D-Q3). Có thì là một trong
  1, 2, 3, 5, 8; `null` là chưa có điểm, tính là **0** ở mọi chỗ cộng hay so sánh (khối lượng KPI, báo cáo, tổng điểm việc
  con, nhóm việc, đợt). Nghiệm thu không bị chặn vì thiếu điểm.
- **Hạn**: ngày `YYYY-MM-DD` theo giờ Việt Nam, **không bắt buộc**: `dueDate: string | null`, `originalDueDate: string | null`.
  `originalDueDate` là hạn lúc giao, không bao giờ đổi (việc tạo không hạn thì vẫn `null` kể cả sau khi đặt hạn); `dueDate`
  là hạn hiện tại; `dueChangeCount` số lần đổi. **"Quá hạn" là nhãn, không phải trạng thái**: `overdue: true` khi chưa báo
  xong (`TODO`, `IN_PROGRESS`) và hạn đã qua (quá hạn từ 00:00 ngày hôm sau, BR-10). Việc không hạn (`dueDate: null`) **không
  bao giờ quá hạn** (`overdue` luôn false), không được nhắc hạn, không vào biểu đồ tiến độ và lịch. Giao diện hiện "Chưa có
  hạn".
- **Việc con** một cấp: `parent` có giá trị; lấy dự án của việc cha. `subtasks { total, done, points }` của việc cha
  (`points: number` là tổng điểm việc con chưa huỷ, việc con chưa có điểm tính 0, hiện cạnh điểm của việc cha).
- `description` và `body` bình luận là **HTML lưu nguyên** từ Tiptap; web phải lọc bằng DOMPurify khi hiển thị, như bảng tin.
- `version` tăng mỗi lần việc đổi (sửa, chuyển trạng thái, đổi hạn, kéo thẻ trên bảng chung). Danh sách kiểm tra, người
  theo dõi, bình luận, file **không** đổi `version`.

### 2.1 Một dòng việc (`TaskListItemDto`, dùng cho danh sách, thẻ bảng việc, việc con)

```json
{
  "id": 41, "code": "HQ-12", "title": "Chuẩn bị bộ hồ sơ C/O cho tờ khai 1052",
  "status": "IN_PROGRESS", "statusLabel": "Đang làm",
  "priority": "HIGH", "priorityLabel": "Cao", "points": 3,
  "source": "ASSIGNED", "sourceLabel": "Được giao",
  "version": 4, "boardOrder": 2000, "personalOrder": null,
  "project": { "id": 2, "code": "HQ", "name": "Thông quan lô hàng dự án điện gió", "status": "ACTIVE" },
  "parent": null,
  "assigner": { "id": 5, "fullName": "Lê Thị Lan", "avatarUrl": "https://…(đã ký)" },
  "assignee": { "id": 6, "fullName": "Đỗ Minh Đức", "avatarUrl": null },
  "reviewer": { "id": 5, "fullName": "Lê Thị Lan", "avatarUrl": "https://…" },
  "startDate": null, "dueDate": "2026-11-28", "originalDueDate": "2026-11-25", "dueChangeCount": 1,
  "overdue": false,
  "firstSubmittedAt": "2026-11-24T08:10:00.000Z", "lastSubmittedAt": "2026-11-26T02:00:00.000Z",
  "acceptedAt": null, "qualityScore": null, "returnCount": 1, "selfClosed": false,
  "cancelledAt": null, "cancelReason": null,
  "subtasks": { "total": 3, "done": 2, "points": 8 },
  "checklist": { "total": 5, "done": 4 },
  "commentCount": 6, "attachmentCount": 2,
  "allowedActions": ["submit", "back_to_todo"],
  "columnRules": {
    "TODO": { "allowed": true, "action": "back_to_todo", "needsReason": false, "reason": null, "code": null },
    "IN_REVIEW": { "allowed": true, "action": "submit", "needsReason": false, "reason": null, "code": null },
    "DONE": { "allowed": false, "action": null, "needsReason": false,
              "reason": "Việc do người khác giao phải qua nghiệm thu, bạn bấm Báo xong để chuyển sang Chờ nghiệm thu.",
              "code": "TASK_ACTION_NOT_ALLOWED" },
    "CANCELLED": { "allowed": false, "action": "cancel", "needsReason": true,
                   "reason": "Chỉ người giao, quản lý dự án hoặc trưởng phòng của người giao mới huỷ được việc này.",
                   "code": "TASK_ACTION_NOT_ALLOWED" }
  },
  "permissions": { "edit": false, "reassign": false, "changeDue": false, "cancel": false,
                   "manageChecklist": true, "manageWatchers": true, "addSubtask": true, "comment": true,
                   "requestDue": true, "attach": true, "removeAttachments": false },
  "createdAt": "2026-11-20T03:00:00.000Z", "updatedAt": "2026-11-26T02:00:00.000Z"
}
```

- `allowedActions`: thao tác chuyển trạng thái người xem làm được **ngay** (hiện nút chính trong khung chi tiết, menu ba chấm).
- `columnRules`: luật thả thẻ sang từng cột khác cột hiện tại. Bắt đầu kéo thì làm mờ cột `allowed: false` và hiện `reason`.
  `needsReason: true` thì mở hộp nhập lý do trước khi gửi (Trả lại, Mở lại, Huỷ); cột `DONE` với `action: "accept"` thì mở
  hộp Nghiệm thu (điểm chất lượng tuỳ chọn). `code` (thêm 08/12/2026) là mã lỗi API sẽ trả nếu vẫn thả, `null` khi thả
  được: `TASK_ACTION_NOT_ALLOWED` (sai người; cột không có đường đi sang Hoàn thành), `TASK_STATUS_INVALID` (không có đường
  đi giữa hai cột, sai trạng thái), `TASK_SUBTASKS_OPEN`, `TASK_PARENT_CLOSED` (mục 3.3a). Chọn chỗ hiện câu theo `code`,
  không dò chữ trong `reason`.
- `permissions`: ẩn hay hiện nút sửa, đổi người, Đổi hạn, Huỷ, mục kiểm tra, người theo dõi, Thêm việc con, ô bình luận.
  Thêm 09/12/2026: `attach` (hiện Tải file lên, Thêm link, Gắn link; như `comment` nhưng việc đã huỷ thì false),
  `removeAttachments` (gỡ được mọi file, link: người giao, ADMIN). Nút gỡ một mục hiện khi
  `removeAttachments || attachment.uploadedBy.id === người xem`.
- `avatarUrl` đã ký sẵn (1 giờ), null khi không có ảnh.

### 2.2 Chi tiết (`TaskDetailDto` = dòng việc + các trường sau)

```json
{
  "description": "<p>Đủ bản gốc và bản sao công chứng</p>",
  "watchers": [{ "id": 8, "fullName": "Trần Quốc Trưởng", "avatarUrl": null }],
  "checklistItems": [{ "id": 7, "content": "Bản gốc", "isDone": true, "doneAt": "…", "doneById": 6, "sortOrder": 1 }],
  "attachments": [{ "id": 31, "kind": "FILE", "fileName": "tờ khai 1052.pdf", "linkUrl": null,
                    "mimeType": "application/pdf", "size": 182044,
                    "commentId": null, "uploadedBy": { "id": 6, "fullName": "Đỗ Minh Đức", "avatarUrl": null },
                    "createdAt": "…" },
                  { "id": 32, "kind": "LINK", "fileName": "Bản thiết kế", "linkUrl": "https://drive.google.com/drive/folders/abc",
                    "mimeType": "text/uri-list", "size": 0, "commentId": null, "uploadedBy": { "…": "…" }, "createdAt": "…" }],
  "dueChanges": [{ "oldDueDate": "2026-11-25" /* null: đặt hạn lần đầu */, "newDueDate": "2026-11-28", "reason": "Khách gửi chứng từ muộn",
                   "changedBy": { "id": 5, "fullName": "Lê Thị Lan", "avatarUrl": null }, "createdAt": "…" }],
  "children": [ /* TaskListItemDto của việc con người xem xem được */ ],
  "warning": null
}
```

- `parent.title` là null khi người xem không xem được việc cha (chỉ hiện số hiệu), ở cả danh sách, bảng việc và chi tiết.
- `children` chỉ gồm việc con người xem xem được; `subtasks { total, done, points }` vẫn đếm mọi việc con.
- `warning`: câu báo không chặn sau thao tác. Có khi việc cha đang Chờ nghiệm thu quay về Đang làm vì vừa thêm hoặc mở lại
  việc con ("Việc cha CV-4 đã quay về Đang làm. Việc con xong hết thì người làm báo xong lại.", mục 3.3a), hoặc khi việc còn
  phải chờ việc khác chưa xong. Từ 08/12/2026 báo xong việc cha còn việc con chưa xong bị chặn (409), không còn là cảnh báo.
- `attachments` gồm cả file và link trong bình luận (`commentId` khác null). `kind: "LINK"` là link (mục 4, "Link").

---

## 3. API công việc

| Method | Path | Body / query | Trả |
|---|---|---|---|
| GET | `/v1/tasks` | Mục 3.1 | `TaskListItemDto[]` + `meta`; `tree=true` (một dự án) thì `TaskTreeItemDto[]`, mục 36 |
| GET | `/v1/tasks/board` | Như danh sách, thêm `includeCancelled=true` | `{ columns: [{ status, label, total, tasks[] }] }` |
| GET | `/v1/tasks/scope` | | `{ seesAllTasks, managedDepartments: [{ id, name }] }`: phạm vi người gọi. Hiện mục Việc của phòng khi `managedDepartments` khác rỗng hoặc `seesAllTasks` (khi đó cho chọn phòng) |
| GET | `/v1/tasks/:code` | `:code` là số hiệu (`HQ-12`, không phân biệt hoa thường) hoặc id số | `TaskDetailDto` |
| POST | `/v1/tasks` | Mục 3.2 | 201 `TaskDetailDto` |
| PATCH | `/v1/tasks/:id` | `{ version, title?, description?, priority?, points? (số trong thang, hoặc null để bỏ điểm), startDate?, assigneeId?, reviewerId? }` | `TaskDetailDto` |
| POST | `/v1/tasks/:id/transition` | `{ action, version, reason?, qualityScore? }` | 201 `TaskDetailDto` |
| POST | `/v1/tasks/:id/due-date` | `{ dueDate, reason, version }` | 201 `TaskDetailDto` |
| POST | `/v1/tasks/:id/move` | `{ status?, beforeId?, afterId?, version, board?, reason?, qualityScore? }` | 201 `TaskDetailDto` |
| (route con) | `/v1/tasks/:id/...` | Mọi route con chỉ nhận **id số**, không nhận số hiệu | |
| GET | `/v1/tasks/:id/activity` | `kind=comments` (mặc định) \| `history` \| `all`, `page`, `limit` (≤100) | `[{ kind, at, comment? , event? }]` + `meta` |
| POST | `/v1/tasks/:id/checklist` | `{ content }` | 201 mục |
| PATCH | `/v1/tasks/:id/checklist/:itemId` | `{ content?, isDone?, sortOrder? }` | mục |
| DELETE | `/v1/tasks/:id/checklist/:itemId` | | 204 |
| POST | `/v1/tasks/:id/watchers` | `{ employeeIds: number[] }` | 201 `TaskDetailDto` |
| DELETE | `/v1/tasks/:id/watchers/:employeeId` | | 204 |

Các route POST trả **201** (cả `transition`, `due-date`, `move`).

**Mục kiểm tra chưa tick khi báo xong** (chốt 26/11/2026): API **không chặn** `submit`, `self_close` hay `accept` khi còn mục
chưa tick. Giao diện tự hỏi lại trước khi gửi: nút, menu và kéo thẻ sang cột Chờ nghiệm thu hoặc Hoàn thành với thao tác
`submit`/`self_close` mà `checklist.done < checklist.total` thì hiện hộp "Còn N/M mục kiểm tra chưa xong. Vẫn báo xong?"; hộp
Nghiệm thu (`accept`) ghi "Còn N mục kiểm tra chưa tick". Số lấy từ `checklist` của việc đang hiện (cập nhật ngay khi tick ở
khung chi tiết). Form tạo việc và việc định kỳ nhập từng mục (gõ, Enter hoặc Thêm), vẫn gửi `checklist: string[]` như cũ, tối
đa 100 mục, mỗi mục 300 ký tự.

### 3.1 Lọc danh sách và bảng việc

| Query | Ý nghĩa |
|---|---|
| `view` | `my` tôi làm · `assigned` tôi giao cho người khác · `watching` tôi theo dõi · `review` chờ tôi nghiệm thu (`IN_REVIEW`, tôi là người nghiệm thu) · `department` việc của người thuộc phòng tôi làm trưởng phòng (ADMIN, DIRECTOR truyền `departmentId`); người không là trưởng phòng, hoặc trưởng phòng truyền `departmentId` phòng khác, nhận 403 `TASK_ACTION_NOT_ALLOWED` · `project` cần `projectId`. Không truyền: mọi việc xem được |
| `projectId`, `departmentId` | Dự án; phòng hiện tại của người thực hiện |
| `assigneeIds`, `assignerIds` | Danh sách id cách nhau dấu phẩy: `assigneeIds=6,7` |
| `status`, `priority` | Danh sách mã cách nhau dấu phẩy: `status=TODO,IN_PROGRESS` |
| `points` | Lọc điểm khối lượng kiểu JQL, mục 3.1a: `points=>=3`, `points=>=2,<=5` |
| `due` | `overdue` (chưa báo xong và hạn đã qua) · `today` · `this_week` · `next_week` (tuần bắt đầu thứ Hai) · `range` với `dueFrom`, `dueTo`. Từ 23/12/2026 nhận nhiều giá trị cách nhau dấu phẩy, khớp một trong số đó (`due=overdue,today`); `range` đứng riêng (mục 38) |
| `groupId`, `groupIds` | Giai đoạn: một id (`groupId`, cũ) hoặc nhiều id cách nhau dấu phẩy (`groupIds=4,7`, từ 23/12/2026, tối đa 50), gửi cả hai thì gộp; khớp một trong số đó (mục 38) |
| `sprintId`, `sprintIds`, `backlog` | Đợt: một id (`sprintId`) hoặc nhiều (`sprintIds=2,5`, tối đa 50); `backlog=true` việc chờ xếp. Gửi đợt kèm `backlog=true` thì là đợt đã chọn **hoặc** việc chờ xếp (mục 38) |
| `topLevel=true` | Bỏ việc con. `parentId=` chỉ việc con của một việc (mở việc con ở danh sách dạng cây, mục 36.3) |
| `q` | Tìm không dấu theo tiêu đề (`unaccent`), hoặc theo số hiệu (`hq-12`) |
| `sort` | `dueDate` (mặc định) · `-dueDate` · `priority` · `-priority` (Gấp trước) · `createdAt` · `-createdAt` · `updatedAt` · `-updatedAt` · `code` · `board` (thứ tự bảng việc). Xếp theo hạn (`dueDate`, `-dueDate`, và hạn là khoá phụ của `priority`) thì việc không hạn **luôn ở cuối**, cả tăng lẫn giảm |
| `page`, `limit` | Mặc định 1, 20; tối đa 100. Kèm `parentId` thì tối đa 500 (từ 23/12/2026), quá thì 400 `BAD_REQUEST` |
| `tree=true` | Chỉ `GET /tasks`, chỉ khi xem **một dự án** (cần `projectId`): danh sách dạng cây, mục 36 |

Từ 23/12/2026, `groupId`, `sprintId` gồm cả **việc con của việc thuộc giai đoạn, đợt đó** (việc con không có giai đoạn, đợt riêng
mà đi theo việc cha), ở `GET /tasks`, `/tasks/board`, `/tasks/timeline`, `/tasks/calendar` (mục 36.2).

Bảng việc: bốn cột `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE` (thêm `CANCELLED` khi `includeCancelled=true`), mỗi cột tối đa
50 thẻ xếp theo `boardOrder`, `total` là tổng thật của cột. Cột Hoàn thành chỉ việc nghiệm thu hoặc đóng trong 14 ngày gần
nhất; cột Đã huỷ chỉ 14 ngày. `status=` lọc bớt cột. `view=my` xếp theo thứ tự riêng của người xem (`personalOrder`, chưa có
thì theo `boardOrder`). Gom nhóm (`groupBy` trong thiết kế) làm ở giao diện.

"Việc của tôi" (UI-01) gợi ý gọi: `view=my&status=TODO,IN_PROGRESS,IN_REVIEW&sort=dueDate` rồi chia nhóm Quá hạn (`overdue`),
Hôm nay, Sắp tới 7 ngày, Sau đó, Chưa có hạn (`dueDate: null`) ở giao diện; khối "Chờ tôi nghiệm thu" là `view=review`.

### 3.1a Lọc theo điểm (`points`)

`GET /v1/tasks`, `/v1/tasks/board` (và `/tasks/timeline`, `/tasks/calendar`, dùng chung bộ lọc) nhận query `points`: một hay
nhiều điều kiện `<toán tử><số>` cách nhau dấu phẩy, các điều kiện nối bằng **VÀ**.

- Toán tử: `=`, `!=`, `>`, `>=`, `<`, `<=`. Số nguyên 0–100. Cho phép khoảng trắng quanh toán tử, số và dấu phẩy.
- Việc chưa có điểm (`points: null`) **tính là 0** khi so sánh: `=0` ra việc chưa có điểm; `<3` gồm việc chưa có điểm; `>0` và
  `!=0` bỏ việc chưa có điểm.
- Nhớ mã hoá URL khi gửi từ code (`encodeURIComponent('>=2,<=5')`); gõ tay `?points=>=3` trình duyệt vẫn nhận.

| Query | Nghĩa |
|---|---|
| `points=>=3` | Từ 3 điểm trở lên |
| `points=<=1` | Tối đa 1 điểm, gồm việc chưa có điểm |
| `points=>=2,<=5` | Từ 2 đến 5 điểm |
| `points==0` | Việc chưa có điểm (giá trị là `=0`) |
| `points=!=0` | Việc đã có điểm |

Sai cú pháp (thiếu toán tử, số lẻ, số âm, quá 100, dấu phẩy thừa, `==3`, `=>3`) → 400 `BAD_REQUEST` như lỗi kiểm dữ liệu
chung, `message`: "Bộ lọc điểm không hợp lệ: dùng =, !=, >, >=, <, <= kèm số, ví dụ >=3 hoặc >=2,<=5."

### 3.2 Giao việc

```json
POST /v1/tasks
{
  "title": "Đối chiếu công nợ khách hàng tháng 11",   // bắt buộc
  "assigneeId": 6,          // bắt buộc
  "dueDate": "2026-11-28",  // tuỳ chọn; không gửi, null hay "" là việc không hạn
  "points": 3,              // tuỳ chọn; không gửi, null hay "" là chưa có điểm (tính 0)
  "reviewerId": 5,          // tuỳ chọn, mặc định người giao
  "priority": "NORMAL",     // tuỳ chọn
  "startDate": "2026-11-26",// tuỳ chọn, không sau hạn (chỉ kiểm khi có hạn)
  "description": "<p>…</p>",// tuỳ chọn, HTML
  "projectId": 2,           // tuỳ chọn; trống là việc lẻ CV-n
  "parentId": 15,           // tuỳ chọn; tạo việc con, bỏ qua projectId
  "watcherIds": [8],        // tuỳ chọn
  "checklist": ["Bản gốc", "Bản sao"] // tuỳ chọn
}
```

- Chỉ `title` và `assigneeId` là bắt buộc (sửa 26/11/2026), cả dòng tạo nhanh lẫn form đầy đủ. `points` có gửi mà ngoài thang
  1, 2, 3, 5, 8 → 400 `TASK_POINTS_INVALID`. Hạn trong quá khứ vẫn nhận (nhập việc cũ). Không hạn thì `dueDate`,
  `originalDueDate` đều `null`.
- Người thực hiện, người nghiệm thu, người theo dõi phải đang làm việc → 400 `TASK_PERSON_INVALID`.
- Giao cho người khác mà chọn chính người thực hiện làm người nghiệm thu → 400 `TASK_REVIEWER_INVALID`. Tự giao cho mình
  thì `source: SELF`, nút chính là **Đóng việc** (`self_close`), không qua nghiệm thu (BR-04). Người thực hiện kiêm
  người nghiệm thu vẫn được `submit` sang Chờ nghiệm thu rồi tự `accept` (chốt 27/11/2026); hai đường cùng có.
- Trong dự án: phải là thành viên vai Quản lý hoặc Thành viên (Người xem → 403; không là thành viên → 404
  `TASK_PROJECT_NOT_FOUND`); dự án đã đóng → 400 `TASK_PROJECT_CLOSED`.
- Việc con: người giao, người thực hiện, quản lý dự án của việc cha (hoặc trưởng phòng của người giao, ADMIN) mới thêm
  được; việc con của việc con → 400 `TASK_SUBTASK_DEPTH`; việc cha đã đóng → 400 `TASK_PARENT_CLOSED`.
- Thêm việc con khi việc cha đang **Chờ nghiệm thu**: việc cha tự về Đang làm (mục 3.3a), response tạo việc con có
  `warning`.

### 3.3 Chuyển trạng thái (một API cho nút, menu, kéo thẻ)

| `action` | Từ | Sang | Ghi chú |
|---|---|---|---|
| `start` | Chưa làm | Đang làm | |
| `back_to_todo` | Đang làm | Chưa làm | |
| `submit` | Chưa làm, Đang làm | Chờ nghiệm thu | Ghi `firstSubmittedAt` lần đầu, `lastSubmittedAt` mỗi lần; **còn việc con chưa xong → 409 `TASK_SUBTASKS_OPEN`** (08/12/2026); việc phải chờ chưa xong thì có `warning` |
| `withdraw` | Chờ nghiệm thu | Đang làm | Chỉ người thực hiện (mục 23); bỏ `lastSubmittedAt`, bỏ cả `firstSubmittedAt` nếu đây là lần báo xong duy nhất |
| `accept` | Chờ nghiệm thu | Hoàn thành | `qualityScore` 1–5 tuỳ chọn; người thay nghiệm thu thì nhật ký ghi `onBehalfOf`; **còn việc con chưa xong → 409 `TASK_SUBTASKS_OPEN`** |
| `return` | Chờ nghiệm thu | Đang làm | Bắt buộc `reason`; `returnCount + 1` |
| `self_close` | Chưa làm, Đang làm | Hoàn thành | Chỉ việc tự giao; `selfClosed: true`; **còn việc con chưa xong → 409 `TASK_SUBTASKS_OPEN`** |
| `reopen` | Hoàn thành | Đang làm | Bắt buộc `reason`; `returnCount + 1`; giữ `firstSubmittedAt`. Là việc con: việc cha đã Hoàn thành hay Đã huỷ → 400 `TASK_PARENT_CLOSED`; việc cha đang Chờ nghiệm thu → việc cha tự về Đang làm (mục 3.3a), có `warning` |
| `cancel` | Mọi trạng thái trừ Hoàn thành, Đã huỷ | Đã huỷ | Bắt buộc `reason`; việc con chưa xong bị huỷ theo cùng lý do |

Sai người → 403 `TASK_ACTION_NOT_ALLOWED` kèm câu lý do (cùng câu với `columnRules`). Việc không còn ở trạng thái cho phép →
409 `TASK_STATUS_INVALID`, `error.details.task` là bản rút gọn mới. Thiếu lý do → 400 `TASK_REASON_REQUIRED`. Điểm chất lượng
sai hay gửi kèm thao tác khác `accept` → 400 `TASK_QUALITY_INVALID`. Thứ tự kiểm: người, rồi trạng thái, rồi việc con và việc
cha, nên sai người vẫn là 403 dù còn việc con.

### 3.3a Việc cha và việc con (sửa 08/12/2026)

- Việc cha chỉ `submit`, `accept`, `self_close` được khi mọi việc con đã Hoàn thành hoặc Đã huỷ. Còn việc con ở Chưa làm,
  Đang làm hay Chờ nghiệm thu thì ba thao tác đó **không có** trong `allowedActions`, và `columnRules.IN_REVIEW` (người làm),
  `columnRules.DONE` (người nghiệm thu, việc tự giao) là `allowed: false` kèm `reason` "Còn N việc con chưa xong. Việc con
  phải hoàn thành hoặc huỷ hết thì mới {báo xong / nghiệm thu / đóng} được việc này.", `code: "TASK_SUBTASKS_OPEN"`. Giao
  diện hiện đúng câu này cạnh chỗ nút bị ẩn khi `code` là `TASK_SUBTASKS_OPEN` (người không đúng vai nhận
  `TASK_ACTION_NOT_ALLOWED`, không hiện dòng này), không tự soạn câu khác. Gọi thẳng API thì 409 `TASK_SUBTASKS_OPEN` cùng câu.
- Việc cha đang Chờ nghiệm thu mà có người **thêm việc con** hoặc **mở lại một việc con** đã hoàn thành: việc cha tự về
  Đang làm trong cùng giao dịch. Giữ `firstSubmittedAt`, không cộng `returnCount`, bỏ `lastSubmittedAt`. Nhật ký việc cha có
  dòng `STATUS_CHANGED` với `payload { action: 'auto_return', byChild: '<số hiệu việc con>', childReopened: boolean }`.
  Người làm việc cha nhận `TASK_RETURNED`, người nghiệm thu nhận `TASK_WITHDRAWN` (mục 8); kênh `/tasks` phát
  `task.changed` cho việc cha. Response của thao tác (tạo việc con, `transition` `reopen` trên việc con) có `warning`
  "Việc cha {số hiệu} đã quay về Đang làm. Việc con xong hết thì người làm báo xong lại."
- Việc cha đã Hoàn thành hay Đã huỷ: việc con của nó không mở lại được (`reopen` không có trong `allowedActions`,
  `columnRules.IN_PROGRESS` mờ kèm câu và `code: "TASK_PARENT_CLOSED"`, gọi thẳng → 400 `TASK_PARENT_CLOSED`). Muốn làm tiếp
  thì mở lại việc cha trước.

### 3.4 Kéo thẻ (`POST /tasks/:id/move`)

- Đổi cột: `{ status, version, reason?, qualityScore? }`. Server đổi cột thành thao tác như bảng trên (Chờ nghiệm thu →
  Hoàn thành là `accept`, Chờ nghiệm thu → Đang làm là `return`, Hoàn thành → Đang làm là `reopen`, sang Đã huỷ là `cancel`,
  Chưa làm/Đang làm → Hoàn thành chỉ với việc tự giao) rồi đi đúng luật như `transition`. Kéo việc người khác giao sang Hoàn
  thành → 403 với câu "…bạn bấm Báo xong…" (S-03). Không có đường đi (Chờ nghiệm thu → Chưa làm, Hoàn thành → Chưa làm…)
  → 409 `TASK_STATUS_INVALID`.
- Đổi thứ tự: gửi `beforeId` (thẻ ngay trên chỗ thả) và/hoặc `afterId` (thẻ ngay dưới), có thể cùng lúc đổi cột. Thẻ cạnh
  phải ở cùng cột và cùng dự án (hoặc cùng là việc lẻ), không thì 400 `TASK_MOVE_INVALID`. Không gửi thẻ cạnh khi đổi cột thì
  thẻ xuống cuối cột.
- `board: 'my'`: chỉ đổi thứ tự riêng ở Việc của tôi (`personalOrder`), không kiểm `version`, không ảnh hưởng người khác.
  Thẻ cạnh phải là việc của chính mình ở cùng cột. Mặc định `board: 'shared'` (thứ tự chung của dự án).
- Thứ tự chung chỉ thành viên Quản lý/Thành viên của dự án (ADMIN) đổi được; người khác đổi cột được nếu đúng luật, thẻ xuống
  cuối cột.

### 3.5 Phiên bản (T-03)

Mọi thao tác ghi lên việc (`PATCH`, `transition`, `due-date`, `move` bảng chung) gửi `version` đang hiện. Người khác vừa đổi
trước → 409 `TASK_VERSION_CONFLICT`, `error.details.task` là bản mới rút gọn:

```json
{ "success": false, "error": { "code": "TASK_VERSION_CONFLICT",
  "message": "Việc vừa được người khác thay đổi. Màn hình đã cập nhật bản mới, bạn xem lại rồi làm tiếp.",
  "details": { "task": { "id": 41, "code": "HQ-12", "version": 5, "status": "IN_REVIEW", "statusLabel": "Chờ nghiệm thu",
    "dueDate": "2026-11-28", "assigneeId": 6, "reviewerId": 5, "boardOrder": 3000, "updatedAt": "…" } } } }
```

`details.task.dueDate` là `null` với việc không hạn.

Giao diện đặt thẻ về đúng cột mới theo `details.task.status`, hiện `message`, rồi tải lại việc nếu cần.

### 3.6 Đổi hạn

`POST /tasks/:id/due-date { dueDate, reason?, version }`: người giao, quản lý dự án, trưởng phòng của người giao, ADMIN.
Người thực hiện gọi → 403 "Người thực hiện không tự đổi hạn được. Bạn bấm Xin dời hạn để người giao duyệt." (họ dùng phiếu
xin dời hạn, mục 25). Đổi hạn đã có: thiếu lý do → 400 `TASK_REASON_REQUIRED`; trùng hạn cũ → 400 `TASK_DUE_UNCHANGED`; hạn
mới trước ngày bắt đầu → 400 `TASK_DATE_INVALID`. `originalDueDate` không đổi, `dueChangeCount + 1`, thêm một dòng
`dueChanges`, người thực hiện nhận N-08.

**Đặt hạn lần đầu** cho việc chưa có hạn (đổi 27/11/2026): **không cần lý do** (ô lý do để trống được), `originalDueDate`
nhận chính hạn đó, `dueChangeCount` **không** tăng, dòng `dueChanges` có `oldDueDate: null` và lý do lưu là "Đặt hạn lần
đầu", thông báo N-08 là "Việc … có hạn …" không kèm câu lý do. Giao diện ẩn hoặc để không bắt buộc ô lý do khi việc chưa có
hạn. Đang có phiếu xin dời hạn chờ mà người có quyền đổi hạn trực tiếp: phiếu tự đóng (đúng ngày đang xin thì ghi là duyệt,
khác ngày thì ghi là từ chối kèm ghi chú). Chưa có API bỏ hạn.

---

## 4. Bình luận, nhắc tên, file và link

| Method | Path | Body | Trả |
|---|---|---|---|
| POST | `/v1/tasks/:id/comments` | `{ body, mentionIds?, attachmentIds? }` | 201 `TaskCommentDto` |
| PATCH | `/v1/tasks/:id/comments/:commentId` | `{ body, mentionIds? }` | `TaskCommentDto` |
| DELETE | `/v1/tasks/:id/comments/:commentId` | | 204 (xoá mềm) |
| GET | `/v1/tasks/:id/mentionable?q=` | | `[{ id, fullName, avatarUrl, departmentName, canView }]` tối đa 8 |
| POST | `/v1/tasks/:id/attachments` | multipart `file` | 201 `TaskAttachmentDto` |
| POST | `/v1/tasks/:id/links` | `{ url, title? }` | 201 `TaskAttachmentDto` (`kind: "LINK"`), thêm 09/12/2026 |
| GET | `/v1/tasks/:id/attachments/:attachmentId/url` | | `{ url, expiresIn: 3600 }`; link thì trả nguyên link |
| DELETE | `/v1/tasks/:id/attachments/:attachmentId` | | 204 (xoá mềm), file hay link đều được |

```json
{ "id": 88, "taskId": 41, "author": { "id": 5, "fullName": "Lê Thị Lan", "avatarUrl": null },
  "body": "<p>Anh <span data-type=\"mention\" data-id=\"6\">@Đức</span> xem giúp bản sao</p>",
  "mentionIds": [6], "editedAt": null, "createdAt": "…", "deleted": false,
  "attachments": [], "canEdit": true }
```

- `body` là HTML từ Tiptap, server lưu nguyên, tối đa 20.000 ký tự; web lọc DOMPurify khi hiển thị. Không có chữ và không có
  file → 400 `TASK_COMMENT_EMPTY`.
- `mentionIds` tối đa 20 → quá thì 400 `TASK_MENTION_LIMIT`. Người được nhắc mà **không xem được việc** thì không nhận thông
  báo và không báo lỗi (T-06). Trước khi gửi, ô gợi ý đã trả `canView: false` để giao diện cảnh báo kèm nút "Thêm làm người
  theo dõi" (`POST /tasks/:id/watchers`).
- Gợi ý nhắc tên: tìm không dấu theo họ tên hoặc mã nhân viên, người đang làm việc; không có `q` thì gợi ý người dính vào việc.
  Xếp người dính vào việc trước, rồi thành viên dự án hoặc cùng phòng người thực hiện, rồi người khác. Không gợi ý chính mình.
- Bình luận đã xoá vẫn trả trong hoạt động với `deleted: true`, `body: null`, không có file, để giao diện hiện "Bình luận đã
  xoá". Chỉ người viết sửa, xoá (`canEdit`).
- File: PDF, ảnh JPG/PNG/GIF/WebP, Word, Excel, PowerPoint (cả bản cũ `.doc`, `.xls`, `.ppt`; `.ppt` từ 25/12/2026), ZIP;
  tối đa **20 MB** mỗi file, 50 file mỗi việc. Kiểm loại bằng
  chữ ký file, file `.exe` đổi đuôi `.pdf` → 400 `TASK_FILE_TYPE` (T-07). Quá cỡ → 413 `FILE_TOO_LARGE`, `details.maxBytes` =
  20971520 (từ 15/12/2026; trước đó 413 `UNKNOWN_ERROR`, mã `TASK_FILE_TOO_LARGE` không còn trả). Tên file giữ dấu tiếng Việt.
- Gắn file vào bình luận: tải từng file lên trước (`POST …/attachments`), rồi gửi `attachmentIds` trong bình luận. Chỉ gắn
  được file chính mình tải lên, chưa gắn bình luận nào → không thì 400 `TASK_ATTACHMENT_INVALID`.
- Đường dẫn file **không** có trong response; bấm file thì gọi `…/url` để lấy link ký 1 giờ. Gỡ file: người tải lên, người
  giao, ADMIN.
- **Link** (09/12/2026, giao diện gọi khu này là "File & link"):
  - `POST …/links { url, title? }`. `url` chỉ http, https; dán thiếu giao thức ("drive.google.com/…") thì hiểu là https;
    không nhận tên đăng nhập, mật khẩu trong link (`https://a@b`); tối đa 2.000 ký tự. Sai → 400 `TASK_LINK_INVALID`.
    `title` tuỳ chọn, tối đa 255; để trống thì `fileName` là tên miền bỏ `www.`.
  - Cùng luật với file: ai bình luận được thì gắn được (người xem dự án → 403), việc đã huỷ → 400 `TASK_NOT_EDITABLE`, tính
    chung trần **50 file và link** mỗi việc (`TASK_FILE_LIMIT`). Gỡ: người thêm, người giao, ADMIN.
  - Response: `kind: "LINK"`, `linkUrl` là link đã chuẩn hoá, mở thẳng ở **tab mới với `rel="noopener noreferrer"`**; chỉ
    gắn `href` khi link bắt đầu bằng `http://` hoặc `https://`. `mimeType: "text/uri-list"`, `size: 0` để bản app cũ chưa
    biết `kind` vẫn đọc được; app cũ bấm vào gọi `…/url` cũng nhận lại đúng link. File: `kind: "FILE"`, `linkUrl: null`.
  - Gắn link vào bình luận: tạo link trước (`POST …/links`) rồi gửi id trong `attachmentIds`, như file.
  - Máy chủ không tải link, không có ảnh xem trước. Thêm link không gửi thông báo (như thêm file); nhật ký
    `ATTACHMENT_ADDED`, `ATTACHMENT_REMOVED` có `payload.kind: "LINK"` để giao diện ghi "thêm link …", "gỡ link …".

### 4.1 Hoạt động (`GET /tasks/:id/activity`)

```json
[ { "kind": "comment", "at": "…", "comment": { /* TaskCommentDto */ } },
  { "kind": "event", "at": "…", "event": { "id": 301, "type": "RETURNED", "typeLabel": "Trả lại",
      "actor": { "id": 5, "fullName": "Lê Thị Lan", "avatarUrl": null },
      "fromStatus": "IN_REVIEW", "fromStatusLabel": "Chờ nghiệm thu",
      "toStatus": "IN_PROGRESS", "toStatusLabel": "Đang làm",
      "payload": { "action": "return", "reason": "Thiếu bản sao công chứng" }, "createdAt": "…" } } ]
```

Loại sự kiện (`type`, có `typeLabel`): `CREATED`, `STATUS_CHANGED` (start, back_to_todo, self_close), `SUBMITTED`, `ACCEPTED`
(`payload.qualityScore`, `payload.onBehalfOf` khi nghiệm thu thay), `RETURNED`, `REOPENED`, `CANCELLED` (`payload.byParent`
khi huỷ theo việc cha), `ASSIGNEE_CHANGED`, `REVIEWER_CHANGED` (`payload.from`, `to` là id), `DUE_CHANGED` (`from`, `to`,
`reason`), `FIELD_CHANGED` (`payload.changes { field: { from, to } }`, mô tả chỉ ghi là có đổi), `ATTACHMENT_ADDED`,
`ATTACHMENT_REMOVED`. `CREATED` của việc nhập từ Jira có `payload.source: "jira"`, `jiraKey` và (từ 23/12/2026) `payload.jira`
(mục 37.2).

---

## 5. Dự án

| Method | Path | Body | Ai |
|---|---|---|---|
| GET | `/v1/task-projects` | `status`, `q`, `page`, `limit` (≤100, mặc định 50) | Dự án mình là thành viên; ADMIN, DIRECTOR mọi dự án |
| POST | `/v1/task-projects` | `{ code, name, description?, departmentId?, members?: [{ employeeId, role? }] }` | Mọi người; người tạo là Quản lý dự án |
| GET | `/v1/task-projects/:id` | `:id` là id số **hoặc mã dự án** (`HQ`, không phân biệt hoa thường) | Thành viên, ADMIN, DIRECTOR; người khác 404 `TASK_PROJECT_NOT_FOUND`. Các route con của dự án chỉ nhận id số |
| PATCH | `/v1/task-projects/:id` | `{ name?, description?, departmentId? }` | Quản lý dự án, ADMIN |
| POST | `/v1/task-projects/:id/close`, `/reopen` | | Quản lý dự án, ADMIN |
| GET | `/v1/task-projects/:id/members` | | Như GET dự án |
| POST | `/v1/task-projects/:id/members` | `{ employeeId, role? }` | Quản lý dự án, ADMIN |
| PATCH | `/v1/task-projects/:id/members/:employeeId` | `{ role }` | Quản lý dự án, ADMIN |
| DELETE | `/v1/task-projects/:id/members/:employeeId` | | Quản lý dự án, ADMIN; thành viên tự rời được |

```json
{ "id": 2, "code": "HQ", "name": "Thông quan lô hàng dự án điện gió", "description": null,
  "department": { "id": 4, "name": "Thủ tục hải quan" }, "status": "ACTIVE", "statusLabel": "Đang chạy",
  "createdBy": { "id": 5, "fullName": "Lê Thị Lan", "avatarUrl": null }, "closedAt": null,
  "memberCount": 3, "openTaskCount": 12, "myRole": "MANAGER", "myRoleLabel": "Quản lý dự án", "canManage": true,
  "createdAt": "…",
  "members": [{ "employee": { "id": 5, "fullName": "Lê Thị Lan", "avatarUrl": null }, "departmentName": "Kế toán",
                "role": "MANAGER", "roleLabel": "Quản lý dự án", "inactive": false, "addedAt": "…" }],
  "taskCounts": { "TODO": 4, "IN_PROGRESS": 3, "IN_REVIEW": 1, "DONE": 10, "CANCELLED": 0 } }
```

(`members`, `taskCounts` chỉ có ở chi tiết, POST, PATCH, close, reopen.)

- `code`: 2–6 chữ cái không dấu, gõ thường thì server viết hoa; `CV` dành cho việc lẻ → 400 `TASK_PROJECT_CODE_INVALID`;
  trùng → 409 `TASK_PROJECT_CODE_EXISTS`.
- Dự án luôn còn ít nhất một Quản lý dự án: bỏ vai hay gỡ người quản lý cuối → 409 `TASK_PROJECT_LAST_MANAGER`.
- Dự án đã đóng: không thêm việc mới (400 `TASK_PROJECT_CLOSED`), việc đang có làm tiếp bình thường. Đóng lần hai, mở lại
  dự án đang chạy → 409 `TASK_PROJECT_STATUS_INVALID`.
- Thành viên phải đang làm việc → 400 `TASK_PERSON_INVALID`; đã là thành viên → 409 `TASK_PROJECT_MEMBER_EXISTS`.
- Trưởng phòng không là thành viên thì không thấy dự án trong danh sách, nhưng vẫn xem được việc của người phòng mình trong
  dự án qua Việc của phòng (`view=department`).

### 5.1. Thời gian, loại hình, tiến độ, giai đoạn (sửa 01/12/2026)

Migration `20261201100000_add_project_dates_category_and_phase_fields`.

**Dự án** có thêm `category` (loại hình, gõ tự do ≤60), `startDate`, `endDate` (`YYYY-MM-DD`, không bắt buộc; hạn chót
trước ngày bắt đầu → 400 `TASK_DATE_INVALID`), nhận ở POST và PATCH (PATCH: `category: ""` để bỏ, `startDate`/`endDate`:
`null` để bỏ). Mọi phản hồi dự án có thêm:

```json
{ "category": "Phần mềm", "startDate": "2026-07-01", "endDate": "2026-10-30", "overdue": true,
  "progress": { "percent": 77, "taskTotal": 30, "taskDone": 17 },
  "managers": [{ "id": 5, "fullName": "Lê Thị Lan", "avatarUrl": null }] }
```

- Trạng thái thêm `ON_HOLD` (Tạm dừng). Nhãn: `ACTIVE` Đang chạy, `ON_HOLD` Tạm dừng, `CLOSED` **Hoàn thành** (trước ghi
  "Đã đóng"). Tạm dừng như Hoàn thành: không thêm việc mới (400 `TASK_PROJECT_CLOSED`), việc định kỳ không sinh.
- `POST /:id/pause`: Đang chạy → Tạm dừng. `POST /:id/close`: Đang chạy, Tạm dừng → Hoàn thành. `POST /:id/reopen`: Tạm
  dừng, Hoàn thành → Đang chạy. Sai trạng thái nguồn → 409 `TASK_PROJECT_STATUS_INVALID`.
- `overdue`: đang chạy mà `endDate` đã qua (giờ Việt Nam). Không phải trạng thái lưu.
- `progress.percent`: tính theo điểm trên việc cấp trên chưa huỷ, việc chưa có điểm tính 1. Có giai đoạn (chưa cất) đặt
  trọng số dương thì là trung bình tiến độ các giai đoạn theo trọng số (chia cho tổng trọng số thật); không thì tính trên
  mọi việc của dự án. `taskTotal`, `taskDone` luôn là số việc cấp trên chưa huỷ, đã xong của cả dự án.
- `managers`: tối đa 5 Quản lý dự án.
- `GET /v1/task-projects` nhận thêm `status=OVERDUE` (đang chạy, quá hạn chót), `category`, `managerId`.
- `GET /v1/task-projects/summary` → `{ total, active, onHold, closed, overdue }` trong phạm vi người gọi (không theo bộ lọc).
- `GET /v1/task-projects/categories` → `string[]` các loại hình đã dùng, để gợi ý và lọc.

**Giai đoạn** (`/v1/task-projects/:id/groups`, trước gọi là nhóm việc; giao diện đổi chữ "Nhóm việc" thành "Giai đoạn"):
POST, PATCH nhận thêm `startDate`, `endDate` (`YYYY-MM-DD`; PATCH `null` để bỏ), `weight` (0–100, PATCH `null` để bỏ).
Phản hồi có thêm:

```json
{ "startDate": "2026-07-01", "endDate": "2026-10-30", "weight": 40, "percent": 75,
  "state": "IN_PROGRESS", "stateLabel": "Đang thực hiện" }
```

- `percent`: tiến độ theo điểm như trên, chỉ việc của giai đoạn.
- `state`: `DONE` Hoàn thành khi mọi việc đã xong; `OVERDUE` Trễ hạn khi qua `endDate` mà chưa xong; `IN_PROGRESS` Đang
  thực hiện khi đã có việc đang làm, chờ nghiệm thu hay xong; còn lại `NOT_STARTED` Chưa bắt đầu.
- Tổng trọng số nên là 100, máy chủ không chặn (giao diện nhắc).

---

## 6. Số đếm chờ nghiệm thu

`GET /v1/approval/counts` có thêm `taskReviews`: số việc đang Chờ nghiệm thu mà người gọi là người nghiệm thu, 0 khi TASKS
không ở trạng thái dùng đầy đủ. **Không cộng vào `total`** (total là huy hiệu trang Duyệt đơn; nghiệm thu làm ở trang Công
việc). Dùng cho huy hiệu menu Công việc và ô trang chủ; danh sách tương ứng là `GET /tasks?view=review`.

Từ 27/11/2026 thêm `taskDueRequests`: số phiếu xin dời hạn đang chờ ở các việc người gọi giao, cũng không cộng vào `total`
(mục 25.4).

---

## 7. Mã lỗi

| Mã | HTTP | Khi nào |
|---|---|---|
| `TASK_NOT_FOUND` | 404 | Số hiệu hay id không có |
| `TASK_NOT_VISIBLE` | 404 | Không xem được việc; `details { code, assignerName }`, không lộ tiêu đề |
| `TASK_ACTION_NOT_ALLOWED` | 403 | Sai người cho thao tác; `message` là câu lý do hiện thẳng |
| `TASK_STATUS_INVALID` | 409 | Việc không còn ở trạng thái cho phép; `details.task` |
| `TASK_VERSION_CONFLICT` | 409 | Lệch phiên bản; `details.task` |
| `TASK_POINTS_INVALID` | 400 | Công việc: điểm có gửi nhưng ngoài thang 1, 2, 3, 5, 8 (điểm không bắt buộc) |
| `TASK_POINTS_REQUIRED` | 400 | Chỉ việc định kỳ: thiếu hay sai thang điểm |
| `TASK_REASON_REQUIRED` | 400 | Thiếu lý do trả lại, mở lại, huỷ, đổi hạn (trừ đặt hạn lần đầu), xin dời hạn |
| `TASK_QUALITY_INVALID` | 400 | Điểm chất lượng ngoài 1–5 hoặc gửi kèm thao tác khác nghiệm thu |
| `TASK_SUBTASK_DEPTH` | 400 | Việc con của việc con |
| `TASK_PARENT_CLOSED` | 400 | Thêm việc con vào việc đã hoàn thành, đã huỷ; mở lại việc con khi việc cha đã hoàn thành, đã huỷ (08/12/2026); `message` hiện thẳng |
| `TASK_SUBTASKS_OPEN` | 409 | Báo xong, nghiệm thu, đóng việc cha khi còn việc con chưa xong (08/12/2026, mục 3.3a); `message` hiện thẳng |
| `TASK_NOT_EDITABLE` | 400 | Sửa, đổi hạn việc đã hoàn thành hay đã huỷ; sửa danh sách kiểm tra, người theo dõi, file của việc đã huỷ |
| `TASK_PERSON_INVALID` | 400 | Người không có hoặc đã nghỉ việc |
| `TASK_REVIEWER_INVALID` | 400 | Người thực hiện tự nghiệm thu việc người khác giao |
| `TASK_DATE_INVALID` | 400 | Ngày sai, ngày bắt đầu sau hạn |
| `TASK_DUE_UNCHANGED` | 400 | Hạn mới trùng hạn cũ (cả khi xin dời hạn đúng hạn hiện tại) |
| `TASK_DUE_REQUEST_PENDING` | 409 | Xin dời hạn khi đã có một phiếu đang chờ (mục 25) |
| `TASK_DUE_REQUEST_NOT_NEEDED` | 400 | Người tự đổi hạn được mà vẫn gọi xin dời hạn |
| `TASK_DUE_REQUEST_NOT_FOUND` | 404 | Phiếu không có hoặc không thuộc việc này |
| `TASK_DUE_REQUEST_DECIDED` | 409 | Duyệt, từ chối, huỷ phiếu đã được xử lý |
| `TASK_MOVE_INVALID` | 400 | Thẻ cạnh không ở cột đích, khác dự án |
| `TASK_MENTION_LIMIT` | 400 | Nhắc quá 20 người |
| `TASK_COMMENT_EMPTY` | 400 | Bình luận rỗng |
| `TASK_COMMENT_NOT_FOUND` | 404 | |
| `TASK_ATTACHMENT_INVALID` | 400 | `attachmentIds` không hợp lệ |
| `TASK_ATTACHMENT_NOT_FOUND` | 404 | |
| `TASK_FILE_REQUIRED`, `TASK_FILE_TYPE`, `TASK_FILE_LIMIT` | 400 | File; `TASK_FILE_LIMIT` tính chung file và link |
| `TASK_LINK_INVALID` | 400 | Link không phải http, https, có tên đăng nhập, mật khẩu, hoặc không đọc được (09/12/2026) |
| `TASK_CHECKLIST_NOT_FOUND` | 404 | |
| `TASK_CHECKLIST_LIMIT` | 400 | Quá 100 mục |
| `TASK_PROJECT_NOT_FOUND` | 404 | Dự án không có hoặc không là thành viên |
| `TASK_PROJECT_CLOSED` | 400 | Thêm việc vào dự án đã đóng |
| `TASK_PROJECT_CODE_INVALID` | 400 | Mã dự án sai dạng (2 đến 6 ký tự, chữ cái đầu rồi chữ hoặc số, mục 29) hoặc là CV |
| `TASK_PROJECT_CODE_EXISTS` | 409 | Mã dự án trùng |
| `TASK_PROJECT_DEPARTMENT_INVALID` | 400 | Phòng chủ quản không có |
| `TASK_PROJECT_LAST_MANAGER` | 409 | Bỏ quản lý dự án cuối cùng |
| `TASK_PROJECT_MEMBER_EXISTS` | 409 | |
| `TASK_PROJECT_MEMBER_NOT_FOUND` | 404 | |
| `TASK_PROJECT_STATUS_INVALID` | 409 | Đóng dự án đã đóng, mở dự án đang chạy |
| `MODULE_NOT_SUBSCRIBED`, `MODULE_SUSPENDED`, `MODULE_READ_ONLY`, `MODULE_EXPIRED`, `MODULE_LAPSED` | 403 | Cổng module |

Lỗi kiểm dữ liệu chung (thiếu `title`, `assigneeId`, sai kiểu, bộ lọc `points` sai cú pháp) là 400 `BAD_REQUEST` với câu
tiếng Việt có tên ô.

---

## 8. Thông báo (deep link)

Mọi thông báo của module có `category: 'TASK'`, `refType: 'task'`, `refId` là id việc, `targetUrl: '/cong-viec/<số hiệu>'`,
`actionType: 'NAVIGATE_ONLY'`. Web mở `targetUrl` là trang chi tiết đầy đủ; bấm việc trong danh sách thì mở khung bên phải bằng
`?task=<số hiệu>` (mục 22). Mobile mở màn chi tiết việc bằng `refId`.

| Mã | `type` | Người nhận |
|---|---|---|
| N-01 | `TASK_ASSIGNED` | Người thực hiện mới (giao, đổi người) |
| N-02 | `TASK_MENTIONED` | Người được nhắc, xem được việc |
| N-02 | `TASK_COMMENTED` | Người liên quan, tối đa một lần mỗi 15 phút mỗi việc |
| N-03 | `TASK_REVIEW_NEEDED` | Người nghiệm thu (báo xong; nhắc lại khi chờ quá 2 ngày làm việc) |
| N-04 | `TASK_ACCEPTED` | Người thực hiện |
| N-05 | `TASK_RETURNED`, `TASK_REOPENED` | Người thực hiện, có email |
| N-06 | `TASK_CANCELLED` | Người thực hiện, người theo dõi, người làm việc con bị huỷ theo |
| N-07 | `TASK_DUE_SOON`, `TASK_OVERDUE` | 08:00 mỗi sáng: người thực hiện; quá hạn thêm người giao; một email gom mỗi người |
| N-08 | `TASK_DUE_CHANGED` | Người thực hiện |
| Việc cha tự về Đang làm | `TASK_RETURNED` (tiêu đề "Việc {số hiệu} quay về Đang làm", có email) | Người thực hiện việc cha (08/12/2026, mục 3.3a) |
| Việc cha tự về Đang làm | `TASK_WITHDRAWN` (tiêu đề "Việc {số hiệu} chưa cần nghiệm thu") | Người nghiệm thu việc cha; thông báo "cần nghiệm thu" chuyển đã đọc |

Các loại thêm ngày 27/11/2026 (`TASK_WITHDRAWN`, `TASK_DUE_REQUESTED`, `TASK_DUE_REQUEST_DECIDED`, `TASK_WATCHED_UPDATED`,
`TASK_UNASSIGNED`, tin gom quá hạn cho trưởng phòng) ở mục 27; hai loại có `actionType`, `refType` khác bảng trên.

Câu chữ: `docs/notifications/notification-content-map.md` mục "Công việc". Không gửi cho chính người làm thao tác.
Web thêm `TASK` vào bảng category và icon thông báo.

---

## 9. Kênh thời gian thực `/tasks`

Chi tiết: `docs/realtime-websocket.md` mục 2. Tóm tắt cho web:

```ts
const socket = io(`${API_BASE}/tasks`, { auth: { token }, transports: ['websocket'] });
socket.on('ready', () => socket.emit('join', { projectId }, (ack) => { /* { joined } | { code: 'NOT_A_MEMBER' } */ }));
socket.on('task.changed', ({ id, code, version, kind }) => { /* version mới hơn thì tải lại thẻ hoặc khung chi tiết */ });
socket.on('task.comment', ({ taskId, code }) => { /* đang mở khung chi tiết việc đó thì tải lại hoạt động */ });
```

Không có nội dung việc trong sự kiện: luôn gọi lại API. Phòng riêng của người dùng có sẵn khi kết nối (Việc của tôi tự cập
nhật); phòng dự án cần `join` và chỉ thành viên (hoặc ADMIN, DIRECTOR) vào được. Module tắt hẳn thì socket bị ngắt.

---

## 10. Mobile

Lô 1 chưa có màn hình mobile (F-19 để sau) nhưng mọi API dùng chung. Khi làm: Việc của tôi (`view=my`), chi tiết theo
`refId` từ thông báo (`GET /tasks/:id` nhận id số), Báo xong, Nghiệm thu, Trả lại, bình luận. Mã ô phân hệ `tsk`.

Từ 24/12/2026 tài liệu cho app ở `docs/mobile/tasks-kpi.md` (màn, route, mã lỗi, định tuyến push, kịch bản kiểm thử, đối chiếu
trên sandbox); định tuyến push của mọi `TASK_*`, `KPI_*` ở `docs/bridges/fcm-notification-routing.json` bản 1.4.0.

---

## 11. Kịch bản phải thử trên web (P4)

Lấy từ phiếu S-01 đến S-05 và thiết kế T-01 đến T-08:

1. S-01: nhân viên phòng B giao việc cho người phòng A, 3 điểm; người nhận thấy ở Việc của tôi và có thông báo.
2. S-02: báo xong → người giao trả lại có lý do → báo xong lại → nghiệm thu 4 sao; việc ghi trả lại 1 lần.
3. S-03: người thực hiện kéo thẻ sang Hoàn thành: cột mờ ngay khi bắt đầu kéo, hiện câu gợi ý Báo xong.
4. S-04: người giao đổi hạn có lý do; khung chi tiết hiện "hạn ban đầu …, đã đổi 1 lần"; người thực hiện không thấy nút Đổi hạn.
5. S-05, T-01: mở link việc của dự án mình không thuộc → "Bạn không xem được việc này" kèm tên người giao.
6. T-02: trưởng phòng mở Việc của phòng chỉ thấy việc người phòng mình.
7. T-03: hai trình duyệt kéo cùng một thẻ → trình duyệt sau nhận câu báo và thẻ về đúng cột mới.
8. T-04: người thực hiện không thấy nút Nghiệm thu; gọi thẳng API thì 403.
9. T-06: gõ @ gợi ý không dấu; người không xem được việc có cảnh báo và nút Thêm làm người theo dõi.
10. T-07: tải file `.exe` đổi đuôi `.pdf` → báo lỗi; file thật mở được bằng link ký.
11. T-08: công ty ở chế độ chỉ xem: xem, lọc được; nút ghi ẩn hoặc báo lỗi 403 có câu.
12. Mọi vai: ADMIN, HR (như nhân viên), DIRECTOR (xem mọi việc), MANAGER (trưởng phòng), EMPLOYEE; trạng thái rỗng, đang tải,
    lỗi; phân trang; màn 390 điểm ảnh.

---

# Lô 2 (26/11/2026)

Thiết kế: `docs/modules/18-tasks.md` mục 2.2, 2.5, 4.5–4.7, 10, 17 (bảng gap, kịch bản), 16 (chỗ code khác thiết kế). Mọi
route mới gắn `@RequireModule('TASKS')`: chỉ xem thì GET dùng được, POST/PATCH/DELETE 403 `MODULE_READ_ONLY`. Phạm vi xem việc
vẫn là mục 1.1; không route nào lộ việc người gọi không xem được.

## 12. Thay đổi ở dữ liệu lô 1

### 12.1 Dòng việc (`TaskListItemDto`) thêm

```json
{
  "group": { "id": 4, "name": "Giai đoạn 1" },
  "sprint": { "id": 2, "name": "Đợt 3", "status": "ACTIVE", "statusLabel": "Đang chạy" },
  "recurrenceId": null,
  "sprintMoveCount": 1,
  "addedAfterSprintStart": false,
  "dependencies": { "blockers": 1, "blocking": 0, "late": true }
}
```

- `group`, `sprint` null khi không có. Trong dự án bật đợt, việc cấp trên `sprint: null` là **việc chờ xếp**.
- `dependencies.late: true` thì hiện **dấu đỏ** trên thẻ, dòng: có việc phải chờ đang trễ (quá hạn mà chưa báo xong, hoặc hạn
  muộn hơn ngày bắt đầu của việc này). Chỉ cảnh báo, không chặn, không tự dời ngày (mục 4.5).
- `recurrenceId` khác null: việc sinh từ việc định kỳ, `source: "RECURRING"`, `sourceLabel: "Việc định kỳ"`.

### 12.2 Chi tiết (`TaskDetailDto`) thêm

```json
{
  "blockers": [{ "id": 40, "code": "HQ-11", "title": "Khảo sát kho bãi", "status": "IN_PROGRESS", "statusLabel": "Đang làm",
                 "startDate": "2026-11-27", "dueDate": "2026-11-30", "visible": true, "late": false }],
  "blocking": []
}
```

`blockers`: việc này phải chờ (việc trước). `blocking`: việc đang chờ việc này (việc sau). Người xem không xem được việc ở đầu
kia thì `title: null`, `visible: false` (chỉ hiện số hiệu). `late` ở `blockers` là việc trước trễ so với việc này; ở
`blocking` là việc này trễ so với việc sau.

### 12.3 Tạo, sửa việc; lọc

- `POST /tasks` nhận thêm `groupId`, `sprintId` (chỉ việc cấp trên trong dự án). Thêm vào đợt đang chạy thì
  `addedAfterSprintStart: true`.
- `PATCH /tasks/:id` nhận thêm `groupId`, `sprintId`; gửi `null` để bỏ nhóm, đưa về việc chờ xếp. Có `version` như mọi sửa
  khác. Ai: thành viên dự án vai Quản lý, Thành viên, ADMIN (Người xem 403). Sự kiện `GROUP_CHANGED`, `SPRINT_CHANGED`
  (`payload { from, to }` là id).
- Lỗi: `TASK_GROUP_INVALID` (việc con, việc lẻ, nhóm dự án khác, nhóm đã cất), `TASK_SPRINT_INVALID` (việc con, việc lẻ, đợt
  dự án khác, đợt đã đóng), `TASK_SPRINT_DISABLED` (dự án chưa bật đợt).
- `GET /tasks`, `/tasks/board`, `/tasks/timeline`, `/tasks/calendar` nhận thêm `groupId`, `sprintId`, `recurrenceId`,
  `backlog=true` (việc chờ xếp: việc cấp trên chưa đóng, chưa vào đợt, của dự án bật đợt; dùng kèm `projectId`). Từ 23/12/2026
  `groupId`, `sprintId` gồm cả việc con của việc thuộc giai đoạn, đợt (mục 36.2); `backlog=true` vẫn chỉ việc cấp trên.

### 12.4 Dự án

`TaskProjectDto` thêm `useSprints`, `isSample`, `wipLimits` (`{ TODO?, IN_PROGRESS?, IN_REVIEW? }` hoặc null).
`PATCH /task-projects/:id` nhận thêm `useSprints` (tắt khi đang có đợt chạy → 409 `TASK_SPRINT_STATE_INVALID`) và `wipLimits`
(số 1–999 mỗi cột, `null` để bỏ; chỉ để cảnh báo, server không chặn kéo thẻ).

**Tạm dừng nhắc hạn (22/12/2026).** `TaskProjectDto` thêm `remindersPausedAt: string | null` (ISO, null là nhắc bình thường).
`PATCH /task-projects/:id` nhận `remindersPaused: boolean`, chỉ quản lý dự án và ADMIN (thành viên thường 403
`TASK_ACTION_NOT_ALLOWED`, người không thấy dự án 404). Bật lại khi đang bật thì giữ nguyên mốc cũ. Khi có cờ, cron 08:00 không
nhắc việc của dự án (cả việc con): không báo đến hạn ngày mai, không báo quá hạn, không gom vào tin trưởng phòng, không nhắc
nghiệm thu chậm. Hạn của việc giữ nguyên, danh sách vẫn hiện quá hạn như cũ. Dự án nhập từ Jira bật sẵn cờ này
(`docs/templates/tasks/nhap-tu-jira.md` C-6). Web: công tắc "Tạm dừng nhắc hạn" ở cài đặt dự án, chỉ hiện cho người sửa được
dự án, kèm câu "Đang tạm dừng nhắc hạn từ {ngày}" khi có cờ.

## 13. Nhóm việc (F-14) và đợt (F-12)

| Method | Path | Body | Ai |
|---|---|---|---|
| GET | `/v1/task-projects/:id/groups` | | Thành viên, ADMIN, DIRECTOR |
| POST | `/v1/task-projects/:id/groups` | `{ name, sortOrder? }` | Quản lý dự án, ADMIN |
| PATCH | `/v1/task-projects/:id/groups/:groupId` | `{ name?, sortOrder?, archived? }` | Quản lý dự án, ADMIN |
| GET | `/v1/task-projects/:id/sprints` | | Thành viên, ADMIN, DIRECTOR |
| POST | `/v1/task-projects/:id/sprints` | `{ name, goal?, startDate, endDate }` | Quản lý dự án, ADMIN |
| PATCH | `/v1/task-projects/:id/sprints/:sprintId` | `{ name?, goal?, startDate?, endDate? }` | Như trên, đợt chưa đóng |
| POST | `/v1/task-projects/:id/sprints/:sprintId/start` | | Như trên |
| POST | `/v1/task-projects/:id/sprints/:sprintId/close` | `{ moveTo?: 'next' \| 'new' \| 'backlog', newSprint? }` | Như trên |

```json
// Nhóm việc
{ "id": 4, "projectId": 2, "name": "Giai đoạn 1", "sortOrder": 1, "archived": false,
  "taskCount": 8, "doneCount": 5, "points": 21 }
// Đợt
{ "id": 2, "projectId": 2, "name": "Đợt 3", "goal": null, "startDate": "2026-12-01", "endDate": "2026-12-14",
  "status": "ACTIVE", "statusLabel": "Đang chạy", "startedAt": "…", "closedAt": null,
  "taskCounts": { "TODO": 2, "IN_PROGRESS": 1, "IN_REVIEW": 1, "DONE": 4, "CANCELLED": 0 },
  "points": { "TODO": 5, "IN_PROGRESS": 3, "IN_REVIEW": 2, "DONE": 13, "CANCELLED": 0 }, "totalPoints": 23 }
// Đóng đợt (201)
{ "sprint": { /* đợt vừa đóng */ }, "movedTo": { /* đợt nhận việc */ } , "moved": ["HQ-12", "HQ-15"] }
```

- Nhóm việc: `taskCount`, `doneCount`, `points` chỉ đếm việc cấp trên chưa huỷ ("5/8 xong" ở tổng quan). Cất nhóm
  (`archived: true`) thì việc cũ giữ nhóm, không thêm việc mới vào được; nhóm đã cất xếp cuối danh sách. Tên trùng trong dự án →
  409 `TASK_GROUP_NAME_EXISTS`. Không có xoá nhóm.
- Đợt: trạng thái `PLANNED` (Chưa bắt đầu), `ACTIVE` (Đang chạy), `CLOSED` (Đã đóng). Mỗi dự án tối đa **một** đợt đang chạy:
  bắt đầu khi đã có đợt chạy → 409 `TASK_SPRINT_ALREADY_ACTIVE` (hai người bấm cùng lúc thì người sau nhận lỗi này, T-10). Bắt
  đầu đợt đang chạy hay đã đóng, đóng đợt chưa chạy hay đã đóng, sửa đợt đã đóng → 409 `TASK_SPRINT_STATE_INVALID`.
- Đóng đợt: việc cấp trên **chưa Hoàn thành** (kể cả Chờ nghiệm thu) chuyển tới `next` (đợt chưa bắt đầu có ngày bắt đầu sớm
  nhất), `new` (đợt mới tạo từ `newSprint { name, goal?, startDate, endDate }`, trạng thái Chưa bắt đầu) hoặc `backlog` (về việc
  chờ xếp). Không gửi `moveTo`: `next` nếu có đợt kế, không thì `backlog`. `next` mà không có đợt kế, `new` thiếu `newSprint` →
  400 `TASK_SPRINT_INVALID`. Mỗi việc bị chuyển `sprintMoveCount + 1`, `version + 1` (socket `task.changed kind: 'sprint'`).
  Hộp Đóng đợt nên liệt kê việc chưa xong bằng `GET /tasks?sprintId=<id>&status=TODO,IN_PROGRESS,IN_REVIEW&topLevel=true`.
- Đợt có `points` theo trạng thái cho đầu đợt; `totalPoints` không tính việc huỷ.

## 14. Việc định kỳ (F-11)

| Method | Path | Body | Ai |
|---|---|---|---|
| GET | `/v1/task-recurrences` | `isActive`, `projectId`, `assigneeId`, `page`, `limit` (≤100, mặc định 50) | Quy tắc mình đặt, làm, nghiệm thu, quy tắc thuộc dự án mình là Quản lý dự án; ADMIN, DIRECTOR mọi quy tắc |
| POST | `/v1/task-recurrences` | Xem dưới | Ai cũng đặt được; người đặt là người giao |
| GET | `/v1/task-recurrences/:id` | | Như GET danh sách; người khác 404 `TASK_RECURRENCE_NOT_FOUND` |
| PATCH | `/v1/task-recurrences/:id` | Như POST, mọi trường tuỳ chọn, không đổi dự án; `endDate: null` để bỏ | Người đặt, Quản lý dự án của dự án đó, ADMIN (người làm 403). Quy tắc thuộc dự án: người sửa phải còn là Quản lý hoặc Thành viên dự án (403 `TASK_PROJECT_NOT_CONTRIBUTOR`) |
| POST | `/v1/task-recurrences/:id/pause`, `/resume` | | Như PATCH (dừng không cần là thành viên; chạy lại thì cần). J-01 tự dừng quy tắc của dự án khi người giao không còn là Quản lý, Thành viên dự án (`pausedReason`) |

```json
POST /v1/task-recurrences
{ "title": "Nộp báo cáo thuế tháng", "assigneeId": 6, "points": 3,
  "frequency": "MONTHLY", "dayOfMonth": 20, "leadDays": 3, "startDate": "2026-12-01",
  "reviewerId": 5, "priority": "HIGH", "projectId": 2, "watcherIds": [8], "checklist": ["Đối chiếu sổ"],
  "interval": 1, "endDate": null }
```

| `frequency` | Nhãn | Trường bắt buộc |
|---|---|---|
| `WEEKLY` | Hằng tuần | `weekdays` (1 thứ Hai … 7 Chủ nhật, ít nhất một) |
| `MONTHLY` | Hằng tháng | `dayOfMonth` 1–31 |
| `QUARTERLY` | Hằng quý | `dayOfMonth`, `monthOfPeriod` 1–3 (tháng thứ mấy trong quý) |
| `YEARLY` | Hằng năm | `dayOfMonth`, `monthOfPeriod` 1–12 |

- `interval` 1–12 (mỗi n tuần, tháng, quý, năm, đếm từ tuần, tháng, quý, năm chứa `startDate`). `leadDays` 0–60: việc xuất hiện
  từ ngày hạn trừ số ngày này. Ngày 31 ở tháng ngắn lấy **ngày cuối tháng** (tháng 2 ra 28 hoặc 29, T-12).
- Trả về: mọi trường trên (gồm `description`, `watcherIds`, `checklist`), `createdAt`, `frequencyLabel`, `priorityLabel`, `project`, `assigner`/`assignee`/`reviewer` (kèm `inactive`),
  `nextDueDate` (hạn lần sinh kế), `nextAppearDate` (ngày việc kế xuất hiện), `lastDueDate`, `isActive`, `pausedReason` (lý do
  hệ thống tự dừng: "Người thực hiện đã nghỉ việc", "Dự án đã đóng", "Đã hết lịch"…; null khi người dùng dừng), `upcoming`
  (tối đa 5 hạn sắp tới, rỗng khi đã dừng), `taskCount` (số việc đã sinh), `canManage`.
- J-01 06:00 mỗi sáng sinh việc (mục 8 của `docs/cron-jobs.md`): việc mới `source: RECURRING`, `recurrenceId`, người giao là người
  đặt, `startDate` là ngày xuất hiện, `originalDueDate`, `dueDate` là hạn; người thực hiện nhận thông báo "Việc định kỳ … đã đến
  kỳ". Không chờ việc kỳ trước xong (BR-08). Danh sách việc đã sinh: `GET /tasks?recurrenceId=<id>`.
- Sửa chỉ có hiệu lực từ lần sinh sau, việc đã sinh giữ nguyên. Đổi lịch thì lần kế tính lại từ hôm nay và không sinh lại hạn
  đã sinh. Chạy lại (`resume`) cũng tính từ hôm nay, không sinh bù lần đã qua lúc dừng.
- Lỗi: `TASK_RECURRENCE_INVALID` (thiếu thứ, ngày, tháng; khoảng lặp sai; ngày kết thúc trước ngày bắt đầu; không còn lần nào),
  `TASK_POINTS_REQUIRED`, `TASK_PERSON_INVALID`, `TASK_REVIEWER_INVALID`, `TASK_DATE_INVALID`, `TASK_PROJECT_CLOSED`,
  `TASK_PROJECT_NOT_FOUND`, 403 người xem dự án, 409 `TASK_RECURRENCE_STATE_INVALID` (dừng khi đã dừng, chạy khi đang chạy,
  chạy lại quy tắc hết lịch).

## 15. Phụ thuộc, biểu đồ tiến độ, lịch (F-15)

| Method | Path | Body / query | Trả |
|---|---|---|---|
| POST | `/v1/tasks/:id/dependencies` | `{ blockerId }`: việc `:id` (việc sau) chờ `blockerId` (việc trước) | 201 `TaskDetailDto` của việc sau |
| DELETE | `/v1/tasks/:id/dependencies/:blockerId` | | 204 |
| GET | `/v1/tasks/timeline` | Lọc như danh sách + `from`, `to` (bắt buộc, tối đa 370 ngày) | `{ from, to, tasks: TaskListItemDto[], links: [{ blockerId, blockedId, late }], truncated }` |
| GET | `/v1/tasks/calendar` | Lọc như danh sách + `from`, `to` (bắt buộc, tối đa 62 ngày) | `{ from, to, tasks: TaskListItemDto[], truncated }` |

- Tiến độ là Gantt (chốt 27/11/2026): mỗi việc một thanh từ `startDate`, không có thì từ ngày tạo (`createdAt` theo giờ Việt
  Nam), tới `dueDate`; không có hạn thì tới hôm nay, việc đã đóng thì tới `acceptedAt`/`cancelledAt`. `/tasks/timeline` trả mọi
  việc có thanh giao với `[from, to]` theo luật đó, kể cả việc không hạn (lấy rộng một chút, FE tự ẩn thanh nằm ngoài khoảng).

- Nối phụ thuộc: người giao, người thực hiện, quản lý dự án, trưởng phòng của người giao của việc sau, hoặc thành viên dự án vai
  Quản lý, Thành viên (kéo chấm trên biểu đồ). Người nối phải xem được cả hai việc (việc trước không xem được → 404
  `TASK_NOT_VISIBLE`, không lộ tiêu đề). Người xem dự án → 403. Không đổi `version`; socket `task.changed kind: 'dependency'`
  cho cả hai việc.
- Lỗi: vòng (A chờ B rồi B chờ A, hay vòng dài hơn) → 400 `TASK_DEPENDENCY_CYCLE` (T-09); tự nối, việc sau đã hoàn thành
  hoặc đã huỷ, việc trước đã huỷ → 400 `TASK_DEPENDENCY_INVALID`; nối trùng → 409 `TASK_DEPENDENCY_EXISTS`; gỡ nối không có →
  404 `TASK_DEPENDENCY_NOT_FOUND`.
- Biểu đồ tiến độ: việc có khoảng [`startDate`, `dueDate`] giao với [`from`, `to`]; việc không có ngày bắt đầu thì chỉ xét hạn
  (vẽ một chấm ở hạn). Xếp theo ngày bắt đầu, hạn. `links` chỉ gồm đường nối giữa các việc có trong `tasks`; `late: true` vẽ
  đường đỏ. Vạch hạn ban đầu dùng `originalDueDate` khi `dueChangeCount > 0` và `originalDueDate` khác null. Việc không hạn
  không có trên biểu đồ và lịch; việc trước không hạn không bao giờ làm `late`. Tay cầm kéo đổi hạn chỉ hiện khi
  `permissions.changeDue`; thả thì mở hộp Đổi hạn (`POST /tasks/:id/due-date`, bắt buộc lý do). Gom theo nhóm việc dùng
  `group` của từng việc.
- Lịch: việc có hạn trong khoảng, xếp theo hạn rồi ưu tiên. Cả hai: Đã huỷ ẩn trừ khi lọc `status`; tối đa 500 việc
  (`truncated: true` khi còn nữa, gợi ý người dùng lọc hẹp hơn). Khoảng sai → 400 `TASK_DATE_INVALID`.

## 16. Báo cáo (F-10, F-18, RP-01..RP-03)

| Method | Path | Query | Trả |
|---|---|---|---|
| GET | `/v1/task-reports/progress` | `from`, `to` (bắt buộc, ≤370 ngày), `departmentId?`, `projectId?`, `groupId?`, `assigneeIds?` | `ProgressReportDto` |
| GET | `/v1/task-reports/progress/tasks` | Như trên + `metric` (bắt buộc), `assigneeId?`, `page`, `limit` (≤200) | `TaskListItemDto[]` + `meta` |
| GET | `/v1/task-reports/progress/export` | Như `progress` | File `.xlsx` |
| GET | `/v1/task-reports/overdue` | `departmentId?`, `projectId?`, `groupId?`, `assigneeIds?`, `page`, `limit` (≤200) | `(TaskListItemDto + daysOverdue)[]` + `meta` |
| GET | `/v1/task-reports/overdue/export` | Như trên (không phân trang, tối đa 5.000 dòng) | File `.xlsx` |
| GET | `/v1/task-reports/project/:id` | | `ProjectOverviewDto` |

**Ai xem được** (progress, overdue, export): người có `task:report` (DIRECTOR mặc định) hoặc ADMIN: mọi phòng; trưởng phòng: phòng
mình quản lý (mặc định mọi phòng mình quản lý, xin phòng khác → 403); quản lý dự án: khi lọc đúng `projectId` dự án mình quản
lý. Người khác (kể cả HR không có `task:report`) → 403 `TASK_REPORT_FORBIDDEN`. Lọc phòng theo **phòng của người thực hiện lúc
giao việc**. Mọi số chỉ gồm việc người gọi xem được (mục 1.1) và không gồm dự án mẫu. Tổng quan dự án: thành viên dự án, ADMIN,
DIRECTOR (người khác 404).

```json
// ProgressReportDto
{ "from": "2026-11-01", "to": "2026-11-30",
  "scope": { "departmentNames": ["Kế toán"], "projectId": null, "projectName": null },
  "rows": [{ "person": { "id": 6, "fullName": "Đỗ Minh Đức", "avatarUrl": null, "employeeCode": "NV002",
                         "departmentName": "Kế toán", "inactive": false },
             "counts": { "assigned": 10, "cancelled": 1, "done": 7, "onTimeOriginal": 6, "onTimeCurrent": 8,
                         "overdueOpen": 1, "returned": 2, "points": 21, "quality": 4.2, "qualityCount": 5,
                         "onTimeOriginalPct": 66.7, "onTimeCurrentPct": 88.9, "donePct": 77.8 } }],
  "total": { /* cùng dạng counts, cộng mọi dòng */ } }
```

| Ô (`metric`) | Cách tính (mục 4.7, BR-20) |
|---|---|
| `assigned` Được giao | Việc cấp trên (người khác giao **hoặc tự giao**, sửa 01/12/2026), hạn ban đầu trong khoảng; việc tạo không hạn thì xét **ngày tạo** (giờ Việt Nam) trong khoảng (gồm cả việc đã huỷ) |
| `cancelled` Đã huỷ | Được giao và đã huỷ (hiện riêng, BR-07) |
| `done` Hoàn thành | Được giao, chưa huỷ, đã nghiệm thu |
| `onTimeOriginal` | Được giao, chưa huỷ, ngày báo xong lần đầu (giờ Việt Nam) không sau hạn ban đầu; không có hạn ban đầu thì đã báo xong là đúng hạn |
| `onTimeCurrent` | Như trên, so với hạn hiện tại |
| `overdueOpen` Quá hạn còn mở | Được giao, chưa huỷ, đang Chưa làm hoặc Đang làm, hạn đã qua tại cuối ngày `to` (khoảng chưa hết thì tại hôm nay). Việc không hạn không bao giờ vào ô này |
| `returned` Bị trả lại | Được giao, chưa huỷ, đã bị trả lại hoặc mở lại ít nhất một lần |
| `points` Khối lượng | Tổng điểm việc cấp trên (gồm việc tự giao đã tự đóng) **nghiệm thu trong khoảng** (BR-21); việc chưa có điểm cộng 0 nhưng vẫn có trong danh sách |
| `quality` Chất lượng | Trung bình điểm chất lượng của các việc ở ô `points` có chấm (`qualityCount` là số việc có chấm) |

Các tỷ lệ `…Pct` chia cho `assigned - cancelled`, null khi mẫu số 0. Việc con và việc dự án mẫu không vào báo cáo.
Báo cáo việc quá hạn (`/task-reports/overdue`, cả file Excel) thì gồm việc con như trước; từ 23/12/2026 lọc `groupId` ở đây gồm
cả việc con quá hạn của việc thuộc giai đoạn (trước đó mất). Báo cáo tiến độ lọc `groupId` không đổi số vì chỉ đếm việc cấp trên.

**Sửa sau thử nghiệm người dùng 01/12/2026:** báo cáo công việc đếm cả việc tự giao (trưởng phòng thấy báo cáo của phòng
trống dù nhân viên có việc, vì cả phòng chỉ có việc tự giao). Phiếu KPI vẫn không đếm việc tự giao (BR-04): KPI và báo cáo
dùng chung `metricMatches`, chọn bằng `ReportPeriod.includeSelfAssigned`. Nên số trên báo cáo có thể lớn hơn trên phiếu KPI.
Cùng đợt, phản hồi có thêm `statusCounts` (`{ TODO, IN_PROGRESS, IN_REVIEW, DONE, CANCELLED }`): việc ở ô Được giao của
dòng Tổng chia theo trạng thái hiện tại, cộng lại bằng `total.assigned`; giao diện vẽ biểu đồ tròn từ đây. Mỗi
`counts` có thêm `assignedPoints`: tổng điểm việc được giao trừ huỷ, mọi trạng thái (khác `points` chỉ cộng việc đã nghiệm
thu trong khoảng); giao diện vẽ biểu đồ tròn điểm theo người từ đây. `departmentId` của
các endpoint `/task-reports/*` lọc theo phòng **hiện tại** của người thực hiện (báo cáo của phòng là mọi việc của người
đang thuộc phòng), không còn theo phòng lúc giao, khớp với phạm vi xem việc của trưởng phòng.

**Bấm số ra danh sách (T-13):** `GET /task-reports/progress/tasks?…&metric=onTimeOriginal&assigneeId=6` (bỏ `assigneeId` cho dòng
tổng) trả đúng các việc làm nên con số: `meta.total` bằng con số ở mọi ô; riêng `points` là các việc làm nên tổng điểm (cộng
`points` của danh sách ra con số), `quality` là các việc có chấm.

**Excel:** file `bao-cao-tien-do-cong-viec-<from>_<to>.xlsx` (STT, Mã NV, Họ tên, Phòng, rồi đúng các cột trên kèm hai cột tỷ lệ,
dòng Tổng cuối) và `viec-qua-han-<ngày>.xlsx` (Số hiệu, Tiêu đề, Dự án, Người thực hiện, Người giao, Hạn, Hạn ban đầu, Số ngày quá
hạn, Trạng thái, Ưu tiên; ô hạn trống ghi "Chưa có hạn"). Tải như các file Excel khác (`authFetch` với `responseType: 'blob'`). Không có cột nào về lương.

```json
// ProjectOverviewDto (GET /task-reports/project/:id)
{ "project": { /* TaskProjectDto */ },
  "statusCounts": { "TODO": 4, "IN_PROGRESS": 3, "IN_REVIEW": 1, "DONE": 10, "CANCELLED": 0 },
  "overdue": 2,
  "groups": [{ "id": 4, "name": "Giai đoạn 1", "taskCount": 8, "doneCount": 5, "points": 21, "archived": false, … }],
  "byAssignee": [{ "person": { … }, "open": 4, "overdue": 1 }],
  "activeSprint": { /* đợt đang chạy hoặc null */ } }
```

Số trong tổng quan dự án chỉ đếm việc cấp trên.

## 17. Dự án mẫu (D-Q4)

| Method | Path | Ai |
|---|---|---|
| POST | `/v1/task-projects/sample` | Mọi người, mỗi người một dự án mẫu (lần hai → 409 `TASK_SAMPLE_EXISTS`, `error.details.projectId`) |
| DELETE | `/v1/task-projects/:id` | Người tạo dự án mẫu, ADMIN; chỉ dự án mẫu (dự án thật → 400 `TASK_PROJECT_NOT_SAMPLE`; người khác → 403). Dự án mẫu đã có thành viên khác, việc giao cho người khác, bình luận hay file của người khác → 409 `TASK_SAMPLE_HAS_OTHERS` (đóng dự án thay vì xoá) |

Dự án mẫu (`isSample: true`, mã `MAU`, hoặc `MAUA`… khi đã có) gồm hai nhóm việc, sáu việc (một việc con, bốn đường nối phụ
thuộc, ngày trải trong 15 ngày tới) đều giao cho chính người tạo, nên không ai khác nhận thông báo. Không vào báo cáo và KPI.
Xoá là **xoá hẳn** dự án cùng mọi việc, bình luận, file của nó (dự án thật thì đóng, không xoá). Màn danh sách dự án rỗng (UI-03)
hiện nút "Tạo dự án mẫu"; dự án mẫu hiện nhãn "Dự án mẫu" và nút Xoá dự án cho người tạo.

## 18. Cảnh báo nghỉ việc

Khi HR cho một người nghỉ (`POST /employees/:id/terminate`), nếu người đó còn việc đang mở (Chưa làm, Đang làm, Chờ nghiệm thu)
mà họ làm hoặc nghiệm thu: trưởng phòng của người nghỉ nhận thông báo cho những việc đó mà trưởng phòng xem được (mục 1.1; việc người nghỉ chỉ nghiệm thu ở phòng, dự án khác thì không), người giao từng việc nhận thông báo cho
việc mình giao (trong app và email liệt kê từng việc). `type: 'TASK_OFFBOARDING_OPEN'`, `category: 'TASK'`, `refType:
'task_offboarding'`, `refId` là **id người nghỉ**, `targetUrl: '/cong-viec?assigneeIds=<id>'`. Web mở danh sách việc với
`GET /tasks?assigneeIds=<id>&status=TODO,IN_PROGRESS,IN_REVIEW` để người nhận giao lại (đổi người ở `PATCH /tasks/:id`). Hệ
thống không tự chuyển việc. Module tắt thì không cảnh báo; việc định kỳ của người nghỉ tự dừng ở lượt J-01 kế tiếp
(`pausedReason`).

## 19. Thông báo, socket lô 2

| `type` | Khi | Người nhận |
|---|---|---|
| `TASK_ASSIGNED` (tiêu đề "Việc định kỳ … đã đến kỳ") | J-01 sinh việc định kỳ | Người thực hiện |
| `TASK_OFFBOARDING_OPEN` | Cho nghỉ người còn việc mở | Trưởng phòng của người nghỉ, người giao |

Socket `task.changed` thêm `kind: 'dependency'` (nối, gỡ phụ thuộc) và `kind: 'sprint'` (việc đổi đợt khi đóng đợt). Việc định kỳ
vừa sinh phát `kind: 'created'`.

## 20. Mã lỗi lô 2

| Mã | HTTP | Khi nào |
|---|---|---|
| `TASK_GROUP_NOT_FOUND` | 404 | Nhóm không có trong dự án |
| `TASK_GROUP_NAME_EXISTS` | 409 | Tên nhóm trùng trong dự án |
| `TASK_GROUP_INVALID` | 400 | Gắn nhóm cho việc con, việc lẻ; nhóm dự án khác; nhóm đã cất |
| `TASK_SPRINT_NOT_FOUND` | 404 | Đợt không có trong dự án |
| `TASK_SPRINT_DISABLED` | 400 | Dự án chưa bật đợt |
| `TASK_SPRINT_ALREADY_ACTIVE` | 409 | Đã có đợt đang chạy (T-10) |
| `TASK_SPRINT_STATE_INVALID` | 409 | Bắt đầu, đóng, sửa đợt sai trạng thái; tắt đợt khi đang có đợt chạy |
| `TASK_SPRINT_INVALID` | 400 | Đưa việc con, việc lẻ vào đợt; đợt dự án khác, đã đóng; đóng đợt `next` không có đợt kế, `new` thiếu `newSprint` |
| `TASK_RECURRENCE_NOT_FOUND` | 404 | Không có, hoặc không liên quan |
| `TASK_RECURRENCE_INVALID` | 400 | Quy tắc lặp sai, không còn lần nào |
| `TASK_RECURRENCE_STATE_INVALID` | 409 | Dừng khi đã dừng, chạy khi đang chạy, chạy lại khi hết lịch |
| `TASK_DEPENDENCY_CYCLE` | 400 | Nối thành vòng (T-09) |
| `TASK_DEPENDENCY_INVALID` | 400 | Tự nối; việc sau đã đóng; việc trước đã huỷ |
| `TASK_DEPENDENCY_EXISTS` | 409 | Nối trùng |
| `TASK_DEPENDENCY_NOT_FOUND` | 404 | Gỡ nối không có |
| `TASK_REPORT_FORBIDDEN` | 403 | Không đủ phạm vi xem báo cáo (mục 16) |
| `TASK_SAMPLE_EXISTS` | 409 | Đã có dự án mẫu; `details.projectId` |
| `TASK_PROJECT_NOT_SAMPLE` | 400 | Xoá dự án thật |
| `TASK_SAMPLE_HAS_OTHERS` | 409 | Xoá dự án mẫu đã có dữ liệu của người khác |

## 21. Kịch bản phải thử trên web (P4 lô 2)

Lấy từ phiếu S-06..S-08, thiết kế T-09..T-13 và `docs/modules/18-tasks.md` mục 17.2:

1. F-14: quản lý dự án tạo hai nhóm, giao việc vào nhóm, đổi nhóm trên danh sách; tổng quan dự án hiện "x/y xong" mỗi nhóm; cất
   nhóm thì không chọn được khi tạo việc; người xem dự án không đổi được nhóm.
2. F-12, S-08: bật đợt ở cài đặt dự án; màn Việc chờ xếp và Đợt; kéo việc vào đợt (hoặc menu Đưa vào đợt); bắt đầu đợt (hai
   trình duyệt bấm cùng lúc → một bên báo lỗi, T-10); đóng đợt còn 2 việc chưa xong → hộp liệt kê 2 việc và nơi chuyển, chúng
   sang đợt kế, thẻ hiện "chuyển đợt 1 lần"; tắt đợt khi đang chạy báo lỗi có câu.
3. F-11, S-06, T-12: đặt "ngày 31 hằng tháng" thấy các hạn sắp tới có 28 hoặc 29/02; dừng, chạy lại; người thực hiện thấy việc
   định kỳ xuất hiện đúng ngày báo trước, có nhãn "Việc định kỳ".
4. F-15, T-09: kéo chấm nối B chờ A trên biểu đồ tiến độ; nối A chờ B báo lỗi vòng; việc trước trễ thì đường nối đỏ, thẻ việc sau
   có dấu đỏ; người không có quyền đổi hạn không thấy tay cầm; màn hẹp thay biểu đồ bằng danh sách theo hạn.
5. Lịch: tháng hiện việc theo hạn, đổi tháng, lọc theo người, dự án.
6. F-10, S-07, T-13: trưởng phòng mở báo cáo tháng phòng mình; bấm từng ô số ra danh sách đúng bằng số; xin phòng khác bị chặn
   có câu; DIRECTOR thấy mọi phòng; nhân viên thường không thấy menu báo cáo (hoặc 403 có câu).
7. F-18: xuất Excel tiến độ và việc quá hạn, mở file thấy đúng các cột đang xem.
8. D-Q4: danh sách dự án rỗng có nút Tạo dự án mẫu; mở dự án mẫu thử đủ bốn chế độ xem; xoá dự án mẫu; dự án mẫu không vào báo cáo.
9. Cảnh báo nghỉ việc: thông báo "Cần giao lại việc của …" mở đúng danh sách việc của người nghỉ.
10. Chỉ xem: báo cáo, tiến độ, lịch xem được; nút tạo nhóm, đợt, việc định kỳ, nối phụ thuộc, dự án mẫu ẩn hoặc báo 403 có câu.
11. Mọi vai: ADMIN, HR, DIRECTOR, MANAGER (trưởng phòng), EMPLOYEE; rỗng, đang tải, lỗi; màn 390 điểm ảnh.

---

# Đường dẫn web (26/11/2026)

Chỉ đổi ở web, API không đổi. Thiết kế: `docs/modules/18-tasks.md` mục 9.1 UI-02 và mục 9.2. KPI ở `docs/bridges/kpi.md` mục 12.

## 22. Trạng thái xem nằm trên đường dẫn

Mọi thứ người dùng chọn để xem (thẻ, chế độ xem, ô tìm, bộ lọc, khung việc đang mở) nằm trên query của đường dẫn. Tải lại trang
không mất chỗ đang xem; gửi đường dẫn cho đồng nghiệp thì họ thấy đúng màn đó trong phạm vi quyền của họ (mục 1.1), API vẫn là
nơi chặn quyền. Quy ước chung:

- Giá trị mặc định không ghi lên đường dẫn (cột "Mặc định" dưới đây).
- Đổi bộ lọc, thẻ, chế độ xem thay đường dẫn tại chỗ (`router.replace`), không thêm bước Quay lại.
- Thanh lọc của dự án và Việc của phòng còn nhớ lần cuối trong trình duyệt theo từng dự án; đường dẫn có tham số thì đường dẫn
  thắng.

### 22.1 Khung chi tiết việc

| Tham số | Giá trị | Ghi chú |
|---|---|---|
| `task` | số hiệu việc (`HQ-1`, `CV-3`) | Có thì khung bên phải mở việc đó, trên mọi màn có danh sách việc. Mở khung là một bước Quay lại mới; đang mở mà chọn việc khác thì thay tại chỗ. X hoặc Esc: nếu khung do bấm mở thì lùi một bước, vào thẳng từ đường dẫn thì bỏ `task` tại chỗ |
| `activity` | `all`, `history` | Thẻ Hoạt động trong khung và trang đầy đủ. Mặc định Bình luận. Đóng khung hay đổi việc thì bỏ. Tải lại trang hay gửi đường dẫn thì mở đúng thẻ (user chốt 23/12/2026 giữ tính năng này; web từng bỏ đọc tham số ở commit nhan-su 59989a2, làm lại) |

Web gọi `GET /tasks/:idOrCode` với số hiệu đã `encodeURIComponent`. Người không xem được việc thấy câu "Bạn không xem được việc
này" trong khung, danh sách của họ vẫn hiện bình thường. Trang đầy đủ `/cong-viec/<số hiệu>` (thông báo, nút Mở trang đầy đủ)
nhận cùng `activity`; từ trang đầy đủ bấm Quay lại thì về đúng danh sách kèm khung.

### 22.2 Theo màn

**Bố cục từ 23/12/2026.** Thanh bên chỉ còn một mục **Công việc** (bỏ mục Dự án); bấm vào là mở **danh sách mọi dự án**
người xem thấy (`/cong-viec/du-an`). Trang Công việc có hai thẻ trên cùng: **Dự án** (`/cong-viec/du-an`, kể cả trang một dự
án) đứng trước, **Việc của tôi** (`/cong-viec`) đứng sau. Mở một dự án (`/cong-viec/du-an/<mã>`) thì việc của dự án nằm ngay trong trang dự án ở thẻ **Việc**, cạnh Giai đoạn, Đợt,
Tổng quan, Thành viên, Cài đặt; không còn nhảy sang trang khác. Từ 23/12/2026 thẻ đầu và mặc định là **Giai đoạn**, thẻ Việc
đứng thứ hai (mục 37.5). Trong thẻ Việc, ô chế độ xem ghi **Bảng và danh sách | Tiến độ | Lịch** (không
lặp chữ "Việc" của thẻ). Web KHÔNG tự mở lại một dự án xem lần trước (user bỏ 23/12/2026: nhiều dự án
thì không biết mình bị đưa vào đâu). Mọi đường dẫn cũ vẫn mở đúng chỗ.

| Màn | Tham số (mặc định) |
|---|---|
| Việc của tôi `/cong-viec` | `scope` = `assigned` \| `watching` \| `review` \| `dept` (Tôi làm; `dept` kèm `dept=<id>`); thanh lọc 22.3; `task`, `activity`. Đường dẫn cũ `scope=project&project=<mã>` chuyển sang `/cong-viec/du-an/<mã>` giữ thanh lọc; `tab=assigned\|watching` hiểu như `scope` |
| Danh sách dự án `/cong-viec/du-an` (thẻ Dự án) | `status` = `ACTIVE` \| `ON_HOLD` \| `CLOSED` \| `OVERDUE` (tất cả); `category`; `manager`; `q` |
| Dự án `/cong-viec/du-an/<mã>` | `tab` = `tasks` \| `sprints` \| `overview` \| `members` \| `settings` (Giai đoạn, từ 23/12/2026, mục 37.5; đổi thẻ thì bỏ `task`, `activity`); thẻ Việc nhận thanh lọc 22.3 (bấm một giai đoạn ở thẻ Giai đoạn thì sang thẻ Việc kèm `taskGroup`); thiếu `tab` mà có `task` hay tham số thanh lọc thì là thẻ Việc; `closed=1` (thẻ Việc chờ xếp và Đợt, mở danh sách đợt đã đóng); `task`, `activity`. `tab=phases` cũ hiểu như thẻ Giai đoạn |
| Việc của phòng `/cong-viec/phong` | Chuyển sang `/cong-viec?scope=dept` (đường dẫn cũ) |
| Việc định kỳ `/cong-viec/dinh-ky` | `status` = `paused` \| `all` (đang chạy); `id` (khung quy tắc); `task` (khung việc nằm trên khung quy tắc, Esc đóng khung việc trước) |
| Báo cáo `/cong-viec/bao-cao` | `tab` = `overdue` (Tiến độ); `from`, `to` (`YYYY-MM-DD`, tháng này); `dept`; `project`; `task` |

### 22.3 Thanh lọc dùng chung (Việc của tôi, thẻ Việc của dự án)

| Tham số | Giá trị (mặc định) |
|---|---|
| `mode` | `board`, `timeline`, `calendar` (Danh sách). Thiếu trên đường dẫn thì web dùng kiểu Danh sách/Bảng việc người dùng chọn lần cuối (mục 38.3) |
| `q` | từ khoá tiêu đề hoặc số hiệu |
| `status` | một hay nhiều nhóm trạng thái cách nhau dấu phẩy (`TODO,IN_PROGRESS,IN_REVIEW` là Chưa xong); trống là mọi trạng thái |
| `due` | một hay nhiều trong `overdue`, `today`, `this_week`, `next_week`, cách nhau dấu phẩy |
| `priority` | một hay nhiều mã ưu tiên, cách nhau dấu phẩy |
| `assignee` | một hay nhiều id người thực hiện, cách nhau dấu phẩy |
| `group` | `assignee`, `due`, `taskGroup`, `none` (theo trạng thái), chỉ ở Danh sách. Trang dự án từ 23/12/2026 mặc định `taskGroup` (theo giai đoạn) và danh sách ở dạng cây, `tree` không lên đường dẫn (mục 36.5) |
| `cancelled` | `1` hiện việc đã huỷ (Bảng việc: cột Đã huỷ) |
| `taskGroup` | một hay nhiều id giai đoạn, cách nhau dấu phẩy (gửi API là `groupIds`) |
| `sprint` | một hay nhiều id đợt và/hoặc `backlog`, cách nhau dấu phẩy (gửi API là `sprintIds` và `backlog=true`) |
| `scale` | Tiến độ: `week`, `month` (Ngày; thiếu thì lấy thang nhớ trong trình duyệt) |
| `date` | Tiến độ: ngày neo `YYYY-MM-DD` (hôm nay) |
| `byGroup` | Tiến độ: `0` tắt "Theo nhóm việc" (bật) |
| `month` | Lịch: `YYYY-MM` (tháng này) |

### 22.4 Mobile

Mobile không dùng các tham số này. Đường dẫn web gửi qua chat, nếu mobile muốn mở: lấy `task` (hoặc phần số hiệu của
`/cong-viec/<số hiệu>`) rồi gọi `GET /tasks/:idOrCode`, bỏ qua tham số khác.

### 22.5 Kịch bản phải thử trên web

1. Mở việc từ danh sách dự án đang lọc: đường dẫn thêm `task`, giữ bộ lọc; F5 còn danh sách lọc và khung; Quay lại đóng khung.
2. Chọn việc khác khi khung đang mở, Quay lại một lần là đóng khung.
3. Vào thẳng đường dẫn có `task`, bấm X hoặc Esc: khung đóng, ở lại trang.
4. Mở trang đầy đủ rồi Quay lại: về danh sách kèm khung.
5. Thành viên dự án nhận đường dẫn thấy đúng màn; người không xem được việc thấy câu báo trong khung, không trắng trang.
6. F5 giữ khung ở Việc của tôi (Danh sách, Bảng việc), Việc của phòng, Lịch, Tiến độ, Việc chờ xếp và Đợt, Việc định kỳ, Báo cáo.
7. Tiến độ: Tuần, lùi một kỳ, tắt Theo nhóm việc, F5 và gửi đường dẫn đều giữ; danh sách dự án lọc và tìm giữ; thẻ Lịch sử giữ.
8. Màn 390 điểm ảnh: khung chiếm toàn màn, F5 giữ, Quay lại đóng.
9. Bố cục gộp (23/12/2026): thanh bên chỉ còn mục Công việc, sáng ở mọi trang dự án và Việc của tôi; bấm Công việc luôn mở
   danh sách mọi dự án, kể cả khi lần trước đang xem CMS; hai thẻ Dự án, Việc của tôi theo thứ tự đó.
10. Mở dự án: thẻ Việc mặc định có Bảng, Danh sách, Tiến độ, Lịch, thanh lọc, Tạo việc, kéo thẻ; đổi sang Giai đoạn, Đợt,
    Tổng quan, Thành viên, Cài đặt không rời trang; bấm một giai đoạn thì sang thẻ Việc đã lọc giai đoạn đó.
11. Đường dẫn cũ `/cong-viec?scope=project&project=<mã>`, `/cong-viec/du-an/<mã>?tab=tasks`, link trong thông báo và của trợ lý
    AI mở đúng trang mới; mở một việc rồi Quay lại về đúng thẻ và bộ lọc.
12. Vai: nhân viên không thuộc dự án nào thấy thẻ Dự án rỗng có câu giải thích; thành viên thường không thấy Cài đặt; người
    xem chỉ xem; module chỉ xem ẩn mọi nút ghi. Màn 390 điểm ảnh: thẻ cuộn ngang, không tràn.


---

# Sửa sau thử nghiệm người dùng (27/11/2026)

Nguồn: thử nghiệm năm vai ngày 26/11/2026, kế hoạch `docs/templates/tasks/uat-2026-11-26-ke-hoach-sua.md`. Có migration
`20261126220752_add_task_due_requests_and_uat_notification_types` (bảng `task_due_requests`, thêm giá trị enum), phát hành
bằng `npm run tenancy:migrate-all`.

## 23. Rút lại báo xong (`withdraw`)

Người thực hiện báo nhầm thì rút lại khi việc còn Chờ nghiệm thu: `POST /tasks/:id/transition { action: 'withdraw', version }`,
việc về Đang làm. Người khác gọi → 403 `TASK_ACTION_NOT_ALLOWED`; việc không còn Chờ nghiệm thu → 409 `TASK_STATUS_INVALID`.
`allowedActions` có `withdraw` khi được phép. Kéo thẻ từ Chờ nghiệm thu về Đang làm: người thực hiện (không phải người nghiệm
thu) là `withdraw`, người nghiệm thu là `return` như cũ.

- Bỏ `lastSubmittedAt`; nếu đây là lần báo xong duy nhất thì bỏ cả `firstSubmittedAt` (báo cáo đúng hạn tính lại theo lần báo
  xong thật).
- Người nghiệm thu nhận `TASK_WITHDRAWN`, thông báo "cần nghiệm thu" trước đó của họ chuyển đã đọc. Lịch sử có sự kiện
  `WITHDRAWN` ("Rút lại báo xong").
- Web: nút **Rút lại báo xong** ở khung việc; sau khi bấm Báo xong hiện thông báo nhỏ có nút **Hoàn tác** khoảng 10 giây, bấm
  thì gọi `withdraw` với `version` mới.

## 24. Trưởng phòng xem dự án có người phòng mình

Trưởng phòng của một thành viên dự án (không cần là thành viên) xem được dự án và mọi việc trong đó ở vai Người xem:

- `GET /task-projects` liệt kê thêm các dự án này; `TaskProjectDto.viaDepartment: true`, `myRole: 'VIEWER'`,
  `canManage: false`. Web ghi "Bạn xem với tư cách trưởng phòng", ẩn mọi nút sửa.
- Việc trong dự án mở được (`GET /tasks/:code` 200), `permissions` như Người xem. Sửa dự án → 403. Trưởng phòng không có ai
  trong dự án → 404 như cũ.
- Kênh `/tasks`: `join` phòng dự án nhận cả trưởng phòng này.

## 25. Phiếu xin dời hạn

Người thực hiện không tự đổi hạn được (`permissions.requestDue: true`) thì xin; người có quyền đổi hạn duyệt một chạm.

### 25.1 Xin

`POST /tasks/:id/due-requests { dueDate, reason }` → 201, trả `TaskDetailDto` có `pendingDueRequest`.

| Lỗi | Khi nào |
|---|---|
| 403 `TASK_ACTION_NOT_ALLOWED` | Không phải người thực hiện |
| 400 `TASK_DUE_REQUEST_NOT_NEEDED` | Người thực hiện tự đổi hạn được (chính họ giao, quản lý dự án…) |
| 400 `TASK_NOT_EDITABLE` | Việc đã hoàn thành, đã huỷ |
| 400 `TASK_REASON_REQUIRED` | Lý do trống (tối đa 500 ký tự) |
| 400 `TASK_DUE_UNCHANGED` | Trùng hạn hiện tại |
| 400 `TASK_DATE_INVALID` | Trước hôm nay, hoặc trước ngày bắt đầu của việc |
| 409 `TASK_DUE_REQUEST_PENDING` | Đã có một phiếu đang chờ |

Việc chưa có hạn cũng xin được (`oldDueDate: null`).

### 25.2 Duyệt, từ chối, huỷ

| API | Ai | Kết quả |
|---|---|---|
| `POST /tasks/:id/due-requests/:requestId/approve` (không body) | Ai có `permissions.changeDue` | Đổi hạn như `due-date` với lý do của phiếu; `dueChangeCount + 1` (việc chưa có hạn thì là đặt hạn lần đầu) |
| `POST /tasks/:id/due-requests/:requestId/reject { note? }` | Như trên | Hạn giữ nguyên; `note` (tối đa 500, nhận cả tên `reason`) gửi kèm thông báo |
| `POST /tasks/:id/due-requests/:requestId/cancel` | Chính người xin | Phiếu huỷ |

Cả ba trả 201 với `TaskDetailDto` mới. Sai người → 403; phiếu không có hoặc khác việc → 404 `TASK_DUE_REQUEST_NOT_FOUND`;
phiếu đã xử lý → 409 `TASK_DUE_REQUEST_DECIDED`. Duyệt không cần `version`; phiếu đổi hạn trên bản mới nhất.

Phiếu cũng tự đóng khi: người có quyền đổi hạn trực tiếp bằng `due-date` (cùng ngày đang xin thì ghi là duyệt, khác ngày
thì ghi là từ chối kèm ghi chú), hoặc việc được nghiệm thu, tự đóng, huỷ (ghi là huỷ).

### 25.3 Dữ liệu

- `TaskDetailDto.pendingDueRequest: { id, requestedBy, oldDueDate, proposedDueDate, reason, createdAt } | null`.
- `permissions.requestDue`: hiện nút **Xin dời hạn** thay cho **Đổi hạn** với người thực hiện.
- Lịch sử: `DUE_REQUESTED` ("Xin dời hạn", `payload { requestId, from, to, reason }`), `DUE_REQUEST_DECIDED` ("Quyết xin dời
  hạn", `payload { requestId, approved, cancelled?, note? }`); duyệt thì kèm `DUE_CHANGED` như đổi hạn thường.

### 25.4 Thông báo và huy hiệu

- Người duyệt (người giao; người giao đã nghỉ việc thì trưởng phòng của người giao) nhận `TASK_DUE_REQUESTED` với
  `actionType: 'APPROVE_REJECT'` và `actionPayload { approveEndpoint, rejectEndpoint, label, refType: 'task_due_request',
  refId }`: chuông duyệt, từ chối ngay được (từ chối gửi `{ note }` hoặc `{ reason }`). `refType`, `refId` cấp ngoài của
  thông báo vẫn là `task` và id việc. Web thêm loại này vào danh sách thông báo có nút duyệt nhanh.
- Người xin nhận `TASK_DUE_REQUEST_DECIDED` (được duyệt hay không, kèm ghi chú). Thông báo xin của người duyệt chuyển đã đọc
  khi phiếu được quyết hoặc bị huỷ.
- `GET /approval/counts.taskDueRequests`: số phiếu chờ ở việc người gọi giao; không cộng vào `total`.

## 26. Tóm tắt Việc của phòng theo người

`GET /tasks/department-summary?departmentId=` → `{ department: { id, name }, people: [{ employee, todo, inProgress, inReview,
overdue, openPoints }] }`. Mọi nhân viên đang làm việc của phòng (kể cả người chưa có việc), người nhiều việc quá hạn rồi
nhiều việc mở lên trước; `openPoints` tính việc chưa có điểm là 0.

- Trưởng phòng: bỏ `departmentId` là phòng mình đầu tiên; phòng khác → 403.
- ADMIN, DIRECTOR: bắt buộc `departmentId` (thiếu → 403 "Bạn chọn phòng cần xem.").
- Người khác (kể cả HR) → 403 `TASK_ACTION_NOT_ALLOWED`. HR xem số việc của một người qua phiếu KPI (`docs/bridges/kpi.md`).

Web: dải thẻ ở đầu Việc của phòng, mỗi người một thẻ; bấm thẻ lọc danh sách theo người đó (`assigneeIds`), bấm số quá hạn
thì thêm `due=overdue`.

## 27. Thông báo thêm

Câu chữ ở `docs/notifications/notification-content-map.md` mục "Công việc".

| `type` | Người nhận | Ghi chú |
|---|---|---|
| `TASK_WITHDRAWN` | Người nghiệm thu | Người làm rút lại báo xong |
| `TASK_DUE_REQUESTED` | Người duyệt phiếu | `APPROVE_REJECT`, mục 25.4 |
| `TASK_DUE_REQUEST_DECIDED` | Người xin | Duyệt, không duyệt |
| `TASK_WATCHED_UPDATED` | Người theo dõi | Bắt đầu, báo xong, nghiệm thu, tự đóng, trả lại, mở lại, rút lại, đổi hạn; trừ người đã nhận tin riêng cho cùng việc |
| `TASK_UNASSIGNED` | Người thực hiện cũ khi đổi người | Kèm lý do nếu có |
| `TASK_OVERDUE` với `refType: 'task_department'`, `refId` là id phòng | Trưởng phòng, 08:00 mỗi ngày một tin cho mỗi phòng | Gom việc quá hạn của người trong phòng; mở `/cong-viec/phong?departmentId={id}&due=overdue`. Thư nhắc hạn buổi sáng của trưởng phòng cũng liệt kê từng việc đó, ghi tên người làm |

`GET /notifications/unread-count` có thêm `task` (số chưa đọc nhóm `TASK`), cho tab Công việc ở trang thông báo.

## 28. Chi tiết việc và cảnh báo việc phải chờ

- `TaskDetailDto.lastReturn: { reason, reopened, at, by } | null`: lần trả lại hoặc mở lại gần nhất. Web hiện dải "Bị trả
  lại: {lý do}" (hoặc "Được mở lại") ở đầu khung việc khi việc đang Đang làm.
- `dependencies.openBlockers: string[]` (dòng việc và chi tiết): số hiệu việc phải chờ chưa xong. Có thì trước khi bắt đầu,
  báo xong, nghiệm thu, web hỏi lại "Việc này đang phải chờ {số hiệu} chưa xong. Vẫn tiếp tục?" (chỉ cảnh báo, không chặn);
  danh sách ghi "Chờ {số hiệu}". Server vẫn trả `warning` kèm thao tác như cũ.
- `TaskDetailDto.chatOrigin: { conversationId, messageSeq, conversationType, conversationTitle } | null` (25/12/2026): việc
  giao từ Nhắn tin (bridge `chat.md` mục 2.11).
  - `null`: việc tạo ở module Công việc.
  - Có object: ô "Nguồn" ghi "Được giao từ Nhắn tin" (hay "Tự giao từ Nhắn tin" khi `source` là `SELF`).
  - `conversationId` có số chỉ khi người xem còn ở cuộc đó và thấy được tin thẻ việc. Khi đó thêm dòng "Nhóm
    {conversationTitle}" hay "Trò chuyện riêng", kèm link "Xem tin nhắn gốc" mở `/nhan-tin/{conversationId}?seq={messageSeq}`.
  - Người không ở cuộc (ví dụ người làm ngoài nhóm) nhận mọi trường null, nên không biết tên nhóm.

## 29. Mã dự án có chữ số

Mã dự án 2 đến 6 ký tự, chữ cái đầu rồi chữ hoặc số (`/^[A-Z][A-Z0-9]{1,5}$/`), ví dụ `L25`, `KT2`; số hiệu việc `L25-1`.
`1AB` → 400 `TASK_PROJECT_CODE_INVALID`. Web sửa mọi chỗ nhận biết số hiệu (tìm kiếm, đường dẫn, ô nhập mã).

## 30. Đổi người làm có lý do

`PATCH /tasks/:id { assigneeId, reason?, version }`: `reason` (tối đa 500) ghi vào lịch sử (`ASSIGNEE_CHANGED.payload.reason`)
và gửi người bị đổi đi (`TASK_UNASSIGNED`). Web thêm ô "Lý do (không bắt buộc)" khi đổi người làm.

## 31. Báo cáo tiến độ: việc chưa có hạn

- Ô mới `noDue` ("Chưa có hạn"): việc tính tỷ lệ mà chưa có hạn. Việc này **không** tính đúng hạn và không vào mẫu số tỷ lệ
  đúng hạn. Lọc danh sách: `GET /task-reports/progress/tasks?metric=noDue`.
- Đổi nhãn: `onTimeOriginal` là "Báo xong đúng hạn ban đầu", `onTimeCurrent` là "Báo xong đúng hạn hiện tại".
  `onTimeOriginalPct` chia cho số việc có hạn ban đầu, `onTimeCurrentPct` chia cho số việc có hạn hiện tại.
- Excel thêm cột "Chưa có hạn" và dòng ghi chú cách tính.

## 32. Khác

- `GET /departments` trả thêm `manager: { id, fullName } | null` (trưởng phòng), dùng cho ô giao việc "nhờ phòng…".
- Nội dung do trợ lý AI soạn (mô tả việc, bình luận, lý do) có đuôi `⟦Trợ lý AI⟧ Soạn qua Trợ lý AI · {người} xác nhận lúc
  {giờ}` để truy vết. Web cắt đuôi này khi hiện nội dung và thay bằng nhãn nhỏ "Soạn qua Trợ lý AI" (giữ nguyên dữ liệu).
  Thông báo, email, push dựng từ 27/11/2026 đã tự cắt đuôi khi ghép lý do, ghi chú vào câu (`clause()`); thông báo cũ trong
  database vẫn có thể còn đuôi, nên web giữ bước cắt khi hiện thân thông báo.

## 33. Kịch bản phải thử trên web (phần 2)

1. Người làm báo xong rồi bấm Hoàn tác trong 10 giây: việc về Đang làm; người nghiệm thu thấy tin rút lại, tin cần nghiệm thu
   đã đọc. Rút lại từ khung việc cũng vậy.
2. Người làm xin dời hạn: thiếu lý do, ngày trước hôm nay, ngày trước ngày bắt đầu đều báo lỗi đúng câu; xin lần hai khi còn
   chờ báo lỗi; huỷ phiếu được.
3. Người giao duyệt, từ chối ngay trong chuông và trong khung việc; hạn đổi, huy hiệu `taskDueRequests` giảm.
4. Việc chưa có hạn: đặt hạn không cần lý do; lần đổi sau bắt lý do.
5. Trưởng phòng mở dự án phòng khác có người mình: chỉ đọc, ghi rõ tư cách; trưởng phòng không liên quan không thấy.
6. Việc của phòng: dải tóm tắt đúng số, bấm người lọc đúng, bấm quá hạn lọc đúng; nhân viên, HR vào trang báo không có quyền.
7. Tin gom quá hạn của trưởng phòng mở đúng Việc của phòng lọc quá hạn.
8. Việc còn chờ việc khác: bắt đầu, báo xong, nghiệm thu đều hỏi lại; danh sách ghi "Chờ …".
9. Việc bị trả lại hiện dải lý do; đổi người làm có ô lý do, người cũ nhận tin.
10. Tạo dự án mã `L25`, mở `L25-1` từ ô tìm kiếm và đường dẫn.
11. Báo cáo: cột Chưa có hạn, nhãn đúng hạn mới, Excel có cột mới.
12. Trang thông báo có tab Công việc với số chưa đọc; nội dung trợ lý AI hiện nhãn, không hiện ký hiệu ⟦⟧.

## 34. Quy trình tuỳ biến (11/12/2026)

Thiết kế, quyết định của người dùng, bảng gap và kịch bản: `docs/modules/18-tasks.md` mục 21. Phần này là hợp đồng cho web,
mobile.

### 34.1 Ý tưởng

- Mỗi dự án dùng một **quy trình**: bộ trạng thái tự đặt tên (TO DO, READY FOR TEST, TESTING…) và **bước chuyển** có tên
  ("Bắt đầu làm việc", "Fail on test"), giống Jira. Một quy trình dùng chung được cho nhiều dự án. Việc lẻ dùng quy trình mặc
  định "Cơ bản".
- Mỗi trạng thái thuộc đúng một **nhóm**, chính là năm giá trị `status` cũ: `TODO` Chưa làm, `IN_PROGRESS` Đang làm,
  `IN_REVIEW` Chờ nghiệm thu, `DONE` Hoàn thành, `CANCELLED` Đã huỷ. `status` của việc luôn là nhóm, nên KPI, báo cáo, lọc theo
  `status`, màu, mobile đọc như cũ. **Hiển thị tên trạng thái lấy `workflowStatus.name`**, không lấy `statusLabel`.
- Màu trạng thái theo nhóm, không có màu riêng: Chưa làm xám, Đang làm và Chờ nghiệm thu xanh dương, Hoàn thành xanh lá, Đã
  huỷ đỏ nhạt.
- Quy trình "Cơ bản" có đúng năm trạng thái trùng tên nhóm và chín bước như các thao tác cũ, nên dự án không đổi quy trình
  thì không khác gì trước.
- Tác dụng (báo xong, nghiệm thu, trả lại, mở lại, huỷ, khôi phục) do server tính theo nhóm hai đầu, giao diện không tự tính.
  Ví dụ TESTING (Chờ nghiệm thu) sang RE-OPEN (Đang làm) do người kiểm thử bấm là trả lại; người làm tự bấm là rút lại.

### 34.2 Trường mới trên mỗi việc (`TaskListItemDto`, `TaskDetailDto`)

| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `workflowStatus` | `{ id, name, category, categoryLabel }` | Trạng thái người dùng thấy; `category` bằng `status` |
| `workflowId` | number | Quy trình của việc (để mở hộp Xem quy trình) |
| `transitions` | `[{ id, name, to: { id, name, category, categoryLabel }, fromAny, needsReason, needsScore }]` | Bước người xem bấm được **ngay**, theo thứ tự quy trình. Menu ở nút trạng thái hiện `name → to.name` (ảnh 1 của người dùng). `fromAny`: bước đi từ "Bất kỳ" |
| `statusRules` | `{ "<id trạng thái>": ColumnRule }` | Luật thả thẻ ở bảng của **một dự án**, khoá là id trạng thái, mọi trạng thái trừ trạng thái hiện tại |
| `columnRules` | `{ TODO: ColumnRule, … }` | Như cũ, theo nhóm, cho bảng trộn nhiều dự án (Việc của tôi, Việc tôi giao, Việc của phòng) |
| `allowedActions` | string[] | Giữ để tương thích (trợ lý AI); web mới dùng `transitions` |
| `permissions.cancel` | boolean | Nay là "có bước sang nhóm Đã huỷ bấm được ngay" |

`ColumnRule` thêm `transitionIds: number[]`: các bước thả được sang cột đó. Nhiều hơn một thì hỏi người dùng chọn bước nào.

**Nút chính ở đầu khung việc** (người dùng chốt 11/12/2026): tối đa hai bước đầu tiên của `transitions` có `fromAny: false`,
giữ đúng thứ tự server trả (thứ tự quy trình). Bước "Bất kỳ" và các bước còn lại chỉ nằm trong menu nút trạng thái. Quy trình
"Cơ bản" đã xếp bước tiến trước bước lùi (Báo xong trước Về Chưa làm).

```json
"workflowStatus": { "id": 15, "name": "TESTING", "category": "IN_REVIEW", "categoryLabel": "Chờ nghiệm thu" },
"transitions": [
  { "id": 104, "name": "Pass test, sẵn sàng release", "to": { "id": 17, "name": "READY FOR RELEASE", "category": "IN_REVIEW", "categoryLabel": "Chờ nghiệm thu" }, "needsReason": false, "needsScore": false },
  { "id": 106, "name": "Fail on test", "to": { "id": 16, "name": "RE-OPEN", "category": "IN_PROGRESS", "categoryLabel": "Đang làm" }, "needsReason": false, "needsScore": false }
],
"statusRules": {
  "16": { "allowed": true, "action": "return", "transitionIds": [106], "needsReason": false, "reason": null, "code": null },
  "11": { "allowed": false, "action": null, "transitionIds": [], "needsReason": false, "reason": "Quy trình không có đường chuyển từ \"TESTING\" sang \"TO DO\".", "code": "TASK_STATUS_INVALID" }
}
```

### 34.3 Chuyển trạng thái và kéo thẻ

| Method | Đường dẫn | Body | Ghi chú |
|---|---|---|---|
| POST | `/v1/tasks/:id/transition` | `{ transitionId, version, reason?, qualityScore? }` | `action` cũ vẫn nhận (bỏ qua khi có `transitionId`). Lý do bắt buộc khi `needsReason`; điểm 1–5 chỉ khi `needsScore` |
| POST | `/v1/tasks/:id/move` | Bảng dự án: `{ workflowStatusId, transitionId?, beforeId?, afterId?, version, reason?, qualityScore? }`. Bảng trộn: `{ status, … }` như cũ | Có nhiều bước sang cột đích mà không gửi `transitionId`: **409 `TASK_TRANSITION_AMBIGUOUS`**, `error.details.transitions = [{ id, name, toStatusId }]`. Web hỏi chọn rồi gửi lại kèm `transitionId` |

Mã lỗi mới khi chuyển: `TASK_TRANSITION_NOT_FOUND` 404 (bước không thuộc quy trình của việc, thường do quy trình vừa sửa:
tải lại việc), `TASK_TRANSITION_AMBIGUOUS` 409. Sai người vẫn 403 `TASK_ACTION_NOT_ALLOWED` kèm câu có tên bước ("Chỉ người
nghiệm thu hoặc quản lý dự án mới bấm được "Hoàn thành"."); bước không đi từ trạng thái hiện tại 409 `TASK_STATUS_INVALID`
kèm `details.task` (bản rút gọn nay có `workflowStatusId`).

### 34.4 Bảng việc

`GET /v1/tasks/board?view=project&projectId=…`: **một cột mỗi trạng thái** của quy trình dự án, theo thứ tự quy trình. Cột
thêm `workflowStatus` (`{ id, name, category, categoryLabel }`), `label` là tên trạng thái. Trạng thái nhóm Đã huỷ ẩn trừ khi
`includeCancelled=true`; trạng thái nhóm Hoàn thành chỉ 14 ngày gần nhất như cũ. Lọc `status` vẫn là lọc theo nhóm.
Người không xem được dự án nhận năm cột nhóm rỗng như với dự án không tồn tại.

Các view khác (`my`, `assigned`, `review`, `department`…) giữ năm cột theo nhóm, `workflowStatus` của cột là `null`. Thẻ ở
đó vẫn hiện tên trạng thái của việc (`workflowStatus.name` của thẻ), kéo theo `columnRules`.

Giới hạn thẻ `wipLimits` của dự án đổi khoá: `{ "<id trạng thái>": số }` (trước là `{ "IN_PROGRESS": 5 }`). Migration đã đổi
khoá cho dự án cũ. Gửi khoá không phải id trạng thái của quy trình dự án: 400 `TASK_WORKFLOW_INVALID`. Đổi quy trình dự án thì
giới hạn đi theo ánh xạ trạng thái, trạng thái không ánh xạ thì bỏ.

### 34.5 Quy trình

| Method | Đường dẫn | Ai | Ghi chú |
|---|---|---|---|
| GET | `/v1/task-workflows?includeArchived=` | Ai dùng module | `{ items: [{ id, name, description, isDefault, archivedAt, projectCount, statusCount, transitionCount, updatedAt }], canManage }` |
| GET | `/v1/task-workflows/:id` | Ai dùng module | `{ id, name, description, isDefault, version, archivedAt, statuses[], transitions[], projects[], projectCount, canManage, updatedAt }`. `projects` chỉ gồm dự án người xem thấy được (thành viên, trưởng phòng của thành viên, ADMIN, DIRECTOR); `projectCount` là tổng, kể cả dự án không thấy |
| POST | `/v1/task-workflows` | `task-workflow:manage` | `{ name, description?, copyFromId? }`; trống `copyFromId` là chép "Cơ bản" |
| PUT | `/v1/task-workflows/:id` | `task-workflow:manage` | Lưu cả sơ đồ, xem dưới |
| POST | `/v1/task-workflows/:id/archive` | `task-workflow:manage` | 204. Còn dự án dùng hay là "Cơ bản": 409 `TASK_WORKFLOW_IN_USE` |
| PATCH | `/v1/task-projects/:id/workflow` | Quản lý dự án, ADMIN | `{ workflowId, statusMap: [{ fromStatusId, toStatusId }] }`, trả `TaskProjectDetailDto` |
| POST | `/v1/task-projects` | như cũ | Thêm `workflowId?`; trống là "Cơ bản" |

Mỗi phần tử `statuses[]`: `{ id, name, category, categoryLabel, isInitial, sortOrder, posX, posY, taskCount }`. Mỗi phần tử
`transitions[]`: `{ id, name, fromAny, fromStatusIds, toStatusId, actors, actorLabels, requireReason, onlySelfTask }`.
`actors` chọn trong `ASSIGNEE` người thực hiện, `REVIEWER` người nghiệm thu, `ASSIGNER` người giao, `PROJECT_MANAGER` quản lý
dự án, `DEPARTMENT_HEAD` trưởng phòng của người giao, `PROJECT_MEMBER` thành viên dự án (trừ Người xem), `ADMIN`; nhãn tiếng
Việt ở `actorLabels`. Dự án trả thêm `workflow: { id, name, isDefault }`.

**Lưu sơ đồ** (`PUT`, nút Cập nhật quy trình):

```json
{
  "version": 3,
  "name": "Phát triển phần mềm",
  "description": "Có kiểm thử",
  "initialStatusKey": "11",
  "statuses": [
    { "id": 11, "key": "11", "name": "TO DO", "category": "TODO", "posX": 40, "posY": 300 },
    { "key": "new-1", "name": "READY FOR TEST", "category": "IN_REVIEW", "posX": 460, "posY": 300 }
  ],
  "transitions": [
    { "name": "Đã publish lên môi trường test", "fromAny": false, "fromKeys": ["13"], "toKey": "new-1", "actors": ["ASSIGNEE"], "requireReason": false, "onlySelfTask": false },
    { "name": "Transition to CLOSED", "fromAny": true, "fromKeys": [], "toKey": "19", "actors": ["PROJECT_MANAGER"] }
  ],
  "statusMoves": [{ "fromStatusId": 12, "toKey": "11" }]
}
```

- Trạng thái có `id` là sửa, không có là thêm; trạng thái cũ không gửi là xoá. `key` là mã tạm trong lần lưu, đường chuyển trỏ
  bằng `key`; trạng thái đã có dùng id dạng chữ cho gọn. Thứ tự trong `statuses` là thứ tự cột.
- Bước chuyển được thay toàn bộ mỗi lần lưu nên **id bước đổi sau mỗi lần lưu**: giao diện tải lại việc trước khi bấm bước.
- Luật hợp lệ (400 `TASK_WORKFLOW_INVALID`, câu tiếng Việt chỉ đúng chỗ sai): ít nhất một trạng thái nhóm Hoàn thành và một
  nhóm Đã huỷ; trạng thái đầu thuộc nhóm Chưa làm hoặc Đang làm; tên trạng thái không trùng (không phân biệt hoa thường); bước
  phải có tên, đích, nguồn (hoặc `fromAny`), ít nhất một người bấm, không đi từ chính trạng thái đích.
- **Đổi nhóm của trạng thái đang có việc**: 409 `TASK_WORKFLOW_STATUS_IN_USE`, `details: { statusId, taskCount }`. Muốn đổi
  thì thêm trạng thái mới rồi dời việc.
- **Xoá trạng thái còn việc** phải kèm `statusMoves` sang trạng thái **cùng nhóm**; thiếu thì 409 `TASK_WORKFLOW_STATUS_IN_USE`
  kèm `details.taskCount`, khác nhóm thì 400.
- `version` lệch: 409 `TASK_WORKFLOW_VERSION_CONFLICT`. Trùng tên quy trình: 409 `TASK_WORKFLOW_NAME_EXISTS`. Không có quyền:
  403 `TASK_ACTION_NOT_ALLOWED`.

**Đổi quy trình của dự án**: mỗi trạng thái cũ **đang có việc** (kể cả việc đã đóng) phải có một dòng `statusMap` sang trạng thái
cùng nhóm của quy trình mới, thiếu hay khác nhóm thì 400 `TASK_WORKFLOW_INVALID` kèm câu nói trạng thái nào. Web lấy số việc
từng trạng thái ở `taskCount` của `GET /task-workflows/:id` quy trình cũ (số của mọi dự án dùng quy trình đó) hoặc gửi đủ mọi
trạng thái có cùng nhóm bên quy trình mới; gợi ý sẵn trạng thái đầu tiên cùng nhóm.

Quyền mới `task-workflow:manage` ("Tạo, sửa, cất quy trình công việc") ở nhóm "Công việc và KPI" của màn Phân quyền, không gán
sẵn cho vai trò nào; ADMIN luôn có. `canManage` trong response cho biết có hiện nút sửa không.

### 34.6 Nhật ký, thời gian thực, thông báo

- `GET /tasks/:id/activity` (dòng `event`) thêm `fromName`, `toName` (tên trạng thái lúc đổi, việc cũ là nhãn nhóm) và
  `transitionName` (tên bước, null với lần đổi cũ hay do hệ thống). Dòng thời gian hiện "TESTING → RE-OPEN (Fail on test)".
- Kênh `/tasks`: sự kiện mới **`task.workflow.changed`** `{ workflowId, projectId }` gửi tới phòng dự án khi quy trình của dự
  án được sửa hay đổi. Bảng việc, khung việc đang mở tải lại.
- Bước trong cùng nhóm (READY FOR TEST → TESTING) và khôi phục việc đã huỷ: người làm (nếu không phải người bấm) và người theo
  dõi nhận `TASK_WATCHED_UPDATED` "… chuyển việc "…" sang "TESTING".". Các bước đổi nhóm giữ thông báo cũ (cần nghiệm thu, đã
  nghiệm thu, trả lại, mở lại, rút lại, huỷ). Không có `NotificationType` mới.

### 34.7 Mobile

Mobile chưa có màn Công việc. Khi làm: hiện `workflowStatus.name`, nút trạng thái mở `transitions`, gửi `transitionId`.
`status` vẫn đủ cho lọc, màu và đếm.

### 34.8 Kịch bản phải thử trên web

1. Dự án "Cơ bản": nút trạng thái hiện menu đúng bước theo vai (người làm, người nghiệm thu, quản lý dự án, người xem); kéo thẻ
   như cũ; Trả lại, Mở lại, Huỷ mở hộp lý do.
2. Hộp Xem quy trình (ảnh 2): trạng thái hiện tại, "có thể chuyển sang", sơ đồ có nhãn bước, bật tắt nhãn, phóng to thu nhỏ.
3. Danh sách quy trình: người không có quyền không thấy nút tạo, sửa; người có `task-workflow:manage` (không phải ADMIN) thấy.
4. Trình sửa (ảnh 3): thêm trạng thái, chọn nhóm; kéo mũi tên nối hai ô thành bước; bước Bất kỳ; sửa tên, người bấm, bắt lý
   do, chỉ việc tự giao; xoá trạng thái còn việc phải chọn nơi dời (chỉ cùng nhóm); lưu; người khác lưu trước thì báo xung đột.
   Lỗi 400, 409 hiện đúng câu, không trắng trang.
5. Cài đặt dự án: quản lý dự án đổi quy trình, hộp ánh xạ trạng thái gợi ý sẵn; thành viên thường không thấy nút.
6. Bảng dự án quy trình nhiều trạng thái: đủ cột, thứ tự đúng, cột không có bước thì mờ kèm câu, kéo sang cột có hai bước hỏi
   chọn, giới hạn thẻ theo cột.
7. Việc của tôi: thẻ hiện tên trạng thái quy trình, kéo giữa năm cột nhóm.
8. Tạo dự án chọn quy trình; màn Phân quyền có mã mới.

## 35. Nhập từ Jira (22/12/2026)

Phiếu và quyết định: `docs/templates/tasks/nhap-tu-jira.md` mục 8 "Giao diện nhập (J-7)". Bảng và route: `docs/modules/18-tasks.md`
mục 22. Phần này là hợp đồng cho web (mobile không có màn này).

### 35.1 Luồng

1. ADMIN dán link project Jira Cloud, email và **mã API (API token)** của tài khoản Atlassian → `POST /v1/task-jira-imports`,
   trả **202** ngay, lượt nhập ở `FETCHING`.
2. Máy chủ kéo mọi issue chạy nền (tên project, danh sách trường, issue 100 một trang, bình luận còn thiếu). Web hỏi lại
   `GET /v1/task-jira-imports/:id` **khoảng 2 giây một lần**, hiện thanh tiến độ `progress / total` (`total` có thể `null` lúc
   đầu, khi đó hiện "đã đọc {progress} issue"). Xong thì `READY` kèm `summary` (bản đối chiếu); lỗi thì `FAILED` kèm `errorCode`,
   `errorMessage`.
3. Màn đối chiếu: ghép từng trạng thái Jira sang trạng thái HRM, ghép từng người Jira sang nhân viên, chọn quản lý dự án, đặt
   tiền tố tiêu đề cho từng loại issue, công tắc tạm dừng nhắc hạn (mặc định bật), sửa tên dự án nếu muốn.

Dự án tạo từ lượt nhập có `description` là HTML một đoạn (`<p>Nhập từ Jira project … </p>`); mô tả việc, bình luận cũng là HTML.
Chỗ hiện mô tả dự án dạng chữ (ô ⓘ) thì bóc thẻ, chỗ hiện HTML thì lọc bằng DOMPurify như mô tả việc.
4. Bấm xác nhận → `POST /v1/task-jira-imports/:id/confirm`, trả **202**, lượt nhập ở `IMPORTING`. Web hỏi lại 2 giây một lần
   tới `DONE` (có `project.code` để mở `/cong-viec/du-an/{mã}`) hoặc `FAILED`.

Mỗi project chỉ nhập một lần, không đồng bộ hai chiều, máy chủ **không bao giờ ghi lên Jira**. Mỗi công ty chỉ một lượt đang
kéo hay đang ghi cùng lúc.

**Token không lưu ở đâu cả.** Mã API chỉ nằm trong bộ nhớ tiến trình API lúc kéo rồi bỏ: không vào database, nhật ký, hàng đợi,
Redis, thông báo, phản hồi hay câu lỗi. Vì vậy mỗi lần nhập phải dán lại; lượt lỗi muốn thử lại thì tạo lượt mới. Web không
được lưu token vào localStorage hay store sống lâu: xoá khỏi biến ngay sau khi gửi `POST`.

**Chỉ ADMIN.** Mọi route trả 403 `TASK_ACTION_NOT_ALLOWED` cho vai trò khác. Nút "Nhập từ Jira" ở màn Dự án chỉ hiện cho ADMIN.

### 35.2 Route

| Method | Đường dẫn | Body | Trả |
|---|---|---|---|
| POST | `/v1/task-jira-imports` | `{ url, email, token }` | 202 `TaskJiraImportDto` (`FETCHING`) |
| GET | `/v1/task-jira-imports?page&limit` | | `{ data: TaskJiraImportListItemDto[], meta }`, mới nhất trước |
| GET | `/v1/task-jira-imports/:id` | | `TaskJiraImportDto` |
| POST | `/v1/task-jira-imports/:id/confirm` | xem 35.4 | 202 `TaskJiraImportDto` (`IMPORTING`) |
| POST | `/v1/task-jira-imports/:id/cancel` | | 200 `TaskJiraImportDto` (`CANCELLED`) |
| GET | `/v1/task-jira-imports/:id/project-usage` | | 200 `JiraImportProjectUsageDto`: những gì sẽ mất khi xoá dự án của lượt (35.8) |
| POST | `/v1/task-jira-imports/:id/delete-project` | `{ confirmCode }` | 200 `TaskJiraImportDto` (`project` null, `projectDeleted`): xoá hẳn dự án để nhập lại (35.8) |

`url`: chuỗi ≤ 500 ký tự, chỉ nhận `https://<tên>.atlassian.net/...` (tên chữ thường, số, gạch ngang; không cổng, không tài
khoản trong link). Mã project lấy từ `/jira/software/projects/ABC/...`, `/jira/software/c/projects/ABC/...`,
`/jira/core/projects/ABC/...`, `/browse/ABC`, `/browse/ABC-123`, `/projects/ABC` hoặc tham số `projectKey`; mã phải dùng làm mã
dự án được (2–6 ký tự, bắt đầu bằng chữ, khác `CV`). `email`: email hợp lệ ≤ 200. `token`: 1–2000 ký tự.

### 35.3 Lượt nhập (`TaskJiraImportDto`)

| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `id`, `siteUrl`, `projectKey`, `projectName` | | `projectName` có sau khi đọc được project |
| `status`, `statusLabel` | `FETCHING` Đang đọc từ Jira · `READY` Chờ đối chiếu · `IMPORTING` Đang ghi · `DONE` Đã nhập xong · `FAILED` Không thành công · `CANCELLED` Đã huỷ | |
| `progress`, `total` | number, number \| null | Đang đọc: số issue đã đọc; đang ghi: số việc đã ghi |
| `errorCode`, `errorMessage` | string \| null | Khi `FAILED`, xem 35.6. `errorMessage` là câu tiếng Việt hiện thẳng |
| `project` | `{ id, code, name }` \| null | Dự án đã tạo, khi `DONE`; null khi dự án đã bị xoá để nhập lại |
| `projectDeleted` | `{ at, byId, byName, tasks }` \| null | Dự án của lượt này đã bị xoá để nhập lại (35.8): lúc nào, ai xoá, bao nhiêu việc. Có ở cả danh sách lịch sử |
| `createdBy`, `confirmedBy` | `{ id, fullName }` | |
| `createdAt`, `updatedAt`, `finishedAt` | ISO | |
| `counts` | xem dưới \| null | Có từ `READY`; danh sách lịch sử chỉ có trường này, không có `summary` |
| `summary` | xem dưới \| null | Chỉ ở chi tiết, có từ `READY` |
| `mapping` | bảng ghép đã xác nhận \| null | `{ statusMap, people, managerId, projectName, typePrefixes, pauseReminders }` |
| `result` | \| null | Khi `DONE`: `{ projectId, projectCode, workflowId, workflowCreated, tasks, subtasks, groups, sprints, comments, links, members, maxNumber }`; `links` (số mục File & link tạo lúc nhập, mục 37.3) không có ở lượt nhập trước 23/12/2026 |

`summary` (bản đối chiếu):

- `projectKey`, `projectName`, `siteUrl`, `nextTaskCode` (số hiệu việc tạo mới đầu tiên sau khi nhập, ví dụ `CMS-164`).
- `counts`: `{ issues, epics, tasks, subtasks, comments, attachments, sprints, roundedPoints, unassigned }`. `tasks` gồm cả việc
  con; `roundedPoints` là số việc có điểm ngoài thang 1, 2, 3, 5, 8 sẽ làm tròn lên; `unassigned` là số việc chưa giao trên Jira,
  sẽ giao cho người tạo issue.
- `statuses`: `[{ name, jiraCategory, count, suggested }]`, chỉ trạng thái của việc (không tính Epic). `suggested` là tên trạng
  thái HRM gợi ý, `null` khi không gợi ý được (web để ô trống, bắt chọn).
- `people`: `[{ accountId, displayName, asAssignee, asReporter, asCommenter, suggestedEmployeeId }]`.
- `types`: `[{ name, level, levelLabel, count }]`, `level` là `EPIC` (thành giai đoạn), `TASK` (việc), `SUBTASK` (việc con). Ô
  tiền tố chỉ hiện cho `TASK`, `SUBTASK`.
- `groups`: `[{ key, name, startDate, endDate, taskCount }]` (Epic thành giai đoạn).
- `sprints`: `[{ name, startDate, endDate, status, statusLabel, datesFromIssues, issueCount }]`; tối đa một đợt đang chạy.
- `warnings`: câu cảnh báo, tối đa 100 dòng (dòng cuối đếm phần còn lại). Hiện dạng danh sách gập được.
- `blockers`: có dòng nào thì không xác nhận được (khoá trùng, issue không có người tạo lẫn người làm, project chưa có issue).
  Web hiện nổi bật và tắt nút xác nhận.
- `workflow`: `{ name: "Phát triển phần mềm", exists, problem, statuses: [{ name, category, categoryLabel }] }`. `statuses` là
  mười trạng thái đích để chọn khi ghép. Chưa có quy trình thì máy chủ tạo lúc xác nhận; `problem` khác null (quy trình đã có mà
  thiếu trạng thái hay đã cất) thì xác nhận sẽ lỗi, web hiện câu đó.

### 35.4 Gợi ý ghép và xác nhận

**Gợi ý trạng thái** theo tên, không phân biệt hoa thường: Open, To Do → Chưa làm; PENDING → Tạm dừng; In Progress → Đang
làm; Reopen, Reopened → Làm lại; Ready for test, Ready to test, Testing → Chờ test; Ready to release, Ready for Release,
Released, Done → Hoàn thành; Cancel, Closed → Đã huỷ. Tên khác thì theo nhóm trạng thái của Jira: `new` → Chưa làm,
`indeterminate` → Đang làm, `done` → Hoàn thành. Quy trình "Phát triển phần mềm" có 7 trạng thái (rút gọn 23/12/2026: bỏ Đang
test, Chờ phát hành, Đã phát hành); `summary.workflow.statuses` là danh sách đích để ghép.

**Gợi ý người**: so họ tên bỏ dấu, không phân biệt hoa thường với mọi nhân viên (kể cả đã nghỉ); chỉ gợi khi khớp đúng một người.
Ô chọn người dùng danh sách nhân viên có cả người đã nghỉ việc (người đã nghỉ vẫn ghép được). Quản lý dự án phải đang làm việc.
`GET /v1/employees?pagination=false` luôn chỉ trả người đang làm việc, nên web lấy thêm người đã nghỉ bằng
`GET /v1/employees?status=INACTIVE` theo trang (100 người một trang) rồi gộp vào ô chọn.

Body xác nhận:

```json
{
  "statusMap": { "To Do": "Chưa làm", "In Progress": "Đang làm", "Ready to test": "Chờ test", "Done": "Hoàn thành", "Cancel": "Đã huỷ" },
  "people": { "557058:aaaaaaaa-1111-2222-3333-444444444444": 12, "557058:bbbbbbbb-1111-2222-3333-444444444444": 15 },
  "managerId": 12,
  "projectName": "CMS",
  "typePrefixes": { "Bug": "[Lỗi]", "Sub-task": "" },
  "pauseReminders": true
}
```

- `statusMap` phải đủ mọi `summary.statuses[].name`, giá trị là một trong `summary.workflow.statuses[].name`.
- `people` phải đủ mọi `summary.people[].accountId`, giá trị là id nhân viên.
- `typePrefixes` (không bắt buộc): mỗi giá trị ≤ 20 ký tự, trống là không gắn. Tiêu đề việc = tiền tố + một khoảng trắng + tên
  issue (máy chủ tự thêm khoảng trắng, bỏ khoảng trắng thừa). Loại gốc vẫn ghi ở Lịch sử của việc (`payload.jira.type`, mục
  37.2). Tiền tố cho Epic bị bỏ qua.
- `projectName` (không bắt buộc, ≤ 150): trống thì lấy tên project trên Jira.
- `pauseReminders` (mặc định `true`): bật cờ tạm dừng nhắc hạn của dự án mới (mục 12.4, C-6).

Thiếu hay sai: **400 `JIRA_IMPORT_MAPPING_INCOMPLETE`**, `error.details`:
`{ missingStatuses: string[], unknownTargets: [{ jiraStatus, value }], missingPeople: [{ accountId, displayName }], unknownEmployees: [{ accountId, displayName, employeeId }], manager: "NOT_FOUND" | "NOT_ACTIVE" | null, problems: string[] }`.
Web tô đỏ đúng dòng theo `details`, hiện `problems` trong toast hoặc dưới bảng. Không ghi gì.

Sau khi ghi xong: dự án mã = mã project, số hiệu việc = khoá Jira, bộ đếm số hiệu đẩy lên số lớn nhất; Epic thành giai đoạn,
Sub-task thành việc con, sprint thành đợt; việc chưa giao giao cho người tạo issue; người nghiệm thu mọi việc là quản lý dự án;
ngày giữ ngày Jira; mô tả, bình luận dựng thành HTML an toàn (tiêu đề thành dòng đậm, danh sách, đậm, nghiêng, gạch, code, link
http(s); ảnh dán trong bình luận thành link file trên Jira); file đính kèm giữ link về Jira, không tải về. Không có thông báo
nào cho việc nhập; ADMIN xác nhận nhận một thông báo trong app khi xong hoặc lỗi.

### 35.5 Thông báo

Chỉ trong app, không push (`category: TASK`, `NAVIGATE_ONLY`). Nội dung: `docs/notifications/notification-content-map.md` mục
"Nhập từ Jira".

| `type` | Khi | Người nhận | Mở |
|---|---|---|---|
| `TASK_JIRA_IMPORT_DONE` | Ghi xong | ADMIN đã xác nhận | `/cong-viec/du-an/{mã}` (`refType: task_project`, `refId` id dự án) |
| `TASK_JIRA_IMPORT_FAILED` | Kéo lỗi, hoặc ghi lỗi | Người tạo lượt (kéo), người xác nhận (ghi) | `/cong-viec/du-an/nhap-jira?importId={id}` (`refType: task_jira_import`) |

Web cần trang `/cong-viec/du-an/nhap-jira` nhận `?importId=` để mở thẳng lượt đó.

### 35.6 Mã lỗi

| Mã | HTTP | Khi |
|---|---|---|
| `TASK_ACTION_NOT_ALLOWED` | 403 | Không phải ADMIN |
| `JIRA_URL_INVALID` | 400 | Link không phải Jira Cloud, không có mã project, mã không dùng làm mã dự án được |
| `TASK_PROJECT_CODE_EXISTS` | 409 | Đã có dự án hay việc mang mã này (khi bắt đầu và khi xác nhận); `details.projectId` |
| `JIRA_IMPORT_BUSY` | 409 | Công ty đang có lượt `FETCHING` hoặc `IMPORTING` |
| `JIRA_IMPORT_NOT_FOUND` | 404 | Không có lượt này |
| `JIRA_IMPORT_NOT_READY` | 409 | Xác nhận lượt không còn `READY` (bấm hai lần, đã huỷ, đã lỗi) |
| `JIRA_IMPORT_MAPPING_INCOMPLETE` | 400 | Bảng ghép thiếu, sai (35.4) |
| `JIRA_IMPORT_BLOCKED` | 409 | `summary.blockers` có dòng; `details.blockers` |
| `TASK_WORKFLOW_INVALID` | 400 | Quy trình "Phát triển phần mềm" đã có mà thiếu trạng thái, sai nhóm hay đã cất |
| `JIRA_IMPORT_NOT_CANCELLABLE` | 409 | Huỷ lượt đang đọc, đang ghi, đã xong, đã huỷ |
| `JIRA_IMPORT_PROJECT_NOT_DELETABLE` | 409 | Xem số liệu hay xoá dự án của lượt chưa `DONE`, hay dự án đã bị xoá (35.8) |
| `JIRA_IMPORT_CONFIRM_MISMATCH` | 400 | `confirmCode` không đúng mã dự án (35.8) |
| `MODULE_*` | 403 | Module TASKS tắt, chỉ xem |

`errorCode` của lượt `FAILED` (không phải lỗi HTTP, đọc ở `GET`): `JIRA_AUTH_FAILED` (email, mã API sai hay tài khoản không
được xem project), `JIRA_PROJECT_NOT_FOUND`, `JIRA_UNREACHABLE` (mạng, Jira lỗi, hết giờ, bị giới hạn quá lâu),
`JIRA_DATA_INVALID`, `JIRA_PROJECT_TOO_LARGE` (quá 10.000 issue), `JIRA_IMPORT_INTERRUPTED` (máy chủ khởi động lại giữa chừng:
lượt đang đọc hay đang ghi mà 15 phút không cập nhật), `JIRA_IMPORT_WRITE_FAILED` (ghi lỗi, mọi thay đổi đã hoàn tác),
`TASK_PROJECT_CODE_EXISTS`, `TASK_WORKFLOW_INVALID`, `JIRA_IMPORT_MAPPING_INCOMPLETE`, `JIRA_IMPORT_BLOCKED`. Lượt `FAILED` không
thử lại được: huỷ đi rồi nhập lượt mới.

### 35.7 Kịch bản phải thử trên web

1. Nút "Nhập từ Jira" ở màn Dự án chỉ ADMIN thấy; MANAGER, EMPLOYEE gõ thẳng đường dẫn trang nhập thì thấy câu không có quyền,
   không trắng trang.
2. Bước 1 dán link, email, mã API (ô mật khẩu, có nút hiện chữ); link sai hiện câu của `JIRA_URL_INVALID` dưới ô; mã đã có dự án,
   đang có lượt chạy hiện toast.
3. Bước 2 đang đọc: thanh tiến độ tăng, hỏi lại khoảng 2 giây; rời trang rồi quay lại vẫn thấy tiến độ (mở từ lịch sử); lỗi
   (token sai, project không có, Jira không trả lời) hiện câu `errorMessage` kèm nút nhập lại.
4. Bước 3 đối chiếu: số đếm, trạng thái kèm gợi ý, người kèm gợi ý, quản lý dự án, tiền tố theo loại, công tắc tạm dừng nhắc hạn
   (mặc định bật), cảnh báo gập được, chỗ chặn tắt nút xác nhận; thiếu ghép thì tô đỏ theo `details`.
5. Hộp xác nhận nêu số liệu (số việc, việc con, giai đoạn, đợt, bình luận, số hiệu tiếp theo); xác nhận thì sang đang ghi; xong có
   link mở dự án; lỗi hiện câu và nút nhập lại.
6. Lịch sử nhập: danh sách lượt, trạng thái, người, thời gian, số đếm; huỷ lượt chờ đối chiếu hoặc lỗi.
7. Mọi lỗi 400, 403, 404, 409 hiện toast đúng câu. Màn 390 px dùng được (bảng ghép thành danh sách thẻ).
8. Thông báo "Đã nhập xong project Jira …" mở đúng dự án; "Nhập project Jira … không thành công" mở đúng lượt.

### 35.8 Xoá dự án đã nhập để nhập lại (23/12/2026)

Dự án thật không xoá được (chỉ đóng lại), và một mã chỉ nhập được một lần, nên nhập nhầm hay muốn nhập lại theo cách dựng mới
(mục 37) thì ADMIN xoá dự án **do lượt nhập tạo ra** rồi nhập lại. Chỉ ADMIN; chỉ lượt `DONE` còn dự án. Dự án tạo tay, dự án nhập
bằng script không xoá được theo đường này.

1. `GET /v1/task-jira-imports/:id/project-usage` → `JiraImportProjectUsageDto`:

   ```json
   { "project": { "id": 7, "code": "CMS", "name": "CMS" }, "importedAt": "2026-12-23T08:00:00.000Z",
     "tasks": 153, "subtasks": 83, "comments": 48, "files": 0, "links": 11, "recurrences": 0,
     "tasksAfter": 3, "commentsAfter": 5, "changesAfter": 12, "outsideDependencies": 0 }
   ```

   `tasks` gồm cả việc con; `files`, `links` là file, link còn hiện; các số `…After` là thứ làm trên HRM sau `importedAt` (lúc
   lượt nhập ghi xong): việc tạo thêm, bình luận viết thêm, dòng lịch sử (đổi trạng thái, người làm, hạn, gắn file…);
   `outsideDependencies` là phụ thuộc nối với việc của dự án khác, mất cùng dự án.
2. `POST /v1/task-jira-imports/:id/delete-project { confirmCode }`: `confirmCode` là mã dự án gõ lại (bỏ khoảng trắng hai đầu,
   không phân biệt hoa thường). Xoá hẳn dự án cùng mọi việc, việc con, bình luận, file, link, lịch sử, danh sách kiểm tra, giai
   đoạn, đợt, thành viên, việc định kỳ, phụ thuộc của nó, kể cả thứ thêm sau khi nhập; file trên kho xoá theo. Quy trình "Phát
   triển phần mềm" giữ lại. Lượt nhập vẫn ở lịch sử, `DONE`, `project` null, `projectDeleted` có giá trị. Không gửi thông báo cho
   ai (lượt nhập cũng không báo ai); ghi nhật ký `task_jira_import.delete_project`. Đang có lượt `FETCHING`, `IMPORTING` thì 409
   `JIRA_IMPORT_BUSY`.
3. Xoá xong, mã đó nhập lại được như mới (`POST /v1/task-jira-imports` cùng link). Số hiệu việc tạo tay sau đó không trùng số cũ.

Web (màn lịch sử nhập): lượt `DONE` có `project` thì có nút **"Xoá để nhập lại"**. Bấm mở hộp xác nhận: gọi `project-usage`, nêu
rõ sẽ xoá hẳn những gì (số việc, việc con, bình luận, file, link, việc định kỳ; dòng riêng tô đỏ cho thứ làm sau khi nhập và phụ
thuộc sang dự án khác khi có), ô gõ mã dự án, nút xoá màu đỏ chỉ bật khi gõ đúng mã. Xoá xong: toast, dòng lịch sử ghi "Dự án đã
xoá {ngày} bởi {người}" thay link dự án, kèm nút **"Nhập lại"** mở bước 1 điền sẵn link project (dựng từ `siteUrl` + `projectKey`),
người dùng chỉ dán lại email, mã API. Lỗi hiện toast đúng câu.

Kịch bản phải thử trên web:

1. Nút "Xoá để nhập lại" chỉ ở lượt `DONE` còn dự án; lượt khác không có.
2. Hộp xác nhận hiện đúng số của `project-usage`; dòng thứ làm sau khi nhập chỉ hiện khi khác 0; nút xoá tắt tới khi gõ đúng mã
   (gõ chữ thường cũng được).
3. Xoá xong: dòng ghi "Dự án đã xoá …", có "Nhập lại"; mở trang dự án cũ thì báo không tìm thấy, không trắng trang.
4. "Nhập lại" điền sẵn link, nhập lại được tới khi xong.
5. Lỗi 400 (gõ sai), 409 (đã xoá, đang có lượt chạy) hiện toast; màn 390 px dùng được.

## 36. Danh sách việc dạng cây (23/12/2026)

Trang một dự án, chế độ **Bảng và danh sách**, phần danh sách hiện như Jira: việc con mở, gập dưới việc cha. Quyết định của user:

1. Danh sách của trang dự án mặc định nhóm theo giai đoạn (phần web); việc con mặc định **gập** dưới việc cha, bấm mũi tên mở.
2. Đang lọc theo người làm, trạng thái, hạn, ưu tiên, điểm hay gõ tìm: việc con khớp hiện **dưới việc cha của nó**; việc cha
   không tự khớp vẫn hiện (làm mờ) để biết việc con thuộc đâu.
3. Lọc giai đoạn, đợt thì việc con đi theo việc cha, không bị lọc mất.

Thiết kế, cách làm: `docs/modules/18-tasks.md` mục 23. Bàn giao web: `docs/bridges/_fe-prompt-tasks-list-tree.md`.

### 36.1 `GET /v1/tasks?tree=true`

Chỉ dùng khi xem **một dự án**: cần `projectId`; `view` để trống hoặc `project`. Thiếu `projectId`, kèm `parentId`, hay `view`
khác → 400 `BAD_REQUEST` "Danh sách dạng cây chỉ dùng khi xem một dự án: gửi projectId, không gửi parentId hay chế độ xem
khác." Bảng việc, tiến độ, lịch không nhận `tree`. `topLevel` không cần gửi (cây luôn là việc cấp trên).

Bộ lọc chia hai loại:

| Loại | Tham số | Xét trên |
|---|---|---|
| Chỗ đặt việc | `groupId`, `sprintId`, `backlog` | Việc cấp trên (việc con đi theo việc cha) |
| Nhắm vào việc | `assigneeIds`, `assignerIds`, `departmentId`, `status`, `priority`, `points`, `due` (+ `dueFrom`, `dueTo`), `recurrenceId`, `q` | Cả việc cấp trên lẫn việc con, các điều kiện nối VÀ trên **cùng một việc** |

Trả các **việc cấp trên** (phân trang, `sort` như cũ) mà bản thân khớp bộ lọc nhắm việc, hoặc có ít nhất một việc con (người
xem xem được) khớp. Không có bộ lọc nhắm việc thì mọi việc cấp trên của chỗ đặt đã chọn. `meta.total` đếm theo dòng cấp trên.
Mỗi dòng là `TaskListItemDto` (giữ nguyên `subtasks { total, done, points }` cho chip "2/3") thêm:

```json
{
  "id": 164, "code": "CMS-164", "title": "Việc cha dựng sẵn giao hàng", "parent": null,
  "subtasks": { "total": 4, "done": 0, "points": 5 },
  "treeMatch": false,
  "matchedChildren": [ { "id": 165, "code": "CMS-165", "title": "Con kiwi đối chiếu kho", "parent": { "id": 164, "code": "CMS-164", "title": "Việc cha dựng sẵn giao hàng" }, "…": "TaskListItemDto đủ trường" } ],
  "matchedChildrenTotal": 1
}
```

| Trường | Nghĩa |
|---|---|
| `treeMatch` | Chính việc này khớp bộ lọc nhắm việc. `false`: chỉ hiện vì có việc con khớp, web làm mờ. Không có bộ lọc nhắm việc thì luôn `true` |
| `matchedChildren` | Việc con khớp bộ lọc nhắm việc, người xem xem được, **cùng thứ tự** với danh sách (`sort`), tối đa 50. Không có bộ lọc nhắm việc thì `[]`: web tải việc con khi người dùng mở (mục 36.3). Mỗi phần tử là `TaskListItemDto` đủ quyền (`transitions`, `permissions`…), đổi trạng thái ngay trong danh sách được |
| `matchedChildrenTotal` | Tổng số việc con khớp, có thể hơn 50; `0` khi không có bộ lọc nhắm việc |

Quyền xem như danh sách thường (mục 1.1), áp cho cả việc cấp trên lẫn việc con. Việc con người xem thấy được (người làm, người
theo dõi, trưởng phòng của người làm) mà **việc cha thì không**: trả việc con đó thành **một dòng cấp trên riêng**, `parent` như
hiện nay (`title: null`, chỉ số hiệu), `treeMatch: true`, `matchedChildren: []`; giai đoạn, đợt xét theo việc cha của nó. Trường
hợp này chỉ xảy ra với người không phải thành viên dự án (thành viên, người xem, trưởng phòng của thành viên, ADMIN, DIRECTOR
thấy mọi việc của dự án), nên trên trang dự án hầu như không gặp; người không xem được dự án nhận danh sách rỗng hoặc chỉ các
việc này, không 404, như danh sách cũ.

Web **không** ghi `tree` lên đường dẫn: chế độ cây là mặc định của danh sách trên trang dự án (mục 36.5).

### 36.2 Lọc giai đoạn, đợt gồm việc con (cả khi không `tree`)

`groupId`, `sprintId` ở `GET /tasks`, `/tasks/board`, `/tasks/timeline`, `/tasks/calendar` từ 23/12/2026 khớp việc thuộc giai
đoạn, đợt **hoặc** việc có việc cha thuộc giai đoạn, đợt đó. Trước đây việc con (luôn `group: null`, `sprint: null`) bị lọc mất.
Hệ quả web cần biết:

- Bảng việc lọc đợt có thêm thẻ việc con của việc trong đợt. Dòng việc con vẫn có `group: null`, `sprint: null`; muốn xếp việc
  con vào nhóm của việc cha thì tra `parent.id` trong cùng danh sách.
- `backlog=true` vẫn chỉ việc cấp trên (việc con không xếp đợt riêng). Hộp Đóng đợt vẫn dùng `topLevel=true` như mục 13.
- Báo cáo việc quá hạn lọc `groupId` gồm cả việc con quá hạn của việc thuộc giai đoạn (mục 16); báo cáo tiến độ không đổi số.

### 36.3 Mở việc con: `GET /v1/tasks?parentId=<id>`

Trả mọi việc con người xem xem được của một việc (cả việc con đã huỷ, nên `meta.total` có thể lớn hơn `subtasks.total` vốn
không đếm việc huỷ). Gửi **cùng `sort`** với danh sách để thứ tự khớp `matchedChildren`. `limit` kèm `parentId` được tới
**500** (một lần là đủ), không kèm `parentId` vẫn tối đa 100; quá → 400 `BAD_REQUEST` "Mỗi lần tải tối đa 100 việc, khi mở việc
con của một việc thì tối đa 500." Gợi ý: `GET /tasks?parentId=164&sort=dueDate&limit=500`.

### 36.4 Mã lỗi

Không có mã mới. 400 `BAD_REQUEST` khi dùng `tree` sai chỗ (36.1) hay `limit` quá (36.3), câu tiếng Việt trong `message`.

### 36.5 Web: trang dự án

- Thẻ **Việc**, chế độ **Bảng và danh sách**, phần danh sách gọi `GET /tasks?view=project&projectId=<id>&tree=true` cùng thanh
  lọc 22.3 (`taskGroup` → `groupId`, `sprint` → `sprintId` hoặc `backlog=true`). `tree` không lên đường dẫn. Việc của tôi và Việc
  của phòng giữ danh sách phẳng như cũ.
- Nhóm mặc định của danh sách trang dự án là **giai đoạn** (`group=taskGroup`, giá trị mặc định nên không ghi lên đường dẫn ở
  trang này); chọn nhóm khác thì ghi `group` như mục 22.3. Nhóm theo `group` của dòng cấp trên; nhóm "Chưa có giai đoạn" xếp cuối.
- Mở việc con (36.3), mở việc trong khung chi tiết (`task=`) và đổi trạng thái việc con dùng đúng API, quyền như việc thường.

### 36.6 Mobile

Không bắt buộc đổi. Mobile muốn hiện cây thì dùng như web; danh sách phẳng cũ vẫn chạy, chỉ khác là lọc giai đoạn, đợt nay có
thêm việc con (36.2).

### 36.7 Kịch bản phải thử trên web

1. Mở dự án (CMS): danh sách nhóm theo giai đoạn mặc định; đầu nhóm có tên, số việc, % xong, gập được; nhóm "Chưa có giai đoạn"
   cuối; F5 giữ nguyên (không có `tree` trên đường dẫn).
2. Mũi tên mở, gập việc con, mặc định gập; chip "x/y" theo `subtasks`; mở thì tải việc con (`parentId`), thứ tự như danh sách;
   việc không có việc con không có mũi tên.
3. Lọc người làm, trạng thái, hạn, ưu tiên, điểm, gõ tìm (cả số hiệu việc con, chữ trong tiêu đề việc con): việc cha khớp hiện
   thường, việc cha không khớp hiện mờ, việc con khớp hiện ngay bên dưới (mở sẵn); có "Xem đủ N việc con" tải hết việc con của
   việc đó; bỏ lọc thì về gập như cũ.
4. Lọc giai đoạn, đợt, Việc chờ xếp: việc con vẫn theo việc cha (mở ra thấy đủ).
5. Bấm việc con mở khung chi tiết (`task=`, F5 giữ); chuyển trạng thái việc con ngay trong danh sách, chip "x/y" của việc cha
   cập nhật; việc cha còn việc con chưa xong thì nút Báo xong hiện câu `TASK_SUBTASKS_OPEN` như mục 3.3a.
6. Tải thêm (trang sau) giữ trạng thái mở, gập của các việc đã tải; tạo việc con mới thì hiện dưới việc cha đang mở.
7. Vai: thành viên, người xem (chỉ xem, không đổi trạng thái), trưởng phòng xem qua phòng, ADMIN; module chỉ xem ẩn nút ghi.
8. Lỗi API hiện toast, không trắng trang; rỗng, đang tải; màn 390 px: mũi tên đủ lớn để bấm, việc con thụt lề vừa màn, không
   tràn ngang.

---

## 37. Việc nhập từ Jira: mô tả, Lịch sử, File & link; thẻ Giai đoạn đứng đầu (23/12/2026)

User xem CMS trên .118 và chốt: mô tả việc chỉ giữ đúng mô tả của Jira, link trong mô tả bấm được và mở tab mới, khối "Từ Jira"
chuyển sang Lịch sử, đoạn "Tài liệu" đồng bộ sang File & link, bấm vào một dự án thì mở thẻ Giai đoạn trước rồi mới tới Việc.
Không đổi schema, không thêm route. Chỉ áp cho lần nhập từ nay: việc đã nhập trước đó giữ nguyên khối "Từ Jira" trong mô tả
(user chọn không dọn dữ liệu cũ).

### 37.1 Mô tả

`description` của việc nhập là đúng mô tả của issue (HTML đã dựng an toàn như mục 35), không thêm gì ở cuối. Mô tả quá dài vẫn
cắt cho vừa 50.000 ký tự; việc bị cắt ghi ở `payload.jira.descriptionCut`.

### 37.2 Lịch sử: `payload.jira` của dòng `CREATED`

```json
{ "source": "jira", "jiraKey": "CMS-40", "jiraId": "10140", "code": "CMS-40", "jiraStatus": "Done", "toName": "Hoàn thành",
  "jira": {
    "url": "https://congty.atlassian.net/browse/CMS-40",
    "type": "Sub-task",
    "labels": ["giao-dien"],
    "timeSpent": 9000, "timeSpentText": "2 giờ 30 phút",
    "links": [ { "phrase": "chặn", "key": "CMS-41", "summary": "Rà soát module list", "url": "https://congty.atlassian.net/browse/CMS-41" } ],
    "linkCount": 1,
    "originalPoints": 6,
    "fullTitle": null,
    "descriptionCut": false,
    "attachmentCount": 1
  } }
```

| Trường | Kiểu | Nghĩa |
|---|---|---|
| `url` | string | Trang issue gốc trên Jira (mở tab mới; người xem phải đăng nhập Jira) |
| `type` | string | Loại issue gốc ("Story", "Sub-task", "Bug"…), chữ của Jira, không dịch |
| `labels` | string[] | Nhãn của Jira; rỗng là không có |
| `timeSpent`, `timeSpentText` | number \| null, string \| null | Giờ đã ghi (giây) và chữ sẵn ("2 giờ 30 phút"); null khi chưa ghi |
| `links` | array \| null | Liên kết với issue khác; `phrase` đã dịch ("chặn", "bị chặn bởi", "liên quan tới", "trùng với"…; loại lạ giữ chữ Jira). null khi bản xuất chỉ có số, xem `linkCount` |
| `linkCount` | number | Số liên kết |
| `originalPoints` | number \| null | Điểm trên Jira khi HRM đã làm tròn (thang 1, 2, 3, 5, 8); null khi giữ nguyên |
| `fullTitle` | string \| null | Tiêu đề đầy đủ khi tiêu đề việc bị cắt ở 300 ký tự |
| `descriptionCut` | boolean | Mô tả đã cắt bớt, bản đầy đủ xem trên Jira |
| `attachmentCount` | number | Số file đính kèm trên Jira; từng file là một mục File & link (37.3) |

Mọi chữ là chữ thô của Jira: web hiện bằng nội suy (tự escape), không dùng `v-html`. Web hiện dòng "X tạo việc" như cũ, thêm "·
nhập từ Jira {jiraKey}" (link `url`) và các dòng phụ: loại issue, nhãn, giờ đã ghi, liên kết (`phrase` + số hiệu, kèm tóm tắt),
điểm gốc, tiêu đề đầy đủ, ghi chú mô tả đã cắt; trường trống thì bỏ dòng. Dòng `CREATED` của việc nhập trước 23/12/2026 có
`source: "jira"`, `jiraKey` mà không có `jira`: chỉ hiện "· nhập từ Jira {jiraKey}" (không link).

### 37.3 File & link tạo lúc nhập

Mỗi việc nhập có các mục File & link (`TaskAttachmentDto`, `kind: "LINK"`, mục 4), theo thứ tự:

1. Mỗi file đính kèm trên Jira một mục: `fileName` là tên file, `linkUrl` là link file trên Jira (`…/secure/attachment/<id>/<tên>`,
   người xem phải đăng nhập Jira).
2. Link trong đoạn **"Tài liệu"** của mô tả: đoạn bắt đầu ở dòng chỉ có chữ đậm (tiêu đề) mở đầu bằng "Tài liệu" (không phân biệt
   hoa thường, có dấu hay không, "Tài liệu:", "Tài liệu tham khảo" đều được) và hết ở dòng chỉ có chữ đậm kế tiếp. `fileName`
   là chữ của link; link trần thì là chữ của dòng chứa nó (bỏ link) khi dòng chỉ có một link, không nữa thì mã issue Jira hay tên
   miền. Mô tả vẫn giữ nguyên đoạn này.

Link trùng chỉ một mục; tối đa 50 mục mỗi việc; link không qua luật của link người dùng gắn (chỉ http, https; không có tên đăng
nhập, mật khẩu; ≤ 2000 ký tự) bị bỏ. `uploadedBy` là người giao việc, `createdAt` là ngày tạo việc. Lúc nhập không ghi dòng
`ATTACHMENT_ADDED`. Gỡ, thêm như link thường.

### 37.4 Web: link trong mô tả việc

Áp cho mọi mô tả việc, không riêng việc nhập: link (`<a>`) có màu và gạch chân như ở bình luận; chữ có dạng `http(s)://…` mà
chưa là link thì web tự đổi thành link (không đổi chữ trong `code`); mọi link mở tab mới (`target="_blank"`,
`rel="noopener noreferrer"`). Bấm vào link thì mở link, không mở trình sửa mô tả; bấm chỗ khác trong mô tả vẫn sửa như cũ.

### 37.5 Web: thẻ Giai đoạn đứng đầu trang dự án

Thứ tự thẻ: **Giai đoạn**, Việc, Việc chờ xếp và Đợt, Tổng quan, Thành viên, Cài đặt. Giai đoạn là thẻ mặc định nên không ghi
`tab`; thẻ Việc ghi `tab=tasks`. Thiếu `tab` mà đường dẫn có `task` (khung việc, thông báo, trợ lý AI) hay tham số thanh lọc
22.3 (`mode`, `q`, `status`, `assignee`, `taskGroup`…) thì mở thẻ Việc như trước, để mọi đường dẫn cũ vẫn mở đúng chỗ. Bấm tên
một giai đoạn (đã có) mở thẻ Việc lọc sẵn giai đoạn đó.

### 37.6 Mobile

Không bắt buộc đổi. Muốn hiện thông tin Jira trong lịch sử thì đọc `payload.jira` như 37.2.

### 37.7 Kịch bản phải thử trên web

1. Việc nhập mới (sandbox, Jira giả): mô tả không còn khối "Từ Jira"; Lịch sử dòng "tạo việc" có "nhập từ Jira {mã}" mở tab mới,
   loại, nhãn, giờ đã ghi, liên kết, điểm gốc; việc không có các trường đó thì không có dòng trống.
2. Việc nhập trước 23/12/2026 (không có `payload.jira`): Lịch sử chỉ có "nhập từ Jira {mã}", không lỗi.
3. File & link của việc có file Jira và đoạn "Tài liệu": đủ mục, đúng tên, bấm mở tab mới.
4. Mô tả có link `<a>` và link trần: cả hai có màu, gạch chân, mở tab mới; bấm link không mở trình sửa; bấm chữ thường vẫn sửa
   được (người có quyền); chữ trong `code` không thành link.
5. Bấm một dự án ở danh sách: mở thẻ Giai đoạn, thẻ này đứng đầu; bấm thẻ Việc thì đường dẫn có `tab=tasks`, F5 giữ thẻ Việc;
   bấm tên giai đoạn sang thẻ Việc lọc đúng giai đoạn; mở đường dẫn `?task=<mã>` (thông báo) vào thẻ Việc kèm khung chi tiết.
6. Người xem, module chỉ xem: Lịch sử, File & link đọc được, không có nút ghi; màn 390 px không tràn ngang.

### 37.8 Ô tick thành Danh sách kiểm tra, tiêu đề của mô tả (24/12/2026)

User so mô tả CMS-70 trên Jira với HRM: Jira có ô tick bấm được, tiêu đề đoạn to, chữ thoáng; HRM là ký tự ☐ và chữ dồn. Chốt:

- **Ô tick** trong mô tả Jira (danh sách việc cần làm: ADF `taskList`, markdown bản xuất `- [ ]`, `- [x]`) chuyển thành **Danh sách
  kiểm tra** của việc (`checklist` của `TaskDetailDto`, mục `TaskChecklistItemDto`), đúng thứ tự; danh sách lồng làm phẳng; mục đã
  tick trên Jira thì `isDone: true` (Jira không cho biết ai tick, lúc nào: ghi người làm và lúc issue cập nhật lần cuối). Mô tả
  bỏ các dòng đó, giữ tiêu đề đoạn ("Tiêu chí riêng"). Quá 100 mục thì không tách, giữ nguyên trong mô tả (cảnh báo ở bản đối
  chiếu); mục dài quá 300 ký tự thì cắt. Bình luận không đổi (ô tick trong bình luận vẫn là ☐, ☑).
- **Tiêu đề** trong mô tả nhập thành thẻ `<h2>` (cấp 1, 2), `<h3>` (cấp 3), `<h4>` (cấp 4 trở xuống) thay cho dòng chữ đậm. Bình
  luận vẫn dòng chữ đậm (bộ lọc bình luận không nhận thẻ tiêu đề). Đoạn "Tài liệu" (37.3) nhận cả tiêu đề dạng thẻ.
- `TaskJiraImportDto.result.checklist` (không bắt buộc): số mục Danh sách kiểm tra tạo lúc nhập.

Chỉ áp cho lần nhập từ nay; việc đã nhập muốn có thì "Xoá để nhập lại" (35.8).

### 37.9 Web: mô tả dễ đọc như Jira (24/12/2026)

Khung xem mô tả việc (mọi việc, không riêng việc nhập) định dạng gần Jira: chữ dòng cao hơn, đoạn cách nhau, `h2`/`h3`/`h4` to dần
theo cấp và có khoảng trên dưới, danh sách có dấu đầu dòng hay số và thụt lề, mục danh sách cách nhau vừa phải, `code` có nền,
trích dẫn có viền trái. Trình soạn mô tả hiện cùng kiểu với khung xem. Việc đã nhập theo cách cũ (tiêu đề là dòng đậm, ô tick là ☐)
cũng thoáng hơn nhờ khoảng cách đoạn và dấu đầu dòng.

Kịch bản phải thử trên web:

1. Việc nhập mới có ô tick: Danh sách kiểm tra đủ mục, đúng trạng thái, tick, bỏ tick được; mô tả không còn ☐, còn tiêu đề đoạn.
2. Mô tả có `h2`, `h3`, `h4`, đoạn, danh sách lồng, `code`, link: dễ đọc như Jira (ảnh đặt cạnh ảnh Jira CMS-70 user gửi); bản tối.
3. Mô tả do người dùng gõ trên HRM (không tiêu đề) và việc nhập cũ vẫn hiện đúng, không vỡ; sửa mô tả rồi lưu không mất tiêu đề.
4. Khung chi tiết hẹp (ngăn bên phải) và trang đầy đủ một việc; màn 390 px không tràn ngang.

---

## 38. Lọc chọn nhiều, nhớ kiểu xem, thẻ trang dự án (23/12/2026)

User xem trang dự án CMS và yêu cầu: danh sách lựa chọn của các ô lọc rộng hơn, lựa chọn đã chọn nổi rõ; các ô lọc chọn được
nhiều giá trị; nhớ kiểu Danh sách/Bảng việc chọn lần cuối; thẻ Giai đoạn, Việc… bỏ viền xanh khi bấm và thẻ đang chọn dạng tab
tệp. Không đổi schema, không thêm route.

### 38.1 API: tham số chọn nhiều

Áp cho `GET /tasks`, `/tasks/board`, `/tasks/timeline`, `/tasks/calendar` (cùng bộ lọc, mục 3.1):

| Tham số | Trước | Từ 23/12/2026 |
|---|---|---|
| `assigneeIds`, `status`, `priority` | đã nhận nhiều giá trị | không đổi |
| `due` | một giá trị | nhiều giá trị cách nhau dấu phẩy, khớp **một trong** các điều kiện: `due=overdue,today` là quá hạn (chưa báo xong) hoặc hạn hôm nay (kể cả đã xong). `range` đứng riêng (ghép với giá trị khác là 400) |
| `groupIds` (mới) | `groupId` một id | nhiều id giai đoạn, khớp một trong số đó; gửi cả `groupId` thì gộp. Việc con đi theo việc cha như `groupId` (mục 36.2) |
| `sprintIds` (mới) | `sprintId` một id | nhiều id đợt, khớp một trong số đó; gửi cả `sprintId` thì gộp; việc con đi theo việc cha |
| `backlog=true` kèm đợt | (trước đây là VÀ, ra rỗng) | đợt đã chọn **hoặc** việc chờ xếp |

Các bộ lọc khác nhau vẫn nối bằng VÀ (giai đoạn VÀ trạng thái VÀ người…). Tham số cũ một giá trị vẫn chạy như trước (trợ lý AI,
thẻ Việc chờ xếp và Đợt đang dùng). Danh sách dạng cây (mục 36): giai đoạn, đợt, việc chờ xếp xét trên việc cấp trên như cũ.
Sai giá trị (`due=tomorrow`, `due=overdue,range`, `groupIds=4,a`, id ≤ 0, quá 50 id) là 400 `BAD_REQUEST`.

### 38.2 Web: thanh lọc chọn nhiều

Ô Người thực hiện, Trạng thái, Hạn nộp, Ưu tiên, Giai đoạn, Đợt chọn được nhiều giá trị (ô Điểm và ô Nhóm theo giữ như cũ).
Đường dẫn ghi giá trị cách nhau dấu phẩy (mục 22.3: `assignee=12,15`, `taskGroup=4,7`, `sprint=5,backlog`); bộ lọc lưu trong
trình duyệt dạng cũ (một giá trị) vẫn đọc được. Danh sách lựa chọn rộng theo chữ, tối thiểu bằng ô, tối đa 600px từ màn `lg`;
lựa chọn đã chọn có nền màu chính nhạt, chữ đậm, ô đánh dấu đặc. Ô đóng ghi tên lựa chọn đầu "+n" khi chọn nhiều.

### 38.3 Web: nhớ kiểu Danh sách/Bảng việc

Lựa chọn Danh sách/Bảng việc lần cuối nhớ trong trình duyệt (theo công ty và người dùng, không theo dự án hay phạm vi). Mở thẻ
Việc của dự án hay Việc của tôi mà đường dẫn không có `mode` thì dùng lựa chọn này thay cho mặc định Bảng việc.

### 38.4 Mobile

Không bắt buộc đổi. Muốn lọc nhiều giai đoạn, đợt thì dùng `groupIds`, `sprintIds` như 38.1.

### 38.5 Kịch bản phải thử trên web

1. Mỗi ô chọn nhiều: chọn, bỏ chọn nhiều giá trị; ô đóng ghi "A +2"; danh sách gọi đúng tham số; đường dẫn, F5 giữ; "Về mặc định"
   xoá hết.
2. Bộ lọc lưu kiểu cũ (một giá trị) trong trình duyệt vẫn mở đúng.
3. Danh sách lựa chọn rộng tới 600px ở màn rộng, không tràn màn hẹp; lựa chọn đã chọn nổi rõ.
4. Chọn Danh sách, mở dự án khác, mở lại trình duyệt: vẫn Danh sách; chọn Bảng việc thì ngược lại.
5. Thẻ trang dự án: bấm chuột không còn viền xanh, dùng phím Tab có viền; thẻ đang chọn nền màu chính, chữ trắng, bo góc trên.
6. Màn 390 px: thanh lọc trong khay dưới vẫn chọn nhiều được.
