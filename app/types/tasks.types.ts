/**
 * Module Công việc và KPI, lô 1 và lô 2 (`docs/backend/bridges/tasks.md`, lô 2 từ mục 12). Kiểu khớp
 * `docs/openapi.json` của BE develop (d3cc8fe).
 *
 * Giao diện KHÔNG tự tính ai được làm gì: mọi nút, cột mờ, ô sửa được đều đọc từ `allowedActions`,
 * `columnRules`, `permissions` máy chủ trả kèm mỗi việc (bridge mục 1.2).
 */

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE' | 'CANCELLED';
export type TaskPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type TaskSource = 'SELF' | 'ASSIGNED' | 'RECURRING';
export type TaskPoints = 1 | 2 | 3 | 5 | 8;
/** `withdraw`: người thực hiện rút lại báo xong khi việc còn Chờ nghiệm thu (bridge mục 23). */
export type TaskAction = 'start' | 'back_to_todo' | 'submit' | 'accept' | 'return' | 'self_close' | 'reopen' | 'cancel' | 'withdraw';
export type TaskProjectRole = 'MANAGER' | 'MEMBER' | 'VIEWER';
/** ON_HOLD (Tạm dừng) từ 01/12/2026; CLOSED nay ghi là Hoàn thành. Tạm dừng, Hoàn thành đều không thêm việc mới. */
export type TaskProjectStatus = 'ACTIVE' | 'ON_HOLD' | 'CLOSED';

/** `view` của danh sách và bảng việc (bridge mục 3.1). */
export type TaskView = 'my' | 'assigned' | 'watching' | 'review' | 'department' | 'project';
export type TaskDueFilter = 'overdue' | 'today' | 'this_week' | 'next_week' | 'range';
export type TaskSort =
	| 'dueDate'
	| '-dueDate'
	| 'priority'
	| '-priority'
	| 'createdAt'
	| '-createdAt'
	| 'updatedAt'
	| '-updatedAt'
	| 'code'
	| 'board';

export interface TaskPerson {
	id: number;
	fullName: string;
	/** Đã ký sẵn 1 giờ, null khi không có ảnh. */
	avatarUrl: string | null;
}

export interface TaskProjectRef {
	id: number;
	code: string;
	name: string;
	status: TaskProjectStatus;
}

export interface TaskParentRef {
	id: number;
	code: string;
	/** Null khi người xem không xem được việc cha. */
	title: string | null;
}

export interface TaskColumnRule {
	allowed: boolean;
	action: TaskAction | null;
	/**
	 * Bước chuyển thả được sang cột này (quy trình tuỳ biến, bridge mục 34.2). Nhiều hơn một thì hỏi người dùng chọn
	 * bước nào rồi gửi `transitionId`. Máy chủ cũ không có.
	 */
	transitionIds?: number[];
	needsReason: boolean;
	/** Câu lý do khi không thả được, hiện thẳng cho người dùng. */
	reason: string | null;
	/**
	 * Mã lỗi API sẽ trả nếu vẫn thả vào cột này; `null` khi thả được (bridge mục 2.1, 3.3a). Dùng để biết cột bị chặn vì
	 * luật việc cha, việc con hay vì sai người, không dò theo chữ của `reason`.
	 */
	code: TaskColumnRuleCode | null;
}

export type TaskColumnRuleCode = 'TASK_ACTION_NOT_ALLOWED' | 'TASK_STATUS_INVALID' | 'TASK_SUBTASKS_OPEN' | 'TASK_PARENT_CLOSED';

export interface TaskPermissions {
	edit: boolean;
	reassign: boolean;
	changeDue: boolean;
	cancel: boolean;
	manageChecklist: boolean;
	manageWatchers: boolean;
	addSubtask: boolean;
	comment: boolean;
	/** Người thực hiện không tự đổi hạn được thì hiện nút Xin dời hạn (bridge mục 25). Người duyệt phiếu dùng `changeDue`. */
	requestDue: boolean;
	/** Thêm file, link (khu File & link, ô bình luận): như `comment` nhưng việc đã huỷ thì false (09/12/2026). */
	attach: boolean;
	/** Gỡ được mọi file, link của việc (người giao, ADMIN). Người thêm luôn gỡ được mục của mình. */
	removeAttachments: boolean;
}

export interface TaskGroupRef {
	id: number;
	name: string;
}

export type TaskSprintStatus = 'PLANNED' | 'ACTIVE' | 'CLOSED';

export interface TaskSprintRef {
	id: number;
	name: string;
	status: TaskSprintStatus;
	statusLabel: string;
}

/** Đếm phụ thuộc trên dòng việc (bridge mục 12.1). `late`: có việc phải chờ đang trễ, hiện dấu đỏ. */
export interface TaskDependencySummary {
	blockers: number;
	blocking: number;
	late: boolean;
	/** Số hiệu việc phải chờ chưa xong (bridge mục 28): có thì hỏi lại trước khi bắt đầu, báo xong, nghiệm thu. */
	openBlockers: string[];
}

// ─── Quy trình tuỳ biến (bridge mục 34) ────────────────────────────────────────

/** Ai bấm được một bước chuyển. Nhãn tiếng Việt ở `actorLabels` của máy chủ hay `WORKFLOW_ACTOR_LABELS`. */
export type TaskTransitionActor =
	| 'ASSIGNEE'
	| 'REVIEWER'
	| 'ASSIGNER'
	| 'PROJECT_MANAGER'
	| 'DEPARTMENT_HEAD'
	| 'PROJECT_MEMBER'
	| 'ADMIN';

/** Trạng thái của quy trình mà người dùng thấy; `category` là nhóm (bằng `status` của việc), quyết màu. */
export interface TaskWorkflowStatusRef {
	id: number;
	name: string;
	category: TaskStatus;
	categoryLabel: string;
}

