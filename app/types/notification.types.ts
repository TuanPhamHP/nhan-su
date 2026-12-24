export type NotificationCategory = 'EVENT' | 'ATTENDANCE' | 'LEAVE' | 'REQUEST' | 'TASK';

export type NotificationActionType = 'NAVIGATE_ONLY' | 'APPROVE_REJECT' | null;

export type NotificationType =
	| 'CHECK_IN'
	| 'CHECK_OUT'
	| 'LATE'
	| 'ABSENT'
	| 'MISSING_CHECKOUT'
	| 'CHECKIN_REMINDER'
	| 'CHECKOUT_REMINDER'
	| 'LEAVE_CREATED'
	| 'LEAVE_APPROVED'
	| 'LEAVE_REJECTED'
	| 'LEAVE_CANCELLED'
	| 'LEAVE_AUTO_CANCELLED'
	| 'OT_CREATED'
	| 'OT_APPROVED'
	| 'OT_REJECTED'
	| 'OT_CANCELLED'
	| 'OT_AUTO_CANCELLED'
	| 'VIOLATION_CREATED'
	| 'VIOLATION_APPROVED'
	| 'VIOLATION_REJECTED'
	| 'ONLINE_WORK_CREATED'
	| 'ONLINE_WORK_APPROVED'
	| 'ONLINE_WORK_REJECTED'
	| 'ONLINE_WORK_CANCELLED'
	| 'ONLINE_WORK_COMPLETED'
	| 'MAKEUP_CREATED'
	| 'MAKEUP_APPROVED'
	| 'MAKEUP_REJECTED'
	| 'MAKEUP_CANCELLED'
	| 'CONTRACT_EXPIRY_WARNING'
	| 'MODULE_EXPIRY_WARNING'
	| 'BUSINESS_TRIP_PENDING'
	| 'BUSINESS_TRIP_APPROVED'
	| 'BUSINESS_TRIP_REJECTED'
	// Lô 4a phê duyệt điện tử: chín loại của phiếu đề xuất, refType `general_request`.
	// `APPROVER_REASSIGNED` là thông báo uỷ quyền duyệt, không mang refType lẫn refId.
	| 'GENERAL_REQUEST_PENDING'
	| 'GENERAL_REQUEST_APPROVED'
	| 'GENERAL_REQUEST_REJECTED'
	| 'GENERAL_REQUEST_RETURNED'
	| 'GENERAL_REQUEST_CANCELLED'
	| 'GENERAL_REQUEST_COMMENTED'
	| 'GENERAL_REQUEST_CONSULT'
	| 'GENERAL_REQUEST_DUE_SOON'
	| 'GENERAL_REQUEST_OVERDUE'
	| 'APPROVER_REASSIGNED'
	// Module tài sản; năm loại cuối thêm sau bài nhập vai (14/11). Định tuyến theo `refType`.
	| 'ASSET_ASSIGNED'
	| 'ASSET_RETURNED'
	| 'ASSET_CONFIRMATION_REMINDER'
	| 'ASSET_ASSIGNMENT_DISPUTED'
	| 'ASSET_REPAIR_DONE'
	| 'ASSET_RENEWAL_DUE'
	| 'ASSET_RENEWAL_OVERDUE'
	| 'ASSET_SERVICE_EXPIRED'
	| 'ASSET_WARRANTY_EXPIRING'
	| 'ASSET_OFFBOARDING_OPEN'
	| 'ASSET_INCIDENT_REPORTED'
	| 'ASSET_MAINTENANCE_DUE'
	| 'ASSET_LOST'
	| 'ASSET_INCIDENT_HANDLED'
	| 'ASSET_DISPUTE_RESOLVED'
	| 'ASSET_RENEWED'
	| 'ASSET_REPAIR_OPENED'
	// Lô 2b: phiếu thanh lý chờ duyệt (người duyệt) và kết quả duyệt (người lập), refType `asset_disposal`.
	| 'ASSET_DISPOSAL_PENDING'
	| 'ASSET_DISPOSAL_DECIDED'
	// Lô 3a hồ sơ nhân sự: yêu cầu thay đổi thông tin (người duyệt), kết quả duyệt (người gửi)
	// và thông báo khi người khác sửa hồ sơ của mình. Định tuyến theo `refType`.
	| 'PROFILE_CHANGE_REQUESTED'
	| 'PROFILE_CHANGE_DECIDED'
	| 'PROFILE_UPDATED_BY_HR'
	// Chuyển nhân viên giữa hai công ty, làm ở control plane nên `nhan-su` chỉ nhận thông báo.
	// Cả hai đi theo refType `employee` nên không cần nhánh định tuyến riêng: HR và admin công ty
	// nhận mở hồ sơ mới, HR và admin công ty cũ mở hồ sơ cũ để làm thủ tục nghỉ việc.
	| 'EMPLOYEE_TRANSFERRED_IN'
	| 'EMPLOYEE_TRANSFERRED_OUT'
	// Công việc lô 1 (`docs/backend/bridges/tasks.md` mục 8): category `TASK`, refType `task`, refId là
	// id việc, `targetUrl` là `/cong-viec/<số hiệu>`.
	| 'TASK_ASSIGNED'
	| 'TASK_MENTIONED'
	| 'TASK_COMMENTED'
	| 'TASK_REVIEW_NEEDED'
	| 'TASK_ACCEPTED'
	| 'TASK_RETURNED'
	| 'TASK_REOPENED'
	| 'TASK_CANCELLED'
	| 'TASK_DUE_SOON'
	| 'TASK_OVERDUE'
	| 'TASK_DUE_CHANGED'
	// Lô 2 (bridge mục 18): cho nghỉ người còn việc đang mở. refType `task_offboarding`, refId là id người
	// nghỉ, mở danh sách việc của người đó để giao lại.
	| 'TASK_OFFBOARDING_OPEN'
	// Sau thử nghiệm người dùng 27/11/2026 (bridge mục 27). `TASK_DUE_REQUESTED` là `APPROVE_REJECT` với
	// `actionPayload.refType: 'task_due_request'` (duyệt, không duyệt bằng POST); `TASK_OVERDUE` gửi trưởng phòng mang
	// `refType: 'task_department'`, `refId` là id phòng, mở Việc của phòng lọc quá hạn.
	| 'TASK_WITHDRAWN'
	| 'TASK_DUE_REQUESTED'
	| 'TASK_DUE_REQUEST_DECIDED'
	| 'TASK_WATCHED_UPDATED'
	| 'TASK_UNASSIGNED'
	// Nhập từ Jira (bridge mục 35.5), chỉ trong app, `NAVIGATE_ONLY`. DONE mang `refType: task_project` (refId id dự án),
	// FAILED mang `refType: task_jira_import`; cả hai mở theo `targetUrl` máy chủ dựng sẵn (`/cong-viec/du-an/{mã}`,
	// `/cong-viec/du-an/nhap-jira?importId={id}`).
	| 'TASK_JIRA_IMPORT_DONE'
	| 'TASK_JIRA_IMPORT_FAILED'
	// KPI, lô 3 (`docs/backend/bridges/kpi.md` mục 8): category `TASK`, `NAVIGATE_ONLY`. refType `kpi_review` (refId id
	// phiếu) cho người chấm và nhân viên, `kpi_period` (refId id kỳ) cho nhân sự.
	| 'KPI_REVIEW_NEEDED'
	| 'KPI_FEEDBACK_NEEDED'
	| 'KPI_PUBLISHED'
	| 'KPI_REVIEW_OVERDUE'
	// Gửi nhân sự khi một phiếu sang Chờ chốt, refType `kpi_period` (kpi.md mục 13).
	| 'KPI_REVIEW_PENDING_FINAL'
	| 'TEST';

