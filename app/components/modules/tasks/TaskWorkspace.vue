<script setup lang="ts">
	import TaskBoard from '~/components/modules/tasks/TaskBoard.vue';
	import TaskCalendar from '~/components/modules/tasks/TaskCalendar.vue';
	import TaskTimeline from '~/components/modules/tasks/TaskTimeline.vue';
	import TaskDetailPanel from '~/components/modules/tasks/TaskDetailPanel.vue';
	import TaskEmptyState from '~/components/modules/tasks/TaskEmptyState.vue';
	import TaskFilterBar from '~/components/modules/tasks/TaskFilterBar.vue';
	import TaskList from '~/components/modules/tasks/TaskList.vue';
	import { useTasksService } from '~/services/tasks.service';
	import { TASK_PROJECT_CONTEXT } from '~/composables/useTaskDetailCache';
	import { TASK_FILTER_KEYS, type TaskFilterState } from '~/composables/useTaskFilters';
	import type {
		TaskBoard as TaskBoardData,
		TaskDetail,
		TaskGroup,
		TaskListItem,
		TaskListQuery,
		TaskSort,
		TaskSprint,
		TaskWipLimits,
	} from '~/types/tasks.types';
	import { useAuthStore } from '~/stores/auth';
	import { isTaskWorkMode, pickInitialMode, readTaskWorkMode, taskWorkModeKey } from '~/utils/task-work-mode';
	import { taskErrorInfo } from '~/utils/tasks.utils';

	/**
	 * Bốn chế độ xem Danh sách, Bảng việc (hai kiểu của thẻ Việc), Tiến độ, Lịch trên cùng một tập việc, dùng
	 * chung một thanh lọc. Trang Công việc dùng nó cho mọi phạm vi (Tôi làm, Tôi giao, Tôi theo dõi, Phòng, Dự án), phạm
	 * vi nằm trong `base`. Đổi chế độ xem giữ nguyên bộ lọc; bộ lọc nằm trên đường dẫn và được nhớ theo
	 * `storageKey` (mỗi phạm vi một khoá).
	 */
	const props = withDefaults(
		defineProps<{
			/** Phần cố định của truy vấn: `view` và `projectId`/`departmentId`. */
			base: TaskListQuery;
			storageKey: string;
			reorder: boolean;
			quickCreate?: { projectId?: number | null; defaultAssigneeId?: number | null } | null;
			showProject?: boolean;
			/** Phòng dự án cho kênh thời gian thực. */
			realtimeProjectId?: number | null;
			readOnly?: boolean;
			emptyTitle: string;
			emptyDescription: string;
			emptyAction?: string;
			/** Lô 2, chỉ có trong dự án: nhóm việc (lọc, nhóm, đổi nhóm trên dòng), đợt (lọc). */
			taskGroups?: TaskGroup[];
			sprints?: TaskSprint[] | null;
			/** Được đổi nhóm việc trên dòng, nối phụ thuộc trên biểu đồ (thành viên Quản lý, Thành viên; ADMIN). */
			canContribute?: boolean;
			wipLimits?: TaskWipLimits | null;
			/** `my`: Bảng việc của riêng người xem (Tôi làm), thứ tự kéo thả là của người đó. */
			boardKind?: 'my' | 'shared';
			/** Bộ lọc mặc định của phạm vi này, VD Tôi làm mở Bảng việc và nhóm Danh sách theo hạn. */
			filterDefaults?: Partial<TaskFilterState>;
			/**
			 * Chế độ xem mang sang từ phạm vi trước (trang Công việc đổi phạm vi): đè lên chế độ đã nhớ của phạm vi
			 * này, các bộ lọc khác vẫn lấy theo phạm vi này.
			 */
			initialMode?: TaskFilterState['mode'] | null;
			/** Chữ thẻ đầu của hàng chế độ xem (mặc định "Việc"); trang một dự án ghi "Bảng và danh sách". */
			workLabel?: string;
			/**
			 * Danh sách dạng cây (bridge mục 36): chỉ trang một dự án. Danh sách gọi `tree=true` (không ghi lên đường dẫn), mỗi
			 * việc cấp trên mở, gập việc con; đang lọc thì việc con khớp hiện sẵn dưới việc cha. Việc của tôi, Việc của phòng
			 * giữ danh sách phẳng.
			 */
			tree?: boolean;
			/**
			 * Dùng và ghi kiểu Danh sách/Bảng việc nhớ theo công ty, người dùng (bridge mục 38.3). Tắt ở màn có luật riêng: Chờ tôi
			 * nghiệm thu (việc chỉ có một trạng thái nên luôn mở Danh sách), việc của người nghỉ việc.
			 */
			rememberWorkMode?: boolean;
		}>(),
		{
			rememberWorkMode: true,
			initialMode: null,
			workLabel: undefined,
			tree: false,
			boardKind: 'shared',
			filterDefaults: () => ({}),
			quickCreate: null,
			showProject: false,
			realtimeProjectId: null,
			readOnly: false,
			emptyAction: undefined,
			taskGroups: () => [],
			sprints: null,
			canContribute: false,
			wipLimits: null,
		},
	);
	const emit = defineEmits<{
		emptyAction: [];
		changed: [];
		/** Quy trình của dự án vừa đổi (socket): trang chứa tải lại dự án để giới hạn thẻ, tên quy trình theo bản mới. */
		workflowChanged: [];
	}>();

	const service = useTasksService();
	const panel = useTaskPanel();

	// Khung chi tiết dùng lại nhóm việc, đợt trang dự án đã tải, khỏi gọi lại dự án mỗi lần mở một việc.
	provide(
		TASK_PROJECT_CONTEXT,
		computed(() =>
			props.base.projectId
				? { projectId: props.base.projectId, groups: props.taskGroups, sprints: props.sprints, canContribute: props.canContribute }
				: null,
		),
	);
	const filters = useTaskFilters(() => props.storageKey, props.filterDefaults);
	const { state } = filters;

	/** Kiểu Danh sách/Bảng việc nhớ theo công ty và người dùng (bridge mục 38.3); null là màn này không nhớ. */
	const route = useRoute();
	const authStore = useAuthStore();
	const workModeKey = computed(() => (props.rememberWorkMode ? taskWorkModeKey(authStore.company?.code, authStore.user?.id) : null));
	function safeLocal(): Storage | null {
		try {
			return window.localStorage;
		} catch {
			return null;
		}
	}

	const tasks = ref<TaskListItem[]>([]);
	const total = ref(0);
	const page = ref(1);
	const board = ref<TaskBoardData | null>(null);
	const loading = ref(true);
	const loadingMore = ref(false);
	const loadError = ref('');
	const people = ref<Array<{ id: number; fullName: string }>>([]);

	async function loadPeople() {
		// Ô lọc người thực hiện chỉ liệt kê người có việc trong phạm vi này.
		try {
			const res = await service.list({ ...props.base, limit: 100 });
			const map = new Map<number, string>();
			for (const t of res.data) map.set(t.assignee.id, t.assignee.fullName);
			people.value = [...map].map(([id, fullName]) => ({ id, fullName })).sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
		} catch {
			people.value = [];
		}
	}

	/** `silent`: tải lại do kênh thời gian thực, giữ nguyên màn đang xem thay vì hiện khung xám. */
	const timelineRef = ref<InstanceType<typeof TaskTimeline> | null>(null);
	const calendarRef = ref<InstanceType<typeof TaskCalendar> | null>(null);
	/** Truy vấn đầy đủ cho Tiến độ và Lịch: hai màn tự tải theo khoảng ngày của mình. */
	const viewQuery = computed<TaskListQuery>(() => ({ ...props.base, ...filters.apiQuery.value }));
	/** Thứ tự của Danh sách; mở việc con (`parentId`) gửi cùng thứ tự để khớp `matchedChildren` (bridge mục 36.3). */
	const LIST_SORT: TaskSort = 'dueDate';
	/** Đổi bộ lọc thì danh sách cây về trạng thái đầu (việc con gập lại, bỏ phần đã tải). */
	const treeKey = computed(() => JSON.stringify({ ...props.base, ...filters.apiQuery.value }));
	/**
	 * Việc con đổi (trong danh sách, khung chi tiết): tải lại ngầm để dòng việc con và chip "x/y" của việc cha đúng. Dùng
	 * chung hẹn giờ với kênh thời gian thực bên dưới: thao tác vừa làm và tiếng vọng của nó gộp thành một lần tải.
	 */
	function refreshTree() {
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => load(false, true), 300);
	}

	async function load(more = false, silent = false) {
		if (state.mode === 'timeline' || state.mode === 'calendar') {
			// Hai màn này tự tải khi truy vấn đổi; ở đây chỉ nhắc tải lại khi có thay đổi từ ngoài.
			loading.value = false;
			if (silent) (state.mode === 'timeline' ? timelineRef.value : calendarRef.value)?.reload();
			return;
		}
		if (more) loadingMore.value = true;
		else if (!silent) loading.value = true;
		loadError.value = '';
		try {
			if (state.mode === 'board') {
				const { status: _s, ...rest } = filters.apiQuery.value;
				board.value = await service.board({ ...props.base, ...rest, includeCancelled: state.cancelled || undefined });
			} else {
				const next = more ? page.value + 1 : 1;
				const query = { ...props.base, ...filters.apiQuery.value, sort: LIST_SORT, page: next, limit: 50 };
				const res = props.tree ? await service.listTree(query) : await service.list(query);
				tasks.value = more ? [...tasks.value, ...res.data] : res.data;
				total.value = res.meta.total;
				page.value = next;
			}
		} catch (err) {
			if (!silent) loadError.value = taskErrorInfo(err, 'Chưa tải được việc.').message;
		} finally {
			loading.value = false;
			loadingMore.value = false;
		}
	}

	let ready = false;
	onMounted(() => {
		// Đọc trước `init`: `init` ghi bộ lọc đã lưu lên đường dẫn, sau đó không còn biết đường dẫn gốc có `mode` hay không.
		const urlHasMode = route.query.mode !== undefined;
		filters.init();
		// Đường dẫn không có `mode` mà đang ở Danh sách/Bảng việc: dùng kiểu nhớ, thay cho mặc định và bản lưu theo phạm vi.
		if (workModeKey.value) state.mode = pickInitialMode(state.mode, urlHasMode, readTaskWorkMode(safeLocal(), workModeKey.value));
		if (props.initialMode) state.mode = props.initialMode;
		nextTick(() => {
			ready = true;
			load();
			loadPeople();
		});
	});
	// Khoá là một chuỗi: chỉ tải lại khi giá trị đổi thật. Trả mảng mới mỗi lần thì Vue coi là đổi mỗi khi trang chứa dựng
	// lại `base` (trang dự án tải lại số đếm sau mỗi thao tác), danh sách hiện khung xám rồi dựng lại, mất việc con đang mở.
	watch(
		() =>
			JSON.stringify([
				state.mode,
				state.q,
				state.status,
				state.due,
				state.priority,
				state.assignee,
				state.cancelled,
				state.taskGroup,
				state.sprint,
				state.points,
				props.base,
			]),
		() => {
			if (ready) load();
		},
	);

	// ─── Thời gian thực ─────────────────────────────────────────────────────
	/** Dòng đang hiện của một việc, ở Danh sách hay trên Bảng việc. */
	function shownRow(id: number): TaskListItem | undefined {
		return tasks.value.find(x => x.id === id) ?? board.value?.columns.flatMap(c => c.tasks).find(x => x.id === id);
	}
	const { subscribe } = useTaskRealtime();
	let unsubscribe: (() => void) | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	onMounted(() => {
		unsubscribe = subscribe(
			{
				onTaskChanged: e => {
					// Dòng đã mang phiên bản này (thường là tiếng vọng của thao tác vừa làm trong khung): không tải lại.
					const row = shownRow(e.id);
					if (row && e.version <= row.version) return;
					if (timer) clearTimeout(timer);
					timer = setTimeout(() => load(false, true), 600);
				},
				onWorkflowChanged: e => {
					if (props.realtimeProjectId && e.projectId && e.projectId !== props.realtimeProjectId) return;
					if (timer) clearTimeout(timer);
					timer = setTimeout(() => load(false, true), 300);
					emit('workflowChanged');
				},
			},
			props.realtimeProjectId,
		);
	});
	onBeforeUnmount(() => {
		unsubscribe?.();
		if (timer) clearTimeout(timer);
	});

	/** Trường làm đổi số đếm, tóm tắt của trang chứa (số việc theo trạng thái, theo người, quá hạn). */
	function affectsSummary(old: TaskListItem | undefined, t: TaskDetail) {
		return (
			!old ||
			old.status !== t.status ||
			old.workflowStatus?.id !== t.workflowStatus?.id ||
			old.assignee.id !== t.assignee.id ||
			old.dueDate !== t.dueDate ||
			old.points !== t.points
		);
	}
	function onChanged(t: TaskDetail) {
		const old = shownRow(t.id);
		const i = tasks.value.findIndex(x => x.id === t.id);
		// Danh sách cây: giữ `treeMatch`, `matchedChildren` của dòng cũ (bản việc máy chủ trả không có hai trường này).
		if (i >= 0) tasks.value.splice(i, 1, props.tree ? { ...tasks.value[i], ...t } : t);
		// Việc con không phải dòng của danh sách cây: tải lại ngầm để dòng việc con và chip của việc cha theo bản mới.
		if (!old && props.tree && state.mode === 'list') refreshTree();
		// `TaskBoard` chép cột ra bản riêng khi `board` đổi tham chiếu: thay thẻ rồi đổi tham chiếu để nó dựng lại.
		const b = board.value;
		if (b?.columns.some(c => c.tasks.some(x => x.id === t.id))) {
			board.value = { columns: b.columns.map(c => ({ ...c, tasks: c.tasks.map(x => (x.id === t.id ? t : x)) })) };
		}
		if (affectsSummary(old, t)) emit('changed');
		return old;
	}
	function onPanelChanged(t: TaskDetail) {
		// Danh sách cây giữ bản riêng của việc con (đã tải khi mở): sửa trong khung thì tải lại ngầm, kể cả việc cấp trên
		// (thêm việc con trong khung làm đổi chip "x/y" và danh sách việc con đang mở).
		if (props.tree && state.mode === 'list') {
			onChanged(t);
			refreshTree();
			return;
		}
		const old = onChanged(t);
		// Bảng việc xếp thẻ theo trạng thái: chỉ tải lại khi trường đó đổi, còn lại đã thay thẻ tại chỗ.
		// Tiến độ, Lịch tự giữ dữ liệu riêng nên vẫn nhắc tải lại.
		if (state.mode === 'board' ? affectsSummary(old, t) : state.mode !== 'list') load(false, true);
	}
	function onCreated() {
		total.value += 1;
		emit('changed');
	}

	function showMoreDone() {
		state.mode = 'list';
		state.status = 'DONE';
	}

	/** Hoàn tác báo xong trong toast: thay dòng ngay. */
	const actions = useTaskActions();
	watch(
		() => actions.externalChange.value,
		t => {
			if (t) onChanged(t);
		},
	);

	/** Như `isDefault` của bộ lọc, trừ kiểu Danh sách/Bảng việc khi màn nhớ kiểu (kiểu đó là lựa chọn, không phải bộ lọc). */
	const atDefault = computed(() =>
		TASK_FILTER_KEYS.every(k => (k === 'mode' && !!workModeKey.value && isTaskWorkMode(state.mode)) || state[k] === filters.defaults[k]),
	);
	/**
	 * Về mặc định: xoá bộ lọc. Màn nhớ kiểu Danh sách/Bảng việc thì giữ kiểu đang xem (người dùng đã chọn kiểu đó, mục 38.3),
	 * không nhảy về Bảng việc mặc định của phạm vi.
	 */
	function resetFilters() {
		const mode = state.mode;
		filters.reset();
		if (workModeKey.value && isTaskWorkMode(mode)) state.mode = mode;
	}

	/**
	 * Trang chứa đặt bộ lọc từ ngoài (bấm một người ở dải tóm tắt Việc của phòng): ghi vào trạng thái lọc,
	 * đường dẫn và danh sách tự theo.
	 */
	function setFilters(patch: Partial<TaskFilterState>) {
		Object.assign(state, { mode: state.mode === 'board' ? 'board' : 'list', ...patch });
	}

	defineExpose({ reload: () => load(), setFilters, state });