/** Một bước người xem bấm được ngay trên việc (menu ở nút trạng thái). */
export interface TaskTransitionOption {
	id: number;
	name: string;
	to: TaskWorkflowStatusRef;
	/** Bước đi từ bất kỳ trạng thái nào (ô "Bất kỳ"): chỉ để trong menu, không làm nút chính. */
	fromAny: boolean;
	/** Mở hộp hỏi lý do trước khi gửi. */
	needsReason: boolean;
	/** Hiện ô điểm chất lượng 1–5 (không bắt buộc). */
	needsScore: boolean;
}

export interface TaskListItem {
	id: number;
	code: string;
	title: string;
	/** Nhóm của trạng thái: KPI, báo cáo, lọc, màu. Chữ hiện cho người dùng lấy `workflowStatus.name`. */
	status: TaskStatus;
	/** Nhãn của nhóm. */
	statusLabel: string;
	/** Trạng thái theo quy trình của dự án (bridge mục 34.2). */
	workflowStatus: TaskWorkflowStatusRef;
	/** Quy trình của việc, để mở hộp Xem quy trình. */
	workflowId: number;
	/** Bước người xem bấm được ngay, theo thứ tự quy trình. */
	transitions: TaskTransitionOption[];
	/** Luật thả thẻ ở bảng của một dự án, khoá là id trạng thái quy trình (mọi trạng thái trừ trạng thái hiện tại). */
	statusRules: Record<string, TaskColumnRule>;
	priority: TaskPriority;
	priorityLabel: string;
	/** Null: chưa chấm điểm, tính là 0 khi cộng khối lượng. */
	points: number | null;
	source: TaskSource;
	sourceLabel: string;
	version: number;
	boardOrder: number;
	personalOrder: number | null;
	project: TaskProjectRef | null;
	parent: TaskParentRef | null;
	/** Lô 2: nhóm việc, đợt (null khi không có; dự án bật đợt mà `sprint` null là việc chờ xếp). */
	group: TaskGroupRef | null;
	sprint: TaskSprintRef | null;
	/** Khác null: việc sinh từ việc định kỳ. */
	recurrenceId: number | null;
	/** Số lần bị chuyển sang đợt sau khi đóng đợt. */
	sprintMoveCount: number;
	addedAfterSprintStart: boolean;
	dependencies: TaskDependencySummary;
	assigner: TaskPerson;
	assignee: TaskPerson;
	reviewer: TaskPerson;
	startDate: string | null;
	/** Null: việc không có hạn, không bao giờ quá hạn. */
	dueDate: string | null;
	originalDueDate: string | null;
	dueChangeCount: number;
	overdue: boolean;
	firstSubmittedAt: string | null;
	lastSubmittedAt: string | null;
	acceptedAt: string | null;
	qualityScore: number | null;
	returnCount: number;
	selfClosed: boolean;
	cancelledAt: string | null;
	cancelReason: string | null;
	subtasks: { total: number; done: number; points: number };
	checklist: { total: number; done: number };
	commentCount: number;
	attachmentCount: number;
	/** Giữ để tương thích (trợ lý AI); giao diện mới dùng `transitions`. */
	allowedActions: TaskAction[];
	/** Luật thả thẻ sang từng cột nhóm KHÁC cột hiện tại, cho bảng trộn nhiều dự án. */
	columnRules: Partial<Record<TaskStatus, TaskColumnRule>>;
	permissions: TaskPermissions;
	createdAt: string;
	updatedAt: string;
}

export interface TaskChecklistItem {
	id: number;
	content: string;
	isDone: boolean;
	doneAt: string | null;
	doneById: number | null;
	sortOrder: number;
}

export interface TaskAttachment {
	id: number;
	/** `LINK`: link dán vào (09/12/2026, bridge mục 4 "Link"); `fileName` là tên hiển thị, `size` 0. */
	kind: 'FILE' | 'LINK';
	/** Link đã chuẩn hoá; file là `null`. */
	linkUrl: string | null;
	fileName: string;
	mimeType: string;
	size: number;
	commentId: number | null;
	uploadedBy: TaskPerson;
	createdAt: string;
}

export interface TaskDueChange {
	/** Null khi việc chưa có hạn trước lần đặt này. */
	oldDueDate: string | null;
	newDueDate: string;
	reason: string;
	changedBy: TaskPerson;
	createdAt: string;
}

export interface TaskDetail extends TaskListItem {
	description: string | null;
	watchers: TaskPerson[];
	checklistItems: TaskChecklistItem[];
	attachments: TaskAttachment[];
	dueChanges: TaskDueChange[];
	children: TaskListItem[];
	/** Việc này phải chờ (việc trước). */
	blockers: TaskDependency[];
	/** Việc đang chờ việc này (việc sau). */
	blocking: TaskDependency[];
	/**
	 * Câu cảnh báo không chặn sau thao tác, VD việc phải chờ chưa xong, hay việc cha tự về Đang làm khi thêm hoặc mở lại
	 * việc con (bridge mục 3.3a). Từ 08/12/2026 báo xong khi còn việc con là lỗi 409, không còn là cảnh báo.
	 */
	warning: string | null;
	/** Phiếu xin dời hạn đang chờ (bridge mục 25.3). */
	pendingDueRequest: TaskDueRequest | null;
	/** Lần trả lại hoặc mở lại gần nhất, hiện ở đầu việc (bridge mục 28). */
	lastReturn: TaskLastReturn | null;
	/**
	 * Việc giao từ Nhắn tin (25/12/2026): null là việc tạo ở module Công việc. Có object mà `conversationId` null là việc giao
	 * từ Nhắn tin nhưng người xem không ở cuộc đó hay không thấy tin. Tùy chọn vì máy chủ cũ chưa trả trường này.
	 */
	chatOrigin?: TaskChatOrigin | null;
}

/** Nguồn Nhắn tin của một việc: cuộc và `seq` của thẻ việc; `conversationTitle` chỉ có ở nhóm. */
export interface TaskChatOrigin {
	conversationId: number | null;
	messageSeq: number | null;
	conversationType: 'GROUP' | 'DIRECT' | null;
	conversationTitle: string | null;
}

