import { describe, expect, it } from 'vitest';
import { remindersPausedText } from '~/utils/tasks.utils';

describe('Công việc: câu tạm dừng nhắc hạn của dự án (bridge mục 12.4)', () => {
	it('không có cờ thì không có câu', () => {
		expect(remindersPausedText(null)).toBeNull();
		expect(remindersPausedText(undefined)).toBeNull();
		expect(remindersPausedText('')).toBeNull();
	});

	it('có cờ thì hiện ngày dạng dd/mm/yyyy', () => {
		expect(remindersPausedText('2026-12-22T03:15:00.000Z')).toBe('Đang tạm dừng nhắc hạn từ 22/12/2026');
	});

	it('lấy ngày theo lịch Việt Nam: bật lúc 01:30 giờ Việt Nam ngày 22 vẫn là ngày 22', () => {
		// 18:30 UTC ngày 21 là 01:30 ngày 22 ở Việt Nam.
		expect(remindersPausedText('2026-12-21T18:30:00.000Z')).toBe('Đang tạm dừng nhắc hạn từ 22/12/2026');
		// 16:59 UTC ngày 21 là 23:59 ngày 21 ở Việt Nam.
		expect(remindersPausedText('2026-12-21T16:59:00.000Z')).toBe('Đang tạm dừng nhắc hạn từ 21/12/2026');
	});
});
