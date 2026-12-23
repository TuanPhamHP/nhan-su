import { useAuthFetch } from './http/auth.fetch';
import type { ApiResponse, PaginatedMeta } from '~/types/api.types';
import type {
	ConfirmTaskJiraImportBody,
	StartTaskJiraImportBody,
	TaskJiraImport,
	TaskJiraImportListItem,
} from '~/types/tasks.types';

interface ListResponse<T> {
	success: boolean;
	data: T[];
	meta: PaginatedMeta;
}

/**
 * Nhập project Jira qua giao diện (`docs/backend/bridges/tasks.md` mục 35). Chỉ ADMIN, người khác nhận 403
 * `TASK_ACTION_NOT_ALLOWED`. Bắt đầu và xác nhận trả 202 ngay, máy chủ kéo và ghi chạy nền; trang hỏi lại `get`
 * khoảng 2 giây một lần tới khi trạng thái thôi là `FETCHING`, `IMPORTING`.
 *
 * Mã API (token) chỉ đi trong body của `start`: hàm không giữ lại, không ghi log, nơi gọi xoá khỏi ô ngay sau khi gửi.
 */
export const useTaskJiraImportsService = () => {
	const authFetch = useAuthFetch();

	return {
		/** 202, lượt ở `FETCHING`. Lỗi: 400 `JIRA_URL_INVALID`, 409 `TASK_PROJECT_CODE_EXISTS`, `JIRA_IMPORT_BUSY`. */
		async start(body: StartTaskJiraImportBody): Promise<TaskJiraImport> {
			const res = await authFetch<ApiResponse<TaskJiraImport>>('/v1/task-jira-imports', { method: 'POST', body });
			return res.data;
		},

		/** Lịch sử, mới nhất trước; mỗi dòng chỉ kèm `counts`. */
		async list(params: { page?: number; limit?: number } = {}): Promise<{ data: TaskJiraImportListItem[]; meta: PaginatedMeta }> {
			const res = await authFetch<ListResponse<TaskJiraImportListItem>>('/v1/task-jira-imports', { params });
			return { data: res.data, meta: res.meta };
		},

		/** Trạng thái, tiến độ, lỗi, bản đối chiếu (từ `READY`), bảng ghép, kết quả. 404 `JIRA_IMPORT_NOT_FOUND`. */
		async get(id: number): Promise<TaskJiraImport> {
			const res = await authFetch<ApiResponse<TaskJiraImport>>(`/v1/task-jira-imports/${id}`);
			return res.data;
		},

		/**
		 * 202, lượt sang `IMPORTING`. Lỗi: 400 `JIRA_IMPORT_MAPPING_INCOMPLETE` (có `details`), `TASK_WORKFLOW_INVALID`;
		 * 409 `JIRA_IMPORT_NOT_READY`, `TASK_PROJECT_CODE_EXISTS`, `JIRA_IMPORT_BLOCKED`, `JIRA_IMPORT_BUSY`.
		 */
		async confirm(id: number, body: ConfirmTaskJiraImportBody): Promise<TaskJiraImport> {
			const res = await authFetch<ApiResponse<TaskJiraImport>>(`/v1/task-jira-imports/${id}/confirm`, { method: 'POST', body });
			return res.data;
		},

		/** Lượt `READY` hoặc `FAILED` thành `CANCELLED`; lượt khác 409 `JIRA_IMPORT_NOT_CANCELLABLE`. */
		async cancel(id: number): Promise<TaskJiraImport> {
			const res = await authFetch<ApiResponse<TaskJiraImport>>(`/v1/task-jira-imports/${id}/cancel`, { method: 'POST' });
			return res.data;
		},
	};
};