export interface TaskDueRequest {
	id: number;
	requestedBy: TaskPerson;
	oldDueDate: string | null;
	proposedDueDate: string;
	reason: string;
	createdAt: string;
}

export interface TaskLastReturn {
	reason: string;
	/** `true`: mở lại việc đã hoàn thành, không phải trả lại khi nghiệm thu. */
	reopened: boolean;
	at: string;
	by: TaskPerson | null;
}

/** `GET /v1/tasks/department-summary` (bridge mục 26). */
export interface TaskPersonLoad {
	employee: TaskPerson;
	todo: number;
	inProgress: number;
	inReview: number;
	/** Việc đã nghiệm thu hay tự đóng từ `doneSince`. */
	done: number;
	overdue: number;
	/** Tổng điểm việc đang mở; việc chưa có điểm tính 0. */
	openPoints: number;
	/** Điểm theo trạng thái, Xong tính như `done`. */
	points: { todo: number; inProgress: number; inReview: number; done: number };
}

export interface TaskDepartmentSummary {
	department: { id: number; name: string };
	/** Ngày đầu khoảng đếm cột Xong (`YYYY-MM-DD`, ngày 1 tháng hiện tại). */
	doneSince: string;
	people: TaskPersonLoad[];
}

/** Một đầu của phụ thuộc trong chi tiết việc. Không xem được thì `title` null, `visible` false. */
export interface TaskDependency {
	id: number;
	code: string;
	title: string | null;
	status: TaskStatus;
	statusLabel: string;
	startDate: string | null;
	dueDate: string | null;
	visible: boolean;
	late: boolean;
}

export interface TaskBoardColumn {
	/** Nhóm của cột. */
	status: TaskStatus;
	/** Bảng của một dự án: tên trạng thái. Bảng trộn: nhãn nhóm. */
	label: string;
	/** Bảng của một dự án: mỗi cột là một trạng thái quy trình. Bảng trộn nhiều dự án: `null`, cột là nhóm. */
	workflowStatus: TaskWorkflowStatusRef | null;
	/** Tổng thật của cột; `tasks` tối đa 50 thẻ. */
	total: number;
	tasks: TaskListItem[];
}

export interface TaskBoard {
	columns: TaskBoardColumn[];
}

export interface TaskListQuery {
	view?: TaskView;
	projectId?: number;
	departmentId?: number;
	/** Danh sách id cách nhau dấu phẩy. */
	assigneeIds?: string;
	assignerIds?: string;
	/** Danh sách mã cách nhau dấu phẩy. */
	status?: string;
	priority?: string;
	/**
	 * Một hay nhiều hạn cách nhau dấu phẩy (`overdue,today`, bridge mục 38), khớp một trong số đó; `range` đứng riêng kèm
	 * `dueFrom`, `dueTo`.
	 */
	due?: TaskDueFilter | string;
	dueFrom?: string;
	dueTo?: string;
	topLevel?: boolean;
	parentId?: number;
	q?: string;
	sort?: TaskSort;
	page?: number;
	limit?: number;
	includeCancelled?: boolean;
	/** Một giai đoạn (cũ). Thanh lọc gửi `groupIds`. */
	groupId?: number;
	/** Nhiều id giai đoạn cách nhau dấu phẩy, khớp một trong số đó (bridge mục 38, tối đa 50). */
	groupIds?: string;
	/** Một đợt (cũ; thẻ Việc chờ xếp và Đợt vẫn dùng). Thanh lọc gửi `sprintIds`. */
	sprintId?: number;
	/** Nhiều id đợt cách nhau dấu phẩy; kèm `backlog=true` là đợt đã chọn HOẶC việc chờ xếp (bridge mục 38). */
	sprintIds?: string;
	recurrenceId?: number;
	/** Việc chờ xếp của dự án bật đợt (dùng kèm `projectId`). */
	backlog?: boolean;
	/**
	 * Lọc điểm kiểu JQL: một hoặc nhiều điều kiện cách dấu phẩy, mỗi điều kiện là toán tử `=`, `!=`, `>`,
	 * `>=`, `<`, `<=` kèm số, ghép bằng VÀ. Việc chưa có điểm tính là 0. VD `>=3`, `>=2,<=5`, `=0`.
	 */
	points?: string;
	/**
	 * Danh sách dạng cây (bridge mục 36.1): chỉ khi xem một dự án (`projectId`, `view` trống hoặc `project`), trả việc cấp trên
	 * kèm việc con khớp bộ lọc. Không dùng kèm `parentId`. Dùng qua `service.listTree`.
	 */
	tree?: boolean;
}

/**
 * Một dòng của danh sách dạng cây (`TaskTreeItemDto`, bridge mục 36.1): việc cấp trên, thêm việc con khớp bộ lọc nhắm việc
 * (người, trạng thái, hạn, ưu tiên, điểm, tìm chữ). Không có bộ lọc như vậy thì `treeMatch` luôn `true`, `matchedChildren` rỗng.
 */
export interface TaskTreeItem extends TaskListItem {
	/** Chính việc này khớp bộ lọc nhắm việc; `false`: chỉ hiện vì có việc con khớp, giao diện làm mờ. */
	treeMatch: boolean;
	/** Việc con khớp, cùng thứ tự với danh sách, tối đa 50. */
	matchedChildren: TaskListItem[];
	/** Tổng số việc con khớp (có thể hơn 50). */
	matchedChildrenTotal: number;
}

export interface CreateTaskBody {
	title: string;
	assigneeId: number;
	dueDate?: string;
	/** Bỏ trống là chưa chấm điểm. */
	points?: number;
	reviewerId?: number;
	priority?: TaskPriority;
	startDate?: string;
	description?: string;
	projectId?: number;
	parentId?: number;
	watcherIds?: number[];
	checklist?: string[];
	groupId?: number;
	sprintId?: number;
}

