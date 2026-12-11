<script setup lang="ts">
	import TaskActionDialogHost from '~/components/modules/tasks/TaskActionDialogHost.vue';
	import TaskCreateModal from '~/components/modules/tasks/TaskCreateModal.vue';
	import TaskDeptSummary from '~/components/modules/tasks/TaskDeptSummary.vue';
	import TaskEmptyState from '~/components/modules/tasks/TaskEmptyState.vue';
	import TaskProjectStatusBadge from '~/components/modules/tasks/TaskProjectStatusBadge.vue';
	import TaskScopeBar from '~/components/modules/tasks/TaskScopeBar.vue';
	import TaskWorkspace from '~/components/modules/tasks/TaskWorkspace.vue';
	import { useAuthStore } from '~/stores/auth';
	import { useApprovalStore } from '~/stores/approval';
	import { useDirectoryStore } from '~/stores/directory';
	import { useTasksService } from '~/services/tasks.service';
	import { tasksBoardTour, tasksMyTour, tasksTimelineTour } from '~/tours/tasks';
	import type { TaskFilterState } from '~/composables/useTaskFilters';
	import type { TaskDetail, TaskListItem, TaskListQuery, TaskProject } from '~/types/tasks.types';

	/**
	 * Trang Công việc: MỘT trang cho mọi việc, phạm vi là một lựa chọn chứ không phải một trang riêng.
	 *
	 * Phạm vi trên đường dẫn (`scope`): Tôi làm (mặc định), Tôi giao, Tôi theo dõi, Phòng (trưởng phòng,
	 * ADMIN, Giám đốc; `dept`), Dự án (`project=<mã>`). Phần thân luôn là `TaskWorkspace` nên phạm vi nào
	 * cũng có đủ Danh sách, Bảng việc, Tiến độ, Lịch và cùng một thanh lọc; mặc định mở Bảng việc. Tôi làm
	 * có thêm khối Chờ tôi nghiệm thu, Phòng có dải tóm tắt theo người, Dự án có dải thông tin dự án.
	 *
	 * Trước đây Việc của tôi, Việc của phòng và thẻ Việc của từng dự án là ba trang, nên đổi góc nhìn là
	 * đổi trang và mất bộ lọc. Đường dẫn cũ vẫn dùng được: `/cong-viec/phong` chuyển sang `scope=dept`,
	 * `?tab=assigned|watching` hiểu như `scope`.
	 *
	 * `assigneeIds=<id>` (thông báo `TASK_OFFBOARDING_OPEN` khi một người nghỉ việc còn việc đang mở) thì
	 * trang hiện việc đang mở của người đó trong phạm vi người xem, để giao lại bằng nút Đổi người thực hiện.
	 */
	useHead({ title: 'Công việc' });

	const route = useRoute();
	const router = useRouter();
	const authStore = useAuthStore();
	const approvalStore = useApprovalStore();
	const directoryStore = useDirectoryStore();
	const service = useTasksService();
	const panel = useTaskPanel();
	const toast = useToast();
	const { canUse, canWrite } = useModuleAccess();
	const readOnly = computed(() => !canWrite('TASKS'));
	const taskScope = useTaskScope();
	const projectScope = useTaskProjectScope();
	const myId = computed(() => authStore.user?.id ?? null);

	// ─── Phạm vi ──────────────────────────────────────────────────────────────
	type Scope = 'my' | 'assigned' | 'watching' | 'review' | 'dept' | 'project';

	/** Id người nghỉ việc từ thông báo cảnh báo nghỉ việc (một id). */
	const offboardId = computed<number | null>(() => {
		const n = Number(String(route.query.assigneeIds ?? '').split(',')[0]);
		return Number.isInteger(n) && n > 0 ? n : null;
	});
	const offboardName = ref('');

	const projectCode = computed(() => String(route.query.project ?? '').trim());
	const scope = computed<Scope>(() => {
		// `tab` là tên cũ của ba ngăn cá nhân, còn trong đường dẫn của thông báo và trợ lý.
		const raw = String(route.query.scope ?? route.query.tab ?? 'my');
		if (raw === 'project') return projectCode.value ? 'project' : 'my';
		// Quyền xem phòng chưa tải xong thì giữ phạm vi Phòng (phần thân chờ), khỏi nháy sang Tôi làm rồi về lại.
		if (raw === 'dept') {
			const pending = !taskScope.scope.value && !taskScope.failed.value;
			return taskScope.hasDepartmentView.value || pending ? 'dept' : 'my';
		}
		return raw === 'assigned' || raw === 'watching' || raw === 'review' ? raw : 'my';
	});

	/**
	 * Đổi phạm vi dựng lại đường dẫn từ đầu: bộ lọc của phạm vi cũ (người, hạn, nhóm việc…) không mang
	 * sang, phạm vi mới dùng bộ lọc đã nhớ của chính nó.
	 */
	/**
	 * Chế độ xem đang dùng lúc đổi phạm vi: phạm vi mới mở đúng chế độ đó thay vì chế độ nó nhớ lần trước.
	 * Riêng Tôi nghiệm thu luôn mở theo chế độ nó nhớ (mặc định Danh sách, vì việc ở đó chỉ có một trạng
	 * thái) và không truyền chế độ của nó sang phạm vi khác.
	 */
	const carryMode = ref<TaskFilterState['mode'] | null>(null);
	function rememberMode() {
		if (scope.value === 'review') return;
		const mode = workspaceRef.value?.state.mode;
		if (mode) carryMode.value = mode;
	}

	function setScope(next: Scope, extra: Record<string, string> = {}) {
		rememberMode();
		const query: Record<string, string> = {};
		if (next !== 'my') query.scope = next;
		if (next === 'dept' && route.query.dept) query.dept = String(route.query.dept);
		Object.assign(query, extra);
		return router.replace({ query });
	}

	function pickProject(v: string | number | undefined) {
		if (v) setScope('project', { project: String(v) });
		else setScope('my');
	}

	// ─── Phòng ────────────────────────────────────────────────────────────────
	const deptOptions = computed(() => {
		const s = taskScope.scope.value;
		if (!s) return [];
		const list = s.seesAllTasks
			? directoryStore.departments.map(d => ({ id: d.id, name: d.name }))
			: s.managedDepartments;
		return list.map(d => ({ value: String(d.id), label: d.name }));
	});
	const selectedDept = computed<number | null>(() => {
		// `departmentId` là tên tham số trong đường dẫn của thông báo gom việc quá hạn (bridge mục 27).
		const raw = Number(route.query.dept ?? route.query.departmentId ?? 0);
		if (raw && deptOptions.value.some(o => o.value === String(raw))) return raw;
		const first = deptOptions.value[0];
		return first ? Number(first.value) : null;
	});
	function setDept(v: string | number | undefined) {
		rememberMode();
		router.replace({ query: { scope: 'dept', dept: v ? String(v) : undefined } });
	}
	const summaryRef = ref<InstanceType<typeof TaskDeptSummary> | null>(null);

	// ─── Dự án ────────────────────────────────────────────────────────────────
	const projects = ref<TaskProject[]>([]);
	async function loadProjects() {
		try {
			projects.value = (await service.listProjects({ limit: 100 })).data;
		} catch {
			projects.value = [];
		}
	}
	const projectOptions = computed(() =>
		projects.value.map(p => ({
			value: p.code,
			label: `${p.code} · ${p.name}${p.status !== 'ACTIVE' ? ` (${p.statusLabel.toLowerCase()})` : ''}`,
		})),
	);
	watch(
		() => (scope.value === 'project' ? projectCode.value : ''),
		code => {
			if (code) projectScope.load(code);
			else projectScope.clear();
		},
		{ immediate: true },
	);
	const project = projectScope.project;
	const counts = computed(() => project.value?.taskCounts);
	/** Giai đoạn đang lọc (`taskGroup` trên đường dẫn), để đường dẫn trên dải dự án ghi tới giai đoạn đó. */
	const currentPhase = computed(() => {
		const id = Number(route.query.taskGroup ?? 0);
		return id ? (projectScope.groups.value.find(g => g.id === id) ?? null) : null;
	});

	// ─── Phần thân: TaskWorkspace theo phạm vi ────────────────────────────────
	const OPEN = 'TODO,IN_PROGRESS,IN_REVIEW';
	/** Phạm vi cá nhân: chỉ việc chưa xong. Danh sách không nhóm, việc con lồng dưới việc cha như Jira (sửa 01/12/2026). */
	const PERSONAL_DEFAULTS: Partial<TaskFilterState> = { mode: 'board', status: OPEN };

	interface WorkspaceConfig {
		key: string;
		base: TaskListQuery;
		storageKey: string;
		boardKind: 'my' | 'shared';
		reorder: boolean;
		filterDefaults: Partial<TaskFilterState>;
		quickCreate: { projectId?: number | null; defaultAssigneeId?: number | null } | null;
		showProject: boolean;
		emptyTitle: string;
		emptyDescription: string;
		emptyAction?: string;
	}

	/** `null`: phạm vi chưa sẵn sàng (phòng, dự án đang tải hay không mở được). */
	const workspace = computed<WorkspaceConfig | null>(() => {
		if (offboardId.value) {
			return {
				key: `offboard:${offboardId.value}`,
				base: {},
				storageKey: `tasks-filters:offboard:${offboardId.value}`,
				boardKind: 'shared',
				reorder: false,
				filterDefaults: { mode: 'list', status: OPEN, assignee: String(offboardId.value) },
				quickCreate: null,
				showProject: true,
				emptyTitle: 'Không còn việc đang mở nào',
				emptyDescription: 'Mọi việc của người này đã được giao lại hoặc đã xong.',
			};
		}
		switch (scope.value) {
			case 'assigned':
				return {
					key: 'assigned',
					base: { view: 'assigned' },
					storageKey: 'tasks-filters:assigned',
					boardKind: 'my',
					reorder: false,
					filterDefaults: PERSONAL_DEFAULTS,
					quickCreate: { defaultAssigneeId: null },
					showProject: true,
					emptyTitle: 'Bạn chưa giao việc cho ai',
					emptyDescription: 'Việc bạn giao cho người khác sẽ hiện ở đây để theo dõi tiến độ.',
					emptyAction: 'Giao việc đầu tiên',
				};
			case 'watching':
				return {
					key: 'watching',
					base: { view: 'watching' },
					storageKey: 'tasks-filters:watching',
					boardKind: 'my',
					reorder: false,
					filterDefaults: PERSONAL_DEFAULTS,
					quickCreate: null,
					showProject: true,
					emptyTitle: 'Bạn chưa theo dõi việc nào',
					emptyDescription: 'Mở một việc rồi bấm Theo dõi việc này để thấy nó ở đây.',
				};
			case 'review':
				return {
					key: 'review',
					base: { view: 'review' },
					storageKey: 'tasks-filters:review',
					boardKind: 'my',
					reorder: false,
					filterDefaults: { mode: 'list' },
					quickCreate: null,
					showProject: true,
					emptyTitle: 'Không có việc nào chờ bạn nghiệm thu',
					emptyDescription: 'Khi người làm báo xong một việc bạn là người nghiệm thu, việc sẽ hiện ở đây.',
				};
			case 'dept':
				if (!selectedDept.value) return null;
				return {
					key: `dept:${selectedDept.value}`,
					base: { view: 'department', departmentId: selectedDept.value },
					storageKey: `tasks-filters:dept:${selectedDept.value}`,
					boardKind: 'shared',
					reorder: false,
					filterDefaults: { mode: 'board' },
					quickCreate: null,
					showProject: true,
					emptyTitle: 'Phòng chưa có việc nào',
					emptyDescription: 'Khi người trong phòng được giao việc, việc sẽ hiện ở đây.',
				};
			case 'project': {
				const p = project.value;
				if (!p) return null;
				return {
					key: `project:${p.id}`,
					base: { view: 'project', projectId: p.id },
					storageKey: `tasks-filters:project:${p.id}`,
					boardKind: 'shared',
					reorder: projectScope.isContributor.value,
					filterDefaults: { mode: 'board' },
					quickCreate: projectScope.canCreateTask.value ? { projectId: p.id, defaultAssigneeId: myId.value } : null,
					showProject: false,
					emptyTitle: 'Dự án chưa có việc nào',
					emptyDescription: 'Tạo việc đầu tiên và giao cho thành viên, kèm hạn và điểm.',
					emptyAction: projectScope.canCreateTask.value ? 'Tạo việc đầu tiên' : undefined,
				};
			}
			default:
				return {
					key: 'my',
					base: { view: 'my' },
					storageKey: 'tasks-filters:my',
					boardKind: 'my',
					reorder: true,
					filterDefaults: PERSONAL_DEFAULTS,
					quickCreate: { defaultAssigneeId: myId.value },
					showProject: true,
					emptyTitle: 'Chưa có việc nào được giao cho bạn',
					emptyDescription: 'Khi có người giao việc, việc sẽ hiện ở đây. Bạn cũng tự tạo việc cho mình được.',
					emptyAction: 'Tạo việc',
				};
		}
	});
	const workspaceRef = ref<InstanceType<typeof TaskWorkspace> | null>(null);

	function onWorkspaceChanged() {
		if (scope.value === 'dept') summaryRef.value?.reload();
		if (scope.value === 'project') projectScope.refreshCounts();
		loadReview();
		approvalStore.fetchCounts();
	}

	/** Bấm một người ở dải tóm tắt của phòng: lọc theo người đó, bấm số quá hạn thì lọc thêm việc quá hạn. */
	function onPickPerson(employeeId: number | null, overdue: boolean) {
		workspaceRef.value?.setFilters({
			assignee: employeeId ? String(employeeId) : '',
			due: employeeId && overdue ? 'overdue' : '',
		});
	}

	// ─── Chờ tôi nghiệm thu ───────────────────────────────────────────────────
	/**
	 * Vài việc đầu và tổng số việc chờ người xem nghiệm thu: số hiện trên thẻ phạm vi Tôi nghiệm thu ở mọi
	 * phạm vi, Tôi làm có thêm một dòng nhắc gọn. Nghiệm thu, trả lại làm ở phạm vi Tôi nghiệm thu (danh sách
	 * đủ bộ lọc) hoặc trong khung chi tiết.
	 */
	const REVIEW_PEEK = 3;
	const review = ref<TaskListItem[]>([]);
	const reviewTotal = ref(0);
	async function loadReview() {
		if (offboardId.value) {
			review.value = [];
			reviewTotal.value = 0;
			return;
		}
		try {
			const res = await service.list({ view: 'review', sort: 'dueDate', limit: REVIEW_PEEK });
			review.value = res.data;
			reviewTotal.value = res.meta.total;
		} catch {
			review.value = [];
			reviewTotal.value = 0;
		}
	}
	watch(offboardId, () => loadReview());

	// Kênh thời gian thực: TaskWorkspace tự tải lại phần thân, ở đây chỉ còn số việc chờ nghiệm thu.
	const { subscribe } = useTaskRealtime();
	let unsubscribe: (() => void) | null = null;
	let rtTimer: ReturnType<typeof setTimeout> | null = null;

	onMounted(async () => {
		if (!canUse('TASKS')) return;
		if (route.query.create === '1') showCreate.value = true;
		loadReview();
		loadProjects();
		approvalStore.fetchCounts();
		await taskScope.load();
		if (taskScope.scope.value?.seesAllTasks) await directoryStore.load().catch(() => {});
		unsubscribe = subscribe({
			onTaskChanged: () => {
				if (rtTimer) clearTimeout(rtTimer);
				rtTimer = setTimeout(loadReview, 600);
			},
		});
	});
	onBeforeUnmount(() => {
		unsubscribe?.();
		if (rtTimer) clearTimeout(rtTimer);
	});

	// Tên người nghỉ việc lấy từ chính danh sách việc của người đó.
	watch(
		offboardId,
		async id => {
			if (!id) return;
			try {
				const res = await service.list({ assigneeIds: String(id), limit: 1 });
				offboardName.value = res.data[0]?.assignee.fullName ?? '';
			} catch {
				offboardName.value = '';
			}
		},
		{ immediate: true },
	);

	// ─── Tạo việc ─────────────────────────────────────────────────────────────
	const showCreate = ref(false);
	const createProjectId = computed(() => (scope.value === 'project' ? (project.value?.id ?? null) : null));
	const canCreate = computed(() => !readOnly.value && (scope.value !== 'project' || projectScope.canCreateTask.value));

	/**
	 * Giao cho người khác từ Tôi làm thì sang Tôi giao, nơi việc đó nằm; các phạm vi khác ở lại và tải lại.
	 * Đợi đổi đường dẫn xong mới mở khung chi tiết, không thì khung ghi đè mất phạm vi mới.
	 */
	async function onCreated(t: TaskDetail) {
		showCreate.value = false;
		if (scope.value === 'my' && t.assignee.id !== myId.value) await setScope('assigned');
		else workspaceRef.value?.reload();
		onWorkspaceChanged();
		panel.open(t.code);
	}

	function onEmptyAction() {
		showCreate.value = true;
	}

	// ─── Hướng dẫn ────────────────────────────────────────────────────────────
	// Mở từ tab Hướng dẫn bên phải; bước đầu mỗi tour chuyển về đúng phạm vi, chế độ xem.
	function showMode(mode: TaskFilterState['mode']) {
		workspaceRef.value?.setFilters({ mode });
	}
	usePageTour(
		'tasks-my',
		() =>
			tasksMyTour({
				hasReview: () => review.value.length > 0,
				canCreate: () => !readOnly.value,
				showMine: () => {
					if (scope.value !== 'my' || offboardId.value) setScope('my');
					else showMode('board');
				},
			}),
		() => canUse('TASKS'),
	);
	usePageTour(
		'tasks-board',
		() => tasksBoardTour({ showBoard: () => showMode('board') }),
		() => canUse('TASKS'),
	);
	usePageTour(
		'tasks-timeline',
		() =>
			tasksTimelineTour({
				showTimeline: () => showMode('timeline'),
				canLink: () => scope.value === 'project' && projectScope.isContributor.value,
			}),
		() => canUse('TASKS'),
	);

	/** Thanh phạm vi dùng ở hai chỗ: đầu hàng lọc, hoặc đứng riêng khi phần thân chưa sẵn sàng. */
	const scopeBar = computed(() => ({
		scope: scope.value,
		showDept: taskScope.hasDepartmentView.value,
		deptOptions: deptOptions.value,
		selectedDept: selectedDept.value,
		projectOptions: projectOptions.value,
		projectCode: projectCode.value,
		reviewCount: reviewTotal.value,
	}));
