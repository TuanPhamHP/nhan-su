<script setup lang="ts">
	import TaskFilterSelect from '~/components/modules/tasks/TaskFilterSelect.vue';
	import TaskFilterSheet from '~/components/modules/tasks/TaskFilterSheet.vue';
	import TaskPointsFilter from '~/components/modules/tasks/TaskPointsFilter.vue';
	import type { TaskFilterState, TaskViewMode } from '~/composables/useTaskFilters';
	import { BACKLOG_FILTER_VALUE, OPEN_STATUS_VALUES, TASK_DUE_FILTER_VALUES } from '~/utils/task-filter-values';
	import { readTaskWorkMode, writeTaskWorkMode } from '~/utils/task-work-mode';
	import { BOARD_STATUSES, PRIORITY_LABELS, STATUS_LABELS } from '~/utils/tasks.utils';

	/** Hai kiểu của thẻ Việc. */
	type WorkMode = Extract<TaskViewMode, 'list' | 'board'>;

	/**
	 * Thanh lọc dùng chung cho Danh sách và Bảng việc (mục 9.2): đổi chế độ xem không mất bộ lọc.
	 * Người thực hiện, Trạng thái, Hạn nộp (Quá hạn, Hôm nay, Tuần này, Tuần sau), Ưu tiên, Điểm
	 * (kiểu JQL), ô tìm theo tiêu đề hoặc số hiệu (máy chủ tìm không dấu).
	 */
	const props = defineProps<{
		state: TaskFilterState;
		people: Array<{ id: number; fullName: string }>;
		isDefault: boolean;
		/** Ẩn nút chuyển chế độ xem (màn chỉ có một chế độ), kể cả nút gạt Danh sách, Bảng việc. */
		hideMode?: boolean;
		/** Kiểu Việc mặc định của phạm vi, dùng khi bấm thẻ Việc mà chưa nhớ kiểu nào. */
		defaultWorkMode?: WorkMode;
		/** Khoá `localStorage` nhớ kiểu Danh sách/Bảng việc (theo công ty, người dùng); null là màn này không nhớ. */
		workModeKey?: string | null;
		/** Lô 2: nhóm việc, đợt của dự án; có thì hiện ô lọc tương ứng. */
		taskGroups?: Array<{ id: number; name: string; archived?: boolean }>;
		sprints?: Array<{ id: number; name: string; statusLabel: string }> | null;
		/** Danh sách gồm việc nhiều dự án (không đứng trong một dự án): có thêm cách nhóm theo dự án. */
		showProjectGroup?: boolean;
		/**
		 * Chữ của thẻ đầu (Danh sách và Bảng việc), mặc định "Việc". Trang một dự án ghi "Bảng và danh sách" vì đã có thẻ
		 * "Việc" của dự án ngay phía trên (bridge mục 22.2).
		 */
		workLabel?: string;
	}>();

	/**
	 * Sửa 08/12/2026: thanh trên còn ba thẻ Việc, Tiến độ, Lịch. Việc gồm hai kiểu Danh sách và Bảng việc, gạt bằng nút ở
	 * cuối hàng lọc; `?mode=` vẫn ghi `list` hoặc `board` như cũ.
	 */
	const TABS: Array<{ key: 'work' | 'timeline' | 'calendar'; label: string; icon: string; tour?: string }> = [
		{ key: 'work', label: 'Việc', icon: 'heroicons:list-bullet' },
		{ key: 'timeline', label: 'Tiến độ', icon: 'heroicons:chart-bar', tour: 'task-timeline-tab' },
		{ key: 'calendar', label: 'Lịch', icon: 'heroicons:calendar-days' },
	];
	const WORK_MODES: Array<{ key: WorkMode; label: string; icon: string; tour?: string }> = [
		{ key: 'list', label: 'Danh sách', icon: 'heroicons:bars-3' },
		{ key: 'board', label: 'Bảng việc', icon: 'heroicons:view-columns', tour: 'task-board-tab' },
	];
	const emit = defineEmits<{ reset: [] }>();

	const isWork = (m: unknown): m is WorkMode => m === 'list' || m === 'board';
	const onWork = computed(() => isWork(props.state.mode));
	const tabActive = (key: (typeof TABS)[number]['key']) => (key === 'work' ? onWork.value : props.state.mode === key);

	/**
	 * Kiểu Việc chọn lần cuối (bấm nút gạt) nhớ trong `localStorage` theo công ty và người dùng (bridge mục 38.3), khoá do
	 * trang chứa đưa vào (`workModeKey`; null là màn không nhớ, VD Chờ tôi nghiệm thu). Trong cùng một màn, rời thẻ Việc rồi
	 * quay lại thì về đúng kiểu đang xem lúc rời.
	 */
	const leftFrom = ref<WorkMode | null>(null);
	function safeLocal(): Storage | null {
		try {
			return window.localStorage;
		} catch {
			return null;
		}
	}
	function pickWorkMode(m: WorkMode) {
		set('mode', m);
		if (props.workModeKey) writeTaskWorkMode(safeLocal(), props.workModeKey, m);
	}
	function pickTab(key: (typeof TABS)[number]['key']) {
		if (key === 'work') {
			const remembered = props.workModeKey ? readTaskWorkMode(safeLocal(), props.workModeKey) : null;
			if (!onWork.value) set('mode', leftFrom.value ?? remembered ?? props.defaultWorkMode ?? 'board');
			return;
		}
		if (isWork(props.state.mode)) leftFrom.value = props.state.mode;
		set('mode', key);
	}

	const qDraft = ref(props.state.q);
	let timer: ReturnType<typeof setTimeout> | null = null;
	watch(qDraft, v => {
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => {
			// eslint-disable-next-line vue/no-mutating-props -- state là reactive của useTaskFilters, cố ý dùng chung
			props.state.q = v;
		}, 350);
	});
	watch(
		() => props.state.q,
		v => {
			if (v !== qDraft.value) qDraft.value = v;
		},
	);

	/**
	 * Các ô chọn nhiều (bridge mục 38): danh sách không gồm dòng "Mọi …" (ô tự thêm ở đầu). Trạng thái lọc theo nhóm; "Chưa
	 * xong" là lối chọn nhanh đúng ba nhóm Chưa làm, Đang làm, Chờ nghiệm thu.
	 */
	const statusOptions = BOARD_STATUSES.map(s => ({ value: s, label: `Nhóm ${STATUS_LABELS[s]}` }));
	const STATUS_QUICK = [{ label: 'Chưa xong', values: OPEN_STATUS_VALUES }];
	const DUE_LABELS: Record<(typeof TASK_DUE_FILTER_VALUES)[number], string> = {
		overdue: 'Quá hạn',
		today: 'Hôm nay',
		this_week: 'Tuần này',
		next_week: 'Tuần sau',
	};
	const dueOptions = TASK_DUE_FILTER_VALUES.map(value => ({ value, label: DUE_LABELS[value] }));
	const priorityOptions = Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label }));
	const peopleOptions = computed(() => props.people.map(p => ({ value: String(p.id), label: p.fullName })));
	/**
	 * Cách nhóm kiểu Jira (sửa 01/12/2026): mặc định Không nhóm, việc con luôn lồng dưới việc cha. Nhóm việc (epic) và Đợt
	 * (sprint) chỉ có khi đang xem một dự án có các thứ đó; Dự án chỉ có khi danh sách gồm việc của nhiều dự án.
	 */
	const groupOptions = computed(() => [
		{ value: 'none', label: 'Không nhóm' },
		...(props.showProjectGroup ? [{ value: 'project', label: 'Nhóm theo dự án' }] : []),
		...(props.taskGroups?.length ? [{ value: 'taskGroup', label: 'Nhóm theo giai đoạn' }] : []),
		...(props.sprints?.length ? [{ value: 'sprint', label: 'Nhóm theo đợt' }] : []),
		{ value: 'status', label: 'Nhóm theo trạng thái' },
		{ value: 'assignee', label: 'Nhóm theo người làm' },
		{ value: 'due', label: 'Nhóm theo hạn nộp' },
	]);
	const taskGroupOptions = computed(() =>
		(props.taskGroups ?? []).map(g => ({ value: String(g.id), label: g.archived ? `${g.name} (đã cất)` : g.name })),
	);
	const sprintOptions = computed(() => [
		{ value: BACKLOG_FILTER_VALUE, label: 'Việc chờ xếp' },
		...(props.sprints ?? []).map(s => ({ value: String(s.id), label: `${s.name} (${s.statusLabel.toLowerCase()})` })),
	]);
	/**
	 * Ô Trạng thái có ở mọi chế độ trừ Bảng việc (bảng đã chia cột theo trạng thái). Lọc theo NHÓM (bridge mục 34.1): một
	 * nhóm gồm mọi trạng thái quy trình thuộc nhóm đó, VD Nhóm Chờ nghiệm thu gồm READY FOR TEST, TESTING.
	 */
	const showStatus = computed(() => props.state.mode !== 'board');

	/** Số ô lọc đang bật, ghi trên nút Lọc ở điện thoại. */
	const activeCount = computed(() => {
		const s = props.state;
		const on = [s.assignee, showStatus.value ? s.status : '', s.due, s.priority, s.points, s.taskGroup, s.sprint].filter(Boolean).length;
		return on + (s.mode === 'board' && s.cancelled ? 1 : 0);
	});

	/* eslint-disable vue/no-mutating-props -- các ô dưới ghi thẳng vào state dùng chung */
	function set<K extends keyof TaskFilterState>(key: K, value: TaskFilterState[K]) {
		props.state[key] = value;
	}
	/* eslint-enable vue/no-mutating-props */
