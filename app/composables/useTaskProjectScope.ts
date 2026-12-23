import { useAuthStore } from '~/stores/auth';
import { useTasksService } from '~/services/tasks.service';
import type { TaskGroup, TaskProjectDetail, TaskSprint } from '~/types/tasks.types';
import { taskErrorInfo } from '~/utils/tasks.utils';

/**
 * Ngữ cảnh một dự án cho trang dự án (`/cong-viec/du-an/:code`): thông tin dự án (quyền, đợt, giới hạn thẻ), nhóm việc
 * và đợt để lọc, đổi nhóm trên dòng ở thẻ Việc. Từ 23/12/2026 thẻ Việc (Bảng, Danh sách, Tiến độ, Lịch) nằm ngay trong
 * trang dự án, cạnh Giai đoạn, Đợt, Tổng quan, Thành viên, Cài đặt (bridge tasks mục 22.2).
 */
export function useTaskProjectScope() {
	const service = useTasksService();
	const authStore = useAuthStore();
	const { canWrite } = useModuleAccess();

	const project = ref<TaskProjectDetail | null>(null);
	const groups = ref<TaskGroup[]>([]);
	const sprints = ref<TaskSprint[]>([]);
	const loading = ref(false);
	const error = ref('');
	const notFound = ref(false);
	/** Mã HTTP của lần tải hỏng gần nhất (404, 403…), để trang dự án biết có nên bỏ nhớ dự án này không. */
	const errorStatus = ref<number | null>(null);

	async function loadExtras(p: TaskProjectDetail) {
		try {
			const [g, s] = await Promise.all([
				service.listGroups(p.id),
				p.useSprints ? service.listSprints(p.id) : Promise.resolve([] as TaskSprint[]),
			]);
			groups.value = g;
			sprints.value = s;
		} catch {
			groups.value = [];
			sprints.value = [];
		}
	}

	/** Mở theo mã trên đường dẫn (máy chủ nhận cả mã lẫn id). */
	async function load(code: string) {
		loading.value = true;
		error.value = '';
		notFound.value = false;
		errorStatus.value = null;
		try {
			const p = await service.getProject(code);
			await loadExtras(p);
			project.value = p;
		} catch (err) {
			project.value = null;
			const info = taskErrorInfo(err, 'Chưa tải được dự án.');
			errorStatus.value = info.status ?? null;
			if (info.code === 'TASK_PROJECT_NOT_FOUND' || info.status === 404) notFound.value = true;
			else error.value = info.message;
		} finally {
			loading.value = false;
		}
	}

	/** Sau khi sửa giai đoạn, thành viên, đợt: tải lại dự án và nhóm, đợt mà không hiện khung chờ. */
	async function reload() {
		const p = project.value;
		if (!p) return;
		try {
			const next = await service.getProject(p.id);
			await loadExtras(next);
			project.value = next;
		} catch {
			// Giữ bản cũ; lần tải sau sẽ đúng.
		}
	}

	/** Việc vừa đổi trạng thái, người làm, hạn: chỉ cần số đếm mới, nhóm và đợt giữ nguyên. */
	async function refreshCounts() {
		const p = project.value;
		if (!p) return;
		try {
			project.value = await service.getProject(p.id);
		} catch {
			// Giữ số cũ; lần tải sau sẽ đúng.
		}
	}

	/** Máy chủ vừa trả bản dự án mới (sửa, đổi trạng thái): thay tại chỗ. */
	function setProject(p: TaskProjectDetail) {
		const turnedOnSprints = p.useSprints && !project.value?.useSprints;
		project.value = p;
		if (turnedOnSprints) loadExtras(p);
	}

	function clear() {
		project.value = null;
		groups.value = [];
		sprints.value = [];
		error.value = '';
		notFound.value = false;
		errorStatus.value = null;
	}

	const isContributor = computed(
		() => project.value?.myRole === 'MANAGER' || project.value?.myRole === 'MEMBER' || authStore.user?.role === 'ADMIN',
	);
	const canCreateTask = computed(() => canWrite('TASKS') && project.value?.status === 'ACTIVE' && isContributor.value);

	return {
		project,
		groups,
		sprints,
		loading,
		error,
		notFound,
		errorStatus,
		load,
		reload,
		refreshCounts,
		setProject,
		clear,
		isContributor,
		canCreateTask,
	};
}
