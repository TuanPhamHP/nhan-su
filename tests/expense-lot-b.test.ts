import { describe, expect, it } from 'vitest';
import type { ExpenseRequestDetail } from '~/types/expense.types';
import { formatNumberTyping } from '~/utils/number-input';
import {
	EXPENSE_MINE_TABS,
	EXPENSE_MINE_TAB_STATUSES,
	emptyExpenseForm,
	expenseAttachmentPlace,
	expenseCodeSearchParam,
	expenseCreatePayload,
	expenseFormFromDetail,
	expenseLinesTotal,
	expenseMineStatusParam,
	expenseMineTabFromQuery,
	expenseMineTabOfStatus,
	expenseMineTabQueryValue,
	expenseUpdatePayload,
	expenseErrorCode,
	moveExpenseLine,
	nextExpenseQuery,
	validateExpenseForm,
	vndInWords,
	type ExpenseFormState,
} from '~/utils/expense.utils';

describe('Phiếu của tôi: tab con và đường dẫn', () => {
	it('mỗi tab con hỏi đúng trạng thái, Đã xong gom ba trạng thái trong một lần gọi', () => {
		expect(expenseMineStatusParam('draft')).toBe('DRAFT');
		expect(expenseMineStatusParam('pending')).toBe('PENDING');
		expect(expenseMineStatusParam('returned')).toBe('RETURNED');
		expect(expenseMineStatusParam('done')).toBe('APPROVED,REJECTED,CANCELLED');
	});

	it('mọi trạng thái nằm ở đúng một tab con', () => {
		const all = EXPENSE_MINE_TABS.flatMap(tab => EXPENSE_MINE_TAB_STATUSES[tab]);
		expect([...all].sort()).toEqual(['APPROVED', 'CANCELLED', 'DRAFT', 'PENDING', 'REJECTED', 'RETURNED']);
		expect(expenseMineTabOfStatus('DRAFT')).toBe('draft');
		expect(expenseMineTabOfStatus('PENDING')).toBe('pending');
		expect(expenseMineTabOfStatus('RETURNED')).toBe('returned');
		expect(expenseMineTabOfStatus('APPROVED')).toBe('done');
		expect(expenseMineTabOfStatus('REJECTED')).toBe('done');
		expect(expenseMineTabOfStatus('CANCELLED')).toBe('done');
	});

	it('?phieu= tiếng Việt không dấu; Nháp mặc định không ghi lên đường dẫn', () => {
		expect(expenseMineTabFromQuery('dang-duyet')).toBe('pending');
		expect(expenseMineTabFromQuery('can-bo-sung')).toBe('returned');
		expect(expenseMineTabFromQuery(['da-xong'])).toBe('done');
		expect(expenseMineTabFromQuery(undefined)).toBe('draft');
		expect(expenseMineTabFromQuery('nhap')).toBe('draft');
		expect(expenseMineTabFromQuery('PENDING')).toBe('draft');
		expect(expenseMineTabQueryValue('draft')).toBeUndefined();
		for (const tab of EXPENSE_MINE_TABS) {
			expect(expenseMineTabFromQuery(expenseMineTabQueryValue(tab))).toBe(tab);
		}
	});

	it('đổi tab con giữ tab lớn và phiếu đang mở', () => {
		expect(nextExpenseQuery({ id: '3' }, { mineTab: 'done' })).toEqual({ id: '3', phieu: 'da-xong' });
		expect(nextExpenseQuery({ phieu: 'da-xong', tab: 'cho-duyet' }, { mineTab: 'draft' })).toEqual({ tab: 'cho-duyet' });
	});

	it('ô tìm số hiệu bỏ khoảng trắng hai đầu, rỗng là không lọc', () => {
		expect(expenseCodeSearchParam('  TU-0001/2026 ')).toBe('TU-0001/2026');
		expect(expenseCodeSearchParam('   ')).toBeUndefined();
		expect(expenseCodeSearchParam(undefined)).toBeUndefined();
	});
});

describe('Số tiền bằng chữ, cùng luật với máy chủ', () => {
	it.each([
		[0, 'Không đồng'],
		[5000000, 'Năm triệu đồng'],
		[1200000, 'Một triệu hai trăm nghìn đồng'],
		[22200005, 'Hai mươi hai triệu hai trăm nghìn không trăm linh năm đồng'],
		[105, 'Một trăm linh năm đồng'],
		[15, 'Mười lăm đồng'],
		[21, 'Hai mươi mốt đồng'],
		[25, 'Hai mươi lăm đồng'],
		[11, 'Mười một đồng'],
		[1000001, 'Một triệu không trăm linh một đồng'],
		[1000000000, 'Một tỷ đồng'],
		[450000, 'Bốn trăm năm mươi nghìn đồng'],
		[999999999999999, 'Chín trăm chín mươi chín nghìn tỷ chín trăm chín mươi chín tỷ chín trăm chín mươi chín triệu chín trăm chín mươi chín nghìn chín trăm chín mươi chín đồng'],
	])('%d → %s', (amount, words) => {
		expect(vndInWords(amount)).toBe(words);
	});

	it('số âm, số lẻ, quá 15 chữ số thì không đoán', () => {
		expect(vndInWords(-1)).toBeNull();
		expect(vndInWords(1.5)).toBeNull();
		expect(vndInWords(1_000_000_000_000_000)).toBeNull();
	});
});

