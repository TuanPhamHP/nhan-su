import { useAuthFetch } from './http/auth.fetch';
import type { ApiResponse } from '~/types/api.types';
import type {
	ChangeProjectWorkflowBody,
	SaveTaskWorkflowBody,
	TaskProjectDetail,
	TaskWorkflowDetail,
	TaskWorkflowList,
} from '~/types/tasks.types';

/**
 * Quy trình tuỳ biến của module Công việc (`docs/backend/bridges/tasks.md` mục 34.5): danh sách, chi tiết, tạo, lưu
 * sơ đồ, cất, đổi quy trình của một dự án. Ai dùng module cũng xem được; tạo, sửa, cất cần `task-workflow:manage`
 * (`canManage` trong response cho biết có hiện nút không).
 */
export const useTaskWorkflowsService = () => {
	const authFetch = useAuthFetch();

	return {
		async list(includeArchived = false): Promise<TaskWorkflowList> {
			const res = await authFetch<ApiResponse<TaskWorkflowList>>('/v1/task-workflows', {
				params: includeArchived ? { includeArchived: true } : {},
			});
			return res.data;
		},

		async get(id: number): Promise<TaskWorkflowDetail> {
			const res = await authFetch<ApiResponse<TaskWorkflowDetail>>(`/v1/task-workflows/${id}`);
			return res.data;
		},

		/** Trống `copyFromId` là chép quy trình "Cơ bản". */
		async create(body: { name: string; description?: string; copyFromId?: number }): Promise<TaskWorkflowDetail> {
			const res = await authFetch<ApiResponse<TaskWorkflowDetail>>('/v1/task-workflows', { method: 'POST', body });
			return res.data;
		},

		/** Lưu cả sơ đồ một lần (nút Cập nhật quy trình). Id bước chuyển đổi sau mỗi lần lưu. */
		async save(id: number, body: SaveTaskWorkflowBody): Promise<TaskWorkflowDetail> {
			const res = await authFetch<ApiResponse<TaskWorkflowDetail>>(`/v1/task-workflows/${id}`, { method: 'PUT', body });
			return res.data;
		},

		/** 204. Còn dự án dùng hay là "Cơ bản": 409 `TASK_WORKFLOW_IN_USE`. */
		async archive(id: number): Promise<void> {
			await authFetch<void>(`/v1/task-workflows/${id}/archive`, { method: 'POST' });
		},

		/** Quản lý dự án, ADMIN: đổi quy trình của dự án kèm ánh xạ trạng thái cùng nhóm. */
		async changeProjectWorkflow(projectId: number, body: ChangeProjectWorkflowBody): Promise<TaskProjectDetail> {
			const res = await authFetch<ApiResponse<TaskProjectDetail>>(`/v1/task-projects/${projectId}/workflow`, {
				method: 'PATCH',
				body,
			});
			return res.data;
		},
	};
};
