/**
 * Tạm ứng và thanh toán (module `EXPENSE`, V-13).
 *
 * Khớp `hr-system-be/docs/openapi.json` (bản sống) và `docs/backend/bridges/expense.md`. Mọi cờ `can*` trên chi tiết
 * phiếu do máy chủ tính (quyền của bước, giới hạn của quản trị viên, người lập): web dùng nguyên, không tự suy luật
 * duyệt từ vai trò.
 */
import type {
	ApprovalActionType,
	ApproverKind,
	FlowConditionGroup,
	FlowRole,
	Person,
	RequestStep,
} from '~/types/general-request.types';

export type ExpenseKind = 'ADVANCE' | 'SETTLEMENT' | 'PAYMENT';

export type ExpenseRequestStatus = 'DRAFT' | 'PENDING' | 'RETURNED' | 'REJECTED' | 'CANCELLED' | 'APPROVED';

/** Hiện chỉ trả cho nhân viên trong công ty (`EMPLOYEE`); trả người ngoài chưa mở. */
export type ExpenseBeneficiaryKind = 'EMPLOYEE' | 'EXTERNAL';

// ─── Quyền trong module ───────────────────────────────────────────────────────

/** `GET /v1/me/expense/capabilities`. Chỉ để ẩn hiện giao diện, máy chủ vẫn kiểm lại ở từng route. */
export interface ExpenseCapabilities {
	/** `expense:read:all`: xem mọi phiếu đã gửi của công ty. */
	readAll: boolean;
	/** `expense:review`: bước "Kế toán kiểm". */
	review: boolean;
	/** `expense:review:chief`: bước "Kế toán trưởng". */
	reviewChief: boolean;
	/** `expense:config`: danh mục khoản chi, luồng duyệt. */
	config: boolean;
	/** `expense:reassign`: đổi người duyệt của phiếu bị kẹt. */
	reassign: boolean;
	/** Có bước theo quyền chưa ai được giao quyền; chỉ true với người có `expense:config`. Chấm đỏ menu Cài đặt. */
	setupIncomplete: boolean;
}

/**
 * `GET /v1/me/expense/beneficiary`: tài khoản trong hồ sơ của chính người gọi, đã che số (V-13). Không có số đầy đủ,
 * không có chi nhánh; muốn xem đủ thì vào hồ sơ cá nhân.
 */
export interface ExpenseProfileBeneficiary {
	/** `false`: hồ sơ chưa có số tài khoản, web nhắc bổ sung ở hồ sơ. */
	hasAccount: boolean;
	bankName: string | null;
	bankAccountHolder: string | null;
	/** "****5667": chỉ 4 số cuối. */
	bankAccountNumberMasked: string | null;
}

// ─── Danh mục khoản chi ───────────────────────────────────────────────────────

