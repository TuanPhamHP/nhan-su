import { useAuthStore } from '~/stores/auth';
import { useTasksService } from '~/services/tasks.service';
import type { TaskGroup, TaskProjectDetail, TaskSprint } from '~/types/tasks.types';
import { taskErrorInfo } from '~/utils/tasks.utils';

/**
 * Ngữ cảnh một dự án khi trang Công việc đang xem phạm vi Dự án: thông tin dự án (quyền, đợt, giới hạn
 * thẻ), nhóm việc và đợt để lọc, đổi nhóm trên dòng. Trang dự án (`/cong-viec/du-an/:code`) giữ phần
 * quản lý (tổng quan, thành viên, cài đặt, xếp đợt); xem và làm việc thì ở trang Công việc.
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
		try {
			const p = await service.getProject(code);
			project.value = p;
			await loadExtras(p);
		} catch (err) {
			project.value = null;
			const info = taskErrorInfo(err, 'Chưa tải được dự án.');
			if (info.code === 'TASK_PROJECT_NOT_FOUND' || info.status === 404) notFound.value = true;
			else error.value = info.message;
		} finally {
			loading.value = false;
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

	function clear() {
		project.value = null;
		groups.value = [];
		sprints.value = [];
		error.value = '';
		notFound.value = false;
	}

	const isContributor = computed(
		() => project.value?.myRole === 'MANAGER' || project.value?.myRole === 'MEMBER' || authStore.user?.role === 'ADMIN',
	);
	const canCreateTask = computed(() => canWrite('TASKS') && project.value?.status === 'ACTIVE' && isContributor.value);

	return { project, groups, sprints, loading, error, notFound, load, refreshCounts, clear, isContributor, canCreateTask };
}
