/**
 * Thẻ "Việc chờ xếp và Đợt" kiểu màn Backlog của Jira (bridge tasks mục 13, 36.3): mỗi khối (một đợt, hay Việc chờ xếp)
 * tải từng trang 100 việc cấp trên, có nút Tải thêm; gập được từng khối, nhớ theo dự án trong trình duyệt. Các hàm ở đây
 * thuần để kiểm bằng vitest.
 */

/** Số việc cấp trên mỗi trang của một khối (giới hạn `limit` của `GET /tasks`). */
export const SPRINT_ZONE_PAGE = 100;

/** Nối các trang của một khối, bỏ việc trùng (việc đổi khối giữa hai lần tải có thể nằm ở cả hai trang). */
export function mergeTaskPages<T extends { id: number }>(pages: ReadonlyArray<ReadonlyArray<T>>): T[] {
	const seen = new Set<number>();
	const out: T[] = [];
	for (const page of pages) {
		for (const t of page) {
			if (seen.has(t.id)) continue;
			seen.add(t.id);
			out.push(t);
		}
	}
	return out;
}

/** Số việc cấp trên của khối còn chưa tải (`meta.total` trừ số đã có); không âm. */
export function zoneRemaining(loaded: number, total: number): number {
	return Math.max(0, total - loaded);
}

/**
 * Dòng số liệu ở đầu khối: "n việc · x điểm", n là tổng việc cấp trên của khối (`meta.total`). Điểm cộng từ việc đã tải
 * (`pointsComplete` = false) mà khối còn việc chưa tải thì nói rõ là điểm của phần đã tải.
 */
export function zoneSummary(opts: { total: number; points: number; loaded: number; pointsComplete?: boolean }): string {
	const head = `${opts.total} việc · ${opts.points} điểm`;
	if (opts.pointsComplete || opts.loaded >= opts.total) return head;
	return `${head} của ${opts.loaded} việc đã tải`;
}

/** Khoá `localStorage` giữ các khối đang gập của một dự án; có mã công ty và người dùng vì id dự án trùng giữa các công ty. */
export function sprintCollapseKey(company: string | null | undefined, userId: number | null | undefined, projectId: number): string {
	return `tasks-sprint-collapsed:${company ?? ''}:${userId ?? 0}:${projectId}`;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Các khối đang gập (`backlog`, `s-<id đợt>`). Không có, hỏng hay bộ nhớ bị chặn thì rỗng: mọi khối mở. */
export function readCollapsedZones(store: Store | null | undefined, key: string): Set<string> {
	try {
		const raw = store?.getItem(key);
		const list: unknown = raw ? JSON.parse(raw) : [];
		return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
	} catch {
		return new Set();
	}
}

/** Ghi các khối đang gập; bộ nhớ bị chặn (chế độ riêng tư) thì thôi. */
export function writeCollapsedZones(store: Store | null | undefined, key: string, zones: ReadonlySet<string>): void {
	try {
		store?.setItem(key, JSON.stringify([...zones]));
	} catch {
		// bộ nhớ bị chặn
	}
}
