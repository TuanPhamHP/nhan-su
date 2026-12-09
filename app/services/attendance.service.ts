import { useAuthFetch } from './http/auth.fetch';
import type { ApiResponse, PaginatedResponse, PaginatedMeta } from '~/types/api.types';
import type { AttendanceRecordDetail, ManualEditAttendanceDto, QueryAttendanceParams } from '~/types/attendance.types';

/**
 * Chấm công trên web chỉ còn xem (09/12/2026): `POST /attendance/check-in`, `check-out` gọi từ trình duyệt bị máy chủ trả
 * 403 `ATTENDANCE_APP_ONLY`, chấm công vào, ra làm trên app điện thoại. Service bỏ hai hàm đó cùng `checkAttendance`
 * (kiểm vị trí, khuôn mặt trước khi chấm, chỉ màn check-in web dùng).
 */
export const useAttendanceService = () => {
	const authFetch = useAuthFetch();

	return {
		async findAll(params?: QueryAttendanceParams): Promise<{ data: AttendanceRecordDetail[]; meta: PaginatedMeta }> {
			const res = await authFetch<PaginatedResponse<AttendanceRecordDetail>>('/v1/attendance', { params });
			return { data: res.data, meta: res.meta };
		},

		async findMyHistory(params?: QueryAttendanceParams): Promise<{ data: AttendanceRecordDetail[]; meta: PaginatedMeta }> {
			const res = await authFetch<PaginatedResponse<AttendanceRecordDetail>>('/v1/attendance/me', { params });
			return { data: res.data, meta: res.meta };
		},

		async manualEdit(id: number, dto: ManualEditAttendanceDto): Promise<AttendanceRecordDetail> {
			const res = await authFetch<ApiResponse<AttendanceRecordDetail>>(`/v1/attendance/${id}`, {
				method: 'PATCH',
				body: dto,
			});
			return res.data;
		},

		async getPhotoPresignedUrl(fileUrl: string): Promise<string> {
			const res = await authFetch<ApiResponse<{ presignedUrl: string }>>('/v1/attendance/photo-url', {
				params: { fileUrl },
			});
			return res.data.presignedUrl;
		},
	};
};