export interface UpdateTaskBody {
	version: number;
	title?: string;
	description?: string;
	priority?: TaskPriority;
	/** `null` bỏ điểm (chưa chấm điểm). */
	points?: number | null;
	startDate?: string;
	assigneeId?: number;
	/** Lý do khi đổi `assigneeId` (tối đa 500), ghi lịch sử và gửi người bị đổi đi. */
	reason?: string;
	reviewerId?: number;
	/** `null` bỏ nhóm. */
	groupId?: number | null;
	/** `null` đưa về việc chờ xếp. */
	sprintId?: number | null;
}

export interface TransitionTaskBody {
	/** Bước của quy trình (id trong `transitions` của việc). Giao diện mới gửi cái này. */
	transitionId?: number;
	/** Thao tác cũ, còn nhận để tương thích; máy chủ bỏ qua khi có `transitionId`. */
	action?: TaskAction;
	version: number;
	reason?: string;
	qualityScore?: number;
}

export interface MoveTaskBody {
	/** Cột nhóm đích ở bảng trộn nhiều dự án. */
	status?: TaskStatus;
	/** Cột trạng thái đích ở bảng của một dự án. */
	workflowStatusId?: number;
	/** Bước đã chọn khi có nhiều bước sang cùng cột (409 `TASK_TRANSITION_AMBIGUOUS`). */
	transitionId?: number;
	beforeId?: number;
	afterId?: number;
	version: number;
	board?: 'my' | 'shared';
	reason?: string;
	qualityScore?: number;
}

export interface ChangeDueBody {
	dueDate: string;
	/** Không bắt buộc khi việc chưa có hạn (đặt hạn lần đầu, bridge mục 25). */
	reason?: string;
	version: number;
}

export interface CreateDueRequestBody {
	dueDate: string;
	reason: string;
}

export interface TaskComment {
	id: number;
	taskId: number;
	author: TaskPerson;
	/** HTML từ Tiptap, null khi đã xoá. Hiển thị qua DOMPurify. */
	body: string | null;
	mentionIds: number[];
	editedAt: string | null;
	createdAt: string;
	deleted: boolean;
	attachments: TaskAttachment[];
	canEdit: boolean;
}

export type TaskEventType =
	| 'CREATED'
	| 'STATUS_CHANGED'
	| 'SUBMITTED'
	| 'ACCEPTED'
	| 'RETURNED'
	| 'REOPENED'
	| 'CANCELLED'
	| 'ASSIGNEE_CHANGED'
	| 'REVIEWER_CHANGED'
	| 'DUE_CHANGED'
	| 'FIELD_CHANGED'
	| 'SPRINT_CHANGED'
	| 'GROUP_CHANGED'
	| 'DEPENDENCY_ADDED'
	| 'DEPENDENCY_REMOVED'
	| 'ATTACHMENT_ADDED'
	| 'ATTACHMENT_REMOVED'
	| 'WITHDRAWN'
	| 'DUE_REQUESTED'
	| 'DUE_REQUEST_DECIDED';

export interface TaskEvent {
	id: number;
	type: TaskEventType;
	typeLabel: string;
	actor: TaskPerson | null;
	fromStatus: TaskStatus | null;
	fromStatusLabel: string | null;
	toStatus: TaskStatus | null;
	toStatusLabel: string | null;
	/** Tên trạng thái quy trình lúc đổi (việc cũ là nhãn nhóm). Dòng thời gian hiện "TESTING → RE-OPEN". */
	fromName?: string | null;
	toName?: string | null;
	/** Tên bước đã bấm; null với lần đổi cũ hay do hệ thống. */
	transitionName?: string | null;
	payload: Record<string, unknown> | null;
	createdAt: string;
}

/** Một liên kết với issue khác trong `payload.jira.links` (bridge 37.2); `phrase` đã dịch ("chặn", "liên quan tới"…). */
export interface TaskJiraIssueLink {
	phrase: string;
	key: string;
	summary: string | null;
	url: string | null;
}

/**
 * `payload.jira` của dòng `CREATED` ở việc nhập từ Jira từ 23/12/2026 (bridge 37.2). Mọi chữ là chữ thô của Jira: hiện bằng
 * nội suy, không `v-html`.
 */
export interface TaskJiraCreatedInfo {
	url: string | null;
	type: string | null;
	labels: string[];
	timeSpent: number | null;
	timeSpentText: string | null;
	/** null khi bản xuất chỉ có số liên kết, xem `linkCount`. */
	links: TaskJiraIssueLink[] | null;
	linkCount: number;
	/** Điểm trên Jira khi HRM đã làm tròn sang thang 1, 2, 3, 5, 8; null khi giữ nguyên. */
	originalPoints: number | null;
	/** Tiêu đề đầy đủ khi tiêu đề việc bị cắt ở 300 ký tự. */
	fullTitle: string | null;
	descriptionCut: boolean;
	attachmentCount: number;
}

/** Payload dòng `CREATED` của việc nhập từ Jira. Việc nhập trước 23/12/2026 không có `jira`. */
export interface TaskJiraCreatedPayload {
	source: 'jira';
	jiraKey: string;
	jiraId?: string;
	code?: string;
	jiraStatus?: string;
	toName?: string;
	jira?: TaskJiraCreatedInfo;
}

export interface TaskActivityItem {
	kind: 'comment' | 'event';
	at: string;
	comment?: TaskComment;
	event?: TaskEvent;
}

export type TaskActivityKind = 'all' | 'comments' | 'history';

export interface MentionCandidate {
	id: number;
	fullName: string;
	avatarUrl: string | null;
	departmentName: string | null;
	/** False: người này không xem được việc nên sẽ không nhận thông báo. */
	canView: boolean;
}

export interface TaskSignedUrl {
	url: string;
	expiresIn: number;
}

/** `GET /v1/tasks/scope`: phạm vi xem của người gọi. */
export interface TaskScope {
	/** ADMIN, Giám đốc: xem mọi việc, chọn được mọi phòng ở Việc của phòng. */
	seesAllTasks: boolean;
	/** Phòng người gọi đang làm trưởng phòng. */
	managedDepartments: Array<{ id: number; name: string }>;
}

