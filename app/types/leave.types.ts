export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type HalfDayPeriod = 'MORNING' | 'AFTERNOON';
export type LeaveTypeCode = 'ANNUAL' | 'HALF_DAY' | 'LATE' | 'EARLY' | string;
export type LeaveCode = 'P' | 'KL' | 'P+KL';

export interface LeaveEmployeeRef {
	id: number;
	fullName: string;
	employeeCode: string;
	department: string | null;
}

export interface LeaveTypeRef {
	id: number;
	name: string;
	code: LeaveTypeCode;
}

export interface ApprovedByRef {
	id: number;
	fullName: string;
}

export interface TimelineActor {
	id: number;
	fullName: string;
	position: { id: number; name: string } | null;
}

export interface LeaveTimeline {
	submittedAt: string;
	submittedBy: TimelineActor;
	reviewedAt: string | null;
	reviewedBy: TimelineActor | null;
	action: 'APPROVED' | 'REJECTED' | 'CANCELLED' | null;
}

export interface AssignedApproverRef {
	id: number;
	fullName: string;
	email: string;
}

export interface LeaveRequest {
	id: number;
	employee: LeaveEmployeeRef;
	leaveType: LeaveTypeRef;
	startDate: string;
	endDate: string;
	totalDays: number;
	reason: string | null;
	status: LeaveStatus;
	halfDayPeriod: HalfDayPeriod | null;
	lateMinutes: number | null;
	earlyMinutes: number | null;
	approvedBy: ApprovedByRef | null;
	approvedAt: string | null;
	rejectNote: string | null;
	assignedApprover: AssignedApproverRef | null;
	createdAt: string;
	canBeRevoked: boolean;
	canBeRemoved: boolean;
	timeline: LeaveTimeline | null;
	leaveCode?: LeaveCode;
	paidDays?: number;
	unpaidDays?: number;
	warningMessage?: string | null;
}

export interface LeavePreviewResponse {
	totalDays: number;
	paidDays: number;
	unpaidDays: number;
	leaveCode: LeaveCode;
	warningMessage: string | null;
	remainingAfter: number;
	/** null: loại phép không soi quỹ phép (không lương, chế độ, loại HR tự tạo…). */
	currentBalance: number | null;
}

/** Ô số phút của form tạo đơn (đi muộn, về sớm). */
export interface LeaveMinutesField {
	/** Tên trường gửi lên POST /v1/leave-requests. */
	field: 'lateMinutes' | 'earlyMinutes';
	label: string;
	min: number;
	max: number;
}

/** Cách dựng form tạo đơn do máy chủ trả kèm mỗi loại phép (hotfix 14/12/2026). Dựng form theo khối này, không theo `code`. */
export interface LeaveTypeForm {
	/** RANGE: từ ngày, đến ngày. SINGLE: một ngày, gửi endDate = startDate. */
	dateMode: 'RANGE' | 'SINGLE';
	/** REQUIRED: bắt chọn buổi MORNING / AFTERNOON. NONE: không hiện, không gửi. */
	halfDayPeriod: 'REQUIRED' | 'NONE';
	/** Có thì hiện ô số phút (bắt buộc); null thì không có ô phút. */
	minutes: LeaveMinutesField | null;
	reasonRequired: boolean;
	/** false: đơn không tính ngày nghỉ, không gọi preview. */
	countsDays: boolean;
	/** Câu hướng dẫn hiện dưới ô chọn loại phép. */
	hint: string;
}

export interface LeaveType {
	id: number;
	name: string;
	code: LeaveTypeCode;
	daysPerYear: number | null;
	isPaid: boolean;
	isActive: boolean;
	form: LeaveTypeForm;
}

export interface LeaveBalanceTypeRef {
	id: number;
	name: string;
	code: string;
}

export interface LeaveBalanceEmployee {
	id: number;
	fullName: string;
	employeeCode: string;
	department: string | null;
}

export interface LeaveBalance {
	id: number;
	employee?: LeaveBalanceEmployee;
	leaveType: LeaveBalanceTypeRef;
	year: number;
	totalDays: number;
	usedDays: number;
	remainingDays: number;
}

export interface LeaveRequestSummary {
	pending: number;
	approvedThisMonth: number;
	rejected: number;
	cancelled: number;
}

export interface CreateLeaveTypeDto {
	name: string;
	code: string;
	daysPerYear: number | null;
	isPaid: boolean;
}

export interface UpdateLeaveTypeDto {
	name?: string;
	code?: string;
	daysPerYear?: number | null;
	isPaid?: boolean;
}

export interface CreateLeaveBalanceDto {
	employeeId: number;
	leaveTypeId: number;
	year: number;
	totalDays: number;
}

export interface UpdateLeaveBalanceDto {
	totalDays: number;
}

export interface CreateLeaveRequestDto {
	leaveTypeId: number;
	startDate: string;
	endDate: string;
	reason?: string;
	halfDayPeriod?: HalfDayPeriod;
	lateMinutes?: number;
	earlyMinutes?: number;
}

export interface QueryLeaveRequestParams {
	page?: number;
	limit?: number;
	employeeId?: number;
	departmentId?: number;
	status?: LeaveStatus;
	leaveTypeId?: number;
	startDate?: string;
	endDate?: string;
}

export interface QueryLeaveBalanceParams {
	year?: number;
	leaveTypeId?: number;
	employeeId?: number;
	search?: string;
	page?: number;
	limit?: number;
}

export interface EmployeeBalanceDeptRef {
	id: number;
	name: string;
}

export interface EmployeeBalanceRef {
	id: number;
	fullName: string;
	employeeCode: string;
	department: EmployeeBalanceDeptRef | null;
}

export interface EmployeeBalanceGroup {
	employee: EmployeeBalanceRef;
	balances: LeaveBalance[];
}

export interface QueryEmployeeBalanceParams {
	year: number;
	departmentId?: number;
	search?: string;
	page?: number;
	limit?: number;
}
