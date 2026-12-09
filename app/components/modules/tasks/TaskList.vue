<script setup lang="ts">
	import TaskBadgeSelect from '~/components/modules/tasks/TaskBadgeSelect.vue';
	import TaskCardMenu from '~/components/modules/tasks/TaskCardMenu.vue';
	import TaskPriorityBadge from '~/components/modules/tasks/TaskPriorityBadge.vue';
	import TaskQuickCreate from '~/components/modules/tasks/TaskQuickCreate.vue';
	import TaskStatusBadge from '~/components/modules/tasks/TaskStatusBadge.vue';
	import type { TaskActionResult } from '~/composables/useTaskActions';
	import type { TaskListGroupBy } from '~/composables/useTaskFilters';
	import type { TaskDetail, TaskGroup as TaskGroupData, TaskListItem, TaskPriority, TaskStatus } from '~/types/tasks.types';
	import {
		BOARD_STATUSES,
		DUE_TONE_CLASS,
		MY_GROUP_LABELS,
		PRIORITY_LABELS,
		PRIORITY_TONE,
		STATUS_LABELS,
		STATUS_TONE,
		dueTone,
		groupMyTasks,
		taskDueText,
		vnToday,
		waitingText,
	} from '~/utils/tasks.utils';

	/**
	 * Danh sách việc (mục 9.2): sửa ngay trên ô Trạng thái, Ưu tiên, Người thực hiện; ô Hạn nộp mở hộp
	 * Đổi hạn có lý do; ô không có quyền hiện chữ thường kèm lý do khi rê chuột. Nhóm thu gọn được,
	 * đầu nhóm có số việc và tổng điểm, trạng thái thu gọn nhớ trong trình duyệt.
	 *
	 * Kiểu Jira (sửa 01/12/2026): việc con nằm ngay dưới việc cha, thụt vào, bấm mũi tên ở việc cha để gập. Việc con mà
	 * việc cha không có trong danh sách (bị lọc, không xem được) thì đứng riêng, ghi việc cha. Nhóm theo dự án, nhóm việc
	 * hay đợt thì việc con theo nhóm của việc cha (việc con không có nhóm việc, đợt riêng).
	 */
	type TaskGroupBy = TaskListGroupBy;

	const props = withDefaults(
		defineProps<{
			tasks: TaskListItem[];
			groupBy: TaskGroupBy;
			/** Cột cuối: tên dự án (Việc của phòng) hay phòng (không dùng ở lô 1). */
			showProject?: boolean;
			activeCode?: string | null;
			quickCreate?: { projectId?: number | null; defaultAssigneeId?: number | null } | null;
			/** Khoá nhớ nhóm đang thu gọn. */
			storageKey: string;
			disabled?: boolean;
			/** Lô 2: nhóm việc của dự án; có thì thêm cột Nhóm, sửa ngay trên ô khi `canEditGroup`. */
			taskGroups?: TaskGroupData[];
			/** Thành viên dự án vai Quản lý, Thành viên (ADMIN); Người xem chỉ thấy chữ. */
			canEditGroup?: boolean;
		}>(),
		{ showProject: false, activeCode: null, quickCreate: null, disabled: false, taskGroups: () => [], canEditGroup: false },
	);

	const emit = defineEmits<{
		open: [task: TaskListItem];
		changed: [task: TaskDetail];
		created: [task: TaskDetail];
		reload: [];
	}>();

	const actions = useTaskActions();
	const today = vnToday();
	const narrow = useNarrowScreen();
	const rows = ref<TaskListItem[]>([]);
	watch(
		() => props.tasks,
		v => {
			rows.value = [...v];
		},
		{ immediate: true },
	);

	interface Group {
		key: string;
		label: string;
		tasks: TaskListItem[];
		defaultAssigneeId: number | null;
		/** Nhóm việc điền sẵn cho dòng tạo nhanh cuối nhóm. */
		groupId?: number | null;
	}

	/** Việc cha có trong danh sách của việc con, để nhóm theo dự án, nhóm việc, đợt đặt việc con cùng chỗ việc cha. */
	function rootOf(t: TaskListItem, byId: Map<number, TaskListItem>): TaskListItem {
		return (t.parent && byId.get(t.parent.id)) || t;
	}

	/** Gom theo một khoá; giữ thứ tự xuất hiện của nhóm, nhóm "trống" (`null`) xếp cuối. */
	function groupByKey(
		list: TaskListItem[],
		keyOf: (t: TaskListItem) => { key: string; label: string } | null,
		emptyLabel: string,
	): Group[] {
		const map = new Map<string, Group>();
		const empty: Group = { key: 'none', label: emptyLabel, tasks: [], defaultAssigneeId: null };
		for (const t of list) {
			const k = keyOf(t);
			if (!k) {
				empty.tasks.push(t);
				continue;
			}
			const g = map.get(k.key) ?? { key: k.key, label: k.label, tasks: [], defaultAssigneeId: null };
			g.tasks.push(t);
			map.set(k.key, g);
		}
		return [...map.values(), ...(empty.tasks.length ? [empty] : [])];
	}

	const groups = computed<Group[]>(() => {
		const list = rows.value;
		if (props.groupBy === 'none') return [{ key: 'all', label: 'Tất cả', tasks: list, defaultAssigneeId: null }];
		const byId = new Map<number, TaskListItem>(list.map(t => [t.id, t] as const));
		if (props.groupBy === 'project') {
			return groupByKey(
				list,
				t => {
					const p = rootOf(t, byId).project;
					return p ? { key: `pr-${p.id}`, label: `${p.code} · ${p.name}` } : null;
				},
				'Không thuộc dự án',
			);
		}
		if (props.groupBy === 'sprint') {
			return groupByKey(
				list,
				t => {
					const s = rootOf(t, byId).sprint;
					return s ? { key: `sp-${s.id}`, label: `${s.name} · ${s.statusLabel.toLowerCase()}` } : null;
				},
				'Chưa xếp đợt',
			);
		}
		if (props.groupBy === 'status') {
			return BOARD_STATUSES.map(s => ({
				key: s,
				label: STATUS_LABELS[s],
				tasks: list.filter(t => t.status === s),
				defaultAssigneeId: null,
			})).filter(g => g.tasks.length || g.key === 'TODO');
		}
		if (props.groupBy === 'due') {
			const g = groupMyTasks(list, today);
			return (Object.keys(g) as Array<keyof typeof g>).map(k => ({
				key: k,
				label: MY_GROUP_LABELS[k],
				tasks: g[k],
				defaultAssigneeId: null,
			})).filter(x => x.tasks.length);
		}
		if (props.groupBy === 'taskGroup') {
			const groupOf = (t: TaskListItem) => rootOf(t, byId).group;
			const out: Group[] = props.taskGroups
				.filter(g => !g.archived || list.some(t => groupOf(t)?.id === g.id))
				.map(g => ({
					key: `tg-${g.id}`,
					label: g.archived ? `${g.name} (đã cất)` : g.name,
					tasks: list.filter(t => groupOf(t)?.id === g.id),
					defaultAssigneeId: null,
					groupId: g.archived ? null : g.id,
				}));
			const none = list.filter(t => !groupOf(t));
			if (none.length) out.push({ key: 'tg-none', label: 'Chưa có giai đoạn', tasks: none, defaultAssigneeId: null, groupId: null });
			return out;
		}
		const byPerson = new Map<number, Group>();
		for (const t of list) {
			const g = byPerson.get(t.assignee.id) ?? {
				key: `p-${t.assignee.id}`,
				label: t.assignee.fullName,
				tasks: [],
				defaultAssigneeId: t.assignee.id,
			};
			g.tasks.push(t);
			byPerson.set(t.assignee.id, g);
		}
		return [...byPerson.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'));
	});

	interface TreeRow {
		task: TaskListItem;
		/** 0: việc cấp trên hoặc việc con đứng riêng; 1: việc con nằm dưới việc cha. */
		depth: 0 | 1;
		/** Số việc con nằm ngay dưới (chỉ việc cha). */
		kids: number;
	}

	/** Việc cha đang gập (không nhớ trong trình duyệt: mở trang là thấy đủ việc con). */
	const folded = ref(new Set<number>());
	function toggleFold(id: number) {
		const next = new Set(folded.value);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		folded.value = next;
	}

	/** Thứ tự dòng trong một nhóm: việc cha rồi các việc con của nó; việc con mất cha trong nhóm thì đứng riêng. */
	function treeRows(tasks: TaskListItem[]): TreeRow[] {
		const ids = new Set(tasks.map(t => t.id));
		const kids = new Map<number, TaskListItem[]>();
		for (const t of tasks) {
			if (!t.parent || !ids.has(t.parent.id)) continue;
			const list = kids.get(t.parent.id) ?? [];
			list.push(t);
			kids.set(t.parent.id, list);
		}
		const out: TreeRow[] = [];
		for (const t of tasks) {
			if (t.parent && ids.has(t.parent.id)) continue;
			const children = kids.get(t.id) ?? [];
			out.push({ task: t, depth: 0, kids: children.length });
			if (!folded.value.has(t.id)) for (const c of children) out.push({ task: c, depth: 1, kids: 0 });
		}
		return out;
	}
	const groupRows = computed(() => new Map(groups.value.map(g => [g.key, treeRows(g.tasks)] as const)));

	const collapsed = ref<Record<string, boolean>>({});
	onMounted(() => {
		try {
			collapsed.value = JSON.parse(localStorage.getItem(props.storageKey) ?? '{}') as Record<string, boolean>;
		} catch {
			collapsed.value = {};
		}
	});
	function toggleGroup(key: string) {
		collapsed.value = { ...collapsed.value, [key]: !collapsed.value[key] };
		try {
			localStorage.setItem(props.storageKey, JSON.stringify(collapsed.value));
		} catch {
			// Trình duyệt chặn bộ nhớ: vẫn thu gọn được trong lượt này.
		}
	}

	function replaceRow(updated: TaskListItem) {
		const i = rows.value.findIndex(t => t.id === updated.id);
		if (i >= 0) rows.value.splice(i, 1, updated);
	}

	function handle(result: TaskActionResult, revert?: TaskListItem) {
		if (result.ok) {
			replaceRow(result.task);
			emit('changed', result.task);
			return;
		}
		if (revert) replaceRow(revert);
		if (result.conflict || result.stale) emit('reload');
	}

	/** Trạng thái chọn được trên ô: chỉ các cột máy chủ cho chuyển tới, giống menu trên thẻ. */
	function statusOptions(task: TaskListItem): TaskStatus[] {
		return BOARD_STATUSES.filter(s => s !== task.status && task.columnRules[s]?.allowed);
	}

	async function onStatus(task: TaskListItem, value: string) {
		const status = value as TaskStatus;
		const action = task.columnRules[status]?.action;
		if (!action) return;
		handle(await actions.runAction(task, action));
	}

	async function onPriority(task: TaskListItem, value: string) {
		const priority = value as TaskPriority;
		if (priority === task.priority) return;
		const before = task;
		replaceRow({ ...task, priority, priorityLabel: PRIORITY_LABELS[priority] });
		handle(await actions.updateFields(before, { priority }), before);
	}

	async function doReassign(task: TaskListItem) {
		handle(await actions.reassign(task));
	}

	async function doDue(task: TaskListItem) {
		handle(await actions.changeDue(task));
	}

	async function onMenuStatus(task: TaskListItem, status: TaskStatus) {
		await onStatus(task, status);
	}

	const NO_EDIT = 'Chỉ người giao hoặc quản lý dự án sửa được ô này.';
	const PRIORITY_OPTIONS = Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label }));
	const NO_REASSIGN = 'Chỉ người giao, quản lý dự án hoặc trưởng phòng của người giao đổi được người thực hiện.';
	const NO_DUE = 'Chỉ người giao, quản lý dự án hoặc trưởng phòng của người giao đổi được hạn.';
	const NO_STATUS = 'Bạn không chuyển được việc này sang trạng thái nào khác.';
	const NO_GROUP = 'Chỉ quản lý dự án và thành viên đổi được giai đoạn. Người xem chỉ xem.';

	const showGroupCol = computed(() => props.taskGroups.length > 0);
	const cols = computed(() => 8 + (props.showProject ? 1 : 0) + (showGroupCol.value ? 1 : 0));
	const activeGroups = computed(() => props.taskGroups.filter(g => !g.archived));

	/** Đổi nhóm ngay trên ô: hiện lạc quan, máy chủ từ chối thì trả về như cũ (`PATCH /tasks/:id`). */
	async function onGroup(task: TaskListItem, value: string) {
		const groupId = value ? Number(value) : null;
		if ((task.group?.id ?? null) === groupId) return;
		const before = task;
		const g = props.taskGroups.find(x => x.id === groupId);
		replaceRow({ ...task, group: g ? { id: g.id, name: g.name } : null });
		handle(await actions.updateFields(before, { groupId }), before);
	}

	const groupPoints = (g: Group) => g.tasks.reduce((s, t) => s + (t.points ?? 0), 0);

	/** Nhãn số việc con, luôn hiện ở việc cha (không chỉ khi gập) để nhìn lướt là biết dòng nào có việc con. */
	const KIDS_CHIP =
		'inline-flex shrink-0 items-center gap-0.5 rounded bg-gray-100 px-1 text-[11px] font-medium leading-4 text-gray-600 dark:bg-gray-800 dark:text-gray-300';
	/** Dấu đã đổi hạn nộp, nằm cùng dòng với hạn nộp để ô không cao thêm một dòng. */
	const DUE_CHANGED = 'inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400';
