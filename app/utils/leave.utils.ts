import type { LeaveTypeForm } from '~/types/leave.types';

/**
 * Dự phòng khi chưa có `form.minutes.max` của loại phép. Form tạo đơn đọc giới hạn từ máy chủ
 * (`form.minutes.max`), hằng số này chỉ dùng khi không có.
 */
export const MAX_LATE_EARLY_MINUTES = 120;

export function isOverLateEarlyLimit(minutes: number, max: number = MAX_LATE_EARLY_MINUTES): boolean {
	return minutes > max;
}

export function getLateEarlyWarningMessage(type: 'LATE' | 'EARLY'): string {
	const action = type === 'LATE' ? 'đi muộn' : 'về sớm';
	return `Thời gian ${action} vượt quá 2 giờ. Hệ thống sẽ chuyển sang đơn nghỉ nửa ngày.`;
}

export interface LeaveDurationInput {
	/** Khối `form` của loại phép đang chọn; null khi chưa chọn. */
	form: Pick<LeaveTypeForm, 'countsDays' | 'minutes'> | null | undefined;
	/** Đang chờ `POST /v1/leave-requests/preview` trả về. */
	previewLoading?: boolean;
	/** `totalDays` của preview; `null` khi chưa có hoặc gọi lỗi. */
	totalDays?: number | null;
	/** Số phút đã nhập ở ô `form.minutes`. */
	minutes?: number | null;
}

/**
 * Câu "Khoảng thời gian" trên form tạo đơn nghỉ, dựng theo `form` của loại phép.
 *
 * Số ngày phép lấy nguyên từ preview của máy chủ, vì từ bản vá 18/11/2026 ngày nghỉ tính theo ca
 * của chính người gửi: ngày có ca thì tính, kể cả thứ Bảy và Chủ nhật. Client không biết lịch ca
 * của từng người nên tự đếm là sai — trước đây form đếm ngày trong khoảng rồi bỏ cuối tuần, và
 * người làm ca cuối tuần nhìn thấy số ngày ít hơn số ngày thật sự bị trừ.
 */
export function leaveDurationText(input: LeaveDurationInput): string | null {
	const { form, previewLoading, totalDays, minutes } = input;
	if (!form) return null;

	if (form.minutes) return minutes ? `${minutes} phút` : null;

	if (!form.countsDays) return null;
	if (previewLoading) return 'Đang tính số ngày…';
	if (totalDays === null || totalDays === undefined) return null;
	if (totalDays === 0) return '0 ngày: khoảng này không có ngày nào bạn có ca';
	return `${totalDays} ngày nghỉ (tính theo ca)`;
}
