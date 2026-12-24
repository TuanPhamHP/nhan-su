import { useAuthFetch } from './http/auth.fetch';
import type { ApiResponse, PaginatedMeta, PaginatedResponse } from '~/types/api.types';
import type {
	ApproveExpenseDto,
	CreateExpenseCategoryDto,
	CreateExpenseRequestDto,
	ExpenseAttachment,
	ExpenseAttachmentUrl,
	ExpenseCapabilities,
	ExpenseCategory,
	ExpenseFlow,
	ExpenseKind,
	ExpensePendingItem,
	ExpensePreview,
	ExpenseProfileBeneficiary,
	ExpenseRequestDetail,
	ExpenseRequestListItem,
	ExpenseSetupWarning,
	ExpenseSubmission,
	ExpenseSubmissionSummary,
	MoveExpenseAttachmentDto,
	OverrideExpenseDto,
	PutExpenseFlowDto,
	QueryExpenseCategoryParams,
	QueryExpenseRequestParams,
	ReassignExpenseDto,
	RejectExpenseDto,
	ReturnExpenseDto,
	TransferExpenseDto,
	UpdateExpenseBeneficiaryDto,
	UpdateExpenseCategoryDto,
	UpdateExpenseRequestDto,
} from '~/types/expense.types';

/**
 * Tạm ứng và thanh toán (module `EXPENSE`, `docs/backend/bridges/expense.md`).
 *
 * Mọi thao tác trên một phiếu (sửa, gửi, duyệt, chuyển lượt, thu hồi, sửa tài khoản) trả lại CHI TIẾT phiếu mới nhất,
 * nên màn chi tiết thay thẳng dữ liệu nhận được, không gọi lại `findOne`. Công ty chưa được cấp module thì mọi route
 * trả 403 `MODULE_NOT_SUBSCRIBED`; lỗi ném ra đã mang câu tiếng Việt của máy chủ.
 */
