import { describe, expect, it } from 'vitest';
import type { ExpenseSubmission, ExpenseTimelineEntry } from '~/types/expense.types';
import {
	expenseAdminLimitText,
	expenseApproverHint,
	expenseBeneficiaryFormFromDetail,
	expenseBeneficiaryNeedsRestart,
	expenseBeneficiaryPayload,
	expenseDiffValue,
	expenseDiffView,
	expenseErrorIsStale,
	expenseOverrideDecisionOptions,
	expenseReceiverChoices,
	expenseTimelineGroups,
} from '~/utils/expense.utils';

const person = (id: number, fullName: string) => ({ id, fullName });

describe('Ô chọn người nhận lượt', () => {
	const people = [person(1, 'Quản trị'), person(2, 'Trưởng phòng'), person(3, 'Người lập'), person(4, 'Kế toán'), person(5, 'Kế toán trưởng')];

	it('bỏ chính mình, người lập và người đang giữ lượt', () => {
		const out = expenseReceiverChoices(people, { selfId: 4, submitterId: 3, holderIds: [1, 4] });
		expect(out.map(p => p.id)).toEqual([2, 5]);
	});

	it('thiếu thông tin nào thì chỉ bỏ những người đã biết', () => {
		expect(expenseReceiverChoices(people, { selfId: null, submitterId: null }).length).toBe(5);
		expect(expenseReceiverChoices(people, { holderIds: [2] }).map(p => p.id)).toEqual([1, 3, 4, 5]);
	});

	it('không đổi mảng gốc, giữ thứ tự danh bạ', () => {
		const copy = [...people];
		expenseReceiverChoices(people, { selfId: 1 });
		expect(people).toEqual(copy);
	});
});

describe('Duyệt thay của quản trị viên (V-27)', () => {
	it('đã đồng ý ở bước khác thì có câu giải thích kèm tên bước', () => {
		expect(expenseAdminLimitText({ order: 1, name: 'Trưởng phòng' })).toBe(
			'Bạn đã đồng ý bằng quyền quản trị ở bước Trưởng phòng của phiếu này nên không đồng ý thay được bước khác.',
		);
		expect(expenseAdminLimitText(null)).toBeNull();
	});

	it('canOverrideApprove false thì bỏ lựa chọn Đồng ý, còn Từ chối và Trả lại', () => {
		expect(expenseOverrideDecisionOptions(true).map(o => o.value)).toEqual(['APPROVE', 'REJECT', 'RETURN']);
		expect(expenseOverrideDecisionOptions(false).map(o => o.value)).toEqual(['REJECT', 'RETURN']);
	});
});

describe('Câu đầu khối duyệt chỉ đọc cờ máy chủ', () => {
	const step = { order: 2, name: 'Kế toán kiểm', dueAt: null, overdue: false, approvers: [] };
	const flags = { canApprove: false, canReject: false, canReturn: false, canTransfer: false, canReassign: false, canOverride: false };

	it('có nút quyết định thì là đến lượt bạn', () => {
		expect(expenseApproverHint({ ...flags, currentStep: step, canReject: true, canReturn: true })).toBe(
			'Đến lượt bạn duyệt ở bước Kế toán kiểm.',
		);
	});

	it('giữ lượt mà thiếu quyền của bước (người điều phối) thì chỉ cho việc còn làm được', () => {
		const withReassign = expenseApproverHint({ ...flags, currentStep: step, canTransfer: true, canReassign: true });
		expect(withReassign).toContain('không có quyền quyết định');
		expect(withReassign).toContain('đổi người duyệt');
		const transferOnly = expenseApproverHint({ ...flags, currentStep: step, canTransfer: true });
		expect(transferOnly).not.toContain('đổi người duyệt');
	});

	it('không giữ lượt mà có quyền đổi người duyệt hay duyệt thay thì chỉ nói phiếu đang chờ', () => {
		expect(expenseApproverHint({ ...flags, currentStep: step, canOverride: true })).toBe('Phiếu đang chờ ở bước Kế toán kiểm.');
		expect(expenseApproverHint({ ...flags, currentStep: null, canOverride: true })).toBeNull();
		expect(expenseApproverHint({ ...flags, currentStep: step })).toBeNull();
	});
});

describe('Lỗi do màn đã cũ', () => {
	it('409 người khác vừa xử lý, 403 giới hạn quản trị viên thì tải lại', () => {
		for (const code of ['REQUEST_NOT_PENDING', 'EXPENSE_REQUEST_NOT_PENDING', 'EXPENSE_ADMIN_STEP_LIMIT', 'EXPENSE_STEP_PERMISSION_REQUIRED']) {
			expect(expenseErrorIsStale(code)).toBe(true);
		}
	});

	it('người nhận thiếu quyền, thiếu lý do thì giữ hộp để chọn lại', () => {
		for (const code of ['EXPENSE_RECEIVER_PERMISSION_REQUIRED', 'EXPENSE_RECEIVER_ADMIN_STEP_LIMIT', 'EXPENSE_NOTE_REQUIRED', null]) {
			expect(expenseErrorIsStale(code)).toBe(false);
		}
	});
});

