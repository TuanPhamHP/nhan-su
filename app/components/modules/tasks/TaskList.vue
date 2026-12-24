<script setup lang="ts">
	import TaskBadgeSelect from '~/components/modules/tasks/TaskBadgeSelect.vue';
	import TaskCardMenu from '~/components/modules/tasks/TaskCardMenu.vue';
	import TaskPriorityBadge from '~/components/modules/tasks/TaskPriorityBadge.vue';
	import TaskQuickCreate from '~/components/modules/tasks/TaskQuickCreate.vue';
	import TaskStatusButton from '~/components/modules/tasks/TaskStatusButton.vue';
	import { useTasksService } from '~/services/tasks.service';
	import type { TaskActionResult } from '~/composables/useTaskActions';
	import type { TaskListGroupBy } from '~/composables/useTaskFilters';
	import type {
		TaskDetail,
		TaskGroup as TaskGroupData,
		TaskListItem,
		TaskPriority,
		TaskSort,
		TaskTransitionOption,
		TaskTreeItem,
	} from '~/types/tasks.types';
	import { taskGroupProgress } from '~/utils/task-nav';
	import {
		BOARD_STATUSES,
		DUE_TONE_CLASS,
		MY_GROUP_LABELS,
		PRIORITY_LABELS,
		PRIORITY_TONE,
		STATUS_LABELS,
		dueTone,
		groupMyTasks,
		taskDueText,
		taskErrorInfo,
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
	 *
	 * Danh sách dạng cây (`tree`, trang một dự án, bridge mục 36, 23/12/2026): dòng là việc cấp trên máy chủ trả từ
	 * `tree=true`, không tự lồng phía trình duyệt nữa. Việc có việc con có mũi tên và chip "xong/tổng" (`subtasks`), mặc định
	 * gập; mở thì tải đủ việc con (`parentId`, cùng thứ tự), giữ theo id tới khi danh sách tải lại. Đang lọc thì việc con
	 * khớp (`matchedChildren`) hiện sẵn dưới việc cha, việc cha không tự khớp (`treeMatch: false`) làm mờ, kèm nút "Xem đủ N
	 * việc con". Đổi bộ lọc (`treeKey`) thì mọi dòng về gập. Đầu nhóm ghi số việc và % xong của các việc cấp trên.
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
			/** Danh sách dạng cây (`tree=true`, chỉ trang một dự án). */
			tree?: boolean;
			/** Đổi giá trị (bộ lọc đổi) thì việc con về gập, bỏ phần đã tải. */
			treeKey?: string;
			/** Thứ tự của danh sách, gửi kèm khi tải việc con (`parentId`). */
			sort?: TaskSort;
			/** Đang lọc: nhóm theo giai đoạn chỉ hiện giai đoạn có việc (khỏi một dãy đầu nhóm "0 việc"). */
			hideEmptyGroups?: boolean;
		}>(),
		{
			showProject: false,
			activeCode: null,
			quickCreate: null,
			disabled: false,
			taskGroups: () => [],
			canEditGroup: false,
			tree: false,
			treeKey: '',
			sort: 'dueDate',
			hideEmptyGroups: false,
		},
	);

	const emit = defineEmits<{
		open: [task: TaskListItem];
		changed: [task: TaskDetail];
		created: [task: TaskDetail];
		reload: [];
	}>();

	const actions = useTaskActions();
	const service = useTasksService();
	const toast = useToast();
	const today = vnToday();
	const narrow = useNarrowScreen();
	const rows = ref<TaskListItem[]>([]);

	// ─── Cây (chỉ khi `tree`) ───────────────────────────────────────────────
	/** Việc con đã tải đủ qua `parentId`, theo id việc cha. */
	const kids = ref(new Map<number, TaskListItem[]>());
	const kidsLoading = ref(new Set<number>());
	const kidsError = ref(new Set<number>());
	/** Việc cha người dùng đã mở (khi không có việc con khớp bộ lọc). */
	const opened = ref(new Set<number>());
	/** Việc cha có việc con khớp bộ lọc (mở sẵn) mà người dùng đã gập. */
	const closedMatched = ref(new Set<number>());
	/** Việc cha đã bấm "Xem đủ N việc con". */
	const fullShown = ref(new Set<number>());

	const matchedOf = (t: TaskListItem): TaskListItem[] => (props.tree ? ((t as Partial<TaskTreeItem>).matchedChildren ?? []) : []);
	const isDimmed = (t: TaskListItem) => props.tree && (t as Partial<TaskTreeItem>).treeMatch === false;
	const treeHasKids = (t: TaskListItem) => t.subtasks.total > 0 || matchedOf(t).length > 0;
	function treeOpen(t: TaskListItem) {
		return matchedOf(t).length ? !closedMatched.value.has(t.id) : opened.value.has(t.id);
	}
	function withSet(set: Set<number>, id: number, on: boolean) {
		const next = new Set(set);
		if (on) next.add(id);
		else next.delete(id);
		return next;
	}

	/** Tải đủ việc con (cả việc huỷ, bridge mục 36.3). `silent`: tải lại ngầm khi danh sách đổi, giữ bản cũ tới khi có bản mới. */
	async function loadKids(t: TaskListItem, silent = false) {
		if (!silent) {
			kidsLoading.value = withSet(kidsLoading.value, t.id, true);
			kidsError.value = withSet(kidsError.value, t.id, false);
		}
		try {
			const res = await service.list({ parentId: t.id, sort: props.sort, limit: 500 });
			const next = new Map(kids.value);
			next.set(t.id, res.data);
			kids.value = next;
		} catch (err) {
			if (silent) return;
			kidsError.value = withSet(kidsError.value, t.id, true);
			toast.error(taskErrorInfo(err, 'Chưa tải được việc con.').message);
		} finally {
			if (!silent) kidsLoading.value = withSet(kidsLoading.value, t.id, false);
		}
	}

	function toggleKids(t: TaskListItem) {
		if (matchedOf(t).length) {
			closedMatched.value = withSet(closedMatched.value, t.id, !closedMatched.value.has(t.id));
			return;
		}
		const open = !opened.value.has(t.id);
		opened.value = withSet(opened.value, t.id, open);
		if (open && !kids.value.has(t.id) && !kidsLoading.value.has(t.id)) loadKids(t);
	}

	function showAllKids(t: TaskListItem) {
		fullShown.value = withSet(fullShown.value, t.id, true);
		closedMatched.value = withSet(closedMatched.value, t.id, false);
		if (!kids.value.has(t.id)) loadKids(t);
	}

	/** Danh sách vừa tải lại (thời gian thực, việc con đổi, Tải thêm): bỏ phần đã tải của dòng đang gập, tải lại dòng đang mở. */
	function refreshOpenKids() {
		const keep = new Set([...opened.value, ...fullShown.value]);
		const next = new Map<number, TaskListItem[]>();
		for (const [id, list] of kids.value) if (keep.has(id)) next.set(id, list);
		kids.value = next;
		for (const id of keep) {
			const t = rows.value.find(r => r.id === id);
			if (t) loadKids(t, true);
		}
	}

	watch(
		() => props.tasks,
		(v, prev) => {
			rows.value = [...v];
			if (props.tree && prev) refreshOpenKids();
		},
		{ immediate: true },
	);
	// Bộ lọc đổi: dữ liệu cây khác hẳn, mọi việc con về gập như lúc mới mở trang (bridge mục 36.7, kịch bản 3).
	watch(
		() => props.treeKey,
		() => {
			kids.value = new Map();
			kidsError.value = new Set();
			opened.value = new Set();
			closedMatched.value = new Set();
			fullShown.value = new Set();
		},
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
				.filter(g => ((!g.archived && !props.hideEmptyGroups) || list.some(t => groupOf(t)?.id === g.id)))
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
		/** Số việc con nằm ngay dưới (chỉ việc cha); khác 0 thì có mũi tên. Ở cây là số việc con theo `subtasks`. */
		kids: number;
		/** Dòng phụ của cây dưới việc cha `task`: đang tải, tải hỏng, nút "Xem đủ N việc con". */
		kind?: 'loading' | 'error' | 'more';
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

	/**
	 * Dòng của cây trong một nhóm: việc cấp trên, rồi (nếu đang mở) việc con khớp bộ lọc hay đủ việc con đã tải, kèm dòng
	 * đang tải, tải hỏng, "Xem đủ N việc con".
	 */
	function treeModeRows(tasks: TaskListItem[]): TreeRow[] {
		const out: TreeRow[] = [];
		for (const t of tasks) {
			const has = treeHasKids(t);
			out.push({ task: t, depth: 0, kids: has ? Math.max(t.subtasks.total, matchedOf(t).length) : 0 });
			if (!has || !treeOpen(t)) continue;
			const matched = matchedOf(t);
			const useMatched = matched.length > 0 && !fullShown.value.has(t.id);
			const children = useMatched ? matched : kids.value.get(t.id);
			if (!children) {
				out.push({ task: t, depth: 1, kids: 0, kind: kidsError.value.has(t.id) ? 'error' : 'loading' });
				continue;
			}
			for (const c of children) out.push({ task: c, depth: 1, kids: 0 });
			if (useMatched && t.subtasks.total > matched.length) out.push({ task: t, depth: 1, kids: 0, kind: 'more' });
		}
		return out;
	}
	const groupRows = computed(() => new Map(groups.value.map(g => [g.key, props.tree ? treeModeRows(g.tasks) : treeRows(g.tasks)] as const)));
	const rowKey = (r: TreeRow) => (r.kind ? `${r.kind}-${r.task.id}` : `${r.depth}-${r.task.id}`);

	/** Mũi tên của một dòng: đang mở không, bấm thì làm gì (cây tải việc con, danh sách phẳng chỉ gập). */
	const rowOpen = (r: TreeRow) => (props.tree ? treeOpen(r.task) : !folded.value.has(r.task.id));
	function onToggle(r: TreeRow) {
		if (props.tree) toggleKids(r.task);
		else toggleFold(r.task.id);
	}
	/** Chip việc con: cây ghi "xong/tổng" theo `subtasks`, danh sách phẳng ghi số việc con đang lồng. */
	const kidsChip = (r: TreeRow) => (props.tree ? `${r.task.subtasks.done}/${r.task.subtasks.total}` : String(r.kids));
	const kidsChipTitle = (r: TreeRow) =>
		props.tree ? `${r.task.subtasks.done}/${r.task.subtasks.total} việc con đã xong` : `${r.kids} việc con`;
	const showKidsChip = (r: TreeRow) => r.kids > 0 && (!props.tree || r.task.subtasks.total > 0);
	/** Đầu nhóm: cây ghi số việc cấp trên và % xong; danh sách phẳng ghi số việc và tổng điểm như cũ. */
	function groupSummary(g: Group) {
		if (!props.tree) return `${g.tasks.length} việc · ${groupPoints(g)} điểm`;
		const p = taskGroupProgress(g.tasks);
		return `${g.tasks.length} việc · ${p.percent}% xong`;
	}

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
		if (i >= 0) {
			const old = rows.value[i] as Partial<TaskTreeItem>;
			// Cây: bản việc máy chủ trả không có `treeMatch`, `matchedChildren`; giữ của dòng cũ.
			rows.value.splice(
				i,
				1,
				props.tree ? { ...updated, treeMatch: old.treeMatch, matchedChildren: old.matchedChildren, matchedChildrenTotal: old.matchedChildrenTotal } as TaskListItem : updated,
			);
			return;
		}
		if (!props.tree) return;
		// Việc con: thay trong phần đã tải đủ và trong việc con khớp bộ lọc của dòng cha.
		const next = new Map(kids.value);
		for (const [pid, list] of kids.value) if (list.some(x => x.id === updated.id)) next.set(pid, list.map(x => (x.id === updated.id ? updated : x)));
		kids.value = next;
		rows.value = rows.value.map(r => {
			const m = matchedOf(r);
			return m.some(x => x.id === updated.id) ? ({ ...r, matchedChildren: m.map(x => (x.id === updated.id ? updated : x)) } as TaskListItem) : r;
		});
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

	/** Bấm một bước ở nút trạng thái hay menu ba chấm (bridge mục 34.3). */
	async function onTransition(task: TaskListItem, tr: TaskTransitionOption) {
		handle(await actions.runTransition(task, tr));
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

	const NO_EDIT = 'Chỉ người giao hoặc quản lý dự án sửa được ô này.';
	const PRIORITY_OPTIONS = Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label }));
	const NO_REASSIGN = 'Chỉ người giao, quản lý dự án hoặc trưởng phòng của người giao đổi được người thực hiện.';
	const NO_DUE = 'Chỉ người giao, quản lý dự án hoặc trưởng phòng của người giao đổi được hạn.';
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
				<span class="shrink-0 font-normal text-gray-500 dark:text-gray-400" data-testid="task-group-summary">{{ groupSummary(g) }}</span>
			</button>
			<ul v-if="!collapsed[g.key]" class="divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-800 dark:border-gray-800">
				<template v-for="row in groupRows.get(g.key) ?? []" :key="rowKey(row)">
				<!-- Dòng phụ của cây: đang tải, tải hỏng, Xem đủ việc con -->
				<li v-if="row.kind" class="py-2 pl-10 pr-3 text-xs" :data-testid="`task-subtask-${row.kind}`">
					<span v-if="row.kind === 'loading'" class="text-gray-500 dark:text-gray-400">Đang tải việc con…</span>
					<span v-else-if="row.kind === 'error'" class="text-rose-600 dark:text-rose-400">
						Chưa tải được việc con.
						<button type="button" class="font-medium underline" @click="loadKids(row.task)">Thử lại</button>
					</span>
					<button v-else type="button" class="min-h-[2rem] font-medium text-brand-700 hover:underline dark:text-brand-300" @click="showAllKids(row.task)">
						Xem đủ {{ row.task.subtasks.total }} việc con
					</button>
				</li>
				<li
					v-else
					class="flex items-start gap-2 py-2.5 pr-3"
					:class="[
						activeCode === row.task.code ? 'bg-brand-50/60 dark:bg-brand-900/20' : '',
						row.depth ? (tree ? 'bg-gray-50/60 pl-6 dark:bg-gray-900' : 'pl-8') : 'pl-3',
						isDimmed(row.task) ? 'opacity-60' : '',
					]"
					:data-task-code="row.task.code"
					:data-depth="row.depth"
					:data-tree-match="isDimmed(row.task) ? 'false' : undefined"
					:title="isDimmed(row.task) ? 'Việc này không khớp bộ lọc, hiện vì có việc con khớp' : undefined"
					data-testid="task-card-row"
				>
					<!-- Màn hẹp: nút mũi tên 32px để ngón tay bấm trúng. -->
					<button
						v-if="row.kids"
						type="button"
						class="-ml-1.5 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded text-gray-600 hover:bg-gray-200 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-white"
						:aria-expanded="rowOpen(row)"
						:aria-label="`${rowOpen(row) ? 'Gập' : 'Mở'} việc con của ${row.task.code}`"
						data-testid="task-subtask-toggle"
						@click="onToggle(row)"
					>
						<Icon name="heroicons:chevron-down" class="h-5 w-5 transition-transform" :class="rowOpen(row) ? '' : '-rotate-90'" />
					</button>
					<Icon v-else-if="row.depth" name="heroicons:arrow-turn-down-right" class="mt-0.5 h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" aria-hidden="true" />
					<div class="min-w-0 flex-1">
						<button
							type="button"
							class="block max-w-full text-left text-sm font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-gray-100"
							@click="emit('open', row.task)"
						>
							<span class="mr-1 text-xs font-normal text-gray-500 dark:text-gray-400">{{ row.task.code }}</span>{{ row.task.title }}
						</button>
						<p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
							<span v-if="showKidsChip(row)" :class="KIDS_CHIP" :title="kidsChipTitle(row)" data-testid="task-subtask-count">
								<Icon name="heroicons:arrow-turn-down-right" class="h-3 w-3" aria-hidden="true" />{{ kidsChip(row) }}<span class="sr-only"> việc con</span>
							</span>
							<TaskStatusButton :task="row.task" :read-only="disabled" @transition="tr => onTransition(row.task, tr)" />
							<span :class="DUE_TONE_CLASS[dueTone(row.task, today)]">{{ taskDueText(row.task, today) }}</span>
							<span
								v-if="row.task.dueChangeCount"
								:class="DUE_CHANGED"
								:title="`Đã đổi hạn ${row.task.dueChangeCount} lần`"
								role="img"
								:aria-label="`Đã đổi hạn ${row.task.dueChangeCount} lần`"
							>
								<Icon name="heroicons:arrow-path" class="h-3 w-3" aria-hidden="true" />{{ row.task.dueChangeCount }}
							</span>
							<span class="inline-flex min-w-0 items-center gap-1">
								<CommonAppAvatar :src="row.task.assignee.avatarUrl" :name="row.task.assignee.fullName" size="xs" />
								<span class="truncate">{{ row.task.assignee.fullName }}</span>
							</span>
							<span v-if="row.task.points != null">{{ row.task.points }} điểm</span>
							<span v-if="row.task.dependencies?.late" class="text-rose-600 dark:text-rose-400">phải chờ việc khác đang trễ hạn</span>
							<span
								v-if="waitingText(row.task.dependencies?.openBlockers)"
								class="rounded bg-amber-50 px-1 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
								data-testid="task-waiting"
							>
								{{ waitingText(row.task.dependencies?.openBlockers) }}
							</span>
							<span v-if="showProject && row.task.project" class="truncate">{{ row.task.project.name }}</span>
						</p>
					</div>
					<TaskCardMenu
						v-if="!disabled"
						:task="row.task"
						@open="emit('open', row.task)"
						@transition="tr => onTransition(row.task, tr)"
						@change-due="doDue(row.task)"
						@reassign="doReassign(row.task)"
					/>
				</li>
				</template>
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
			<template v-for="(g, gi) in groups" :key="g.key">
				<!--
					Dải ngăn giữa hai nhóm (sửa 24/12/2026): màu nền trang, cao 14px, để mỗi nhóm thành một khối riêng thay vì nối liền
					chỉ cách đường kẻ mảnh. Đường kẻ trên, dưới dải cùng màu viền khung bảng nên mỗi nhóm trông như một thẻ. Nhóm đầu
					không có dải; không nhóm thì không có dải.
				-->
				<tbody v-if="groupBy !== 'none' && gi > 0" aria-hidden="true" data-testid="task-group-gap">
					<tr>
						<td :colspan="cols" class="h-3.5 border-y border-gray-200 bg-gray-50 p-0 dark:border-gray-700 dark:bg-gray-950" />
					</tr>
				</tbody>
				<tbody>
					<tr v-if="groupBy !== 'none'" class="sticky top-0 z-10 bg-gray-50 dark:bg-gray-800">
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
								<span class="font-normal text-gray-500 dark:text-gray-400" data-testid="task-group-summary">{{ groupSummary(g) }}</span>
							</button>
						</th>
					</tr>
				</tbody>
				<tbody v-if="!collapsed[g.key]">
					<template v-for="row in groupRows.get(g.key) ?? []" :key="rowKey(row)">
					<!-- Dòng phụ của cây: đang tải, tải hỏng, Xem đủ việc con -->
					<tr v-if="row.kind" class="border-t border-gray-100 bg-gray-50/60 dark:border-gray-800 dark:bg-gray-900" :data-testid="`task-subtask-${row.kind}`">
						<td :colspan="cols" class="px-3 py-1.5 pl-[8.5rem] text-xs">
							<span v-if="row.kind === 'loading'" class="text-gray-500 dark:text-gray-400">Đang tải việc con…</span>
							<span v-else-if="row.kind === 'error'" class="text-rose-600 dark:text-rose-400">
								Chưa tải được việc con.
								<button type="button" class="font-medium underline" @click="loadKids(row.task)">Thử lại</button>
							</span>
							<button v-else type="button" class="font-medium text-brand-700 hover:underline dark:text-brand-300" @click="showAllKids(row.task)">
								Xem đủ {{ row.task.subtasks.total }} việc con
							</button>
						</td>
					</tr>
					<template v-else>
					<!-- `t` là bí danh của `row.task` cho các ô bên dưới. -->
					<tr
						v-for="t in [row.task]"
						:key="t.id"
						class="border-t border-gray-100 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800/40"
						:class="[
							activeCode === t.code ? 'bg-brand-50/60 dark:bg-brand-900/20' : row.depth ? 'bg-gray-50/40 dark:bg-gray-900' : '',
							isDimmed(t) ? 'opacity-60' : '',
						]"
						:data-task-code="t.code"
						:data-depth="row.depth"
						:data-tree-match="isDimmed(t) ? 'false' : undefined"
						:title="isDimmed(t) ? 'Việc này không khớp bộ lọc, hiện vì có việc con khớp' : undefined"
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
							<div class="flex items-start gap-1" :class="row.depth ? 'pl-6' : ''">
								<button
									v-if="row.kids"
									type="button"
									class="-ml-1 flex shrink-0 rounded p-0.5 text-gray-600 hover:bg-gray-200 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-white"
									:aria-expanded="rowOpen(row)"
									:aria-label="`${rowOpen(row) ? 'Gập' : 'Mở'} việc con của ${t.code}`"
									data-testid="task-subtask-toggle"
									@click="onToggle(row)"
								>
									<Icon name="heroicons:chevron-down" class="h-4 w-4 transition-transform" :class="rowOpen(row) ? '' : '-rotate-90'" />
								</button>
								<span v-else-if="tree && !row.depth" class="w-5 shrink-0" aria-hidden="true" />
								<Icon
									v-else-if="row.depth"
									name="heroicons:arrow-turn-down-right"
									class="mt-0.5 h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400"
									aria-hidden="true"
								/>
								<div class="min-w-0">
									<button
										type="button"
										class="text-left font-medium text-gray-900 hover:text-brand-600 hover:underline focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-gray-100 dark:hover:text-brand-400"
										:class="row.depth ? 'font-normal' : ''"
										@click="emit('open', t)"
									>
										{{ t.title }}
									</button>
									<span v-if="showKidsChip(row)" class="ml-1.5 align-middle" :class="KIDS_CHIP" :title="kidsChipTitle(row)" data-testid="task-subtask-count">
										<Icon name="heroicons:arrow-turn-down-right" class="h-3 w-3" aria-hidden="true" />{{ kidsChip(row) }}<span class="sr-only"> việc con</span>
									</span>
									<span v-if="t.parent && !row.depth" class="ml-1 text-xs text-gray-400">· việc phụ của {{ t.parent.title ?? t.parent.code }}</span>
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
								<TaskStatusButton :task="t" :read-only="disabled" fill mini @transition="tr => onTransition(t, tr)" />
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
								@transition="tr => onTransition(t, tr)"
								@change-due="doDue(t)"
								@reassign="doReassign(t)"
							/>
						</td>
					</tr>
					</template>
					</template>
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
