import type {
	CreateExpenseRequestDto,
	ExpenseKind,
	ExpenseLineInput,
	ExpenseRequestDetail,
	ExpenseRequestStatus,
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