describe('Sửa tài khoản nhận tiền (V-25)', () => {
	it('chờ duyệt và đã duyệt thì hỏi duyệt lại từ đầu, bị trả lại thì không', () => {
		expect(expenseBeneficiaryNeedsRestart('PENDING')).toBe(true);
		expect(expenseBeneficiaryNeedsRestart('APPROVED')).toBe(true);
		expect(expenseBeneficiaryNeedsRestart('RETURNED')).toBe(false);
	});

	it('điền sẵn giá trị đang có; gửi đủ bốn ô, ô trống là null, lý do cắt khoảng trắng', () => {
		const form = expenseBeneficiaryFormFromDetail({
			beneficiaryName: 'NGUYEN THI LAN',
			bankName: 'Vietcombank',
			bankBranch: null,
			bankAccountNumber: '0011004455667',
		});
		expect(form).toEqual({
			beneficiaryName: 'NGUYEN THI LAN',
			bankName: 'Vietcombank',
			bankBranch: '',
			bankAccountNumber: '0011004455667',
			note: '',
		});
		form.bankAccountNumber = ' 99887766 ';
		form.bankName = '  ';
		form.note = '  Người lập đổi tài khoản  ';
		expect(expenseBeneficiaryPayload(form)).toEqual({
			beneficiaryName: 'NGUYEN THI LAN',
			bankName: null,
			bankBranch: null,
			bankAccountNumber: '99887766',
			note: 'Người lập đổi tài khoản',
		});
	});
});

describe('Dòng thời gian', () => {
	const entry = (over: Partial<ExpenseTimelineEntry>): ExpenseTimelineEntry => ({
		id: 1,
		round: 1,
		action: 'SUBMIT',
		actionLabel: 'Gửi phiếu',
		actor: person(3, 'Nguyễn Thị Lan'),
		onBehalfOf: null,
		stepOrder: null,
		note: null,
		detail: null,
		createdAt: '2026-12-15T08:00:00.000Z',
		...over,
	});

	const timeline: ExpenseTimelineEntry[] = [
		entry({ id: 1 }),
		entry({ id: 2, action: 'APPROVE', actionLabel: 'Đồng ý', actor: person(2, 'Trần Văn Hùng'), stepOrder: 1, createdAt: '2026-12-15T09:00:00.000Z' }),
		entry({ id: 4, round: 2, action: 'RESUBMIT', actionLabel: 'Nộp lại', createdAt: '2026-12-15T10:00:00.000Z' }),
		entry({
			id: 3,
			round: 2,
			action: 'AMEND',
			actionLabel: 'Sửa phiếu',
			actor: person(4, 'Lê Thu Hà'),
			note: 'Lê Thu Hà sửa tài khoản: sai số → duyệt lại từ đầu',
			createdAt: '2026-12-15T10:00:00.000Z',
		}),
		entry({ id: 5, round: 2, action: 'REASSIGN', actionLabel: 'Đổi người duyệt', actor: null, stepOrder: 2, createdAt: '2026-12-15T11:00:00.000Z' }),
	];

	it('vòng mới nhất lên trước, có tiêu đề vòng khi phiếu đã qua nhiều vòng', () => {
		const groups = expenseTimelineGroups(timeline, 2, { 2: 'Kế toán kiểm' });
		expect(groups.map(g => g.round)).toEqual([2, 1]);
		expect(groups[0]!.heading).toBe('Vòng 2, vòng hiện tại');
		expect(groups[1]!.heading).toBe('Vòng 1');
	});

	it('dòng Sửa phiếu của kế toán đứng trước Nộp lại khi cùng lúc, nhãn lấy của máy chủ', () => {
		const rows = expenseTimelineGroups(timeline, 2)[0]!.rows;
		expect(rows.map(r => r.actionLabel)).toEqual(['Sửa phiếu', 'Nộp lại', 'Đổi người duyệt']);
		expect(rows[0]!.who).toBe('Lê Thu Hà');
		expect(rows[0]!.note).toContain('sửa tài khoản');
		expect(rows[0]!.tone).toBe('bg-indigo-500');
	});

	it('việc hệ thống tự làm ghi "Hệ thống"; bước của vòng hiện tại có tên bước, vòng cũ chỉ có số', () => {
		const groups = expenseTimelineGroups(timeline, 2, { 1: 'Trưởng phòng', 2: 'Kế toán kiểm' });
		const reassign = groups[0]!.rows[2]!;
		expect(reassign.who).toBe('Hệ thống');
		expect(reassign.stepText).toBe('Bước 2: Kế toán kiểm');
		expect(groups[1]!.rows[1]!.stepText).toBe('Bước 1');
	});

	it('phiếu một vòng thì không có tiêu đề vòng; duyệt theo uỷ quyền có câu duyệt thay', () => {
		const groups = expenseTimelineGroups(
			[entry({ id: 9, action: 'APPROVE', actionLabel: 'Đồng ý', actor: person(7, 'Lê Văn Dũng'), onBehalfOf: person(2, 'Đỗ Thị Lan') })],
			1,
		);
		expect(groups[0]!.heading).toBe('');
		expect(groups[0]!.rows[0]!.onBehalfText).toBe('Lê Văn Dũng duyệt thay Đỗ Thị Lan');
	});
});