describe('Ô số tiền tự định dạng', () => {
	it('gõ 1200000 thì ô hiện 1.200.000 nhưng giá trị là số', () => {
		expect(formatNumberTyping('1200000', 0)).toEqual({ text: '1.200.000', value: 1200000 });
		expect(formatNumberTyping('3.200.0005', 0).value).toBe(32000005);
	});
});

function detailFixture(over: Partial<ExpenseRequestDetail> = {}): ExpenseRequestDetail {
	return {
		id: 7,
		kind: 'ADVANCE',
		kindLabel: 'Tạm ứng',
		status: 'RETURNED',
		statusLabel: 'Cần bổ sung',
		code: 'TU-0002/2026',
		legacyCode: null,
		title: 'Tạm ứng công tác',
		amount: 5000000,
		category: { id: 2, code: 'TRAVEL', name: 'Công tác phí' },
		employee: { id: 3, code: 'NV', fullName: 'Nguyễn Thị Lan' },
		department: { id: 1, name: 'Kinh doanh' },
		paymentDeadline: '2026-12-20',
		submittedAt: '2026-12-15T08:00:00.000Z',
		createdAt: '2026-12-15T08:00:00.000Z',
		updatedAt: '2026-12-15T08:00:00.000Z',
		description: null,
		amountInWords: 'Năm triệu đồng',
		beneficiaryKind: 'EMPLOYEE',
		beneficiaryKindLabel: 'Nhân viên',
		beneficiaryName: 'NGUYEN THI LAN',
		bankName: 'Vietcombank',
		bankBranch: null,
		bankAccountNumber: '0011004455667',
		beneficiaryDiffersFromProfile: false,
		round: 1,
		returnedAt: null,
		approvedAt: null,
		rejectedAt: null,
		cancelledAt: null,
		lines: [
			{ id: 12, order: 2, content: 'Khách sạn', invoiceNumber: null, amount: 1800000, note: null },
			{ id: 11, order: 1, content: 'Vé máy bay', invoiceNumber: 'HD-1', amount: 3200000, note: 'khứ hồi' },
		],
		attachments: [],
		currentStep: null,
		steps: [],
		timeline: [],
		canEdit: true,
		canSubmit: true,
		canDelete: false,
		canCancel: true,
		canApprove: false,
		canReject: false,
		canReturn: false,
		canTransfer: false,
		canOverride: false,
		canOverrideApprove: false,
		adminApprovedStep: null,
		canReassign: false,
		canEditBeneficiary: false,
		...over,
	};
}

