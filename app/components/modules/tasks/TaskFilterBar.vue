<script setup lang="ts">
	import TaskFilterSheet from '~/components/modules/tasks/TaskFilterSheet.vue';
	import TaskPointsFilter from '~/components/modules/tasks/TaskPointsFilter.vue';
	import type { TaskFilterState, TaskViewMode } from '~/composables/useTaskFilters';
	import { BOARD_STATUSES, PRIORITY_LABELS, STATUS_LABELS } from '~/utils/tasks.utils';

	/**
	 * Thanh lọc dùng chung cho Danh sách và Bảng việc (mục 9.2): đổi chế độ xem không mất bộ lọc.
	 * Người thực hiện, Trạng thái, Hạn (Quá hạn, Hôm nay, Tuần này, Tuần sau), Ưu tiên, Điểm
	 * (kiểu JQL), ô tìm theo tiêu đề hoặc số hiệu (máy chủ tìm không dấu).
	 */
	const props = defineProps<{
		state: TaskFilterState;
		people: Array<{ id: number; fullName: string }>;
		isDefault: boolean;
		/** Ẩn nút chuyển chế độ xem (màn chỉ có một chế độ). */
		hideMode?: boolean;
		/** Lô 2: nhóm việc, đợt của dự án; có thì hiện ô lọc tương ứng. */
		taskGroups?: Array<{ id: number; name: string; archived?: boolean }>;
		sprints?: Array<{ id: number; name: string; statusLabel: string }> | null;
		/** Danh sách gồm việc nhiều dự án (không đứng trong một dự án): có thêm cách nhóm theo dự án. */
		showProjectGroup?: boolean;
	}>();

	const MODES: Array<{ key: TaskViewMode; label: string; icon: string; tour?: string }> = [
		{ key: 'list', label: 'Danh sách', icon: 'heroicons:list-bullet' },
		{ key: 'board', label: 'Bảng việc', icon: 'heroicons:view-columns', tour: 'task-board-tab' },
		{ key: 'timeline', label: 'Tiến độ', icon: 'heroicons:chart-bar', tour: 'task-timeline-tab' },
		{ key: 'calendar', label: 'Lịch', icon: 'heroicons:calendar-days' },
	];
	const emit = defineEmits<{ reset: [] }>();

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

	const statusOptions = computed(() => [
		{ value: '', label: 'Mọi trạng thái' },
		{ value: 'TODO,IN_PROGRESS,IN_REVIEW', label: 'Chưa xong' },
		...BOARD_STATUSES.map(s => ({ value: s, label: STATUS_LABELS[s] })),
	]);
	const dueOptions = [
		{ value: '', label: 'Mọi hạn' },
		{ value: 'overdue', label: 'Quá hạn' },
		{ value: 'today', label: 'Hôm nay' },
		{ value: 'this_week', label: 'Tuần này' },
		{ value: 'next_week', label: 'Tuần sau' },
	];
	const priorityOptions = [{ value: '', label: 'Mọi ưu tiên' }, ...Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label }))];
	const peopleOptions = computed(() => [
		{ value: '', label: 'Mọi người thực hiện' },
		...props.people.map(p => ({ value: String(p.id), label: p.fullName })),
	]);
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
		{ value: 'due', label: 'Nhóm theo hạn' },
	]);
	const taskGroupOptions = computed(() => [
		{ value: '', label: 'Mọi giai đoạn' },
		...(props.taskGroups ?? []).map(g => ({ value: String(g.id), label: g.archived ? `${g.name} (đã cất)` : g.name })),
	]);
	const sprintOptions = computed(() => [
		{ value: '', label: 'Mọi đợt' },
		{ value: 'backlog', label: 'Việc chờ xếp' },
		...(props.sprints ?? []).map(s => ({ value: String(s.id), label: `${s.name} (${s.statusLabel.toLowerCase()})` })),
	]);
	/** Ô Trạng thái có ở mọi chế độ trừ Bảng việc (bảng đã chia cột theo trạng thái). */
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
		Hàng 1: chế độ xem, dạng thẻ gạch chân như Jira. Hàng 2: phạm vi (slot `start`, trang Công việc đặt
		thanh phạm vi vào), ô tìm rồi các ô lọc, cao 36px như nhau, hết chỗ thì tự xuống dòng.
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
				v-for="m in MODES"
				:key="m.key"
				type="button"
				role="tab"
				:aria-selected="state.mode === m.key"
				class="-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2 pt-1 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
				:class="
					state.mode === m.key
						? 'border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300'
						: 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
				"
				:data-tour="m.tour"
				:data-testid="`task-mode-${m.key}`"
				@click="set('mode', m.key)"
			>
				<Icon :name="m.icon" class="h-4 w-4" aria-hidden="true" />{{ m.label }}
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
				<UiSelect class="sm:w-44" size="sm" :model-value="state.assignee" :options="peopleOptions" searchable @update:model-value="v => set('assignee', v == null ? '' : String(v))" />
				<UiSelect v-if="showStatus" class="sm:w-36" size="sm" :model-value="state.status" :options="statusOptions" @update:model-value="v => set('status', v == null ? '' : String(v))" />
				<UiSelect class="sm:w-32" size="sm" :model-value="state.due" :options="dueOptions" @update:model-value="v => set('due', (v == null ? '' : String(v)) as TaskFilterState['due'])" />
				<UiSelect class="sm:w-36" size="sm" :model-value="state.priority" :options="priorityOptions" @update:model-value="v => set('priority', v == null ? '' : String(v))" />
				<TaskPointsFilter class="sm:w-40" :model-value="state.points" @update:model-value="v => set('points', v)" />
				<UiSelect
					v-if="taskGroups?.length"
					class="sm:w-40"
					size="sm"
					:model-value="state.taskGroup"
					:options="taskGroupOptions"
					data-testid="task-filter-group"
					@update:model-value="v => set('taskGroup', v == null ? '' : String(v))"
				/>
				<UiSelect
					v-if="sprints"
					class="sm:w-40"
					size="sm"
					:model-value="state.sprint"
					:options="sprintOptions"
					data-testid="task-filter-sprint"
					@update:model-value="v => set('sprint', v == null ? '' : String(v))"
				/>
				<UiSelect
					v-if="state.mode === 'list'"
					class="sm:w-44"
					size="sm"
					:model-value="state.group"
					:options="groupOptions"
					@update:model-value="v => set('group', (v ?? 'none') as TaskFilterState['group'])"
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
		</div>
	</div>
</template>