describe('Lần gửi và phần đổi', () => {
	const snapshotLine = (lineId: number, order: number, content: string, amount: string) => ({
		lineId,
		order,
		content,
		invoiceNumber: null,
		amount,
		note: null,
	});

	const submission = (diff: ExpenseSubmission['diff']): Pick<ExpenseSubmission, 'diff' | 'snapshot'> => ({
		diff,
		snapshot: {
			schemaVersion: 1,
			request: {
				kind: 'PAYMENT',
				code: 'DNTT-0001/2026',
				title: 'Thăm dò phần đổi (sửa)',
				description: null,
				categoryId: 1,
				categoryName: 'Công tác phí',
				amount: '200000',
				paymentDeadline: null,
				departmentId: 1,
				departmentName: 'Kinh doanh',
				beneficiaryKind: 'EMPLOYEE',
				beneficiaryName: null,
				bankName: null,
				bankBranch: null,
				bankAccountNumber: null,
			},
			lines: [snapshotLine(4, 1, 'Dòng A sửa', '150000'), snapshotLine(6, 2, 'Dòng C mới', '50000')],
			attachments: [],
		},
	});

	it('lần gửi đầu không có gì để so', () => {
		expect(expenseDiffView(submission(null))).toBeNull();
	});

	// Dữ liệu lấy đúng response thật của sandbox (`GET …/submissions/2`).
	it('dòng thêm, bớt, sửa và ô phiếu đổi thành câu đọc được, tiền định dạng VND', () => {
		const view = expenseDiffView(
			submission({
				request: [
					{ field: 'title', before: 'Thăm dò phần đổi', after: 'Thăm dò phần đổi (sửa)' },
					{ field: 'amount', before: '300000', after: '200000' },
					{ field: 'bankAccountNumber', before: '99887766', after: '11223344' },
					{ field: 'categoryId', before: 1, after: 2 },
				],
				lines: {
					added: [snapshotLine(6, 2, 'Dòng C mới', '50000')],
					removed: [{ ...snapshotLine(5, 2, 'Dòng B', '200000'), invoiceNumber: 'HD1' }],
					changed: [
						{
							lineId: 4,
							changes: [
								{ field: 'content', before: 'Dòng A', after: 'Dòng A sửa' },
								{ field: 'amount', before: '100000', after: '150000' },
							],
						},
					],
				},
				attachments: { added: [], removed: [], moved: [] },
			}),
		)!;
		expect(view.empty).toBe(false);
		expect(view.request).toEqual([
			{ label: 'Tiêu đề', before: 'Thăm dò phần đổi', after: 'Thăm dò phần đổi (sửa)' },
			{ label: 'Tổng tiền', before: '300.000 ₫', after: '200.000 ₫' },
			{ label: 'Số tài khoản', before: '99887766', after: '11223344' },
		]);
		expect(view.lines.map(l => [l.label, l.text])).toEqual([
			['Thêm dòng', 'Dòng C mới · 50.000 ₫'],
			['Bỏ dòng', 'Dòng B · 200.000 ₫'],
			['Sửa dòng', 'Dòng A sửa · 150.000 ₫'],
		]);
		expect(view.lines[2]!.changes).toEqual([
			{ label: 'Nội dung', before: 'Dòng A', after: 'Dòng A sửa' },
			{ label: 'Số tiền', before: '100.000 ₫', after: '150.000 ₫' },
		]);
	});

	it('chứng từ thêm, gỡ, chuyển dòng gọi đúng tên dòng, kể cả dòng đã bỏ ở lần trước', () => {
		const view = expenseDiffView(
			submission({
				request: [],
				lines: { added: [], removed: [], changed: [] },
				attachments: {
					added: [{ attachmentId: 1, lineId: 4, fileName: 'hoa-don.png', mimeType: 'image/png', size: 10 }],
					removed: [{ attachmentId: 2, lineId: null, fileName: 'cu.pdf', mimeType: 'application/pdf', size: 10 }],
					moved: [{ attachmentId: 3, fileName: 've.pdf', fromLineId: 5, toLineId: null }],
				},
			}),
			[snapshotLine(5, 2, 'Dòng B', '200000')],
		)!;
		expect(view.attachments.map(a => a.text)).toEqual([
			'Thêm chứng từ hoa-don.png',
			'Gỡ chứng từ cu.pdf',
			'Chuyển chứng từ ve.pdf từ dòng "Dòng B" sang chứng từ chung',
		]);
	});

	it('nộp lại không đổi gì thì báo rỗng; giá trị trống, ngày hiện dễ đọc', () => {
		const view = expenseDiffView(
			submission({ request: [], lines: { added: [], removed: [], changed: [] }, attachments: { added: [], removed: [], moved: [] } }),
		)!;
		expect(view.empty).toBe(true);
		expect(expenseDiffValue('bankBranch', null)).toBe('(trống)');
		expect(expenseDiffValue('paymentDeadline', '2026-12-20')).toBe('20/12/2026');
	});
});