// ─── Dự án ─────────────────────────────────────────────────────────────────────

export interface TaskProject {
	id: number;
	code: string;
	name: string;
	description: string | null;
	department: { id: number; name: string } | null;
	status: TaskProjectStatus;
	statusLabel: string;
	/** Loại hình, gõ tự do (sửa 01/12/2026). */
	category: string | null;
	/** `YYYY-MM-DD`, không bắt buộc. */
	startDate: string | null;
	endDate: string | null;
	/** Đang chạy mà đã qua hạn chót. */
	overdue: boolean;
	/** Tiến độ theo điểm; có giai đoạn đặt trọng số thì là trung bình theo trọng số. */
	progress: { percent: number; taskTotal: number; taskDone: number };
	/** Quản lý dự án (tối đa 5). */
	managers: TaskPerson[];
	createdBy: TaskPerson;
	closedAt: string | null;
	memberCount: number;
	openTaskCount: number;
	myRole: TaskProjectRole | null;
	myRoleLabel: string | null;
	canManage: boolean;
	/** Người xem không là thành viên mà là trưởng phòng của một thành viên: xem chỉ đọc (bridge mục 24). */
	viaDepartment: boolean;
	createdAt: string;
	/** Lô 2: dự án bật đợt và việc chờ xếp. */
	useSprints: boolean;
	/** Dự án mẫu (D-Q4): không vào báo cáo, người tạo xoá được. */
	isSample: boolean;
	/** Giới hạn số thẻ mỗi cột, chỉ để cảnh báo. */
	wipLimits: TaskWipLimits | null;
	/** Quy trình của dự án (bridge mục 34.5). */
	workflow: TaskProjectWorkflowRef;
	/**
	 * Mốc bắt đầu tạm dừng nhắc hạn (ISO), null là nhắc bình thường (bridge mục 12.4, 22/12/2026). Khi có cờ, cron 08:00
	 * không báo đến hạn, quá hạn, nghiệm thu chậm cho việc của dự án; hạn việc giữ nguyên.
	 */
	remindersPausedAt: string | null;
}

export interface TaskProjectWorkflowRef {
	id: number;
	name: string;
	/** Quy trình mặc định "Cơ bản". */
	isDefault: boolean;
}

/** Khoá là id trạng thái quy trình của dự án (`{ "13": 5 }`, từ 11/12/2026; trước là mã nhóm). */
export type TaskWipLimits = Record<string, number>;

export interface TaskProjectMember {
	employee: TaskPerson;
	departmentName: string | null;
	role: TaskProjectRole;
	roleLabel: string;
	inactive: boolean;
	addedAt: string;
}

export interface TaskProjectDetail extends TaskProject {
	members: TaskProjectMember[];
	taskCounts: Record<TaskStatus, number>;
}

export interface CreateTaskProjectBody {
	code: string;
	name: string;
	description?: string;
	departmentId?: number;
	category?: string;
	startDate?: string;
	endDate?: string;
	members?: Array<{ employeeId: number; role?: TaskProjectRole }>;
	/** Trống là quy trình "Cơ bản". */
	workflowId?: number;
}

// ─── Quy trình: danh sách, chi tiết, lưu sơ đồ (bridge mục 34.5) ───────────────

export interface TaskWorkflowSummary {
	id: number;
	name: string;
	description: string | null;
	isDefault: boolean;
	archivedAt: string | null;
	projectCount: number;
	statusCount: number;
	transitionCount: number;
	updatedAt: string;
}

export interface TaskWorkflowList {
	items: TaskWorkflowSummary[];
	/** Người xem có quyền `task-workflow:manage` (hoặc ADMIN). */
	canManage: boolean;
}

export interface TaskWorkflowStatus extends TaskWorkflowStatusRef {
	isInitial: boolean;
	/** Thứ tự cột trên bảng việc. */
	sortOrder: number;
	posX: number;
	posY: number;
	/** Số việc đang ở trạng thái này (mọi dự án dùng quy trình). */
	taskCount: number;
}

export interface TaskWorkflowTransition {
	id: number;
	name: string;
	fromAny: boolean;
	fromStatusIds: number[];
	toStatusId: number;
	actors: TaskTransitionActor[];
	actorLabels: string[];
	requireReason: boolean;
	onlySelfTask: boolean;
}

export interface TaskWorkflowProjectRef {
	id: number;
	code: string;
	name: string;
	status: TaskProjectStatus;
	statusLabel: string;
}

export interface TaskWorkflowDetail {
	id: number;
	name: string;
	description: string | null;
	isDefault: boolean;
	/** Gửi lại khi lưu; lệch thì 409 `TASK_WORKFLOW_VERSION_CONFLICT`. */
	version: number;
	archivedAt: string | null;
	statuses: TaskWorkflowStatus[];
	transitions: TaskWorkflowTransition[];
	/** Dự án đang dùng mà người xem thấy được. */
	projects: TaskWorkflowProjectRef[];
	/** Tổng số dự án đang dùng, kể cả dự án người xem không thấy. */
	projectCount: number;
	canManage: boolean;
	updatedAt?: string;
}

export interface WorkflowStatusInput {
	/** Trạng thái đã có; trống là trạng thái mới. */
	id?: number;
	/** Mã tạm trong lần lưu, bước chuyển trỏ bằng mã này. */
	key: string;
	name: string;
	category: TaskStatus;
	posX: number;
	posY: number;
}

export interface WorkflowTransitionInput {
	name: string;
	fromAny: boolean;
	fromKeys: string[];
	toKey: string;
	actors: TaskTransitionActor[];
	requireReason?: boolean;
	onlySelfTask?: boolean;
}

