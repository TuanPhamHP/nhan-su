/**
 * Chấm công vào, ra chỉ trên app điện thoại (09/12/2026, bridge attendance): web không còn mục Check-in / Check-out, không
 * còn đường dẫn `/attendance/check-in` trong phân hệ nào. Đường dẫn cũ chỉ còn trang chuyển về Chấm công của tôi.
 */
import { describe, expect, it } from 'vitest';
import { APP_MODULES } from '~/config/app-modules';

const CHECK_IN = '/attendance/check-in';

describe('Chấm công vào, ra chỉ trên app', () => {
	it('không phân hệ nào còn mục hay route check-in trên web', () => {
		for (const app of APP_MODULES) {
			expect(app.routes, app.code).not.toContain(CHECK_IN);
			expect(app.items.map(i => i.route), app.code).not.toContain(CHECK_IN);
			expect(app.items.map(i => i.label), app.code).not.toContain('Check-in / Check-out');
		}
	});

	it('Chấm công của tôi vẫn còn trong phân hệ Chấm công & Đơn từ', () => {
		const tal = APP_MODULES.find(a => a.code === 'tal');
		expect(tal?.routes).toContain('/attendance/my');
		expect(tal?.items.some(i => i.route === '/attendance/my' && i.label === 'Chấm công của tôi')).toBe(true);
	});
});
