import type {
	CreateExpenseRequestDto,
	ExpenseAdminApprovedStep,
	ExpenseFieldChange,
	ExpenseKind,
	ExpenseLineInput,
	ExpenseOverrideDecision,
	ExpensePendingItem,
	ExpenseRequestDetail,
	ExpenseRequestStatus,
	ExpenseSnapshotLine,
	ExpenseSubmission,
	ExpenseSubmissionSummary,
	ExpenseTimelineEntry,
	UpdateExpenseBeneficiaryDto,
	UpdateExpenseRequestDto,
} from '~/types/expense.types';

/**
 * Hàm thuần của trang Tạm ứng và thanh toán (`/tam-ung-thanh-toan`, V-13). Tách khỏi trang để kiểm bằng vitest.
 */

// ─── Tab ↔ đường dẫn ──────────────────────────────────────────────────────────

/** `mine`: Phiếu của tôi. `pending`: Chờ tôi duyệt. */
export const EXPENSE_TABS = ['mine', 'pending'] as const;
export type ExpenseTab = (typeof EXPENSE_TABS)[number];

export const EXPENSE_TAB_LABELS: Record<ExpenseTab, string> = {
	mine: 'Phiếu của tôi',
	pending: 'Chờ tôi duyệt',
};

/**
 * Giá trị `?tab=` của từng tab. Thông báo của máy chủ mở hộp chờ duyệt bằng `?tab=cho-duyet` (bridge expense mục 3),
 * nên chữ này là hợp đồng với máy chủ, không đổi tuỳ ý. Tab mặc định không ghi lên đường dẫn.
 */
const TAB_QUERY: Record<ExpenseTab, string | undefined> = {
	mine: undefined,
	pending: 'cho-duyet',
};

function firstValue(raw: unknown): unknown {
	return Array.isArray(raw) ? raw[0] : raw;
}

/** `?tab=` → tab. Giá trị lạ hoặc thiếu thì về Phiếu của tôi. */
export function expenseTabFromQuery(raw: unknown): ExpenseTab {
	const value = firstValue(raw);
	return value === TAB_QUERY.pending ? 'pending' : 'mine';
}

/** Tab → giá trị `?tab=`; `undefined` là bỏ khỏi đường dẫn. */
export function expenseTabQueryValue(tab: ExpenseTab): string | undefined {
	return TAB_QUERY[tab];
}