export interface SaveTaskWorkflowBody {
	version: number;
	name: string;
	description?: string;
	/** Thứ tự trong mảng là thứ tự cột trên bảng việc. */
	statuses: WorkflowStatusInput[];
	transitions: WorkflowTransitionInput[];
	initialStatusKey: string;
	/** Nơi dời việc của trạng thái bị xoá, phải cùng nhóm. */
	statusMoves?: Array<{ fromStatusId: number; toKey: string }>;
}

export interface ChangeProjectWorkflowBody {
	workflowId: number;
	/** Mỗi trạng thái cũ đang có việc một dòng, sang trạng thái cùng nhóm của quy trình mới. */
	statusMap: Array<{ fromStatusId: number; toStatusId: number }>;
}

/** Sự kiện `task.workflow.changed` của kênh `/tasks`: bảng, khung việc tải lại. */
export interface TaskWorkflowChangedEvent {
	workflowId: number;
	projectId: number | null;
}

export interface UpdateTaskProjectBody {
	name?: string;
	description?: string;
	departmentId?: number | null;
	/** Chuỗi rỗng để bỏ. */
	category?: string;
	/** null để bỏ. */
	startDate?: string | null;
	endDate?: string | null;
	useSprints?: boolean;
	wipLimits?: TaskWipLimits | null;
	/** true tạm dừng nhắc hạn (đang tạm dừng thì giữ mốc cũ), false nhắc lại. Chỉ quản lý dự án và ADMIN. */
	remindersPaused?: boolean;
}

/** Bốn thẻ đếm đầu danh sách dự án (`GET /task-projects/summary`). */
export interface TaskProjectSummary {
	total: number;
	active: number;
	onHold: number;
	closed: number;
	/** Đang chạy mà đã qua hạn chót (nằm trong `active`). */
	overdue: number;
}

// ─── Giai đoạn (trước gọi là nhóm việc), đợt ───────────────────────────────────

export type TaskPhaseState = 'NOT_STARTED' | 'IN_PROGRESS' | 'DONE' | 'OVERDUE';

export interface TaskGroup {
	id: number;
	projectId: number;
	name: string;
	sortOrder: number;
	archived: boolean;
	/** `YYYY-MM-DD` (sửa 01/12/2026). */
	startDate: string | null;
	endDate: string | null;
	/** Trọng số (%) trong tiến độ dự án; null tính 0. */
	weight: number | null;
	/** Tiến độ theo điểm (việc chưa có điểm tính 1), 0–100. */
	percent: number;
	state: TaskPhaseState;
	stateLabel: string;
	/** Chỉ đếm việc cấp trên chưa huỷ. */
	taskCount: number;
	doneCount: number;
	points: number;
}

export interface TaskSprint {
	id: number;
	projectId: number;
	name: string;
	goal: string | null;
	startDate: string;
	endDate: string;
	status: TaskSprintStatus;
	statusLabel: string;
	startedAt: string | null;
	closedAt: string | null;
	taskCounts: Record<TaskStatus, number>;
	points: Record<TaskStatus, number>;
	/** Không tính việc huỷ. */
	totalPoints: number;
}

export interface TaskSprintBody {
	name: string;
	goal?: string;
	startDate: string;
	endDate: string;
}

export type TaskSprintMoveTo = 'next' | 'new' | 'backlog';

export interface TaskSprintCloseResult {
	sprint: TaskSprint;
	movedTo: TaskSprint | null;
	moved: string[];
}

// ─── Lô 2: việc định kỳ ────────────────────────────────────────────────────────

export type TaskRecurrenceFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

export interface TaskRecurrencePerson extends TaskPerson {
	inactive: boolean;
}

export interface TaskRecurrence {
	id: number;
	title: string;
	description: string | null;
	project: TaskProjectRef | null;
	assigner: TaskRecurrencePerson;
	assignee: TaskRecurrencePerson;
	reviewer: TaskRecurrencePerson;
	priority: TaskPriority;
	priorityLabel: string;
	points: number;
	watcherIds: number[];
	checklist: string[];
	frequency: TaskRecurrenceFrequency;
	frequencyLabel: string;
	interval: number;
	/** 1 thứ Hai … 7 Chủ nhật. */
	weekdays: number[];
	dayOfMonth: number | null;
	monthOfPeriod: number | null;
	leadDays: number;
	startDate: string;
	endDate: string | null;
	/** Hạn lần sinh kế. */
	nextDueDate: string | null;
	/** Ngày việc kế xuất hiện. */
	nextAppearDate: string | null;
	lastDueDate: string | null;
	isActive: boolean;
	/** Lý do hệ thống tự dừng; null khi người dùng dừng. */
	pausedReason: string | null;
	/** Tối đa 5 hạn sắp tới, rỗng khi đã dừng. */
	upcoming: string[];
	taskCount: number;
	canManage: boolean;
	createdAt: string;
}

export interface TaskRecurrenceBody {
	title: string;
	description?: string;
	projectId?: number;
	assigneeId: number;
	reviewerId?: number;
	priority?: TaskPriority;
	points: number;
	watcherIds?: number[];
	checklist?: string[];
	frequency: TaskRecurrenceFrequency;
	interval?: number;
	weekdays?: number[];
	dayOfMonth?: number;
	monthOfPeriod?: number;
	leadDays?: number;
	startDate: string;
	endDate?: string | null;
}

// ─── Lô 2: biểu đồ tiến độ, lịch ──────────────────────────────────────────────

export interface TaskTimelineLink {
	blockerId: number;
	blockedId: number;
	late: boolean;
}

export interface TaskTimeline {
	from: string;
	to: string;
	tasks: TaskListItem[];
	links: TaskTimelineLink[];
	/** Còn quá 500 việc: gợi ý lọc hẹp hơn. */
	truncated: boolean;
}

export interface TaskCalendar {
	from: string;
	to: string;
	tasks: TaskListItem[];
	truncated: boolean;
}

// ─── Lô 2: báo cáo ─────────────────────────────────────────────────────────────