</script>

<template>
	<div class="space-y-3">
		<TaskFilterBar
			:state="state"
			:people="people"
			:is-default="atDefault"
			:task-groups="taskGroups"
			:sprints="sprints"
			:show-project-group="showProject"
			:default-work-mode="filters.defaults.mode === 'list' ? 'list' : 'board'"
			:work-mode-key="workModeKey"
			:work-label="workLabel"
			@reset="resetFilters"
		>
			<!-- Trang chứa đặt thanh phạm vi đầu hàng lọc, khối riêng của phạm vi ngay dưới hàng lọc. -->
			<template #start><slot name="filters-start" /></template>
		</TaskFilterBar>
		<slot name="before-content" />

		<div v-if="loading" aria-busy="true" data-testid="task-skeleton">
			<div v-if="state.mode === 'board'" class="flex gap-3 overflow-hidden">
				<div v-for="i in 4" :key="i" class="h-72 w-72 shrink-0 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
			</div>
			<div v-else class="space-y-2 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
				<div v-for="i in 6" :key="i" class="h-10 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" />
			</div>
		</div>
		<TaskEmptyState v-else-if="loadError" kind="error" title="Chưa tải được việc" :description="loadError" action-label="Thử lại" @action="load()" />

		<TaskTimeline
			v-else-if="state.mode === 'timeline'"
			ref="timelineRef"
			:query="viewQuery"
			:task-groups="taskGroups"
			:read-only="readOnly"
			:can-link="canContribute"
			:active-code="panel.code.value"
			@open="t => panel.open(t.code)"
			@changed="emit('changed')"
		/>
		<TaskCalendar
			v-else-if="state.mode === 'calendar'"
			ref="calendarRef"
			:query="viewQuery"
			:active-code="panel.code.value"
			@open="t => panel.open(t.code)"
		/>

		<TaskBoard
			v-else-if="state.mode === 'board'"
			:board="board"
			:board-kind="boardKind"
			:reorder="reorder"
			:show-cancelled="state.cancelled"
			:quick-create="readOnly ? null : quickCreate"
			:active-code="panel.code.value"
			:disabled="readOnly"
			:wip-limits="wipLimits"
			@open="t => panel.open(t.code)"
			@changed="onChanged"
			@created="onCreated"
			@reload="load(false, true)"
			@more-done="showMoreDone"
		/>

		<template v-else>
			<TaskEmptyState
				v-if="!tasks.length && filters.isFiltered.value"
				kind="filtered"
				title="Không có việc khớp bộ lọc"
				description="Bạn bớt điều kiện lọc hoặc thử từ khoá khác."
				action-label="Xoá bộ lọc"
				@action="filters.reset()"
			/>
			<template v-else>
				<TaskEmptyState
					v-if="!tasks.length"
					kind="none"
					:title="emptyTitle"
					:description="emptyDescription"
					:action-label="readOnly ? undefined : emptyAction"
					@action="emit('emptyAction')"
				/>
				<TaskList
					v-if="tasks.length || (quickCreate && !readOnly)"
					:tasks="tasks"
					:group-by="state.group"
					:show-project="showProject"
					:active-code="panel.code.value"
					:quick-create="readOnly ? null : quickCreate"
					:storage-key="`${storageKey}:collapsed`"
					:disabled="readOnly"
					:task-groups="taskGroups"
					:can-edit-group="canContribute"
					:tree="tree"
					:tree-key="treeKey"
					:sort="LIST_SORT"
					:hide-empty-groups="tree && filters.isFiltered.value"
					@open="t => panel.open(t.code)"
					@changed="onChanged"
					@created="onCreated"
					@reload="tree ? load(false, true) : load()"
				/>
				<div v-if="tasks.length < total" class="text-center">
					<CommonAppButton variant="secondary" size="sm" :loading="loadingMore" @click="load(true)">
						Tải thêm ({{ total - tasks.length }} việc nữa)
					</CommonAppButton>
				</div>
			</template>
		</template>

		<TaskDetailPanel @changed="onPanelChanged" />
	</div>
</template>