/** `?id=` → id phiếu; không phải số nguyên dương thì `null`. */
export function parseExpenseId(raw: unknown): number | null {
	const value = firstValue(raw);
	if (value == null || value === '') return null;
	const id = Number(value);
	return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Đường mở một phiếu chờ duyệt từ nơi khác (tab "Phiếu chi" của Duyệt đơn, lô D): trang Tạm ứng và thanh toán ở tab
 * Chờ tôi duyệt, khung chi tiết mở sẵn đúng phiếu. Cùng hai tham số với đường thông báo máy chủ mở.
 */
export function expensePendingUrl(id: number): string {
	return `/tam-ung-thanh-toan?tab=${TAB_QUERY.pending}&id=${id}`;
}

// ─── Hộp chờ duyệt ────────────────────────────────────────────────────────────

/** Câu hạn của bước tôi giữ. `fmt` định dạng ngày giờ (truyền `formatDateTime`), tách ra để kiểm không phụ thuộc múi giờ. */
export function expensePendingDueText(step: ExpensePendingItem['myStep'], fmt: (iso: string) => string): string {
	if (!step.dueAt) return 'Không có hạn';
	return step.overdue ? `Quá hạn từ ${fmt(step.dueAt)}` : `Hạn ${fmt(step.dueAt)}`;
}

/** Duyệt thay theo uỷ quyền: máy chủ trả `onBehalfOf` là người vắng mặt. */
export function expenseOnBehalfText(step: ExpensePendingItem['myStep']): string | null {
	return step.onBehalfOf ? `Bạn duyệt thay ${step.onBehalfOf.fullName}` : null;
}

// ─── Tab con của "Phiếu của tôi" (lô B) ───────────────────────────────────────

/** Bốn tab con theo trạng thái phiếu. */
export const EXPENSE_MINE_TABS = ['draft', 'pending', 'returned', 'done'] as const;
export type ExpenseMineTab = (typeof EXPENSE_MINE_TABS)[number];

export const EXPENSE_MINE_TAB_LABELS: Record<ExpenseMineTab, string> = {
	draft: 'Nháp',
	pending: 'Đang duyệt',
	returned: 'Cần bổ sung',
	done: 'Đã xong',
};

/**
 * Trạng thái máy chủ của từng tab con. "Đã xong" gom ba trạng thái và gọi một lần bằng `status` nhiều giá trị
 * (`status=APPROVED,REJECTED,CANCELLED`).
 */
export const EXPENSE_MINE_TAB_STATUSES: Record<ExpenseMineTab, readonly ExpenseRequestStatus[]> = {
	draft: ['DRAFT'],
	pending: ['PENDING'],
	returned: ['RETURNED'],
	done: ['APPROVED', 'REJECTED', 'CANCELLED'],
};

/** Giá trị `?phieu=`, tiếng Việt không dấu như `?tab=cho-duyet`. Tab con mặc định (Nháp) không ghi lên đường dẫn. */
const MINE_TAB_QUERY: Record<ExpenseMineTab, string | undefined> = {
	draft: undefined,
	pending: 'dang-duyet',
	returned: 'can-bo-sung',
	done: 'da-xong',
};

/** `?phieu=` → tab con. Giá trị lạ hoặc thiếu thì về Nháp. */
export function expenseMineTabFromQuery(raw: unknown): ExpenseMineTab {
	const value = firstValue(raw);
	const found = EXPENSE_MINE_TABS.find(tab => MINE_TAB_QUERY[tab] !== undefined && MINE_TAB_QUERY[tab] === value);
	return found ?? 'draft';
}

/** Tab con → giá trị `?phieu=`; `undefined` là bỏ khỏi đường dẫn. */
export function expenseMineTabQueryValue(tab: ExpenseMineTab): string | undefined {
	return MINE_TAB_QUERY[tab];
}

/** Tham số `status` gửi máy chủ cho một tab con, các trạng thái cách nhau dấu phẩy. */
export function expenseMineStatusParam(tab: ExpenseMineTab): string {
	return EXPENSE_MINE_TAB_STATUSES[tab].join(',');
}

/** Phiếu ở trạng thái này nằm ở tab con nào; dùng để mở đúng tab sau khi lưu, gửi, thu hồi. */
export function expenseMineTabOfStatus(status: ExpenseRequestStatus): ExpenseMineTab {
	return EXPENSE_MINE_TABS.find(tab => EXPENSE_MINE_TAB_STATUSES[tab].includes(status)) ?? 'draft';
}

/** Ô tìm số hiệu: bỏ khoảng trắng hai đầu; chuỗi rỗng là không lọc. Máy chủ so cả số mới và số cũ, không phân biệt hoa thường. */
export function expenseCodeSearchParam(raw: string | null | undefined): string | undefined {
	const value = (raw ?? '').trim();
	return value ? value : undefined;
}

type QueryValue = string | null | undefined | (string | null)[];

/**
 * Query mới sau khi đổi tab hoặc mở, đóng khung chi tiết; giữ nguyên các tham số khác trên đường dẫn.
 * `id: null` là đóng khung chi tiết.
 */
export function nextExpenseQuery(
	current: Record<string, QueryValue>,
	patch: { tab?: ExpenseTab; mineTab?: ExpenseMineTab; id?: number | null },
): Record<string, QueryValue> {
	const query: Record<string, QueryValue> = { ...current };
	if (patch.tab !== undefined) {
		const tabValue = expenseTabQueryValue(patch.tab);
		if (tabValue) query.tab = tabValue;
		else delete query.tab;
	}
	if (patch.mineTab !== undefined) {
		const mineValue = MINE_TAB_QUERY[patch.mineTab];
		if (mineValue) query.phieu = mineValue;
		else delete query.phieu;
	}
	if (patch.id !== undefined) {
		if (patch.id === null) delete query.id;
		else query.id = String(patch.id);
	}
	return query;
}

// ─── Hiển thị ─────────────────────────────────────────────────────────────────

const MONEY = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

/** Số tiền VND để đọc: `1200000` → `1.200.000 ₫`. Không có số thì gạch ngang, không hiện 0. */
export function formatVnd(amount: number | null | undefined): string {
	if (amount == null || !Number.isFinite(amount)) return '—';
	return `${MONEY.format(amount)} ₫`;
}

/** Số hiệu phiếu; nháp chưa có số hiệu thì hiện chữ "Nháp". */
export function expenseCodeText(code: string | null | undefined): string {
	return code?.trim() ? code : 'Nháp';
}

/** Màu nhãn trạng thái, cùng tông với nhãn của phiếu đề xuất. Chữ trên nhãn lấy `statusLabel` của máy chủ. */
export const EXPENSE_STATUS_CLASS: Record<ExpenseRequestStatus, string> = {
	DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
	PENDING: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300',
	RETURNED: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
	APPROVED: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
	REJECTED: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
	CANCELLED: 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
};

// ─── Số tiền bằng chữ ─────────────────────────────────────────────────────────

const WORD_DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const WORD_UNITS = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ'];

/** Trần số tiền của máy chủ (`numeric(15,0)`). */
export const EXPENSE_MAX_AMOUNT = 999_999_999_999_999;

function readGroup(n: number, full: boolean): string {
	const hundreds = Math.floor(n / 100);
	const tens = Math.floor((n % 100) / 10);
	const ones = n % 10;
	const words: string[] = [];
	if (full || hundreds > 0) words.push(WORD_DIGITS[hundreds]!, 'trăm');
	if (tens === 0) {
		if (ones > 0 && words.length > 0) words.push('linh');
	} else if (tens === 1) {
		words.push('mười');
	} else {
		words.push(WORD_DIGITS[tens]!, 'mươi');
	}
	if (ones > 0) {
		if (ones === 1 && tens >= 2) words.push('mốt');
		else if (ones === 5 && tens >= 1) words.push('lăm');
		else words.push(WORD_DIGITS[ones]!);
	}
	return words.join(' ');
}

/**
 * Số tiền bằng chữ để xem trước khi đang gõ, cùng luật với máy chủ (`vnd-words.util.ts` của BE: "linh", "mốt", "lăm",
 * nhóm sau đọc đủ "không trăm"). Phiếu đã lưu thì trang hiện `amountInWords` của máy chủ. Số âm, số lẻ, quá 15 chữ số
 * thì trả `null`: số tiền bằng chữ không được đoán.
 */
export function vndInWords(amount: number): string | null {
	if (!Number.isSafeInteger(amount) || amount < 0 || amount > EXPENSE_MAX_AMOUNT) return null;
	if (amount === 0) return 'Không đồng';
	const groups: number[] = [];
	for (let v = amount; v > 0; v = Math.floor(v / 1000)) groups.push(v % 1000);
	const parts: string[] = [];
	for (let i = groups.length - 1; i >= 0; i--) {
		const group = groups[i]!;
		if (group === 0) continue;
		const text = readGroup(group, parts.length > 0);
		parts.push(WORD_UNITS[i] ? `${text} ${WORD_UNITS[i]}` : text);
	}
	const sentence = `${parts.join(' ')} đồng`;
	return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

// ─── Biểu mẫu lập, sửa phiếu (UI-02) ──────────────────────────────────────────

/** Loại phiếu lập được hiện nay; quyết toán chưa mở. */
export type ExpenseCreatableKind = Exclude<ExpenseKind, 'SETTLEMENT'>;

export const EXPENSE_CREATABLE_KINDS: { value: ExpenseCreatableKind; label: string; hint: string }[] = [
	{ value: 'ADVANCE', label: 'Tạm ứng', hint: 'Xin ứng tiền trước để đi công tác, mua sắm; tiền chuyển vào tài khoản trong hồ sơ của bạn.' },
	{ value: 'PAYMENT', label: 'Đề nghị thanh toán', hint: 'Xin trả tiền cho khoản đã chi hoặc chuyển cho tài khoản bạn nhập.' },
];

/** Một dòng chi trên biểu mẫu. `key` giữ ổn định khi đổi thứ tự; `id` có khi dòng đã lưu trên máy chủ. */
export interface ExpenseLineDraft {
	key: string;
	id?: number;
	content: string;
	invoiceNumber: string;
	amount: number | undefined;
	note: string;
}

export interface ExpenseFormState {
	kind: ExpenseCreatableKind;
	categoryId: number | undefined;
	title: string;
	description: string;
	/** "YYYY-MM-DD" hoặc rỗng. */
	paymentDeadline: string;
	beneficiaryName: string;
	bankName: string;
	bankBranch: string;
	bankAccountNumber: string;
	lines: ExpenseLineDraft[];
}

let lineSeq = 0;

export function newExpenseLine(): ExpenseLineDraft {
	lineSeq += 1;
	return { key: `new-${lineSeq}`, content: '', invoiceNumber: '', amount: undefined, note: '' };
}

export function emptyExpenseForm(kind: ExpenseCreatableKind = 'ADVANCE'): ExpenseFormState {
	return {
		kind,
		categoryId: undefined,
		title: '',
		description: '',
		paymentDeadline: '',
		beneficiaryName: '',
		bankName: '',
		bankBranch: '',
		bankAccountNumber: '',
		lines: [newExpenseLine()],
	};
}

/** Biểu mẫu từ chi tiết phiếu đã lưu. Dòng giữ `id` để lần lưu sau gửi lại, chứng từ của dòng không bị gỡ. */
export function expenseFormFromDetail(detail: ExpenseRequestDetail): ExpenseFormState {
	return {
		kind: detail.kind === 'PAYMENT' ? 'PAYMENT' : 'ADVANCE',
		categoryId: detail.category?.id,
		title: detail.title ?? '',
		description: detail.description ?? '',
		paymentDeadline: detail.paymentDeadline ?? '',
		beneficiaryName: detail.beneficiaryName ?? '',
		bankName: detail.bankName ?? '',
		bankBranch: detail.bankBranch ?? '',
		bankAccountNumber: detail.bankAccountNumber ?? '',
		lines: [...detail.lines]
			.sort((a, b) => a.order - b.order)
			.map(line => ({
				key: `line-${line.id}`,
				id: line.id,
				content: line.content,
				invoiceNumber: line.invoiceNumber ?? '',
				amount: line.amount,
				note: line.note ?? '',
			})),
	};
}

/** Tổng tạm của các dòng đang gõ; ô trống tính là 0. Máy chủ tự cộng lại khi lưu. */
export function expenseLinesTotal(lines: Pick<ExpenseLineDraft, 'amount'>[]): number {
	return lines.reduce((sum, line) => sum + (line.amount ?? 0), 0);
}

/** Đổi chỗ dòng `index` lên (`-1`) hoặc xuống (`+1`). Ra ngoài mảng thì giữ nguyên. Trả mảng mới. */
export function moveExpenseLine<T>(lines: T[], index: number, delta: -1 | 1): T[] {
	const target = index + delta;
	if (index < 0 || index >= lines.length || target < 0 || target >= lines.length) return lines;
	const next = [...lines];
	const [item] = next.splice(index, 1);
	next.splice(target, 0, item!);
	return next;
}

/**
 * Lỗi phải sửa trước khi gửi lên, câu đời thường theo từng ô. Chỉ kiểm phần chắc chắn sai (thiếu tiêu đề, thiếu danh
 * mục, dòng thiếu nội dung hay số tiền); luật nghiệp vụ còn lại (phiếu không có dòng khi gửi, danh mục ngừng dùng…) để
 * máy chủ trả câu của nó.
 */
export function validateExpenseForm(form: ExpenseFormState): string[] {
	const errors: string[] = [];
	if (!form.categoryId) errors.push('Bạn chọn danh mục khoản chi.');
	if (!form.title.trim()) errors.push('Bạn nhập tiêu đề phiếu.');
	else if (form.title.trim().length > 200) errors.push('Tiêu đề dài quá 200 ký tự, bạn rút gọn lại.');
	form.lines.forEach((line, i) => {
		if (!line.content.trim()) errors.push(`Dòng ${i + 1}: bạn nhập nội dung chi.`);
		if (line.amount === undefined) errors.push(`Dòng ${i + 1}: bạn nhập số tiền.`);
		else if (line.amount > EXPENSE_MAX_AMOUNT) errors.push(`Dòng ${i + 1}: số tiền quá lớn.`);
	});
	return errors;
}

function optionalText(value: string): string | undefined {
	const trimmed = value.trim();
	return trimmed ? trimmed : undefined;
}

function nullableText(value: string): string | null {
	const trimmed = value.trim();
	return trimmed ? trimmed : null;
}

/** Dòng gửi lên: dòng đã lưu luôn kèm `id` (bridge mục "Sửa dòng"), số tiền là số JSON. */
export function expenseLinesPayload(lines: ExpenseLineDraft[]): ExpenseLineInput[] {
	return lines.map(line => ({
		...(line.id !== undefined ? { id: line.id } : {}),
		content: line.content.trim(),
		...(optionalText(line.invoiceNumber) ? { invoiceNumber: line.invoiceNumber.trim() } : {}),
		amount: line.amount ?? 0,
		...(optionalText(line.note) ? { note: line.note.trim() } : {}),
	}));
}

/**
 * Body `POST /v1/expense/requests`. Tạm ứng không gửi bốn ô người nhận, ngân hàng: máy chủ luôn lấy từ hồ sơ (V-25).
 * Đề nghị thanh toán gửi ô đã nhập; ô bỏ trống máy chủ lấy từ hồ sơ.
 */
export function expenseCreatePayload(form: ExpenseFormState): CreateExpenseRequestDto {
	const dto: CreateExpenseRequestDto = {
		kind: form.kind,
		categoryId: form.categoryId as number,
		title: form.title.trim(),
		lines: expenseLinesPayload(form.lines),
	};
	const description = optionalText(form.description);
	if (description) dto.description = description;
	if (form.paymentDeadline) dto.paymentDeadline = form.paymentDeadline;
	if (form.kind === 'PAYMENT') {
		const name = optionalText(form.beneficiaryName);
		const bank = optionalText(form.bankName);
		const branch = optionalText(form.bankBranch);
		const account = optionalText(form.bankAccountNumber);
		if (name) dto.beneficiaryName = name;
		if (bank) dto.bankName = bank;
		if (branch) dto.bankBranch = branch;
		if (account) dto.bankAccountNumber = account;
	}
	return dto;
}

/**
 * Body `PATCH /v1/expense/requests/:id`: gửi cả bộ dòng theo thứ tự đang hiện, ô để trống gửi `null` để xoá. Tạm ứng
 * không gửi bốn ô người nhận (máy chủ bỏ qua, chỉ kế toán sửa qua `…/beneficiary`).
 */
export function expenseUpdatePayload(form: ExpenseFormState, replaceAll = false): UpdateExpenseRequestDto {
	const dto: UpdateExpenseRequestDto = {
		categoryId: form.categoryId,
		title: form.title.trim(),
		description: nullableText(form.description),
		paymentDeadline: form.paymentDeadline || null,
		lines: expenseLinesPayload(form.lines),
	};
	if (form.kind === 'PAYMENT') {
		dto.beneficiaryName = nullableText(form.beneficiaryName);
		dto.bankName = nullableText(form.bankName);
		dto.bankBranch = nullableText(form.bankBranch);
		dto.bankAccountNumber = nullableText(form.bankAccountNumber);
	}
	if (replaceAll) dto.replaceAll = true;
	return dto;
}

/** Mã lỗi máy chủ trong lỗi đã bọc của `useAuthFetch` (`error.data.error.code`). */
export function expenseErrorCode(e: unknown): string | null {
	return (e as { data?: { error?: { code?: string } } } | null)?.data?.error?.code ?? null;
}

/** Máy chủ từ chối lưu vì bộ dòng mới bỏ hết dòng cũ đang có chứng từ; hỏi xác nhận bằng đúng câu của máy chủ. */
export const EXPENSE_LINES_REPLACE_UNCONFIRMED = 'EXPENSE_LINES_REPLACE_UNCONFIRMED';

/** Câu "gắn vào" của một chứng từ: tên dòng theo thứ tự đang hiện, hoặc chứng từ chung. */
export function expenseAttachmentPlace(lineId: number | null, lines: { id?: number; content: string }[]): string {
	if (lineId == null) return 'Chứng từ chung';
	const index = lines.findIndex(line => line.id === lineId);
	if (index < 0) return 'Dòng bạn vừa bỏ, lưu phiếu thì chứng từ này bị gỡ';
	const content = lines[index]!.content.trim();
	return content ? `Dòng ${index + 1}: ${content}` : `Dòng ${index + 1}`;
}

// ─── Chi tiết phiếu và duyệt (UI-03, lô C) ────────────────────────────────────

/**
 * Người nhận được chọn khi chuyển lượt, đổi người duyệt: bỏ chính người thao tác, người lập phiếu và người đang giữ
 * lượt. Máy chủ vẫn kiểm quyền của bước; người thiếu quyền thì máy chủ trả câu 403, web hiện nguyên câu đó, không tự
 * lọc theo quyền.
 */
export function expenseReceiverChoices<T extends { id: number }>(
	people: T[],
	exclude: { selfId?: number | null; submitterId?: number | null; holderIds?: number[] },
): T[] {
	const banned = new Set<number>(exclude.holderIds ?? []);
	if (exclude.selfId != null) banned.add(exclude.selfId);
	if (exclude.submitterId != null) banned.add(exclude.submitterId);
	return people.filter(person => !banned.has(person.id));
}

/** Câu trong hộp duyệt thay khi quản trị viên đã đồng ý bằng quyền quản trị ở bước khác (V-27). */
export function expenseAdminLimitText(step: ExpenseAdminApprovedStep | null | undefined): string | null {
	if (!step) return null;
	return `Bạn đã đồng ý bằng quyền quản trị ở bước ${step.name} của phiếu này nên không đồng ý thay được bước khác.`;
}

/** Lựa chọn trong hộp duyệt thay; `canOverrideApprove` false thì không có "Đồng ý" (V-27). */
export function expenseOverrideDecisionOptions(
	canOverrideApprove: boolean,
): { value: ExpenseOverrideDecision; label: string }[] {
	const options: { value: ExpenseOverrideDecision; label: string }[] = [
		{ value: 'APPROVE', label: 'Đồng ý thay người đang giữ lượt' },
		{ value: 'REJECT', label: 'Từ chối thay người đang giữ lượt' },
		{ value: 'RETURN', label: 'Trả lại cho người lập để bổ sung' },
	];
	return canOverrideApprove ? options : options.filter(option => option.value !== 'APPROVE');
}

/**
 * Câu đầu khối duyệt, chỉ đọc cờ của máy chủ. Người giữ lượt mà không có nút quyết định nào là thiếu quyền của bước
 * (V-26), nên câu chỉ cho họ việc còn làm được.
 */
export function expenseApproverHint(
	detail: Pick<
		ExpenseRequestDetail,
		'currentStep' | 'canApprove' | 'canReject' | 'canReturn' | 'canTransfer' | 'canReassign' | 'canOverride'
	>,
): string | null {
	const step = detail.currentStep;
	if (!step) return null;
	if (detail.canApprove || detail.canReject || detail.canReturn) return `Đến lượt bạn duyệt ở bước ${step.name}.`;
	if (detail.canTransfer) {
		return detail.canReassign
			? `Bạn đang giữ lượt ở bước ${step.name} nhưng không có quyền quyết định ở bước này. Bạn chuyển lượt hoặc đổi người duyệt cho người có quyền.`
			: `Bạn đang giữ lượt ở bước ${step.name} nhưng không có quyền quyết định ở bước này. Bạn chuyển lượt cho người có quyền.`;
	}
	if (detail.canReassign || detail.canOverride) return `Phiếu đang chờ ở bước ${step.name}.`;
	return null;
}

/**
 * Lỗi khi duyệt mà màn đang hiện đã cũ (người khác vừa xử lý, cờ đã đổi ở máy chủ): đóng hộp, báo câu máy chủ, tải lại
 * chi tiết. Lỗi khác (thiếu lý do, người nhận thiếu quyền) thì giữ hộp để người dùng sửa rồi gửi lại.
 */
export const EXPENSE_STALE_ERROR_CODES: readonly string[] = [
	'REQUEST_NOT_PENDING',
	'EXPENSE_REQUEST_NOT_PENDING',
	'REQUEST_NOT_ASSIGNEE',
	'REQUEST_IMMUTABLE',
	'EXPENSE_ADMIN_STEP_LIMIT',
	'EXPENSE_STEP_PERMISSION_REQUIRED',
	'EXPENSE_OVERRIDE_FORBIDDEN',
	'EXPENSE_BENEFICIARY_NOT_EDITABLE',
	'EXPENSE_REQUEST_NOT_FOUND',
];

export function expenseErrorIsStale(code: string | null): boolean {
	return !!code && EXPENSE_STALE_ERROR_CODES.includes(code);
}

// ─── Sửa tài khoản nhận tiền (V-25) ───────────────────────────────────────────

/** Phiếu chờ duyệt hoặc đã duyệt thì sửa tài khoản xong phải duyệt lại từ bước đầu: hỏi trước khi gửi. */
export function expenseBeneficiaryNeedsRestart(status: ExpenseRequestStatus): boolean {
	return status === 'PENDING' || status === 'APPROVED';
}

export interface ExpenseBeneficiaryForm {
	beneficiaryName: string;
	bankName: string;
	bankBranch: string;
	bankAccountNumber: string;
	note: string;
}

export function expenseBeneficiaryFormFromDetail(
	detail: Pick<ExpenseRequestDetail, 'beneficiaryName' | 'bankName' | 'bankBranch' | 'bankAccountNumber'>,
): ExpenseBeneficiaryForm {
	return {
		beneficiaryName: detail.beneficiaryName ?? '',
		bankName: detail.bankName ?? '',
		bankBranch: detail.bankBranch ?? '',
		bankAccountNumber: detail.bankAccountNumber ?? '',
		note: '',
	};
}

/** Body `PATCH …/beneficiary`: gửi đủ bốn ô, ô trống là `null` (xoá trắng); lý do cắt khoảng trắng. */
export function expenseBeneficiaryPayload(form: ExpenseBeneficiaryForm): UpdateExpenseBeneficiaryDto {
	return {
		beneficiaryName: nullableText(form.beneficiaryName),
		bankName: nullableText(form.bankName),
		bankBranch: nullableText(form.bankBranch),
		bankAccountNumber: nullableText(form.bankAccountNumber),
		note: form.note.trim(),
	};
}

// ─── Dòng thời gian ───────────────────────────────────────────────────────────

/** Màu chấm của từng loại hành động; `AMEND` ("Sửa phiếu", V-25b) là riêng của phiếu chi. */
export const EXPENSE_TIMELINE_TONE: Record<string, string> = {
	SUBMIT: 'bg-brand-500',
	RESUBMIT: 'bg-brand-500',
	APPROVE: 'bg-green-500',
	AUTO_APPROVE: 'bg-green-400',
	REJECT: 'bg-rose-500',
	RETURN: 'bg-amber-500',
	CANCEL: 'bg-gray-400',
	TRANSFER: 'bg-sky-500',
	REASSIGN: 'bg-sky-500',
	DELEGATE: 'bg-sky-400',
	OVERRIDE: 'bg-purple-500',
	AMEND: 'bg-indigo-500',
	SKIP: 'bg-gray-300 dark:bg-gray-600',
};

export interface ExpenseTimelineRow {
	id: number;
	/** Người làm; việc hệ thống tự làm thì "Hệ thống". */
	who: string;
	actionLabel: string;
	/** "Bước 2: Kế toán kiểm" khi biết tên bước, không thì "Bước 2". */
	stepText: string | null;
	/** "Lê Văn Dũng duyệt thay Đỗ Thị Lan" khi duyệt theo uỷ quyền. */
	onBehalfText: string | null;
	detail: string | null;
	note: string | null;
	createdAt: string;
	tone: string;
}

export interface ExpenseTimelineGroup {
	round: number;
	/** Rỗng khi phiếu chỉ có một vòng: tiêu đề mục đã đủ. */
	heading: string;
	rows: ExpenseTimelineRow[];
}

/**
 * Dòng thời gian chia theo vòng, vòng mới nhất lên trước, trong vòng thì cũ trước. Nhãn hành động lấy nguyên
 * `actionLabel` của máy chủ. `stepNames` (theo `order`) chỉ đúng cho vòng mới nhất, vòng cũ chỉ ghi số bước.
 */
export function expenseTimelineGroups(
	timeline: ExpenseTimelineEntry[],
	currentRound: number,
	stepNames: Record<number, string> = {},
): ExpenseTimelineGroup[] {
	const byRound = new Map<number, ExpenseTimelineEntry[]>();
	for (const entry of timeline) {
		const list = byRound.get(entry.round) ?? [];
		list.push(entry);
		byRound.set(entry.round, list);
	}
	const rounds = [...byRound.keys()].sort((a, b) => b - a);
	const single = rounds.length <= 1 && currentRound <= 1;
	return rounds.map(round => ({
		round,
		heading: single ? '' : round === currentRound ? `Vòng ${round}, vòng hiện tại` : `Vòng ${round}`,
		rows: [...byRound.get(round)!]
			.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id - b.id)
			.map(entry => {
				const name = round === currentRound && entry.stepOrder != null ? stepNames[entry.stepOrder] : undefined;
				return {
					id: entry.id,
					who: entry.actor?.fullName ?? 'Hệ thống',
					actionLabel: entry.actionLabel,
					stepText: entry.stepOrder != null ? (name ? `Bước ${entry.stepOrder}: ${name}` : `Bước ${entry.stepOrder}`) : null,
					onBehalfText: entry.onBehalfOf
						? entry.actor
							? `${entry.actor.fullName} duyệt thay ${entry.onBehalfOf.fullName}`
							: `Duyệt thay ${entry.onBehalfOf.fullName}`
						: null,
					detail: entry.detail,
					note: entry.note,
					createdAt: entry.createdAt,
					tone: EXPENSE_TIMELINE_TONE[entry.action] ?? 'bg-gray-300 dark:bg-gray-600',
				};
			}),
	}));
}

// ─── Lần gửi và phần đổi ──────────────────────────────────────────────────────

/** Tên ô của phiếu trong phần đổi. Ô mang mã (`categoryId`, `departmentId`, cờ) không hiện: đã có ô tên đi kèm. */
const DIFF_REQUEST_LABELS: Record<string, string | null> = {
	title: 'Tiêu đề',
	description: 'Mô tả',
	categoryName: 'Danh mục',
	amount: 'Tổng tiền',
	paymentDeadline: 'Hạn thanh toán',
	departmentName: 'Phòng',
	beneficiaryName: 'Người nhận',
	bankName: 'Ngân hàng',
	bankBranch: 'Chi nhánh',
	bankAccountNumber: 'Số tài khoản',
	kind: null,
	code: null,
	categoryId: null,
	departmentId: null,
	beneficiaryKind: null,
	beneficiaryDiffersFromProfile: null,
};

const DIFF_LINE_LABELS: Record<string, string | null> = {
	content: 'Nội dung',
	invoiceNumber: 'Số hoá đơn',
	amount: 'Số tiền',
	note: 'Ghi chú',
	order: null,
	lineId: null,
};

const MONEY_FIELDS = new Set(['amount']);
const DATE_FIELDS = new Set(['paymentDeadline']);

/** Giá trị trong phần đổi để đọc: tiền (chuỗi `"1200000"`) thành `1.200.000 ₫`, ngày thành dd/MM/yyyy, trống là "(trống)". */
export function expenseDiffValue(field: string, value: string | number | null | undefined): string {
	if (value == null || value === '') return '(trống)';
	if (MONEY_FIELDS.has(field)) {
		const n = Number(value);
		return Number.isFinite(n) ? formatVnd(n) : String(value);
	}
	if (DATE_FIELDS.has(field) && typeof value === 'string') {
		const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
		return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
	}
	return String(value);
}

export interface ExpenseDiffChangeRow {
	label: string;
	before: string;
	after: string;
}

export interface ExpenseDiffLineRow {
	kind: 'added' | 'removed' | 'changed';
	/** "Thêm dòng", "Bỏ dòng", "Sửa dòng". */
	label: string;
	/** Nội dung dòng kèm số tiền. */
	text: string;
	changes: ExpenseDiffChangeRow[];
}

export interface ExpenseDiffAttachmentRow {
	kind: 'added' | 'removed' | 'moved';
	text: string;
}

export interface ExpenseDiffView {
	request: ExpenseDiffChangeRow[];
	lines: ExpenseDiffLineRow[];
	attachments: ExpenseDiffAttachmentRow[];
	/** Nộp lại mà không đổi gì. */
	empty: boolean;
}

function changeRows(changes: ExpenseFieldChange[], labels: Record<string, string | null>): ExpenseDiffChangeRow[] {
	return changes
		.filter(change => labels[change.field] !== null)
		.map(change => ({
			label: labels[change.field] ?? 'Thông tin khác',
			before: expenseDiffValue(change.field, change.before),
			after: expenseDiffValue(change.field, change.after),
		}));
}

function lineText(line: Pick<ExpenseSnapshotLine, 'content' | 'amount'>): string {
	return `${line.content} · ${expenseDiffValue('amount', line.amount)}`;
}

/**
 * Phần đổi của một lần gửi so với lần trước, viết thành câu đọc được. `null` ở lần gửi đầu (máy chủ trả `diff: null`).
 * `previousLines` là dòng của lần trước, để gọi tên chỗ chứng từ chuyển đi khi dòng cũ đã bị bỏ.
 */
export function expenseDiffView(
	submission: Pick<ExpenseSubmission, 'diff' | 'snapshot'>,
	previousLines: ExpenseSnapshotLine[] = [],
): ExpenseDiffView | null {
	const diff = submission.diff;
	if (!diff) return null;
	const currentLines = submission.snapshot.lines;
	const lineName = (lineId: number | null): string => {
		if (lineId == null) return 'chứng từ chung';
		const line = currentLines.find(l => l.lineId === lineId) ?? previousLines.find(l => l.lineId === lineId);
		return line ? `dòng "${line.content}"` : 'dòng đã bỏ';
	};
	const request = changeRows(diff.request, DIFF_REQUEST_LABELS);
	const lines: ExpenseDiffLineRow[] = [
		...diff.lines.added.map(line => ({ kind: 'added' as const, label: 'Thêm dòng', text: lineText(line), changes: [] })),
		...diff.lines.removed.map(line => ({ kind: 'removed' as const, label: 'Bỏ dòng', text: lineText(line), changes: [] })),
		...diff.lines.changed
			.map(change => {
				const now = currentLines.find(l => l.lineId === change.lineId);
				return {
					kind: 'changed' as const,
					label: 'Sửa dòng',
					text: now ? lineText(now) : 'Dòng đã sửa',
					changes: changeRows(change.changes, DIFF_LINE_LABELS),
				};
			})
			.filter(row => row.changes.length > 0),
	];
	const attachments: ExpenseDiffAttachmentRow[] = [
		...diff.attachments.added.map(a => ({ kind: 'added' as const, text: `Thêm chứng từ ${a.fileName}` })),
		...diff.attachments.removed.map(a => ({ kind: 'removed' as const, text: `Gỡ chứng từ ${a.fileName}` })),
		...diff.attachments.moved.map(a => ({
			kind: 'moved' as const,
			text: `Chuyển chứng từ ${a.fileName} từ ${lineName(a.fromLineId)} sang ${lineName(a.toLineId)}`,
		})),
	];
	return { request, lines, attachments, empty: !request.length && !lines.length && !attachments.length };
}

// ─── Ai mở lần gửi ────────────────────────────────────────────────────────────

/**
 * Lần gửi do kế toán mở (sửa tài khoản nhận tiền làm phiếu duyệt lại từ đầu, V-25b): máy chủ trả `triggeredBy` khác
 * `owner`. Thiếu một trong hai (ảnh chụp cũ, nhân viên đã xoá) thì coi là người lập gửi.
 */
export function expenseSubmissionByOther(sub: Pick<ExpenseSubmissionSummary, 'owner' | 'triggeredBy'>): boolean {
	return sub.owner != null && sub.triggeredBy != null && sub.owner.id !== sub.triggeredBy.id;
}

/**
 * Câu đầu khung một lần gửi: ai mở lần gửi này và lúc nào. `at` là thời điểm đã định dạng.
 * Người lập: "{người lập} gửi lúc …" ở lần 1, "{người lập} nộp lại lúc …" từ lần 2. Kế toán sửa tài khoản:
 * "{kế toán} sửa tài khoản lúc …, phiếu duyệt lại từ đầu."
 */
export function expenseSubmissionActorText(
	sub: Pick<ExpenseSubmissionSummary, 'round' | 'owner' | 'triggeredBy'>,
	at: string,
): string {
	if (expenseSubmissionByOther(sub)) {
		return `${sub.triggeredBy!.fullName} sửa tài khoản lúc ${at}, phiếu duyệt lại từ đầu.`;
	}
	const name = sub.triggeredBy?.fullName ?? sub.owner?.fullName;
	const verb = sub.round > 1 ? 'nộp lại' : 'gửi';
	// Không rõ người (nhân viên đã xoá): chỉ nói việc và giờ.
	return name ? `${name} ${verb} lúc ${at}.` : `${verb === 'gửi' ? 'Gửi' : 'Nộp lại'} lúc ${at}.`;
}