export interface NotificationActionPayload {
	approveEndpoint: string;
	rejectEndpoint: string;
	label: string;
	refType: string;
	refId: number;
}

export interface NotificationResponse {
	id: number;
	title: string;
	body: string;
	category: NotificationCategory;
	type: NotificationType;
	refId: number | null;
	refType: string | null;
	isRead: boolean;
	createdAt: string;
	targetUrl: string | null;
	actionType: NotificationActionType;
	actionPayload: NotificationActionPayload | null;
}

export interface UnreadCountResponse {
	total: number;
	event: number;
	attendance: number;
	leave: number;
	/** Số chưa đọc nhóm `TASK` (Công việc và KPI), cho ngăn Công việc. */
	task: number;
}

export interface NotificationListMeta {
	page: number;
	limit: number;
	total: number;
	totalPages: number;
	unreadCount: number;
}

export interface QueryNotificationsParams {
	page?: number;
	limit?: number;
	category?: NotificationCategory;
}

export interface RegisterDeviceTokenDto {
	token: string;
	platform: 'WEB' | 'ANDROID' | 'IOS';
}

/**
 * Payload trong `data` field của FCM message (mọi value đều là string vì FCM ép kiểu).
 * Tham khảo: docs/backend/bridges/fcm-notifications.md mục 3.
 */
export interface FcmDataPayload {
	category: NotificationCategory | string;
	type: NotificationType | string;
	refType: string;
	id: string;
	notificationId: string;
	title: string;
	body: string;
	/**
	 * Push Nhắn tin (`category: 'CHAT'`, `docs/backend/bridges/chat.md` mục 4) mang id cuộc ở đây, không ở `id`;
	 * `notificationId` là `'0'` vì tin nhắn không có dòng thông báo.
	 */
	refId?: string;
	/** Mã công ty của push (máy chủ thêm vào mọi push). */
	tid?: string;
}

// ─── Notification Testing ──────────────────────────────────────────────────────

export type NotificationPlatform = 'email' | 'in-app' | 'fcm';

export interface TestNotificationDto {
	employeeId: number;
	title: string;
	body: string;
	platforms: NotificationPlatform[];
	emailTo?: string;
}

export interface FcmTestResult {
	sent: number;
	invalidRemoved: number;
	tokens: string[];
}

export interface PlatformResult {
	sent: boolean;
	detail?: FcmTestResult;
	error?: string;
}

export interface TestNotificationResult {
	platforms: {
		'in-app'?: PlatformResult;
		email?: PlatformResult;
		fcm?: PlatformResult;
	};
}

export interface TestFcmDto {
	employeeId: number;
	title: string;
	body: string;
	type?: string;
	category?: NotificationCategory;
	refType?: string;
	id?: string;
}

export interface TestEmailResult {
	message: string;
}