export type TaskProgressMetric =
	| 'assigned'
	| 'cancelled'
	| 'done'
	| 'onTimeOriginal'
	| 'onTimeCurrent'
	| 'noDue'
	| 'overdueOpen'
	| 'returned'
	| 'points'
	| 'quality';

export interface TaskReportPerson extends TaskPerson {
	employeeCode: string | null;
	departmentName: string | null;
	inactive: boolean;
}

export interface TaskProgressCounts {
	/** Gồm cả việc tự giao (sửa 01/12/2026). */
	assigned: number;
	cancelled: number;
	done: number;
	onTimeOriginal: number;
	onTimeCurrent: number;
	/**
	 * Sau UAT 27/11/2026 (bridge tasks mục 31): việc tính tỷ lệ mà chưa có hạn; không tính đúng hạn, không vào mẫu số
	 * tỷ lệ đúng hạn. BE cũ không có.
	 */
	noDue?: number;
	overdueOpen: number;
	returned: number;
	/** Khối lượng: điểm việc nghiệm thu trong khoảng. */
	points: number;
	/** Điểm việc được giao trừ huỷ, mọi trạng thái (biểu đồ điểm theo người, sửa 01/12/2026). BE cũ không có. */
	assignedPoints?: number;
	quality: number | null;
	qualityCount: number;
	onTimeOriginalPct: number | null;
	onTimeCurrentPct: number | null;
	donePct: number | null;
}

export interface TaskProgressReport {
	from: string;
	to: string;
	scope: { departmentNames: string[]; projectId: number | null; projectName: string | null };
	rows: Array<{ person: TaskReportPerson; counts: TaskProgressCounts }>;
	total: TaskProgressCounts;
	/** Việc ở ô Được giao của dòng Tổng theo trạng thái hiện tại; cộng lại bằng `total.assigned`. Máy chủ cũ không có. */
	statusCounts?: Record<TaskStatus, number>;
}

export interface TaskReportQuery {
	from?: string;
	to?: string;
	departmentId?: number;
	projectId?: number;
	groupId?: number;
	assigneeIds?: string;
}

export interface TaskOverdueItem extends TaskListItem {
	daysOverdue: number;
}

export interface TaskProjectOverview {
	project: TaskProject;
	statusCounts: Record<TaskStatus, number>;
	overdue: number;
	groups: TaskGroup[];
	byAssignee: Array<{ person: TaskReportPerson; open: number; overdue: number }>;
	activeSprint: TaskSprint | null;
}

/** Bản rút gọn trong `error.details.task` của 409 `TASK_VERSION_CONFLICT`, `TASK_STATUS_INVALID`. */
export interface TaskConflictSnapshot {
	id: number;
	code: string;
	version: number;
	status: TaskStatus;
	statusLabel: string;
	/** Trạng thái quy trình hiện tại (bridge mục 34.3). */
	workflowStatusId?: number;
	dueDate: string | null;
	assigneeId: number;
	reviewerId: number;
	boardOrder: number;
	updatedAt: string;
}

/** Sự kiện kênh `/tasks` (`docs/realtime-websocket.md` mục 2.3). */
export interface TaskChangedEvent {
	id: number;
	code: string;
	version: number;
	kind:
		| 'created'
		| 'updated'
		| 'status'
		| 'due'
		| 'moved'
		| 'checklist'
		| 'watchers'
		| 'attachment'
		| 'cancelled'
		| 'dependency'
		| 'sprint';
}

export interface TaskCommentEvent {
	taskId: number;
	code: string;
}

// ─── Nhập từ Jira (bridge mục 35, openapi `/v1/task-jira-imports*`) ─────────────

/** `FETCHING` Đang đọc từ Jira · `READY` Chờ đối chiếu · `IMPORTING` Đang ghi · `DONE` · `FAILED` · `CANCELLED`. */
export type TaskJiraImportStatus = 'FETCHING' | 'READY' | 'IMPORTING' | 'DONE' | 'FAILED' | 'CANCELLED';

export interface JiraImportPersonRef {
	id: number;
	fullName: string;
}

export interface JiraImportProjectRef {
	id: number;
	code: string;
	name: string;
}

export interface JiraImportCounts {
	/** Mọi issue của project, kể cả Epic. */
	issues: number;
	/** Epic, thành giai đoạn. */
	epics: number;
	/** Issue thành việc, KỂ CẢ việc con. */
	tasks: number;
	subtasks: number;
	comments: number;
	/** File đính kèm, giữ link về Jira. */
	attachments: number;
	sprints: number;
	/** Việc có điểm ngoài thang 1, 2, 3, 5, 8 sẽ làm tròn lên. */
	roundedPoints: number;
	/** Việc chưa giao trên Jira, giao cho người tạo issue. */
	unassigned: number;
}

export interface JiraImportStatusRow {
	name: string;
	/** Nhóm trạng thái của Jira: `new`, `indeterminate`, `done`. */
	jiraCategory: string | null;
	count: number;
	/** Tên trạng thái HRM gợi ý; `null` là không gợi ý được (web để trống, bắt chọn). */
	suggested: string | null;
}

export interface JiraImportPersonRow {
	accountId: string;
	displayName: string;
	asAssignee: number;
	asReporter: number;
	asCommenter: number;
	/** Nhân viên trùng họ tên (bỏ dấu), chỉ khi đúng một người. */
	suggestedEmployeeId: number | null;
}

export type JiraImportTypeLevel = 'EPIC' | 'TASK' | 'SUBTASK';

export interface JiraImportTypeRow {
	/** Tên loại issue trên Jira (Bug, Story, Sub-task…): dữ liệu của Jira, hiện nguyên. */
	name: string;
	level: JiraImportTypeLevel;
	levelLabel: string;
	count: number;
}

export interface JiraImportGroupRow {
	key: string;
	name: string;
	startDate: string | null;
	endDate: string | null;
	taskCount: number;
}

export interface JiraImportSprintRow {
	name: string;
	startDate: string;
	endDate: string;
	status: TaskSprintStatus;
	statusLabel: string;
	datesFromIssues: boolean;
	issueCount: number;
}

