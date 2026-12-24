import { describe, expect, it } from 'vitest';
import type { ExpensePendingItem } from '~/types/expense.types';
import {
	expenseOnBehalfText,
	expensePendingDueText,
	expensePendingUrl,
	expenseSubmissionActorText,
	expenseSubmissionByOther,
	expenseTabFromQuery,
	parseExpenseId,
} from '~/utils/expense.utils';

const nv = { id: 12, code: 'NV-0003', fullName: 'Nguyễn Văn Nhân' };
const kt = { id: 14, code: 'NV-0005', fullName: 'Trần Thị Kế' };
const at = '15/12/2026 10:30';

describe('Lần gửi: ai mở lần gửi (owner, triggeredBy)', () => {
	it('lần 1 do người lập gửi', () => {
		const sub = { round: 1, owner: nv, triggeredBy: nv };
		expect(expenseSubmissionByOther(sub)).toBe(false);
		expect(expenseSubmissionActorText(sub, at)).toBe('Nguyễn Văn Nhân gửi lúc 15/12/2026 10:30.');
	});

	it('từ lần 2 người lập là nộp lại', () => {
		expect(expenseSubmissionActorText({ round: 3, owner: nv, triggeredBy: nv }, at)).toBe(
			'Nguyễn Văn Nhân nộp lại lúc 15/12/2026 10:30.',
		);
	});

	it('kế toán sửa tài khoản mở lần gửi mới: ghi tên kế toán, không ghi người lập gửi', () => {
		const sub = { round: 2, owner: nv, triggeredBy: kt };
		expect(expenseSubmissionByOther(sub)).toBe(true);
		expect(expenseSubmissionActorText(sub, at)).toBe(
			'Trần Thị Kế sửa tài khoản lúc 15/12/2026 10:30, phiếu duyệt lại từ đầu.',
		);
	});

	it('thiếu owner hoặc triggeredBy thì không đoán là kế toán', () => {
		expect(expenseSubmissionByOther({ owner: null, triggeredBy: kt })).toBe(false);
		expect(expenseSubmissionActorText({ round: 1, owner: null, triggeredBy: kt }, at)).toBe('Trần Thị Kế gửi lúc 15/12/2026 10:30.');
		expect(expenseSubmissionActorText({ round: 2, owner: nv, triggeredBy: null }, at)).toBe(
			'Nguyễn Văn Nhân nộp lại lúc 15/12/2026 10:30.',
		);
		expect(expenseSubmissionActorText({ round: 1, owner: null, triggeredBy: null }, at)).toBe('Gửi lúc 15/12/2026 10:30.');
	});
});

describe('Tab Phiếu chi của Duyệt đơn', () => {
	const step = (patch: Partial<ExpensePendingItem['myStep']> = {}): ExpensePendingItem['myStep'] => ({
		order: 1,
		name: 'Trưởng phòng',
		dueAt: null,
		overdue: false,
		onBehalfOf: null,
		...patch,
	});
	const fmt = (iso: string) => `[${iso}]`;

	it('bấm dòng mở đúng phiếu ở tab Chờ tôi duyệt của trang Tạm ứng và thanh toán', () => {
		const url = expensePendingUrl(42);
		expect(url).toBe('/tam-ung-thanh-toan?tab=cho-duyet&id=42');
		const query = new URLSearchParams(url.split('?')[1]);
		expect(expenseTabFromQuery(query.get('tab'))).toBe('pending');
		expect(parseExpenseId(query.get('id'))).toBe(42);
	});

	it('hạn: không có hạn, còn hạn, quá hạn', () => {
		expect(expensePendingDueText(step(), fmt)).toBe('Không có hạn');
		expect(expensePendingDueText(step({ dueAt: '2026-12-20T03:00:00.000Z' }), fmt)).toBe('Hạn [2026-12-20T03:00:00.000Z]');
		expect(expensePendingDueText(step({ dueAt: '2026-12-01T03:00:00.000Z', overdue: true }), fmt)).toBe(
			'Quá hạn từ [2026-12-01T03:00:00.000Z]',
		);
	});

	it('duyệt thay theo uỷ quyền ghi tên người vắng mặt', () => {
		expect(expenseOnBehalfText(step())).toBeNull();
		expect(expenseOnBehalfText(step({ onBehalfOf: { id: 3, fullName: 'Lê Trưởng Phòng' } as ExpensePendingItem['myStep']['onBehalfOf'] }))).toBe(
			'Bạn duyệt thay Lê Trưởng Phòng',
		);
	});
});
