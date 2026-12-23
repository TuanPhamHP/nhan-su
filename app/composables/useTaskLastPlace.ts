import { useAuthStore } from '~/stores/auth';
import {
	myTasksLink,
	parseTaskLastPlace,
	taskLastPlaceKey,
	taskRestoreTarget,
	type TaskLastPlace,
	type TaskPersonalScope,
} from '~/utils/task-nav';

/**
 * Chỗ xem lần trước của trang Công việc (Việc của tôi kèm phạm vi, hay một dự án), nhớ trong `localStorage` theo mã công
 * ty và id người dùng (bridge tasks mục 22.2). Vào `/cong-viec` không kèm tham số thì middleware của trang mở lại chỗ này.
 *
 * Dự án vừa được mở lại nhưng không còn xem được (404, 403): trang dự án gọi `forgetProject` rồi về Việc của tôi. Để phân
 * biệt "mở lại tự động" với "người dùng gõ thẳng đường dẫn", middleware ghi mã dự án vào `restored` trước khi chuyển.
 * Bộ nhớ bị chặn (chế độ riêng tư) thì mọi hàm lặng lẽ không làm gì, trang vẫn chạy như chưa nhớ gì.
 */
const restored = ref<string | null>(null);

export function useTaskLastPlace() {
	const authStore = useAuthStore();

	function key(): string | null {
		const id = authStore.user?.id;
		return id ? taskLastPlaceKey(authStore.company?.code, id) : null;
	}

	function read(): TaskLastPlace | null {
		const k = key();
		if (!k) return null;
		try {
			return parseTaskLastPlace(localStorage.getItem(k));
		} catch {
			return null;
		}
	}

	function write(next: TaskLastPlace) {
		const k = key();
		if (!k) return;
		try {
			localStorage.setItem(k, JSON.stringify(next));
		} catch {
			// bộ nhớ bị chặn
		}
	}

	function rememberMy(scope: TaskPersonalScope, dept?: number | null) {
		const project = read()?.project;
		write({ last: 'my', my: scope === 'dept' && dept ? { scope, dept: String(dept) } : { scope }, ...(project ? { project } : {}) });
	}

	function rememberProject(code: string) {
		const prev = read();
		write({ my: prev?.my ?? { scope: 'my' }, last: 'project', project: code.toUpperCase() });
	}

	/** Dự án không còn xem được: bỏ nhớ, lần sau vào Công việc là Việc của tôi. */
	function forgetProject(code: string) {
		const prev = read();
		if (!prev || prev.project !== code.toUpperCase()) return;
		write({ last: 'my', my: prev.my });
	}

	/** Đích mở lại, gọi ở middleware của `/cong-viec`; ghi lại dự án sắp mở để trang dự án biết đó là mở lại tự động. */
	function restoreTarget() {
		const target = taskRestoreTarget(read());
		restored.value = target?.path.startsWith('/cong-viec/du-an/') ? (read()?.project ?? null) : null;
		return target;
	}

	/** Trang dự án hỏi: dự án `code` có phải vừa được mở lại tự động không. Hỏi xong là xoá. */
	function takeRestored(code: string): boolean {
		const hit = !!restored.value && restored.value === code.toUpperCase();
		restored.value = null;
		return hit;
	}

	return {
		read,
		rememberMy,
		rememberProject,
		forgetProject,
		restoreTarget,
		takeRestored,
		/** Đích của thẻ Việc của tôi: phạm vi lần cuối, luôn kèm `scope`. */
		myLink: () => myTasksLink(read()),
	};
}