describe('Biểu mẫu lập, sửa phiếu', () => {
	it('mở lại phiếu đã lưu: dòng theo thứ tự, giữ id, số đã nhập giữ nguyên', () => {
		const form = expenseFormFromDetail(detailFixture());
		expect(form.lines.map(l => [l.id, l.content, l.amount, l.invoiceNumber, l.note])).toEqual([
			[11, 'Vé máy bay', 3200000, 'HD-1', 'khứ hồi'],
			[12, 'Khách sạn', 1800000, '', ''],
		]);
		expect(form.categoryId).toBe(2);
		expect(form.paymentDeadline).toBe('2026-12-20');
		expect(form.bankBranch).toBe('');
	});

	it('tổng tạm cộng các dòng, ô trống tính 0', () => {
		expect(expenseLinesTotal([{ amount: 3200000 }, { amount: undefined }, { amount: 1800000 }])).toBe(5000000);
		expect(expenseLinesTotal([])).toBe(0);
	});

	it('đổi thứ tự dòng trả mảng mới, ra ngoài biên thì giữ nguyên', () => {
		const lines = ['a', 'b', 'c'];
		expect(moveExpenseLine(lines, 0, 1)).toEqual(['b', 'a', 'c']);
		expect(moveExpenseLine(lines, 2, -1)).toEqual(['a', 'c', 'b']);
		expect(moveExpenseLine(lines, 0, -1)).toBe(lines);
		expect(moveExpenseLine(lines, 2, 1)).toBe(lines);
		expect(lines).toEqual(['a', 'b', 'c']);
	});

	it('kiểm trước khi gửi: thiếu danh mục, tiêu đề, nội dung, số tiền', () => {
		const form = emptyExpenseForm('ADVANCE');
		expect(validateExpenseForm(form)).toEqual([
			'Bạn chọn danh mục khoản chi.',
			'Bạn nhập tiêu đề phiếu.',
			'Dòng 1: bạn nhập nội dung chi.',
			'Dòng 1: bạn nhập số tiền.',
		]);
		const ok: ExpenseFormState = { ...form, categoryId: 1, title: 'Tạm ứng', lines: [] };
		// Không có dòng vẫn lưu nháp được; gửi duyệt thì máy chủ trả câu của nó.
		expect(validateExpenseForm(ok)).toEqual([]);
	});

	it('tạm ứng không gửi bốn ô người nhận, ngân hàng (V-25)', () => {
		const form: ExpenseFormState = {
			...emptyExpenseForm('ADVANCE'),
			categoryId: 1,
			title: '  Tạm ứng  ',
			bankAccountNumber: '999',
			bankName: 'ACB',
			lines: [{ key: 'k', content: ' Vé ', invoiceNumber: '', amount: 1200000, note: '' }],
		};
		const dto = expenseCreatePayload(form);
		expect(dto).toEqual({ kind: 'ADVANCE', categoryId: 1, title: 'Tạm ứng', lines: [{ content: 'Vé', amount: 1200000 }] });
		const update = expenseUpdatePayload(form);
		expect(update).not.toHaveProperty('bankAccountNumber');
		expect(update).not.toHaveProperty('beneficiaryName');
	});

	it('đề nghị thanh toán gửi tài khoản đã nhập; sửa thì ô trống gửi null để xoá', () => {
		const form: ExpenseFormState = {
			...emptyExpenseForm('PAYMENT'),
			categoryId: 3,
			title: 'Trả tiền in ấn',
			beneficiaryName: 'Công ty In Nhanh',
			bankName: 'Techcombank',
			bankAccountNumber: '19033334444',
			lines: [{ key: 'k', content: 'In tờ rơi', invoiceNumber: 'HD-9', amount: 2500000, note: '' }],
		};
		expect(expenseCreatePayload(form)).toMatchObject({
			kind: 'PAYMENT',
			beneficiaryName: 'Công ty In Nhanh',
			bankName: 'Techcombank',
			bankAccountNumber: '19033334444',
		});
		expect(expenseCreatePayload(form)).not.toHaveProperty('bankBranch');
		expect(expenseUpdatePayload(form)).toMatchObject({ bankBranch: null, description: null, paymentDeadline: null });
	});

	it('sửa dòng gửi cả bộ theo thứ tự, dòng cũ kèm id; replaceAll chỉ khi người dùng đồng ý', () => {
		const form = expenseFormFromDetail(detailFixture());
		form.lines = moveExpenseLine(form.lines, 0, 1);
		form.lines.push({ key: 'n', content: 'Taxi', invoiceNumber: '', amount: 200000, note: '' });
		const dto = expenseUpdatePayload(form);
		expect(dto.lines).toEqual([
			{ id: 12, content: 'Khách sạn', amount: 1800000 },
			{ id: 11, content: 'Vé máy bay', invoiceNumber: 'HD-1', amount: 3200000, note: 'khứ hồi' },
			{ content: 'Taxi', amount: 200000 },
		]);
		expect(dto).not.toHaveProperty('replaceAll');
		expect(expenseUpdatePayload(form, true).replaceAll).toBe(true);
	});

	it('chứng từ ghi rõ gắn vào dòng nào', () => {
		const lines = [
			{ id: 11, content: 'Vé máy bay' },
			{ id: 12, content: '' },
		];
		expect(expenseAttachmentPlace(null, lines)).toBe('Chứng từ chung');
		expect(expenseAttachmentPlace(11, lines)).toBe('Dòng 1: Vé máy bay');
		expect(expenseAttachmentPlace(12, lines)).toBe('Dòng 2');
		expect(expenseAttachmentPlace(99, lines)).toMatch(/vừa bỏ/);
	});

	it('đọc mã lỗi máy chủ từ lỗi đã bọc', () => {
		const err = Object.assign(new Error('Lưu như vậy sẽ thay toàn bộ dòng'), {
			data: { error: { code: 'EXPENSE_LINES_REPLACE_UNCONFIRMED' } },
		});
		expect(expenseErrorCode(err)).toBe('EXPENSE_LINES_REPLACE_UNCONFIRMED');
		expect(expenseErrorCode(new Error('x'))).toBeNull();
		expect(expenseErrorCode(null)).toBeNull();
	});
});