</script>

<template>
	<!--
		Hàng 1: chế độ xem Việc, Tiến độ, Lịch, dạng thẻ gạch chân như Jira. Hàng 2: phạm vi (slot `start`, trang
		Công việc đặt thanh phạm vi vào), ô tìm rồi các ô lọc, cao 36px như nhau, hết chỗ thì tự xuống dòng; cuối hàng
		là nút gạt Danh sách, Bảng việc khi đang ở thẻ Việc. Nút gạt nằm ngoài tấm lọc nên điện thoại vẫn bấm được.
	-->
	<div class="space-y-2" data-testid="task-filter-bar">
		<div
			v-if="!hideMode"
			class="flex max-w-full gap-1 overflow-x-auto border-b border-gray-200 text-sm dark:border-gray-700"
			role="tablist"
			aria-label="Chế độ xem"
			data-testid="task-mode-tabs"
		>
			<button
				v-for="m in TABS"
				:key="m.key"
				type="button"
				role="tab"
				:aria-selected="tabActive(m.key)"
				class="-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 pb-2 pt-1 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:px-3"
				:class="
					tabActive(m.key)
						? 'border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300'
						: 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
				"
				:data-tour="m.tour"
				:data-testid="`task-mode-${m.key}`"
				@click="pickTab(m.key)"
			>
				<Icon :name="m.icon" class="h-4 w-4" aria-hidden="true" />{{ m.key === 'work' && workLabel ? workLabel : m.label }}
			</button>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<slot name="start" />
			<div class="relative min-w-[10rem] flex-1 sm:max-w-xs">
				<Icon name="heroicons:magnifying-glass" class="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" aria-hidden="true" />
				<input
					v-model="qDraft"
					type="search"
					placeholder="Tìm theo tiêu đề hoặc số hiệu"
					aria-label="Tìm việc"
					class="h-9 w-full rounded-lg border border-gray-200 bg-white pl-8 pr-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
				/>
			</div>
			<TaskFilterSheet :count="activeCount">
				<TaskFilterSelect
					class="sm:w-44"
					label="Người thực hiện"
					all-label="Mọi người thực hiện"
					:model-value="state.assignee"
					:options="peopleOptions"
					searchable
					data-testid="task-filter-assignee"
					@update:model-value="v => set('assignee', v)"
				/>
				<TaskFilterSelect
					v-if="showStatus"
					class="sm:w-36"
					label="Trạng thái"
					all-label="Mọi trạng thái"
					:model-value="state.status"
					:options="statusOptions"
					:quick="STATUS_QUICK"
					data-testid="task-filter-status"
					@update:model-value="v => set('status', v)"
				/>
				<TaskFilterSelect
					class="sm:w-36"
					label="Hạn nộp"
					all-label="Mọi hạn nộp"
					:model-value="state.due"
					:options="dueOptions"
					data-testid="task-filter-due"
					@update:model-value="v => set('due', v)"
				/>
				<TaskFilterSelect
					class="sm:w-36"
					label="Ưu tiên"
					all-label="Mọi ưu tiên"
					:model-value="state.priority"
					:options="priorityOptions"
					data-testid="task-filter-priority"
					@update:model-value="v => set('priority', v)"
				/>
				<TaskPointsFilter class="sm:w-40" :model-value="state.points" @update:model-value="v => set('points', v)" />
				<TaskFilterSelect
					v-if="taskGroups?.length"
					class="sm:w-40"
					label="Giai đoạn"
					all-label="Mọi giai đoạn"
					:model-value="state.taskGroup"
					:options="taskGroupOptions"
					:searchable="taskGroupOptions.length > 8"
					data-testid="task-filter-group"
					@update:model-value="v => set('taskGroup', v)"
				/>
				<TaskFilterSelect
					v-if="sprints"
					class="sm:w-40"
					label="Đợt"
					all-label="Mọi đợt"
					:model-value="state.sprint"
					:options="sprintOptions"
					:searchable="sprintOptions.length > 8"
					data-testid="task-filter-sprint"
					@update:model-value="v => set('sprint', v)"
				/>
				<TaskFilterSelect
					v-if="state.mode === 'list'"
					class="sm:w-44"
					label="Nhóm theo"
					all-label="Không nhóm"
					single
					:model-value="state.group"
					:options="groupOptions"
					data-testid="task-filter-groupby"
					@update:model-value="v => set('group', (v || 'none') as TaskFilterState['group'])"
				/>
				<label v-if="state.mode === 'board'" class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
					<input
						type="checkbox"
						:checked="state.cancelled"
						class="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
						@change="e => set('cancelled', (e.target as HTMLInputElement).checked)"
					/>
					Hiện cột Đã huỷ
				</label>
				<button
					v-if="!isDefault"
					type="button"
					class="col-span-2 text-left text-sm font-medium text-brand-600 hover:underline focus:outline-none focus:ring-2 focus:ring-brand-500 sm:col-span-1 dark:text-brand-400"
					@click="emit('reset')"
				>
					Về mặc định
				</button>
			</TaskFilterSheet>
			<div
				v-if="!hideMode && onWork"
				class="ml-auto flex h-9 shrink-0 items-center gap-0.5 rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-800"
				role="group"
				aria-label="Kiểu xem việc"
				data-testid="task-work-toggle"
			>
				<button
					v-for="m in WORK_MODES"
					:key="m.key"
					type="button"
					:aria-pressed="state.mode === m.key"
					:title="m.label"
					class="flex h-full items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
					:class="
						state.mode === m.key
							? 'bg-white text-brand-700 shadow-sm ring-1 ring-gray-200 dark:bg-gray-900 dark:text-brand-300 dark:ring-gray-600'
							: 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
					"
					:data-tour="m.tour"
					:data-testid="`task-mode-${m.key}`"
					@click="pickWorkMode(m.key)"
				>
					<!-- Điện thoại chỉ còn biểu tượng để nút gạt đứng cùng hàng với ô tìm và nút Lọc. -->
					<Icon :name="m.icon" class="h-4 w-4 shrink-0" aria-hidden="true" /><span class="sr-only sm:not-sr-only">{{ m.label }}</span>
				</button>
			</div>
		</div>
	</div>
</template>
