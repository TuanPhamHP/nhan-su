import type { ExpenseRequestStatus } from '~/types/expense.types';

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

type QueryValue = string | null | undefined | (string | null)[];

/**
 * Query mới sau khi đổi tab hoặc mở, đóng khung chi tiết; giữ nguyên các tham số khác trên đường dẫn.
 * `id: null` là đóng khung chi tiết.
 */
export function nextExpenseQuery(
	current: Record<string, QueryValue>,
	patch: { tab?: ExpenseTab; id?: number | null },
): Record<string, QueryValue> {
	const query: Record<string, QueryValue> = { ...current };
	if (patch.tab !== undefined) {
		const tabValue = expenseTabQueryValue(patch.tab);
		if (tabValue) query.tab = tabValue;
		else delete query.tab;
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