export const useExpenseService = () => {
	const authFetch = useAuthFetch();

	function requestPath(id: number, suffix = ''): string {
		return `/v1/expense/requests/${id}${suffix}`;
	}

	async function patchDetail(id: number, suffix: string, body?: object): Promise<ExpenseRequestDetail> {
		const res = await authFetch<ApiResponse<ExpenseRequestDetail>>(requestPath(id, suffix), {
			method: 'PATCH',
			...(body ? { body } : {}),
		});
		return res.data;
	}

	return {
		// ─── Quyền ────────────────────────────────────────────────────────────────
		async capabilities(): Promise<ExpenseCapabilities> {
			const res = await authFetch<ApiResponse<ExpenseCapabilities>>('/v1/me/expense/capabilities');
			return res.data;
		},

		/** Tài khoản trong hồ sơ của chính mình, số đã che, để form tạm ứng hiện ngay khi mở (V-13). */
		async myBeneficiary(): Promise<ExpenseProfileBeneficiary> {
			const res = await authFetch<ApiResponse<ExpenseProfileBeneficiary>>('/v1/me/expense/beneficiary');
			return res.data;
		},

		// ─── Danh mục khoản chi ───────────────────────────────────────────────────
		async findCategories(params?: QueryExpenseCategoryParams): Promise<ExpenseCategory[]> {
			const res = await authFetch<ApiResponse<ExpenseCategory[]>>('/v1/expense/categories', { params });
			return res.data;
		},

		async createCategory(dto: CreateExpenseCategoryDto): Promise<ExpenseCategory> {
			const res = await authFetch<ApiResponse<ExpenseCategory>>('/v1/expense/categories', {
				method: 'POST',
				body: dto,
			});
			return res.data;
		},

		async updateCategory(id: number, dto: UpdateExpenseCategoryDto): Promise<ExpenseCategory> {
			const res = await authFetch<ApiResponse<ExpenseCategory>>(`/v1/expense/categories/${id}`, {
				method: 'PATCH',
				body: dto,
			});
			return res.data;
		},

		// ─── Danh sách phiếu ──────────────────────────────────────────────────────
		/** Phiếu của tôi, gồm cả nháp. */
		async findMine(params?: QueryExpenseRequestParams): Promise<{ data: ExpenseRequestListItem[]; meta: PaginatedMeta }> {
			const res = await authFetch<PaginatedResponse<ExpenseRequestListItem>>('/v1/me/expense/requests', { params });
			return { data: res.data, meta: res.meta };
		},

		/** Phiếu đã gửi mà người gọi được xem, không có nháp. */
		async findAll(params?: QueryExpenseRequestParams): Promise<{ data: ExpenseRequestListItem[]; meta: PaginatedMeta }> {
			const res = await authFetch<PaginatedResponse<ExpenseRequestListItem>>('/v1/expense/requests', { params });
			return { data: res.data, meta: res.meta };
		},

		/** Phiếu chờ tôi duyệt, hạn gần nhất trước. Không phân trang. */
		async findMyApprovals(): Promise<ExpensePendingItem[]> {
			const res = await authFetch<ApiResponse<ExpensePendingItem[]>>('/v1/me/expense/approvals');
			return res.data;
		},

		// ─── Một phiếu ────────────────────────────────────────────────────────────
		async findOne(id: number): Promise<ExpenseRequestDetail> {
			const res = await authFetch<ApiResponse<ExpenseRequestDetail>>(requestPath(id));
			return res.data;
		},

		async create(dto: CreateExpenseRequestDto): Promise<ExpenseRequestDetail> {
			const res = await authFetch<ApiResponse<ExpenseRequestDetail>>('/v1/expense/requests', {
				method: 'POST',
				body: dto,
			});
			return res.data;
		},

		/** 422 `EXPENSE_LINES_REPLACE_UNCONFIRMED`: hỏi xác nhận bằng câu của máy chủ rồi gửi lại kèm `replaceAll: true`. */
		update(id: number, dto: UpdateExpenseRequestDto): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '', dto);
		},

		/** Chỉ xoá được phiếu nháp. */
		remove(id: number): Promise<void> {
			return authFetch<void>(requestPath(id), { method: 'DELETE' });
		},

		// ─── Chứng từ ─────────────────────────────────────────────────────────────
		/** Bỏ trống `lineId` là chứng từ chung. PDF, JPG, PNG, WebP; tối đa 10 MB, 10 chứng từ mỗi phiếu. */
		async uploadAttachment(id: number, file: File, lineId?: number | null): Promise<ExpenseAttachment> {
			const formData = new FormData();
			formData.append('file', file);
			if (lineId != null) formData.append('lineId', String(lineId));
			const res = await authFetch<ApiResponse<ExpenseAttachment>>(requestPath(id, '/attachments'), {
				method: 'POST',
				body: formData,
			});
			return res.data;
		},

		async moveAttachment(id: number, attachmentId: number, dto: MoveExpenseAttachmentDto): Promise<ExpenseAttachment> {
			const res = await authFetch<ApiResponse<ExpenseAttachment>>(requestPath(id, `/attachments/${attachmentId}`), {
				method: 'PATCH',
				body: dto,
			});
			return res.data;
		},

		removeAttachment(id: number, attachmentId: number): Promise<void> {
			return authFetch<void>(requestPath(id, `/attachments/${attachmentId}`), { method: 'DELETE' });
		},

		/** Link sống một giờ: xin lúc người dùng bấm xem, không xin trước. */
		async attachmentUrl(id: number, attachmentId: number): Promise<ExpenseAttachmentUrl> {
			const res = await authFetch<ApiResponse<ExpenseAttachmentUrl>>(requestPath(id, `/attachments/${attachmentId}/url`));
			return res.data;
		},

		// ─── Gửi, duyệt ───────────────────────────────────────────────────────────
		/** Chuỗi người duyệt nếu gửi ngay bây giờ (chỉ người lập). */
		async approvalPreview(id: number): Promise<ExpensePreview> {
			const res = await authFetch<ApiResponse<ExpensePreview>>(requestPath(id, '/approval-preview'));
			return res.data;
		},

		/** Gửi duyệt, hoặc nộp lại phiếu bị trả lại. Không có body. */
		submit(id: number): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '/submit');
		},

		approve(id: number, dto?: ApproveExpenseDto): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '/approve', dto ?? {});
		},

		reject(id: number, dto: RejectExpenseDto): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '/reject', dto);
		},

		returnForEdit(id: number, dto: ReturnExpenseDto): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '/return', dto);
		},

		/** Chỉ ADMIN. */
		override(id: number, dto: OverrideExpenseDto): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '/override', dto);
		},

		transfer(id: number, dto: TransferExpenseDto): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '/transfer', dto);
		},

		/** Cần `expense:reassign`. */
		reassign(id: number, dto: ReassignExpenseDto): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '/reassign', dto);
		},

		/** Kế toán sửa tài khoản phiếu tạm ứng (V-25), chỉ khi `canEditBeneficiary`. */
		updateBeneficiary(id: number, dto: UpdateExpenseBeneficiaryDto): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '/beneficiary', dto);
		},

		/** Thu hồi, không có body. Vẫn được khi module chỉ xem. */
		cancel(id: number): Promise<ExpenseRequestDetail> {
			return patchDetail(id, '/cancel');
		},

		// ─── Lần gửi ──────────────────────────────────────────────────────────────
		async findSubmissions(id: number): Promise<ExpenseSubmissionSummary[]> {
			const res = await authFetch<ApiResponse<ExpenseSubmissionSummary[]>>(requestPath(id, '/submissions'));
			return res.data;
		},

		async findSubmission(id: number, round: number): Promise<ExpenseSubmission> {
			const res = await authFetch<ApiResponse<ExpenseSubmission>>(requestPath(id, `/submissions/${round}`));
			return res.data;
		},

		// ─── Giấy in ──────────────────────────────────────────────────────────────
		/** PDF A4, không bọc `{ success, data }`. Mở blob ở tab mới (thẻ `<a href>` không gửi được token). */
		printPdf(id: number): Promise<Blob> {
			return authFetch<Blob>(requestPath(id, '/print.pdf'), { responseType: 'blob' });
		},

		// ─── Cài đặt luồng duyệt ──────────────────────────────────────────────────
		async findFlows(): Promise<ExpenseFlow[]> {
			const res = await authFetch<ApiResponse<ExpenseFlow[]>>('/v1/expense/flows');
			return res.data;
		},

		/** Lưu là thêm phiên bản mới; `expectedVersion` cũ thì 409 `APPROVAL_FLOW_CHANGED`. */
		async saveFlow(kind: ExpenseKind, dto: PutExpenseFlowDto): Promise<ExpenseFlow> {
			const res = await authFetch<ApiResponse<ExpenseFlow>>(`/v1/expense/flows/${kind}`, {
				method: 'PUT',
				body: dto,
			});
			return res.data;
		},

		/** Bước theo quyền chưa ai được giao quyền (V-12); mảng rỗng là đủ người. */
		async setupWarnings(): Promise<ExpenseSetupWarning[]> {
			const res = await authFetch<ApiResponse<ExpenseSetupWarning[]>>('/v1/expense/flows/setup-warnings');
			return res.data;
		},
	};
};