export interface JiraImportWorkflowStatus {
	name: string;
	category: TaskStatus;
	categoryLabel: string;
}

export interface JiraImportWorkflow {
	name: string;
	exists: boolean;
	/** Quy trình đã có mà không dùng được (đã cất, thiếu trạng thái); xác nhận sẽ lỗi. */
	problem: string | null;
	/** Mười trạng thái đích để chọn khi ghép. */
	statuses: JiraImportWorkflowStatus[];
}

/** Bản đối chiếu, có từ `READY`, chỉ ở chi tiết. */
export interface TaskJiraImportSummary {
	projectKey: string;
	projectName: string | null;
	siteUrl: string;
	counts: JiraImportCounts;
	statuses: JiraImportStatusRow[];
	people: JiraImportPersonRow[];
	types: JiraImportTypeRow[];
	groups: JiraImportGroupRow[];
	sprints: JiraImportSprintRow[];
	/** Tối đa 100 dòng, dòng cuối đếm phần còn lại. */
	warnings: string[];
	/** Có dòng nào thì không xác nhận được (`JIRA_IMPORT_BLOCKED`). */
	blockers: string[];
	workflow: JiraImportWorkflow;
	/** Số hiệu việc tạo mới đầu tiên sau khi nhập, ví dụ `CMS-164`. */
	nextTaskCode: string;
}

export interface TaskJiraImportMapping {
	statusMap: Record<string, string>;
	people: Record<string, number>;
	managerId: number;
	projectName: string;
	typePrefixes: Record<string, string>;
	pauseReminders: boolean;
}

export interface TaskJiraImportResult {
	projectId: number;
	projectCode: string;
	workflowId: number;
	workflowCreated: boolean;
	tasks: number;
	subtasks: number;
	groups: number;
	sprints: number;
	comments: number;
	members: number;
	/** Bộ đếm số hiệu sau khi nhập. */
	maxNumber: number;
	/** Số mục File & link tạo lúc nhập (bridge mục 37.3); lượt nhập trước 23/12/2026 không có. */
	links?: number;
	/** Có khi dự án đã bị xoá để nhập lại (bridge mục 35.8). */
	projectDeleted?: JiraImportProjectDeleted;
}

/** Dự án của lượt nhập đã bị xoá để nhập lại (bridge mục 35.8): lúc nào, ai xoá, bao nhiêu việc. */
export interface JiraImportProjectDeleted {
	at: string;
	byId: number;
	byName: string;
	tasks: number;
}

/**
 * `GET /v1/task-jira-imports/:id/project-usage` (bridge mục 35.8): những gì mất khi xoá dự án của lượt. `tasks` gồm cả
 * việc con; các số `…After` là thứ làm trên HRM sau `importedAt`; `outsideDependencies` là phụ thuộc sang dự án khác.
 */
export interface JiraImportProjectUsage {
	project: JiraImportProjectRef;
	importedAt: string;
	tasks: number;
	subtasks: number;
	comments: number;
	files: number;
	links: number;
	recurrences: number;
	tasksAfter: number;
	commentsAfter: number;
	changesAfter: number;
	outsideDependencies: number;
}

/** Một dòng lịch sử (`GET /v1/task-jira-imports`): không có `summary`, `mapping`, `result`. */
export interface TaskJiraImportListItem {
	id: number;
	siteUrl: string;
	projectKey: string;
	projectName: string | null;
	status: TaskJiraImportStatus;
	statusLabel: string;
	/** Đang đọc: số issue đã đọc; đang ghi: số việc đã ghi. */
	progress: number;
	/** Tổng để tính phần trăm; `null` khi Jira chưa cho biết. */
	total: number | null;
	errorCode: string | null;
	errorMessage: string | null;
	/** Dự án đã tạo khi `DONE`; null khi dự án đã bị xoá để nhập lại (xem `projectDeleted`). */
	project: JiraImportProjectRef | null;
	/** Dự án của lượt đã bị xoá để nhập lại (bridge mục 35.8); có ở cả danh sách lịch sử. */
	projectDeleted?: JiraImportProjectDeleted | null;
	createdBy: JiraImportPersonRef;
	confirmedBy: JiraImportPersonRef | null;
	createdAt: string;
	updatedAt: string;
	finishedAt: string | null;
	counts: JiraImportCounts | null;
}

/**
 * Chi tiết một lượt nhập (`GET /v1/task-jira-imports/:id`, và phản hồi của POST, confirm, cancel). Ba trường cuối
 * openapi để không bắt buộc: `summary` có từ `READY`, `mapping` sau khi xác nhận, `result` khi `DONE`.
 */
export interface TaskJiraImport extends TaskJiraImportListItem {
	summary?: TaskJiraImportSummary | null;
	mapping?: TaskJiraImportMapping | null;
	result?: TaskJiraImportResult | null;
}

/** Body `POST /v1/task-jira-imports`. Mã API chỉ đi trong đúng request này, không lưu ở đâu. */
export interface StartTaskJiraImportBody {
	url: string;
	email: string;
	token: string;
}

/** Body `POST /v1/task-jira-imports/:id/confirm` (bridge mục 35.4). */
export interface ConfirmTaskJiraImportBody {
	statusMap: Record<string, string>;
	people: Record<string, number>;
	managerId: number;
	projectName?: string;
	typePrefixes?: Record<string, string>;
	pauseReminders?: boolean;
}

/** `error.details` của 400 `JIRA_IMPORT_MAPPING_INCOMPLETE`. */
export interface JiraImportMappingProblems {
	missingStatuses: string[];
	unknownTargets: Array<{ jiraStatus: string; value: string }>;
	missingPeople: Array<{ accountId: string; displayName: string }>;
	unknownEmployees: Array<{ accountId: string; displayName: string; employeeId: number }>;
	manager: 'NOT_FOUND' | 'NOT_ACTIVE' | null;
	problems: string[];
}
