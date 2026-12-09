/**
 * Sửa sau thử nghiệm người dùng, phần 2 (27/11/2026): báo cáo tiến độ có cột Chưa có hạn (UI-18b). Từ 01/12/2026 bảng bỏ
 * hai cột Báo xong đúng hạn ban đầu, hiện tại; máy chủ vẫn tính hai ô đó cho phiếu KPI.
 */
import { describe, expect, it } from 'vitest';
import { PROGRESS_COLUMNS } from '~/utils/tasks.utils';

describe('UI-18b: báo cáo tiến độ', () => {
	it('có cột Chưa có hạn nộp ngay sau Hoàn thành, không kèm tỷ lệ', () => {
		const metrics = PROGRESS_COLUMNS.map(c => c.metric);
		expect(metrics.indexOf('noDue')).toBe(metrics.indexOf('done') + 1);
		const noDue = PROGRESS_COLUMNS.find(c => c.metric === 'noDue');
		// Sửa 08/12/2026: "Hạn" thành "Hạn nộp" ở mọi nhãn tên trường.
		expect(noDue?.label).toBe('Chưa có hạn nộp');
		expect(noDue?.pct).toBeUndefined();
	});

	it('không còn hai cột báo xong đúng hạn (sửa 01/12/2026)', () => {
		const metrics: string[] = PROGRESS_COLUMNS.map(c => c.metric);
		expect(metrics).not.toContain('onTimeOriginal');
		expect(metrics).not.toContain('onTimeCurrent');
	});
});