</script>

<template>
	<!-- Màn rộng không chừa đáy: Bảng việc cao vừa khung, chừa thêm thì trang lại cuộn được dưới bảng. -->
	<div class="space-y-3 pb-24 sm:pb-0">
		<!--
			Hàng 1 tiêu đề và Tạo việc. Bên dưới, TaskWorkspace dựng hàng chọn cách xem rồi hàng phạm vi, tìm,
			lọc; khối riêng của phạm vi (nghiệm thu, tóm tắt phòng, dự án) nằm ngay dưới hàng lọc.
		-->
		<div class="flex items-center gap-3">
			<h1 class="text-xl font-bold text-gray-900 dark:text-white">Công việc</h1>
			<CommonAppButton
				v-if="canCreate"
				class="ml-auto"
				size="sm"
				data-tour="task-create"
				data-testid="task-create-open"
				@click="showCreate = true"
			>
				<Icon name="heroicons:plus" class="mr-1 h-4 w-4" />Tạo việc
			</CommonAppButton>
		</div>

		<CommonAppModuleNotice module="TASKS" />

		<!-- Việc đang mở của người nghỉ việc (thông báo TASK_OFFBOARDING_OPEN) -->
		<section
			v-if="offboardId"
			class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200"
			data-testid="task-offboard-banner"
		>
			<p class="font-semibold">Việc đang mở của {{ offboardName || 'người nghỉ việc' }}</p>
			<p class="mt-0.5">
				Người này đã nghỉ việc. Bạn giao lại từng việc cho người khác bằng nút Đổi người thực hiện trong menu ba chấm
				hoặc khung chi tiết. Hệ thống không tự chuyển việc.
			</p>
			<NuxtLink to="/cong-viec" class="mt-1 inline-block font-medium text-brand-700 hover:underline dark:text-brand-300"
				>Về Công việc</NuxtLink
			>
		</section>

		<TaskWorkspace
			v-if="workspace && canUse('TASKS')"
			ref="workspaceRef"
			:key="workspace.key"
			:base="workspace.base"
			:storage-key="workspace.storageKey"
			:board-kind="workspace.boardKind"
			:reorder="workspace.reorder"
			:filter-defaults="workspace.filterDefaults"
			:initial-mode="scope === 'review' ? null : carryMode"
			:quick-create="readOnly ? null : workspace.quickCreate"
			:show-project="workspace.showProject"
			:realtime-project-id="scope === 'project' ? (project?.id ?? null) : null"
			:read-only="readOnly"
			:task-groups="scope === 'project' ? projectScope.groups.value : []"
			:sprints="scope === 'project' && project?.useSprints ? projectScope.sprints.value : null"
			:can-contribute="scope === 'project' && projectScope.isContributor.value && !readOnly"
			:wip-limits="scope === 'project' ? (project?.wipLimits ?? null) : null"
			:empty-title="workspace.emptyTitle"
			:empty-description="workspace.emptyDescription"
			:empty-action="workspace.emptyAction"
			@empty-action="onEmptyAction"
			@changed="onWorkspaceChanged"
			@workflow-changed="projectScope.refreshCounts()"
		>
			<template #filters-start>
				<TaskScopeBar
					v-if="!offboardId"
					v-bind="scopeBar"
					@scope="s => setScope(s)"
					@dept="setDept"
					@project="pickProject"
				/>
			</template>

			<template #before-content>
				<!-- Chờ tôi nghiệm thu: một dòng nhắc, danh sách đủ ở phạm vi Tôi nghiệm thu -->
				<section
					v-if="scope === 'my' && review.length && !offboardId"
					class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-violet-200 bg-violet-50/60 px-3 py-1.5 text-sm dark:border-violet-800 dark:bg-violet-900/10"
					data-tour="task-review"
					data-testid="task-review-block"
					aria-label="Chờ tôi nghiệm thu"
				>
					<span class="flex shrink-0 items-center gap-1.5 font-medium text-violet-900 dark:text-violet-200">
						<Icon name="heroicons:clipboard-document-check" class="h-4 w-4 text-violet-600 dark:text-violet-400" aria-hidden="true" />
						{{ reviewTotal }} việc chờ bạn nghiệm thu
					</span>
					<ul class="hidden min-w-0 flex-1 items-center gap-1.5 overflow-hidden sm:flex">
						<li v-for="t in review" :key="t.id" class="min-w-0 shrink">
							<button
								type="button"
								class="block max-w-[16rem] truncate rounded-md bg-white px-2 py-0.5 text-xs text-gray-700 ring-1 ring-inset ring-violet-200 hover:ring-violet-400 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:bg-gray-900 dark:text-gray-200 dark:ring-violet-800"
								:title="`${t.code} ${t.title} · làm: ${t.assignee.fullName}`"
								@click="panel.open(t.code)"
							>
								<span class="text-gray-500 dark:text-gray-400">{{ t.code }}</span> {{ t.title }}
							</button>
						</li>
						<li v-if="reviewTotal > review.length" class="shrink-0 text-xs text-violet-700 dark:text-violet-300">
							+{{ reviewTotal - review.length }}
						</li>
					</ul>
					<button
						type="button"
						class="ml-auto flex shrink-0 items-center gap-1 font-medium text-violet-700 hover:underline focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-violet-300"
						data-testid="task-review-open-list"
						@click="setScope('review')"
					>
						Mở danh sách<Icon name="heroicons:arrow-right" class="h-4 w-4" aria-hidden="true" />
					</button>
				</section>

				<!-- Phòng: tóm tắt theo người -->
				<TaskDeptSummary
					v-if="scope === 'dept' && selectedDept && !offboardId"
					ref="summaryRef"
					:key="`summary-${selectedDept}`"
					:department-id="selectedDept"
					:active-assignee="String(route.query.assignee ?? '')"
					:active-overdue="route.query.due === 'overdue'"
					@pick="onPickPerson"
				/>

				<!-- Dự án: đường dẫn Dự án › dự án › giai đoạn đang lọc, tiến độ; phần quản lý ở trang dự án -->
				<div
					v-if="scope === 'project' && project && !offboardId"
					class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
					data-testid="task-project-bar"
				>
					<nav class="flex min-w-0 items-center gap-1.5" aria-label="Đường dẫn">
						<NuxtLink to="/cong-viec/du-an" class="text-gray-500 hover:text-brand-700 dark:text-gray-400 dark:hover:text-brand-300">Dự án</NuxtLink>
						<Icon name="heroicons:chevron-right" class="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
						<NuxtLink
							:to="`/cong-viec/du-an/${project.code}?tab=phases`"
							class="flex min-w-0 items-center gap-1.5 hover:text-brand-700 dark:hover:text-brand-300"
							:title="`Giai đoạn, tổng quan, thành viên của ${project.name}`"
						>
							<span class="rounded bg-brand-50 px-1.5 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">
								{{ project.code }}
							</span>
							<span class="truncate font-semibold text-gray-900 dark:text-white">{{ project.name }}</span>
						</NuxtLink>
						<template v-if="currentPhase">
							<Icon name="heroicons:chevron-right" class="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
							<span class="truncate font-medium text-gray-800 dark:text-gray-100" data-testid="task-project-phase">{{ currentPhase.name }}</span>
							<span class="text-xs text-gray-500 dark:text-gray-400">{{ currentPhase.percent }}%</span>
						</template>
					</nav>
					<TaskProjectStatusBadge v-if="project.status !== 'ACTIVE' || project.overdue" :project="project" />
					<span v-if="!currentPhase" class="flex items-center gap-1.5" :title="`${project.progress.taskDone}/${project.progress.taskTotal} việc xong`">
						<span class="h-1.5 w-16 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
							<span class="block h-full rounded-full bg-brand-500" :style="{ width: `${project.progress.percent}%` }" />
						</span>
						<span class="text-xs font-semibold tabular-nums text-gray-700 dark:text-gray-200">{{ project.progress.percent }}%</span>
					</span>
					<span v-if="project.viaDepartment" class="text-xs">Bạn xem với tư cách trưởng phòng, chỉ xem được</span>
					<span v-else-if="project.myRole === 'VIEWER'" class="text-xs">Bạn là người xem, chỉ xem được</span>
					<span v-if="counts" class="text-xs">
						{{ counts.TODO }} chưa làm · {{ counts.IN_PROGRESS }} đang làm · {{ counts.IN_REVIEW }} chờ nghiệm thu ·
						{{ counts.DONE }} hoàn thành
					</span>
					<span class="ml-auto flex flex-wrap items-center gap-3">
						<NuxtLink
							v-if="project.useSprints"
							:to="`/cong-viec/du-an/${project.code}?tab=sprints`"
							class="font-medium text-brand-700 hover:underline dark:text-brand-300"
						>
							Xếp việc vào đợt
						</NuxtLink>
						<NuxtLink
							:to="`/cong-viec/du-an/${project.code}?tab=phases`"
							class="font-medium text-brand-700 hover:underline dark:text-brand-300"
						>
							Giai đoạn, tổng quan, thành viên
						</NuxtLink>
					</span>
				</div>
			</template>
		</TaskWorkspace>

		<!-- Phần thân chưa sẵn sàng (phòng, dự án đang tải hay không mở được): thanh phạm vi đứng riêng -->
		<template v-else-if="canUse('TASKS') && !offboardId">
			<TaskScopeBar v-bind="scopeBar" @scope="s => setScope(s)" @dept="setDept" @project="pickProject" />
			<TaskEmptyState
				v-if="scope === 'project' && projectScope.notFound.value"
				kind="filtered"
				:title="`Không mở được dự án ${projectCode}`"
				description="Dự án không có, hoặc bạn không là thành viên. Bạn hỏi quản lý dự án để được thêm vào."
				action-label="Về Tôi làm"
				@action="setScope('my')"
			/>
			<TaskEmptyState
				v-else-if="scope === 'project' && projectScope.error.value"
				kind="error"
				title="Chưa tải được dự án"
				:description="projectScope.error.value"
				action-label="Thử lại"
				@action="projectScope.load(projectCode)"
			/>
			<div v-else class="h-40 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" aria-busy="true" />
		</template>

		<TaskCreateModal v-if="showCreate" :project-id="createProjectId" @close="showCreate = false" @created="onCreated" />
		<TaskActionDialogHost />
	</div>
</template>