</script>

<template>
	<!--
		Màn hẹp: mỗi việc là một thẻ (tiêu đề, người làm, hạn tô đỏ khi trễ, trạng thái). Bảng 58–70rem trên
		điện thoại chỉ còn thấy số hiệu và tiêu đề, phải vuốt ngang mới thấy người làm và hạn.
	-->
	<div v-if="narrow !== false" class="space-y-3 sm:hidden" data-testid="task-list-cards">
		<section
			v-for="g in groups"
			:key="g.key"
			class="rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900"
		>
			<button
				v-if="groupBy !== 'none'"
				type="button"
				class="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brand-500 dark:text-gray-100"
				:aria-expanded="!collapsed[g.key]"
				@click="toggleGroup(g.key)"
			>
				<Icon name="heroicons:chevron-down" class="h-4 w-4 transition-transform" :class="collapsed[g.key] ? '-rotate-90' : ''" aria-hidden="true" />
				<span class="min-w-0 truncate">{{ g.label }}</span>
				<span class="shrink-0 font-normal text-gray-500 dark:text-gray-400">{{ g.tasks.length }} việc · {{ groupPoints(g) }} điểm</span>
			</button>
			<ul v-if="!collapsed[g.key]" class="divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-800 dark:border-gray-800">
				<li
					v-for="{ task: t, depth, kids } in groupRows.get(g.key) ?? []"
					:key="t.id"
					class="flex items-start gap-2 py-2.5 pr-3"
					:class="[activeCode === t.code ? 'bg-brand-50/60 dark:bg-brand-900/20' : '', depth ? 'pl-8' : 'pl-3']"
					:data-task-code="t.code"
					data-testid="task-card-row"
				>
					<button
						v-if="kids"
						type="button"
						class="-ml-1 flex shrink-0 rounded p-0.5 text-gray-600 hover:bg-gray-200 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-white"
						:aria-expanded="!folded.has(t.id)"
						:aria-label="`${folded.has(t.id) ? 'Mở' : 'Gập'} ${kids} việc con của ${t.code}`"
						@click="toggleFold(t.id)"
					>
						<Icon name="heroicons:chevron-down" class="h-4 w-4 transition-transform" :class="folded.has(t.id) ? '-rotate-90' : ''" />
					</button>
					<Icon v-else-if="depth" name="heroicons:arrow-turn-down-right" class="mt-0.5 h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" aria-hidden="true" />
					<div class="min-w-0 flex-1">
						<button
							type="button"
							class="block max-w-full text-left text-sm font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-gray-100"
							@click="emit('open', t)"
						>
							<span class="mr-1 text-xs font-normal text-gray-500 dark:text-gray-400">{{ t.code }}</span>{{ t.title }}
						</button>
						<p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
							<span v-if="kids" :class="KIDS_CHIP" :title="`${kids} việc con`" data-testid="task-subtask-count">
								<Icon name="heroicons:arrow-turn-down-right" class="h-3 w-3" aria-hidden="true" />{{ kids }}<span class="sr-only"> việc con</span>
							</span>
							<TaskStatusBadge :status="t.status" :label="t.statusLabel" />
							<span :class="DUE_TONE_CLASS[dueTone(t, today)]">{{ taskDueText(t, today) }}</span>
							<span v-if="t.dueChangeCount" :class="DUE_CHANGED" :title="`Đã đổi hạn ${t.dueChangeCount} lần`" role="img" :aria-label="`Đã đổi hạn ${t.dueChangeCount} lần`">
								<Icon name="heroicons:arrow-path" class="h-3 w-3" aria-hidden="true" />{{ t.dueChangeCount }}
							</span>
							<span class="inline-flex min-w-0 items-center gap-1">
								<CommonAppAvatar :src="t.assignee.avatarUrl" :name="t.assignee.fullName" size="xs" />
								<span class="truncate">{{ t.assignee.fullName }}</span>
							</span>
							<span v-if="t.points != null">{{ t.points }} điểm</span>
							<span v-if="t.dependencies?.late" class="text-rose-600 dark:text-rose-400">phải chờ việc khác đang trễ hạn</span>
							<span v-if="waitingText(t.dependencies?.openBlockers)" class="rounded bg-amber-50 px-1 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" data-testid="task-waiting">
								{{ waitingText(t.dependencies?.openBlockers) }}
							</span>
							<span v-if="showProject && t.project" class="truncate">{{ t.project.name }}</span>
						</p>
					</div>
					<TaskCardMenu
						v-if="!disabled"
						:task="t"
						@open="emit('open', t)"
						@status="s => onMenuStatus(t, s)"
						@change-due="doDue(t)"
						@reassign="doReassign(t)"
					/>
				</li>
				<li v-if="quickCreate && !disabled" class="px-3 py-2">
					<TaskQuickCreate
						:project-id="quickCreate.projectId"
						:group-id="g.groupId ?? null"
						:default-assignee-id="g.defaultAssigneeId ?? quickCreate.defaultAssigneeId"
						@created="t => { rows.push(t); emit('created', t); }"
					/>
				</li>
			</ul>
		</section>
	</div>
	<!-- `relative`: chữ `sr-only` (định vị tuyệt đối) trong đầu bảng không thoát khỏi khung cuộn và làm trang rộng ra. -->
	<div v-if="narrow !== true" class="relative hidden overflow-x-auto rounded-xl border border-gray-200 bg-white sm:block dark:border-gray-700 dark:bg-gray-900" data-testid="task-list">
		<!--
			Dòng gọn (sửa 08/12/2026): chữ 13px, dòng cách 6px, nhãn trạng thái và ưu tiên cao 20px (chỉ ở bảng này), ô hạn
			nộp một dòng. Một dòng việc từ khoảng 60px xuống còn khoảng 36px.
		-->
		<table class="w-full text-[13px] leading-5" :class="showProject || showGroupCol ? 'min-w-[70rem]' : 'min-w-[58rem]'">
			<thead class="whitespace-nowrap bg-gray-50 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:bg-gray-800/60 dark:text-gray-400">
				<tr>
					<th class="w-24 px-3 py-2">Số hiệu</th>
					<!-- 14rem (trước 16rem): ô Hạn nộp không xuống dòng nên rộng thêm, bớt ở đây để bảng vẫn vừa màn 1440px. -->
					<th class="min-w-[14rem] px-3 py-2">Tiêu đề</th>
					<th class="w-44 px-3 py-2">Người thực hiện</th>
					<th class="w-40 whitespace-nowrap px-3 py-2">Hạn nộp</th>
					<th class="w-40 px-3 py-2">Trạng thái</th>
					<th class="w-32 px-3 py-2">Ưu tiên</th>
					<th class="w-16 px-3 py-2 text-right">Điểm</th>
					<th v-if="showGroupCol" class="w-40 px-3 py-2">Giai đoạn</th>
					<th v-if="showProject" class="w-40 px-3 py-2">Dự án</th>
					<th class="w-10 px-2 py-2"><span class="sr-only">Thao tác</span></th>
				</tr>
			</thead>
			<template v-for="g in groups" :key="g.key">
				<tbody>
					<tr v-if="groupBy !== 'none'" class="sticky top-0 z-10 bg-white dark:bg-gray-900">
						<th :colspan="cols" class="border-t border-gray-100 px-3 py-1.5 text-left dark:border-gray-800">
							<button
								type="button"
								class="flex items-center gap-2 rounded text-sm font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-gray-100"
								:aria-expanded="!collapsed[g.key]"
								@click="toggleGroup(g.key)"
							>
								<Icon
									name="heroicons:chevron-down"
									class="h-4 w-4 transition-transform"
									:class="collapsed[g.key] ? '-rotate-90' : ''"
									aria-hidden="true"
								/>
								{{ g.label }}
								<span class="font-normal text-gray-500 dark:text-gray-400">{{ g.tasks.length }} việc · {{ groupPoints(g) }} điểm</span>
							</button>
						</th>
					</tr>
				</tbody>
				<tbody v-if="!collapsed[g.key]">
					<tr
						v-for="{ task: t, depth, kids } in groupRows.get(g.key) ?? []"
						:key="t.id"
						class="border-t border-gray-100 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800/40"
						:class="activeCode === t.code ? 'bg-brand-50/60 dark:bg-brand-900/20' : depth ? 'bg-gray-50/40 dark:bg-gray-900' : ''"
						:data-task-code="t.code"
					>
						<td class="px-3 py-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
							<span class="inline-flex items-center gap-1">
								<span
									v-if="t.dependencies?.late"
									class="h-2 w-2 rounded-full bg-rose-500"
									title="Việc này đang chờ một việc bị trễ"
									data-testid="task-late-dot"
								/>
								{{ t.code }}
							</span>
						</td>
						<td class="px-3 py-1.5">
							<div class="flex items-start gap-1" :class="depth ? 'pl-6' : ''">
								<button
									v-if="kids"
									type="button"
									class="-ml-1 flex shrink-0 rounded p-0.5 text-gray-600 hover:bg-gray-200 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-white"
									:aria-expanded="!folded.has(t.id)"
									:aria-label="`${folded.has(t.id) ? 'Mở' : 'Gập'} ${kids} việc con của ${t.code}`"
									data-testid="task-subtask-toggle"
									@click="toggleFold(t.id)"
								>
									<Icon name="heroicons:chevron-down" class="h-4 w-4 transition-transform" :class="folded.has(t.id) ? '-rotate-90' : ''" />
								</button>
								<Icon
									v-else-if="depth"
									name="heroicons:arrow-turn-down-right"
									class="mt-0.5 h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400"
									aria-hidden="true"
								/>
								<div class="min-w-0">
									<button
										type="button"
										class="text-left font-medium text-gray-900 hover:text-brand-600 hover:underline focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-gray-100 dark:hover:text-brand-400"
										:class="depth ? 'font-normal' : ''"
										@click="emit('open', t)"
									>
										{{ t.title }}
									</button>
									<span v-if="kids" class="ml-1.5 align-middle" :class="KIDS_CHIP" :title="`${kids} việc con`" data-testid="task-subtask-count">
										<Icon name="heroicons:arrow-turn-down-right" class="h-3 w-3" aria-hidden="true" />{{ kids }}<span class="sr-only"> việc con</span>
									</span>
									<span v-if="t.parent && !depth" class="ml-1 text-xs text-gray-400">· việc phụ của {{ t.parent.title ?? t.parent.code }}</span>
									<span v-if="t.recurrenceId" class="ml-1 rounded bg-teal-50 px-1 text-[11px] text-teal-700 dark:bg-teal-900/30 dark:text-teal-300">Định kỳ</span>
									<span v-if="waitingText(t.dependencies?.openBlockers)" class="ml-1 rounded bg-amber-50 px-1 text-[11px] text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" data-testid="task-waiting">
										{{ waitingText(t.dependencies?.openBlockers) }}
									</span>
								</div>
							</div>
						</td>
						<td class="px-3 py-1.5">
							<button
								v-if="t.permissions.reassign && !disabled"
								type="button"
								class="-my-0.5 flex items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-gray-800"
								:aria-label="`Đổi người thực hiện ${t.code}, hiện là ${t.assignee.fullName}`"
								@click="doReassign(t)"
							>
								<CommonAppAvatar :src="t.assignee.avatarUrl" :name="t.assignee.fullName" size="xs" />
								<span class="truncate text-gray-700 dark:text-gray-200">{{ t.assignee.fullName }}</span>
							</button>
							<span v-else class="flex items-center gap-1.5 text-gray-700 dark:text-gray-200" :title="NO_REASSIGN">
								<CommonAppAvatar :src="t.assignee.avatarUrl" :name="t.assignee.fullName" size="xs" />
								<span class="truncate">{{ t.assignee.fullName }}</span>
							</span>
						</td>
						<td class="whitespace-nowrap px-3 py-1.5">
							<button
								v-if="t.permissions.changeDue && !disabled"
								type="button"
								class="-mx-1 whitespace-nowrap rounded px-1 py-0.5 text-left hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-gray-800"
								:class="DUE_TONE_CLASS[dueTone(t, today)]"
								:aria-label="`Đổi hạn ${t.code}, hạn nộp hiện tại ${taskDueText(t, today)}`"
								@click="doDue(t)"
							>
								{{ taskDueText(t, today) }}
							</button>
							<span v-else :class="DUE_TONE_CLASS[dueTone(t, today)]" :title="NO_DUE">{{ taskDueText(t, today) }}</span>
							<span
								v-if="t.dueChangeCount"
								class="ml-1 align-middle"
								:class="DUE_CHANGED"
								:title="`Đã đổi hạn ${t.dueChangeCount} lần`"
								role="img"
								:aria-label="`Đã đổi hạn ${t.dueChangeCount} lần`"
								data-testid="task-due-changed"
							>
								<Icon name="heroicons:arrow-path" class="h-3 w-3" aria-hidden="true" />{{ t.dueChangeCount }}
							</span>
						</td>
						<td class="px-3 py-1.5">
							<!--
								Bề rộng cố định để nhãn các dòng thẳng cột, vừa chữ dài nhất "Chờ nghiệm thu". Nhãn và ô chọn thấp xuống 20px
								chỉ trong bảng này (`ring-inset` là lớp chung của cả hai), nơi khác vẫn 24px.
							-->
							<div class="w-32 [&_.ring-inset]:h-5">
								<TaskBadgeSelect
									v-if="statusOptions(t).length && !disabled"
									:value="t.status"
									:options="[
										{ value: t.status, label: t.statusLabel },
										...statusOptions(t).map(s => ({ value: s, label: STATUS_LABELS[s] })),
									]"
									:tone="STATUS_TONE[t.status].badge"
									:aria-label="`Trạng thái ${t.code}`"
									@change="v => onStatus(t, v)"
								/>
								<span v-else :title="NO_STATUS" class="flex"><TaskStatusBadge :status="t.status" :label="t.statusLabel" fill /></span>
							</div>
						</td>
						<td class="px-3 py-1.5">
							<div class="w-32 [&_.ring-inset]:h-5">
								<TaskBadgeSelect
									v-if="t.permissions.edit && !disabled"
									:value="t.priority"
									:options="PRIORITY_OPTIONS"
									:tone="PRIORITY_TONE[t.priority].badge"
									:aria-label="`Ưu tiên ${t.code}`"
									@change="v => onPriority(t, v)"
								/>
								<span v-else :title="NO_EDIT" class="flex"><TaskPriorityBadge :priority="t.priority" fill /></span>
							</div>
						</td>
						<td class="px-3 py-1.5 text-right text-gray-700 dark:text-gray-200">
							{{ t.points }}<span v-if="t.subtasks.total" class="text-xs text-gray-400"> +{{ t.subtasks.points }}</span>
						</td>
						<td v-if="showGroupCol" class="px-3 py-1.5">
							<select
								v-if="canEditGroup && !disabled && !t.parent && t.status !== 'CANCELLED'"
								:value="t.group?.id ?? ''"
								class="w-36 rounded-md border border-gray-200 bg-white px-2 py-0.5 text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
								:aria-label="`Giai đoạn ${t.code}`"
								:data-testid="`task-group-select-${t.code}`"
								@change="e => onGroup(t, (e.target as HTMLSelectElement).value)"
							>
								<option value="">Chưa có giai đoạn</option>
								<option v-if="t.group && !activeGroups.some(g => g.id === t.group!.id)" :value="t.group.id" disabled>{{ t.group.name }} (đã cất)</option>
								<option v-for="g in activeGroups" :key="g.id" :value="g.id">{{ g.name }}</option>
							</select>
							<span v-else class="text-xs text-gray-600 dark:text-gray-300" :title="t.parent ? 'Việc phụ theo nhóm của việc cha.' : NO_GROUP" :data-testid="`task-group-text-${t.code}`">
								{{ t.group?.name ?? '—' }}
							</span>
						</td>
						<td v-if="showProject" class="px-3 py-1.5 text-xs text-gray-500 dark:text-gray-400" :title="t.project?.name ?? 'Không thuộc dự án'">
							<!-- `max-w` đặt trên khối bên trong: trên ô bảng nó không chặn được tên dự án dài làm cột nở ra. -->
							<div class="max-w-[9rem] truncate">{{ t.project?.name ?? '-/-' }}</div>
						</td>
						<td class="px-2 py-1">
							<TaskCardMenu
								:task="t"
								compact
								@open="emit('open', t)"
								@status="s => onMenuStatus(t, s)"
								@change-due="doDue(t)"
								@reassign="doReassign(t)"
							/>
						</td>
					</tr>
					<tr v-if="quickCreate && !disabled">
						<td :colspan="cols" class="px-3 py-2">
							<TaskQuickCreate
								:project-id="quickCreate.projectId"
								:group-id="g.groupId ?? null"
								:default-assignee-id="g.defaultAssigneeId ?? quickCreate.defaultAssigneeId"
								@created="t => { rows.push(t); emit('created', t); }"
							/>
						</td>
					</tr>
				</tbody>
			</template>
		</table>
	</div>
</template>
