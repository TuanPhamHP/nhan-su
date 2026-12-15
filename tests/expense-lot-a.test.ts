import { describe, expect, it, vi } from 'vitest';
import { APP_MODULES } from '~/config/app-modules';
import { MODULE_ROUTES, moduleOfPath } from '~/composables/useModuleAccess';
import { resolveNotificationRoute } from '~/utils/notification-route';
import {
	EXPENSE_STATUS_CLASS,
	expenseCodeText,
	expenseTabFromQuery,
	expenseTabQueryValue,
	formatVnd,
	nextExpenseQuery,
	parseExpenseId,
} from '~/utils/expense.utils';

// `useModuleAccess` đọc store khi được gọi; ở đây chỉ dùng hàm thuần nên store giả là đủ.
vi.mock('~/stores/auth', () => ({ useAuthStore: () => ({ modules: [] }) }));

describe('Tạm ứng và thanh toán: tab và đường dẫn', () => {
	it('?tab=cho-duyet mở tab Chờ tôi duyệt, còn lại về Phiếu của tôi', () => {
		expect(expenseTabFromQuery('cho-duyet')).toBe('pending');
		expect(expenseTabFromQuery(['cho-duyet'])).toBe('pending');
		expect(expenseTabFromQuery(undefined)).toBe('mine');
		expect(expenseTabFromQuery('')).toBe('mine');
		expect(expenseTabFromQuery('pending')).toBe('mine');
		expect(expenseTabFromQuery('la')).toBe('mine');
	});

	it('tab mặc định không ghi lên đường dẫn, tab chờ duyệt ghi đúng chữ máy chủ dùng trong thông báo', () => {
		expect(expenseTabQueryValue('mine')).toBeUndefined();
		expect(expenseTabQueryValue('pending')).toBe('cho-duyet');
	});

	it('đổi tab giữ các tham số khác và phiếu đang mở', () => {
		expect(nextExpenseQuery({ id: '4', foo: 'x' }, { tab: 'pending' })).toEqual({ id: '4', foo: 'x', tab: 'cho-duyet' });
		expect(nextExpenseQuery({ tab: 'cho-duyet', id: '4' }, { tab: 'mine' })).toEqual({ id: '4' });
	});

	it('mở và đóng khung chi tiết chỉ đổi `id`', () => {
		expect(nextExpenseQuery({ tab: 'cho-duyet' }, { id: 12 })).toEqual({ tab: 'cho-duyet', id: '12' });
		expect(nextExpenseQuery({ tab: 'cho-duyet', id: '12' }, { id: null })).toEqual({ tab: 'cho-duyet' });
		// Không đụng tới query đang có của trang.
		const current = { id: '1' };
		nextExpenseQuery(current, { id: null });
		expect(current).toEqual({ id: '1' });
	});

	it('`?id=` chỉ nhận số nguyên dương', () => {
		expect(parseExpenseId('12')).toBe(12);
		expect(parseExpenseId(['7', '8'])).toBe(7);
		expect(parseExpenseId(undefined)).toBeNull();
		expect(parseExpenseId('')).toBeNull();
		expect(parseExpenseId('0')).toBeNull();
		expect(parseExpenseId('-3')).toBeNull();
		expect(parseExpenseId('1.5')).toBeNull();
		expect(parseExpenseId('abc')).toBeNull();
	});
});

describe('Tạm ứng và thanh toán: hiển thị', () => {
	it('số tiền có dấu chấm nhóm nghìn và ký hiệu đồng', () => {
		expect(formatVnd(1200000)).toBe('1.200.000 ₫');
		expect(formatVnd(5000000)).toBe('5.000.000 ₫');
		expect(formatVnd(450000)).toBe('450.000 ₫');
		expect(formatVnd(0)).toBe('0 ₫');
		expect(formatVnd(999999999999999)).toBe('999.999.999.999.999 ₫');
	});

	it('không có số thì hiện gạch ngang, không hiện 0', () => {
		expect(formatVnd(null)).toBe('—');
		expect(formatVnd(undefined)).toBe('—');
		expect(formatVnd(Number.NaN)).toBe('—');
	});

	it('nháp chưa có số hiệu thì hiện chữ Nháp', () => {
		expect(expenseCodeText('TU-0001/2026')).toBe('TU-0001/2026');
		expect(expenseCodeText(null)).toBe('Nháp');
		expect(expenseCodeText('  ')).toBe('Nháp');
	});

	it('mọi trạng thái đều có màu nhãn', () => {
		for (const status of ['DRAFT', 'PENDING', 'RETURNED', 'REJECTED', 'CANCELLED', 'APPROVED'] as const) {
			expect(EXPENSE_STATUS_CLASS[status]).toBeTruthy();
		}
	});
});

describe('Tạm ứng và thanh toán: khung module', () => {
	it('trang chính và cài đặt thuộc module EXPENSE', () => {
		expect(MODULE_ROUTES.EXPENSE).toEqual(['/tam-ung-thanh-toan', '/management/expense']);
		expect(moduleOfPath('/tam-ung-thanh-toan')).toBe('EXPENSE');
		expect(moduleOfPath('/management/expense/settings')).toBe('EXPENSE');
		expect(moduleOfPath('/tam-ung')).toBeNull();
	});

	it('ô `exp` của lưới phân hệ mở vào trang chính, mục menu thuộc module EXPENSE', () => {
		const app = APP_MODULES.find(a => a.code === 'exp');
		expect(app?.home).toBe('/tam-ung-thanh-toan');
		expect(app?.routes).toContain(app?.home);
		expect(app?.items.map(i => [i.label, i.route, i.module, i.scope])).toEqual([
			['Tạm ứng và thanh toán', '/tam-ung-thanh-toan', 'EXPENSE', 'personal'],
		]);
	});

	it('thông báo phiếu chi mở khung chi tiết, không rẽ theo vai trò', () => {
		expect(resolveNotificationRoute('expense_request', 9, 'EMPLOYEE')).toBe('/tam-ung-thanh-toan?id=9');
		expect(resolveNotificationRoute('expense_request', 9, 'ADMIN')).toBe('/tam-ung-thanh-toan?id=9');
		expect(resolveNotificationRoute('expense_request', null, 'MANAGER')).toBe('/tam-ung-thanh-toan');
	});
});
