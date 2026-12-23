<script setup lang="ts">
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	import TaskActionDialogHost from '~/components/modules/tasks/TaskActionDialogHost.vue';
	import TaskCreateModal from '~/components/modules/tasks/TaskCreateModal.vue';
	import TaskEmptyState from '~/components/modules/tasks/TaskEmptyState.vue';
	import TaskProjectFormModal from '~/components/modules/tasks/TaskProjectFormModal.vue';
	import TaskProjectMembers from '~/components/modules/tasks/TaskProjectMembers.vue';
	import TaskProjectOverview from '~/components/modules/tasks/TaskProjectOverview.vue';
	import TaskProjectPhases from '~/components/modules/tasks/TaskProjectPhases.vue';
	import TaskProjectSettings from '~/components/modules/tasks/TaskProjectSettings.vue';
	import TaskProjectStatusBadge from '~/components/modules/tasks/TaskProjectStatusBadge.vue';
	import TaskSprintPlanner from '~/components/modules/tasks/TaskSprintPlanner.vue';
	import TaskTopTabs from '~/components/modules/tasks/TaskTopTabs.vue';
	import TaskWorkspace from '~/components/modules/tasks/TaskWorkspace.vue';
	import { useAuthStore } from '~/stores/auth';
	import { useApprovalStore } from '~/stores/approval';
	import { useTasksService } from '~/services/tasks.service';
	import { tasksBoardTour, tasksSprintTour, tasksTimelineTour } from '~/tours/tasks';
	import type { TaskFilterState } from '~/composables/useTaskFilters';
	import type { TaskDetail, TaskProjectDetail } from '~/types/tasks.types';
	import { normalizeProjectQuery, projectTabOf, type TaskProjectTab } from '~/utils/task-nav';
	import { shortDate, taskErrorInfo, vnToday } from '~/utils/tasks.utils';

	/**
	 * UI-04 Một dự án, thuộc thẻ Dự án của trang Công việc (bridge tasks mục 22.2, 37.5). Thẻ **Giai đoạn** đứng đầu và là thẻ
	 * mặc định (bấm một dự án ở danh sách là vào đây). Sau đó là **Việc**: Bảng việc, Danh sách, Tiến độ, Lịch của dự án (hàng
	 * chế độ xem ghi "Bảng và danh sách | Tiến độ | Lịch" để không lặp chữ "Việc" của thẻ), thanh lọc 22.3, Tạo việc, kéo
	 * thẻ, khung chi tiết việc (`task`, `activity`); rồi Việc chờ xếp và Đợt (khi dự án bật đợt), Tổng quan, Thành viên, Cài
	 * đặt (quản lý dự án). Đổi thẻ không rời trang (`tab` trên đường dẫn, Giai đoạn không ghi, Việc ghi `tab=tasks`; `tab=phases`
	 * cũ hiểu là Giai đoạn). Thiếu `tab` mà có khung việc hay thanh lọc (thông báo, trợ lý AI, đường dẫn cũ) thì là thẻ Việc,
	 * middleware ghi thêm `tab=tasks`. Bấm một giai đoạn ở thẻ Giai đoạn thì sang thẻ Việc lọc sẵn giai đoạn đó (`taskGroup`).
	 *
	 * Trước 23/12/2026 thẻ Việc chuyển sang trang Công việc phạm vi dự án (`/cong-viec?scope=project&project=HQ`); đường
	 * dẫn đó nay chuyển ngược về đây (middleware của `/cong-viec`), giữ thanh lọc. Web không nhớ dự án vừa xem: mục Công việc
	 * ở thanh bên luôn mở danh sách mọi dự án.
	 *
	 * Trạng thái dự án: Đang chạy, Tạm dừng, Hoàn thành; đang chạy mà qua hạn chót thì hiện Quá hạn. Đường dẫn mang MÃ dự án
	 * (`/cong-viec/du-an/HQ`); `GET /task-projects/:id` nhận cả mã, còn route con của dự án chỉ nhận id số nên trang dùng
	 * `project.id` cho chúng. Dự án mẫu (D-Q4) có nhãn "Dự án mẫu" và nút Xoá cho người tạo; xoá bị chặn vì đã có dữ liệu
	 * người khác (409 `TASK_SAMPLE_HAS_OTHERS`) thì hộp hiện câu của máy chủ và gợi ý Hoàn thành dự án.
	 */
	definePageMeta({
		middleware: to => {
			const query = normalizeProjectQuery(to.query as Record<string, unknown>);
			if (!query) return;
			return navigateTo({ path: to.path, query: query as Record<string, string>, hash: to.hash }, { replace: true });
		},
	});

	const route = useRoute();
	const router = useRouter();
	const authStore = useAuthStore();
	const approvalStore = useApprovalStore();
	const service = useTasksService();
	const toast = useToast();
	const panel = useTaskPanel();
	const { canUse, canWrite } = useModuleAccess();
	const readOnly = computed(() => !canWrite('TASKS'));
	// Chỉ đọc mã khi đường dẫn còn là trang dự án: lúc chuyển sang `/cong-viec/CMS-12` (trang đầy đủ của một việc, cùng tên
	// tham số `code`) trang này còn sống thêm một nhịp, đọc nhầm thì tải nhầm "dự án CMS-12".
	const codeParam = computed(() => (route.path.startsWith('/cong-viec/du-an/') ? String(route.params.code ?? '') : ''));

	const projectScope = useTaskProjectScope();
	const project = projectScope.project;
	const loading = computed(() => canUse('TASKS') && !project.value && !projectScope.notFound.value && !projectScope.error.value);
	useHead({ title: () => `Dự án ${project.value?.code ?? codeParam.value.toUpperCase()}` });

	function open(code: string) {
		return projectScope.load(code);
	}
	onMounted(() => {
		if (canUse('TASKS')) open(codeParam.value);
	});
	// Đi từ dự án này sang dự án khác mà trang được dùng lại (cùng route, khác mã): tải dự án mới.
	watch(codeParam, (code, prev) => {
		if (!code || code === prev || !canUse('TASKS')) return;
		projectScope.clear();
		open(code);
	});

	// ─── Thẻ ────────────────────────────────────────────────────────────────
	const tab = computed<TaskProjectTab>(() =>
		projectTabOf(route.query as Record<string, unknown>, {
			useSprints: !!project.value?.useSprints,
			canSettings: !!project.value?.canManage && !readOnly.value,
		}),
	);

	/**
	 * Đổi thẻ thay đường dẫn tại chỗ. Thanh lọc, khung việc (`task`, `activity`) và `closed` thuộc thẻ cũ nên bỏ; quay lại
	 * thẻ Việc thì thanh lọc lấy lại bản nhớ của dự án trong trình duyệt. Giai đoạn là mặc định nên không ghi `tab`.
	 */
	function setTab(t: TaskProjectTab) {
		if (t === tab.value) return;
		router.replace({ query: t === 'phases' ? {} : { tab: t } });
	}
	const tabs = computed(() => {
		const p = project.value;
		const list: Array<{ key: TaskProjectTab; label: string }> = [
			{ key: 'phases', label: 'Giai đoạn' },
			{ key: 'tasks', label: 'Việc' },
		];
		if (p?.useSprints) list.push({ key: 'sprints', label: 'Việc chờ xếp và Đợt' });
		list.push({ key: 'overview', label: 'Tổng quan' });
		list.push({ key: 'members', label: `Thành viên (${p?.members.length ?? 0})` });
		if (p?.canManage && !readOnly.value) list.push({ key: 'settings', label: 'Cài đặt' });
		return list;
	});

	/** Bấm một ô trên Tổng quan: sang thẻ Việc, Danh sách, đã lọc sẵn. Quay lại về Tổng quan. */
	function applyFilter(patch: Record<string, string>) {
		router.push({ query: { tab: 'tasks', mode: 'list', ...patch } });
	}

	const isAdmin = computed(() => authStore.user?.role === 'ADMIN');
	const isContributor = projectScope.isContributor;
	const canCreateTask = computed(() => !readOnly.value && projectScope.canCreateTask.value);

	// ─── Thẻ Việc ───────────────────────────────────────────────────────────
	const workspaceRef = ref<InstanceType<typeof TaskWorkspace> | null>(null);
	const workspaceBase = computed(() => ({ view: 'project' as const, projectId: project.value?.id }));
	const quickCreate = computed(() =>
		canCreateTask.value && project.value ? { projectId: project.value.id, defaultAssigneeId: authStore.user?.id ?? null } : null,
	);
	/** Mặc định Bảng việc; Danh sách nhóm theo giai đoạn (bridge mục 36.5, giá trị mặc định nên không lên đường dẫn). */
	const PROJECT_FILTER_DEFAULTS: Partial<TaskFilterState> = { mode: 'board', group: 'taskGroup' };
	function onWorkspaceChanged() {
		projectScope.refreshCounts();
		approvalStore.fetchCounts();
	}

	const showCreate = ref(false);
	/** Ở thẻ Việc thì tải lại và mở khung; ở thẻ Đợt khung nằm sẵn trong thẻ; các thẻ khác thì sang thẻ Việc rồi mở khung. */
	async function onCreated(t: TaskDetail) {
		showCreate.value = false;
		if (tab.value === 'tasks') {
			workspaceRef.value?.reload();
			panel.open(t.code);
		} else if (tab.value === 'sprints') panel.open(t.code);
		else await router.push({ query: { tab: 'tasks', task: t.code } });
		projectScope.reload();
	}

	const showEdit = ref(false);
	/** Gợi ý loại hình khi sửa dự án; tải lúc mở form, hỏng thì không gợi ý. */
	const categories = ref<string[]>([]);
	watch(showEdit, async isOpen => {
		if (!isOpen || categories.value.length) return;
		categories.value = await service.projectCategories().catch(() => []);
	});
	function onSaved(p: TaskProjectDetail) {
		showEdit.value = false;
		projectScope.setProject(p);
	}

	// ─── Trạng thái dự án ───────────────────────────────────────────────────
	/** Tạm dừng và Hoàn thành hỏi lại trước; Chạy lại làm luôn. */
	type StatusMove = 'pause' | 'close' | 'reopen';
	const STATUS_MOVES: Record<StatusMove, { title: string; description: string; confirm: string; done: string }> = {
		pause: {
			title: 'Tạm dừng dự án',
			description: 'Dự án tạm dừng thì không thêm việc mới được, việc đang có vẫn làm tiếp. Bạn cho chạy lại bất cứ lúc nào.',
			confirm: 'Tạm dừng',
			done: 'Đã tạm dừng dự án',
		},
		close: {
			title: 'Hoàn thành dự án',
			description: 'Dự án hoàn thành thì không thêm việc mới được, việc đang có vẫn làm tiếp. Bạn mở lại được bất cứ lúc nào.',
			confirm: 'Hoàn thành dự án',
			done: 'Đã chuyển dự án sang Hoàn thành',
		},
		reopen: { title: '', description: '', confirm: '', done: 'Dự án đã chạy lại' },
	};
	const confirmMove = ref<StatusMove | null>(null);
	const busy = ref(false);
	async function moveStatus(move: StatusMove) {
		const p = project.value;
		if (!p) return;
		busy.value = true;
		try {
			projectScope.setProject(
				move === 'pause' ? await service.pauseProject(p.id) : move === 'close' ? await service.closeProject(p.id) : await service.reopenProject(p.id),
			);
			toast.success(STATUS_MOVES[move].done);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			busy.value = false;
			confirmMove.value = null;
		}
	}
	const today = vnToday();

	// ─── Dự án mẫu ──────────────────────────────────────────────────────────
	const canDeleteSample = computed(
		() => !!project.value?.isSample && !readOnly.value && (project.value.createdBy.id === authStore.user?.id || isAdmin.value),
	);
	const confirmDelete = ref(false);
	const deleteBlocked = ref('');
	async function deleteSample() {
		const p = project.value;
		if (!p) return;
		busy.value = true;
		try {
			await service.deleteProject(p.id);
			toast.success(`Đã xoá dự án mẫu ${p.code}`);
			confirmDelete.value = false;
			router.push('/cong-viec/du-an');
		} catch (err) {
			const info = taskErrorInfo(err);
			if (info.code === 'TASK_SAMPLE_HAS_OTHERS') deleteBlocked.value = info.message;
			else toast.error(info.message);
		} finally {
			busy.value = false;
		}
	}
	function closeInstead() {
		confirmDelete.value = false;
		deleteBlocked.value = '';
		// Dự án đã hoàn thành sẵn thì không mở hộp.
		if (project.value?.status !== 'CLOSED') confirmMove.value = 'close';
	}

	const counts = computed(() => project.value?.taskCounts);
	/** Mô tả dự án có thể là HTML (dự án nhập từ Jira ghi `<p>…</p>`): ô ⓘ chỉ hiện chữ. */
	function plainText(html: string): string {
		return (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();
	}
	const description = computed(() => {
		const p = project.value;
		if (!p) return '';
		const codeNote = `Số hiệu mọi việc trong dự án bắt đầu bằng ${p.code}.`;
		const text = p.description ? plainText(p.description) : '';
		return text ? `${text} ${codeNote}` : `Dự án ${p.name}. ${codeNote}`;
	});

	// ─── Hướng dẫn ──────────────────────────────────────────────────────────
	// Mở từ tab Hướng dẫn bên phải. Bảng việc và Tiến độ chạy ở thẻ Việc (bước đầu chuyển thẻ, chế độ xem); Đợt bắt đầu ở
	// danh sách Dự án (bấm mở một dự án) rồi chạy tiếp ở thẻ Việc chờ xếp và Đợt.
	function showMode(mode: TaskFilterState['mode']) {
		if (tab.value === 'tasks' && workspaceRef.value) workspaceRef.value.setFilters({ mode });
		else router.replace({ query: { tab: 'tasks', mode } });
	}
	usePageTour(
		'tasks-board',
		() => tasksBoardTour({ showBoard: () => showMode('board') }),
		() => canUse('TASKS') && !!project.value,
	);
	usePageTour(
		'tasks-timeline',
		() =>
			tasksTimelineTour({
				showTimeline: () => showMode('timeline'),
				canLink: () => isContributor.value && !readOnly.value,
			}),
		() => canUse('TASKS') && !!project.value,
	);
	usePageTour(
		'tasks-sprints',
		() => tasksSprintTour({ useSprints: () => project.value?.useSprints ?? true, showSprints: () => setTab('sprints') }),
		() => canUse('TASKS') && !!project.value && tab.value === 'sprints',
	);
</script>

<template>
	<!-- Thẻ Việc không chừa đáy ở màn rộng: Bảng việc cao vừa khung như trang Việc của tôi. -->
	<div class="space-y-3" :class="tab === 'tasks' ? 'pb-24 sm:pb-0' : 'pb-24'">
		<UiPageHeader title="Công việc" :description="description">
			<template #after-title><TaskTopTabs active="projects" /></template>
		</UiPageHeader>

		<div v-if="loading" class="space-y-3" aria-busy="true">
			<div class="h-8 w-1/2 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
			<div class="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
		</div>
		<TaskEmptyState
			v-else-if="projectScope.notFound.value"
			kind="filtered"
			:title="`Không mở được dự án ${codeParam.toUpperCase()}`"
			description="Dự án không có, hoặc bạn không là thành viên. Bạn hỏi quản lý dự án để được thêm vào."
			action-label="Về danh sách dự án"
			@action="router.push('/cong-viec/du-an')"
		/>
		<TaskEmptyState
			v-else-if="projectScope.error.value"
			kind="error"
			title="Chưa tải được dự án"
			:description="projectScope.error.value"
			action-label="Thử lại"
			@action="open(codeParam)"
		/>

		<template v-else-if="project">
			<!-- Dải thông tin dự án: mã, tên, trạng thái, thời gian, vai, tiến độ, số việc; nút quản lý bên phải -->
			<section class="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="project-head">
				<div class="flex min-w-0 items-center gap-2">
					<span class="shrink-0 rounded bg-brand-50 px-1.5 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">{{ project.code }}</span>
					<h2 class="truncate text-lg font-semibold text-gray-900 dark:text-white" data-testid="project-name">{{ project.name }}</h2>
					<span
						v-if="project.isSample"
						class="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
						data-testid="project-sample-badge"
					>
						Dự án mẫu
					</span>
					<TaskProjectStatusBadge :project="project" />
				</div>
				<div class="ml-auto flex flex-wrap items-center gap-2">
					<CommonAppButton v-if="canCreateTask" size="sm" data-testid="project-task-create" @click="showCreate = true">
						<Icon name="heroicons:plus" class="mr-1 h-4 w-4" />Tạo việc
					</CommonAppButton>
					<CommonAppButton v-if="project.canManage && !readOnly" size="sm" variant="secondary" @click="showEdit = true">Sửa</CommonAppButton>
					<CommonAppButton
						v-if="canDeleteSample"
						size="sm"
						variant="danger_outline"
						data-testid="project-delete-sample"
						@click="confirmDelete = true; deleteBlocked = ''"
					>
						Xoá dự án mẫu
					</CommonAppButton>
					<template v-if="project.canManage && !readOnly">
						<CommonAppButton v-if="project.status === 'ACTIVE'" size="sm" variant="outline" data-testid="project-pause" @click="confirmMove = 'pause'">
							<Icon name="heroicons:pause" class="mr-1 h-4 w-4" />Tạm dừng
						</CommonAppButton>
						<CommonAppButton
							v-if="project.status !== 'ACTIVE'"
							size="sm"
							variant="outline"
							:loading="busy && !confirmMove && !confirmDelete"
							data-testid="project-reopen"
							@click="moveStatus('reopen')"
						>
							<Icon name="heroicons:play" class="mr-1 h-4 w-4" />{{ project.status === 'ON_HOLD' ? 'Tiếp tục' : 'Mở lại dự án' }}
						</CommonAppButton>
						<CommonAppButton v-if="project.status !== 'CLOSED'" size="sm" variant="danger_outline" data-testid="project-close-toggle" @click="confirmMove = 'close'">
							Hoàn thành dự án
						</CommonAppButton>
					</template>
				</div>
				<div class="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
					<span v-if="project.category">Loại: {{ project.category }}</span>
					<span v-if="project.startDate || project.endDate" :class="project.overdue ? 'font-medium text-rose-600 dark:text-rose-400' : ''">
						{{ shortDate(project.startDate, today) }} – {{ shortDate(project.endDate, today) }}
					</span>
					<span v-if="project.viaDepartment">Bạn xem với tư cách trưởng phòng</span>
					<span v-else-if="project.myRoleLabel">Bạn là {{ project.myRoleLabel.toLowerCase() }}</span>
					<span v-else-if="isAdmin">Bạn xem với quyền quản trị</span>
					<span v-if="project.department">{{ project.department.name }}</span>
					<span class="flex items-center gap-2" :title="`${project.progress.taskDone}/${project.progress.taskTotal} việc xong`">
						<span class="h-1.5 w-24 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
							<span class="block h-full rounded-full bg-brand-500" :style="{ width: `${project.progress.percent}%` }" />
						</span>
						<span class="font-semibold tabular-nums text-gray-800 dark:text-gray-100">{{ project.progress.percent }}%</span>
					</span>
					<span v-if="counts">{{ counts.TODO }} chưa làm · {{ counts.IN_PROGRESS }} đang làm · {{ counts.IN_REVIEW }} chờ nghiệm thu · {{ counts.DONE }} hoàn thành</span>
				</div>
			</section>
			<CommonAppModuleNotice module="TASKS" />
			<p v-if="project.isSample" class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
				Đây là dự án để thử. Việc trong dự án đều giao cho chính bạn nên không ai nhận thông báo, và không tính vào báo cáo. Thử xong thì xoá đi.
			</p>
			<p v-if="project.status !== 'ACTIVE'" class="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-300">
				Dự án {{ project.status === 'ON_HOLD' ? 'đang tạm dừng' : 'đã hoàn thành' }} nên không thêm việc mới được. Việc đang có vẫn làm tiếp bình thường.
			</p>
			<!-- Trưởng phòng của một thành viên, không là thành viên (bridge mục 24): chỉ đọc. -->
			<p v-else-if="project.viaDepartment" class="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-900/20 dark:text-sky-100" data-testid="project-via-department">
				Bạn xem với tư cách trưởng phòng vì có người trong phòng bạn tham gia dự án này. Bạn chỉ xem được, không sửa dự án, thành viên, nhóm hay đợt.
			</p>
			<p v-else-if="project.myRole === 'VIEWER'" class="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-300" data-testid="project-viewer-note">
				Bạn là người xem của dự án này nên chỉ xem được, không tạo việc, đổi nhóm hay bình luận.
			</p>

			<!--
				Thẻ kiểu tab tệp (bridge mục 38): thẻ đang chọn nền màu chính, chữ trắng, bo góc trên, dính vào đường kẻ dưới; viền
				xanh chỉ hiện khi đi bằng bàn phím (`focus-visible`), bấm chuột xong không còn viền. Màn hẹp cuộn ngang.
			-->
			<div class="flex gap-1 overflow-x-auto border-b-2 border-brand-600 text-sm dark:border-brand-500" role="tablist" aria-label="Phần của dự án" data-testid="project-tabs">
				<button
					v-for="t in tabs"
					:key="t.key"
					type="button"
					role="tab"
					:aria-selected="tab === t.key"
					class="shrink-0 rounded-t-lg px-3 py-2 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset"
					:class="
						tab === t.key
							? 'bg-brand-600 text-white focus-visible:ring-white/80 dark:bg-brand-500 dark:text-white'
							: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 focus-visible:ring-brand-500 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100'
					"
					:data-testid="`project-tab-${t.key}`"
					@click="setTab(t.key)"
				>
					{{ t.label }}
				</button>
			</div>

			<TaskWorkspace
				v-if="tab === 'tasks'"
				ref="workspaceRef"
				:key="`project:${project.id}`"
				:base="workspaceBase"
				:storage-key="`tasks-filters:project:${project.id}`"
				board-kind="shared"
				:reorder="isContributor"
				:filter-defaults="PROJECT_FILTER_DEFAULTS"
				work-label="Bảng và danh sách"
				tree
				:quick-create="quickCreate"
				:show-project="false"
				:realtime-project-id="project.id"
				:read-only="readOnly"
				:task-groups="projectScope.groups.value"
				:sprints="project.useSprints ? projectScope.sprints.value : null"
				:can-contribute="isContributor && !readOnly"
				:wip-limits="project.wipLimits ?? null"
				empty-title="Dự án chưa có việc nào"
				empty-description="Tạo việc đầu tiên và giao cho thành viên, kèm hạn và điểm."
				:empty-action="canCreateTask ? 'Tạo việc đầu tiên' : undefined"
				@empty-action="showCreate = true"
				@changed="onWorkspaceChanged"
				@workflow-changed="projectScope.refreshCounts()"
			/>
			<TaskProjectPhases v-else-if="tab === 'phases'" :project="project" :read-only="readOnly" @changed="projectScope.reload()" />
			<TaskSprintPlanner
				v-else-if="tab === 'sprints'"
				:project="project"
				:read-only="readOnly"
				:can-plan="isContributor"
				:can-manage="project.canManage"
				:default-assignee-id="authStore.user?.id ?? null"
				@changed="projectScope.reload()"
			/>
			<TaskProjectOverview v-else-if="tab === 'overview'" :project-id="project.id" @filter="applyFilter" />
			<TaskProjectSettings v-else-if="tab === 'settings'" :project="project" :read-only="readOnly" @saved="onSaved" />
			<TaskProjectMembers v-else :project="project" :read-only="readOnly" @changed="projectScope.reload()" />

			<TaskCreateModal v-if="showCreate" :project-id="project.id" @close="showCreate = false" @created="onCreated" />
			<TaskProjectFormModal v-if="showEdit" :project="project" :categories="categories" @close="showEdit = false" @saved="onSaved" />
			<RecruitConfirmModal
				v-if="confirmMove && confirmMove !== 'reopen'"
				:title="STATUS_MOVES[confirmMove].title"
				:description="STATUS_MOVES[confirmMove].description"
				:confirm-label="STATUS_MOVES[confirmMove].confirm"
				:loading="busy"
				@confirm="confirmMove && moveStatus(confirmMove)"
				@close="confirmMove = null"
			/>
			<RecruitConfirmModal
				v-if="confirmDelete && !deleteBlocked"
				title="Xoá dự án mẫu"
				:description="`Xoá hẳn dự án ${project.code} cùng mọi việc, bình luận, file trong đó. Không lấy lại được.`"
				confirm-label="Xoá dự án mẫu"
				:loading="busy"
				@confirm="deleteSample"
				@close="confirmDelete = false"
			/>
			<RecruitConfirmModal
				v-if="confirmDelete && deleteBlocked"
				title="Không xoá được dự án mẫu"
				:description="deleteBlocked"
				:confirm-label="project.status !== 'CLOSED' ? 'Hoàn thành dự án' : 'Đã hiểu'"
				@confirm="closeInstead"
				@close="confirmDelete = false; deleteBlocked = ''"
			/>
		</template>
		<CommonAppModuleNotice v-else-if="!canUse('TASKS')" module="TASKS" />
		<TaskActionDialogHost />
	</div>
</template>