export interface ExpenseCategory {
	id: number;
	/** Mã ổn định, không đổi được; không cần hiện cho người dùng. */
	code: string;
	name: string;
	sortOrder: number;
	/** `false` là đã ngừng dùng. */
	isActive: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface CreateExpenseCategoryDto {
	/** 2–100 ký tự. */
	name: string;
	/** Bỏ trống để máy chủ tự sinh từ tên. */
	code?: string;
	/** 0–9999, mặc định 0. */
	sortOrder?: number;
}

/** Gửi kèm `code` thì bị bỏ qua: mã không đổi được. */
export interface UpdateExpenseCategoryDto {
	name?: string;
	sortOrder?: number;
	isActive?: boolean;
}

export interface QueryExpenseCategoryParams {
	/** Chỉ có tác dụng với người có `expense:config`. */
	includeInactive?: boolean;
}

// ─── Phiếu ────────────────────────────────────────────────────────────────────

export interface ExpenseCategorySummary {
	id: number;
	code: string;
	name: string;
}

export interface ExpenseEmployeeSummary {
	id: number;
	code: string;
	fullName: string;
}

export interface ExpenseDepartmentSummary {
	id: number;
	name: string;
}

/** Một dòng trong danh sách phiếu (`GET /v1/me/expense/requests`, `GET /v1/expense/requests`). */
export interface ExpenseRequestListItem {
	id: number;
	kind: ExpenseKind;
	/** "Tạm ứng", "Đề nghị thanh toán". */
	kindLabel: string;
	status: ExpenseRequestStatus;
	/** "Nháp", "Chờ duyệt", "Cần bổ sung", "Bị từ chối", "Đã thu hồi", "Đã duyệt". */
	statusLabel: string;
	/** "TU-0001/2026", "DNTT-0001/2026"; cấp khi gửi lần đầu, nháp là `null`. */
	code: string | null;
	/** Số hiệu ở hệ thống cũ, chỉ phiếu chuyển sang. */
	legacyCode: string | null;
	title: string;
	/** VND, máy chủ tự cộng từ các dòng. */
	amount: number;
	category: ExpenseCategorySummary;
	/** Người lập. */
	employee: ExpenseEmployeeSummary | null;
	/** Phòng ghi trên phiếu. */
	department: ExpenseDepartmentSummary | null;
	/** "YYYY-MM-DD". */
	paymentDeadline: string | null;
	submittedAt: string | null;
	createdAt: string;
	updatedAt: string;
}

/** Bước của chính người xem trong hộp chờ duyệt. */
export interface ExpensePendingStep {
	order: number;
	name: string;
	dueAt: string | null;
	overdue: boolean;
	/** Khác `null` khi người xem duyệt thay theo uỷ quyền. */
	onBehalfOf: Person | null;
}

/** Một dòng của `GET /v1/me/expense/approvals`. */
export interface ExpensePendingItem extends ExpenseRequestListItem {
	myStep: ExpensePendingStep;
}

export interface ExpenseLine {
	/** Gửi lại id này khi sửa. */
	id: number;
	order: number;
	content: string;
	invoiceNumber: string | null;
	amount: number;
	note: string | null;
}

export interface ExpenseAttachment {
	id: number;
	/** `null` là chứng từ chung của phiếu. */
	lineId: number | null;
	fileName: string;
	mimeType: string;
	/** Byte. */
	size: number;
	uploadedById: number;
	createdAt: string;
}

export interface ExpenseCurrentStep {
	/** Gửi lại làm `stepOrder` khi duyệt. */
	order: number;
	name: string;
	dueAt: string | null;
	overdue: boolean;
	/** Người đang giữ lượt. */
	approvers: Person[];
}

/** Bước khác mà quản trị viên đang xem đã đồng ý bằng quyền quản trị trên phiếu này (V-27). */
export interface ExpenseAdminApprovedStep {
	order: number;
	name: string;
}

/** Phiếu chi có thêm hành động `AMEND` ("Sửa phiếu", V-25b) so với phiếu đề xuất. */
export type ExpenseTimelineAction = ApprovalActionType | 'AMEND';

export interface ExpenseTimelineEntry {
	id: number;
	round: number;
	action: ExpenseTimelineAction;
	actionLabel: string;
	/** `null` khi hệ thống tự làm. */
	actor: Person | null;
	onBehalfOf: Person | null;
	stepOrder: number | null;
	note: string | null;
	detail: string | null;
	createdAt: string;
}

export interface ExpenseRequestDetail extends ExpenseRequestListItem {
	description: string | null;
	/** "Năm triệu đồng", máy chủ tính. */
	amountInWords: string;
	beneficiaryKind: ExpenseBeneficiaryKind;
	beneficiaryKindLabel: string;
	beneficiaryName: string | null;
	bankName: string | null;
	bankBranch: string | null;
	bankAccountNumber: string | null;
	/** Tài khoản nhận tiền khác hồ sơ của người lập: tô nổi bật cho người duyệt (V-25). */
	beneficiaryDiffersFromProfile: boolean;
	round: number;
	returnedAt: string | null;
	approvedAt: string | null;
	rejectedAt: string | null;
	cancelledAt: string | null;
	lines: ExpenseLine[];
	/** Chứng từ chưa gỡ, cả chứng từ dòng và chứng từ chung. */
	attachments: ExpenseAttachment[];
	/** `null` khi phiếu không chờ duyệt. */
	currentStep: ExpenseCurrentStep | null;
	/** Các bước của vòng mới nhất. */
	steps: RequestStep[];
	/** Mọi vòng, cũ trước. */
	timeline: ExpenseTimelineEntry[];
	canEdit: boolean;
	canSubmit: boolean;
	canDelete: boolean;
	canCancel: boolean;
	canApprove: boolean;
	canReject: boolean;
	canReturn: boolean;
	canTransfer: boolean;
	canOverride: boolean;
	canOverrideApprove: boolean;
	adminApprovedStep: ExpenseAdminApprovedStep | null;
	canReassign: boolean;
	canEditBeneficiary: boolean;
}

export interface QueryExpenseRequestParams {
	page?: number;
	/** Tối đa 100. */
	limit?: number;
	/**
	 * Một hoặc nhiều trạng thái, cách nhau dấu phẩy (`APPROVED,REJECTED,CANCELLED`); một giá trị sai là 400. Dựng bằng
	 * `expenseMineStatusParam`.
	 */
	status?: ExpenseRequestStatus | string;
	kind?: ExpenseKind;
	categoryId?: number;
	/** So cả số hiệu mới và số hiệu cũ, không phân biệt hoa thường. */
	code?: string;
}

export interface ExpenseLineInput {
	/** Dòng đang có thì gửi lại `id`; dòng mới thì bỏ trống. */
	id?: number;
	content: string;
	invoiceNumber?: string;
	/** Số nguyên đồng, gửi số JSON. */
	amount: number;
	note?: string;
}

/** `POST /v1/expense/requests`. Tạm ứng: bốn ô người nhận, ngân hàng bị bỏ qua, luôn lấy từ hồ sơ (V-25). */
export interface CreateExpenseRequestDto {
	/** `SETTLEMENT` chưa mở (400 `EXPENSE_KIND_NOT_AVAILABLE`). */
	kind: ExpenseKind;
	categoryId: number;
	title: string;
	description?: string;
	/** "YYYY-MM-DD". */
	paymentDeadline?: string;
	/** `EXTERNAL` chưa mở (400 `EXPENSE_BENEFICIARY_NOT_AVAILABLE`). */
	beneficiaryKind?: ExpenseBeneficiaryKind;
	beneficiaryName?: string;
	bankName?: string;
	bankBranch?: string;
	bankAccountNumber?: string;
	/** Tối đa 100 dòng; nháp được chưa có dòng. */
	lines?: ExpenseLineInput[];
}

/** `PATCH /v1/expense/requests/:id`. `null` hoặc chuỗi rỗng là xoá. Gửi `lines` là thay cả bộ dòng. */
export interface UpdateExpenseRequestDto {
	categoryId?: number;
	title?: string;
	beneficiaryKind?: ExpenseBeneficiaryKind;
	description?: string | null;
	paymentDeadline?: string | null;
	beneficiaryName?: string | null;
	bankName?: string | null;
	bankBranch?: string | null;
	bankAccountNumber?: string | null;
	lines?: ExpenseLineInput[];
	/** Gửi lại `true` sau khi người dùng đồng ý câu của 422 `EXPENSE_LINES_REPLACE_UNCONFIRMED`. */
	replaceAll?: boolean;
}

export interface MoveExpenseAttachmentDto {
	/** `null` là chứng từ chung. */
	lineId: number | null;
}

export interface ExpenseAttachmentUrl {
	url: string;
	fileName: string;
	mimeType: string;
	/** Giây, hiện là 3600. */
	expiresIn: number;
}

// ─── Xem trước chuỗi người duyệt ──────────────────────────────────────────────

export interface ExpensePreviewPerson {
	id: number;
	fullName: string;
	role: FlowRole;
	roleLabel: string;
}

export interface ExpensePreviewStep {
	order: number;
	name: string;
	mode: 'ANY' | 'ALL';
	modeLabel: string;
	slaHours: number | null;
	skipped: boolean;
	/** Vì sao người này, hoặc vì sao bước bị bỏ qua. */
	basis: string;
	approvers: ExpensePreviewPerson[];
}

export interface ExpensePreview {
	kind: ExpenseKind;
	flowVersion: number;
	steps: ExpensePreviewStep[];
}

// ─── Duyệt ────────────────────────────────────────────────────────────────────

/** Luôn gửi `stepOrder` là `currentStep.order` đang hiện trên màn. */
export interface ApproveExpenseDto {
	stepOrder?: number;
	note?: string;
}

/** Lý do bắt buộc, gửi `note` hoặc `rejectNote`. */
export interface RejectExpenseDto {
	stepOrder?: number;
	note?: string;
	rejectNote?: string;
}

/** Cần bổ sung gì, bắt buộc. */
export interface ReturnExpenseDto {
	stepOrder?: number;
	note: string;
}

export type ExpenseOverrideDecision = 'APPROVE' | 'REJECT' | 'RETURN';

/** Chỉ ADMIN, lý do từ 5 ký tự. */
export interface OverrideExpenseDto {
	stepOrder?: number;
	decision: ExpenseOverrideDecision;
	note: string;
}

export interface TransferExpenseDto {
	toEmployeeId: number;
	note?: string;
}

export interface ReassignExpenseDto {
	fromEmployeeId: number;
	toEmployeeId: number;
	note: string;
}

/** `PATCH …/beneficiary` (V-25): ô không gửi giữ nguyên, `null` hoặc chuỗi rỗng là xoá trắng. */
export interface UpdateExpenseBeneficiaryDto {
	beneficiaryName?: string | null;
	bankName?: string | null;
	bankBranch?: string | null;
	bankAccountNumber?: string | null;
	/** Lý do, bắt buộc, tối đa 500 ký tự. */
	note: string;
}

// ─── Lần gửi ──────────────────────────────────────────────────────────────────

export interface ExpenseSubmissionSummary {
	round: number;
	submittedAt: string;
	/** Người lập phiếu (thêm 16/12/2026). */
	owner: ExpenseEmployeeSummary | null;
	/**
	 * Người thao tác làm mở lần gửi: người lập khi gửi, nộp lại; kế toán khi sửa tài khoản làm phiếu duyệt lại từ đầu
	 * (V-25b). Khác `owner` nghĩa là lần gửi do kế toán mở.
	 */
	triggeredBy: ExpenseEmployeeSummary | null;
	/** @deprecated Cùng giá trị `triggeredBy`, máy chủ giữ cho client cũ. Web dùng `owner`, `triggeredBy`. */
	submittedBy?: ExpenseEmployeeSummary | null;
}

/** Số tiền trong ảnh chụp là chuỗi (`"1200000"`). */
export interface ExpenseSnapshotRequest {
	kind: ExpenseKind;
	code: string | null;
	title: string;
	description: string | null;
	categoryId: number;
	categoryName: string;
	amount: string;
	paymentDeadline: string | null;
	departmentId: number | null;
	departmentName: string | null;
	beneficiaryKind: ExpenseBeneficiaryKind;
	beneficiaryName: string | null;
	bankName: string | null;
	bankBranch: string | null;
	bankAccountNumber: string | null;
	/** Có từ V-25; ảnh chụp cũ không có. */
	beneficiaryDiffersFromProfile?: boolean;
}

export interface ExpenseSnapshotLine {
	lineId: number;
	order: number;
	content: string;
	invoiceNumber: string | null;
	amount: string;
	note: string | null;
}

export interface ExpenseSnapshotAttachment {
	attachmentId: number;
	lineId: number | null;
	fileName: string;
	mimeType: string;
	size: number;
}

export interface ExpenseFieldChange {
	field: string;
	before: string | number | null;
	after: string | number | null;
}

export interface ExpenseSubmissionDiff {
	request: ExpenseFieldChange[];
	lines: {
		added: ExpenseSnapshotLine[];
		removed: ExpenseSnapshotLine[];
		changed: { lineId: number; changes: ExpenseFieldChange[] }[];
	};
	attachments: {
		added: ExpenseSnapshotAttachment[];
		removed: ExpenseSnapshotAttachment[];
		moved: { attachmentId: number; fileName: string; fromLineId: number | null; toLineId: number | null }[];
	};
}

export interface ExpenseSubmission extends ExpenseSubmissionSummary {
	snapshot: {
		schemaVersion: 1;
		/** Vắng ở ảnh chụp trước 16/12/2026. */
		ownerId?: number;
		/** Vắng ở ảnh chụp trước 16/12/2026. */
		triggeredById?: number;
		request: ExpenseSnapshotRequest;
		lines: ExpenseSnapshotLine[];
		attachments: ExpenseSnapshotAttachment[];
	};
	/** `null` ở vòng 1. */
	diff: ExpenseSubmissionDiff | null;
}

// ─── Cài đặt luồng duyệt ──────────────────────────────────────────────────────

/**
 * Người duyệt của một bước phiếu chi. Khác luồng phiếu đề xuất ở hai chỗ: không có `SUBMITTER_PICK` (400
 * `EXPENSE_FLOW_PICK_NOT_SUPPORTED`), và có thêm `PERMISSION` (mọi người đang làm việc có mã quyền, kể cả ADMIN).
 */
export interface ExpenseFlowApprover {
	kind: Exclude<ApproverKind, 'SUBMITTER_PICK'> | 'PERMISSION';
	/** `MANAGER_LEVEL`: 1 là quản lý trực tiếp, 2 là cấp trên nữa. */
	level?: number;
	/** `EMPLOYEES`. */
	employeeIds?: number[];
	/** `ROLE`. */
	role?: FlowRole;
	/** `PERMISSION`, VD `expense:review`. */
	permission?: string;
}

/** Một bước của luồng phiếu chi. Điều kiện dùng được `amountVnd`, `categoryId`, `submitter.departmentId`, `submitter.role`. */
export interface ExpenseFlowStep {
	order: number;
	name: string;
	approver: ExpenseFlowApprover;
	mode: 'ANY' | 'ALL';
	slaHours?: number;
	condition?: FlowConditionGroup | null;
}

/** Bước gửi lên khi lưu; máy chủ đánh lại `order` theo thứ tự mảng. */
export type ExpenseFlowStepInput = Omit<ExpenseFlowStep, 'order'> & { order?: number };

export interface ExpenseFlow {
	kind: ExpenseKind;
	kindLabel: string;
	version: number;
	steps: ExpenseFlowStep[];
}

/** `PUT /v1/expense/flows/:kind`, cùng dạng với luồng phiếu đề xuất. */
export interface PutExpenseFlowDto {
	steps: ExpenseFlowStepInput[];
	expectedVersion?: number;
}

export interface ExpenseSetupUsage {
	kind: ExpenseKind;
	kindLabel: string;
	stepName: string;
}

/** `GET /v1/expense/flows/setup-warnings` (V-12). Hiện nguyên `message`. */
export interface ExpenseSetupWarning {
	permission: string;
	permissionName: string;
	usedIn: ExpenseSetupUsage[];
	message: string;
}
