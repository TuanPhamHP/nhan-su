<script setup lang="ts">
	import TaskDetailPanel from '~/components/modules/tasks/TaskDetailPanel.vue';
	import TaskEmptyState from '~/components/modules/tasks/TaskEmptyState.vue';
	import TaskQuickCreate from '~/components/modules/tasks/TaskQuickCreate.vue';
	import TaskSprintCloseModal from '~/components/modules/tasks/TaskSprintCloseModal.vue';
	import TaskSprintFormModal from '~/components/modules/tasks/TaskSprintFormModal.vue';
	import TaskSprintZone from '~/components/modules/tasks/TaskSprintZone.vue';
	import type { SortableDropEvent } from '~/composables/useSortableList';
	import { useTasksService } from '~/services/tasks.service';
	import type { TaskDetail, TaskListItem, TaskProjectDetail, TaskSprint, TaskSprintCloseResult } from '~/types/tasks.types';
	import { useAuthStore } from '~/stores/auth';
	import { timelineAddDays } from '~/utils/task-timeline';
	import {
		SPRINT_ZONE_PAGE,
		mergeTaskPages,
		readCollapsedZones,
		sprintCollapseKey,
		writeCollapsedZones,
		zoneRemaining,
		zoneSummary,
	} from '~/utils/task-sprint-plan';
	import { STATUS_LABELS, TASK_HINTS, shortDate, taskErrorInfo, vnToday } from '~/utils/tasks.utils';

	/**
	 * Việc chờ xếp và Đợt (mục 9.2, S-08): trên là các đợt (đang chạy, chưa bắt đầu), dưới là việc chờ
	 * xếp. Kéo việc giữa các khối (hoặc menu Đưa vào đợt) là `PATCH /tasks/:id { sprintId }` có
	 * `version`, hiện ngay rồi trả về chỗ cũ nếu máy chủ từ chối. Đầu mỗi đợt có số việc, tổng điểm và
	 * điểm theo trạng thái; quản lý dự án tạo, bắt đầu, đóng đợt.
	 *
	 * Kiểu màn Backlog của Jira (23/12/2026): mỗi khối tải 100 việc cấp trên một trang, còn thì có nút Tải thêm; đầu khối
	 * ghi "n việc · x điểm" với n là `meta.total`; bấm đầu khối để gập, nhớ theo dự án trong trình duyệt. Việc có việc con
	 * mở ra được (`GET /tasks?parentId=`, bridge mục 36.3), trạng thái mở giữ theo id việc cha nên kéo sang khối khác vẫn mở.
	 */
	const props = withDefaults(
		defineProps<{
			project: TaskProjectDetail;
			readOnly?: boolean;
			/** Kéo việc vào đợt: thành viên dự án vai Quản lý, Thành viên; ADMIN. */
			canPlan?: boolean;
			/** Tạo, sửa, bắt đầu, đóng đợt: quản lý dự án, ADMIN. */
			canManage?: boolean;
			defaultAssigneeId?: number | null;
		}>(),
		{ readOnly: false, canPlan: false, canManage: false, defaultAssigneeId: null },
	);
	const emit = defineEmits<{ changed: [] }>();

	const service = useTasksService();
	const actions = useTaskActions();
	const toast = useToast();
	const panel = useTaskPanel();
	const route = useRoute();
	const router = useRouter();
	const today = vnToday();
	const dnd = `sprint-plan-${Math.random().toString(36).slice(2)}`;

	const sprints = ref<TaskSprint[]>([]);
	const zones = ref<Record<string, TaskListItem[]>>({});
	const loading = ref(true);
	const loadError = ref('');
	/** Mở danh sách đợt đã đóng nằm trên đường dẫn (`?closed=1`). */
	const showClosed = computed({
		get: () => route.query.closed === '1',
		set: (v: boolean) => router.replace({ query: { ...route.query, closed: v ? '1' : undefined } }),
	});

	const openSprints = computed(() =>
		sprints.value
			.filter(s => s.status !== 'CLOSED')
			.sort((a, b) => (a.status === 'ACTIVE' ? -1 : b.status === 'ACTIVE' ? 1 : a.startDate.localeCompare(b.startDate))),
	);
	const closedSprints = computed(() => sprints.value.filter(s => s.status === 'CLOSED').sort((a, b) => b.endDate.localeCompare(a.endDate)));
	const hasActive = computed(() => sprints.value.some(s => s.status === 'ACTIVE'));
	const targets = computed(() => [
		...openSprints.value.map(s => ({ key: `s-${s.id}`, label: s.name })),
		{ key: 'backlog', label: 'Việc chờ xếp' },
	]);
	const canDrag = computed(() => props.canPlan && !props.readOnly);

	const OPEN_STATUSES = 'TODO,IN_PROGRESS,IN_REVIEW,DONE';

	/** Tổng việc cấp trên của mỗi khối (`meta.total`) và số trang đã tải (Tải thêm). */
	const totals = ref<Record<string, number>>({});
	const pagesLoaded = ref<Record<string, number>>({});

	function zoneQuery(key: string) {
		const base = { projectId: props.project.id, topLevel: true, sort: 'dueDate' as const, limit: SPRINT_ZONE_PAGE };
		return key === 'backlog' ? { ...base, backlog: true } : { ...base, sprintId: Number(key.slice(2)), status: OPEN_STATUSES };
	}
	/**
	 * Tải trang 1..`pages` của một khối và nối lại. Tải thêm cũng tải lại từ trang 1: việc vừa kéo ra, vào khối làm lệch
	 * vị trí trang trên máy chủ, tải tiếp đúng trang sau sẽ sót hay trùng việc.
	 */
	async function fetchZone(key: string, pages: number) {
		const res = await Promise.all(Array.from({ length: pages }, (_, i) => service.list({ ...zoneQuery(key), page: i + 1 })));
		return { tasks: mergeTaskPages(res.map(r => r.data)), total: res[0]?.meta.total ?? 0 };
	}

	async function load(silent = false) {
		if (!silent) loading.value = true;
		loadError.value = '';
		try {
			const list = await service.listSprints(props.project.id);
			sprints.value = list;
			const keys = ['backlog', ...list.filter(s => s.status !== 'CLOSED').map(s => `s-${s.id}`)];
			const results = await Promise.all(keys.map(k => fetchZone(k, pagesLoaded.value[k] ?? 1)));
			const next: Record<string, TaskListItem[]> = {};
			const nextTotals: Record<string, number> = {};
			keys.forEach((k, i) => {
				next[k] = results[i]!.tasks;
				nextTotals[k] = results[i]!.total;
			});
			zones.value = next;
			totals.value = nextTotals;
			if (silent) refreshOpenKids();
		} catch (err) {
			if (!silent) loadError.value = taskErrorInfo(err, 'Chưa tải được đợt và việc chờ xếp.').message;
		} finally {
			loading.value = false;
		}
	}
	onMounted(() => load());

	const loadingMore = ref<string | null>(null);
	async function loadMore(key: string) {
		const pages = (pagesLoaded.value[key] ?? 1) + 1;
		loadingMore.value = key;
		try {
			const r = await fetchZone(key, pages);
			zones.value = { ...zones.value, [key]: r.tasks };
			totals.value = { ...totals.value, [key]: r.total };
			pagesLoaded.value = { ...pagesLoaded.value, [key]: pages };
		} catch (err) {
			toast.error(taskErrorInfo(err, 'Chưa tải thêm được việc.').message);
		} finally {
			loadingMore.value = null;
		}
	}
	const remainingOf = (key: string) => zoneRemaining(zones.value[key]?.length ?? 0, totals.value[key] ?? 0);

	// ─── Việc con (mặc định gập) ────────────────────────────────────────────
	/** Theo id việc cha: đang mở, việc con đã tải, đang tải, tải hỏng. Giữ qua lần kéo sang khối khác. */
	const openKids = ref(new Set<number>());
	const kids = ref(new Map<number, TaskListItem[]>());
	const kidsLoading = ref(new Set<number>());
	const kidsError = ref(new Set<number>());
	function withSet(set: Set<number>, id: number, on: boolean) {
		const next = new Set(set);
		if (on) next.add(id);
		else next.delete(id);
		return next;
	}
	/** Tải đủ việc con (cả việc huỷ, bridge mục 36.3). `silent`: tải lại ngầm, giữ bản cũ tới khi có bản mới, hỏng thì thôi. */
	async function loadKids(t: TaskListItem, silent = false) {
		if (!silent) {
			kidsLoading.value = withSet(kidsLoading.value, t.id, true);
			kidsError.value = withSet(kidsError.value, t.id, false);
		}
		try {
			const res = await service.list({ parentId: t.id, sort: 'dueDate', limit: 500 });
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
		const open = !openKids.value.has(t.id);
		openKids.value = withSet(openKids.value, t.id, open);
		if (open && !kids.value.has(t.id) && !kidsLoading.value.has(t.id)) loadKids(t);
	}
	function retryKids(t: TaskListItem) {
		const next = new Map(kids.value);
		next.delete(t.id);
		kids.value = next;
		loadKids(t);
	}
	const findTask = (id: number) => Object.values(zones.value).flat().find(t => t.id === id);
	/** Khối vừa tải lại: bỏ việc con đã tải của dòng đang gập, tải lại ngầm dòng đang mở. */
	function refreshOpenKids() {
		const next = new Map<number, TaskListItem[]>();
		for (const [id, list] of kids.value) if (openKids.value.has(id)) next.set(id, list);
		kids.value = next;
		for (const id of openKids.value) {
			const t = findTask(id);
			if (t) loadKids(t, true);
		}
	}

	// ─── Gập khối, nhớ theo dự án ───────────────────────────────────────────
	const auth = useAuthStore();
	function safeStorage(): Storage | null {
		try {
			return window.localStorage;
		} catch {
			return null;
		}
	}
	const collapseKey = computed(() => sprintCollapseKey(auth.company?.code, auth.user?.id, props.project.id));
	const collapsed = ref(readCollapsedZones(safeStorage(), collapseKey.value));
	function toggleZone(key: string) {
		const next = new Set(collapsed.value);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		collapsed.value = next;
		writeCollapsedZones(safeStorage(), collapseKey.value, next);
	}

	// Thời gian thực: việc đổi đợt (đóng đợt, người khác kéo) thì tải lại êm.
	const { subscribe } = useTaskRealtime();
	let unsubscribe: (() => void) | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	onMounted(() => {
		unsubscribe = subscribe(
			{
				onTaskChanged: () => {
					if (timer) clearTimeout(timer);
					timer = setTimeout(() => load(true), 600);
				},
			},
			props.project.id,
		);
	});
	onBeforeUnmount(() => {
		unsubscribe?.();
		if (timer) clearTimeout(timer);
	});

	// ─── Chuyển việc giữa đợt ───────────────────────────────────────────────
	function sprintIdOf(key: string): number | null {
		return key === 'backlog' ? null : Number(key.slice(2));
	}

	async function moveTask(task: TaskListItem, from: string, to: string) {
		if (from === to) return;
		const before = { ...zones.value };
		const beforeTotals = { ...totals.value };
		const sprint = sprints.value.find(s => `s-${s.id}` === to) ?? null;
		zones.value = {
			...zones.value,
			[from]: (zones.value[from] ?? []).filter(t => t.id !== task.id),
			[to]: [
				...(zones.value[to] ?? []),
				{ ...task, sprint: sprint ? { id: sprint.id, name: sprint.name, status: sprint.status, statusLabel: sprint.statusLabel } : null },
			],
		};
		totals.value = { ...totals.value, [from]: Math.max(0, (totals.value[from] ?? 0) - 1), [to]: (totals.value[to] ?? 0) + 1 };
		const result = await actions.updateFields(task, { sprintId: sprintIdOf(to) });
		if (!result.ok) {
			zones.value = before;
			totals.value = beforeTotals;
			if (result.conflict || result.stale) load(true);
			return;
		}
		zones.value = { ...zones.value, [to]: (zones.value[to] ?? []).map(t => (t.id === task.id ? result.task : t)) };
		// Việc con theo đợt của việc cha: phần đang mở tải lại cho đúng.
		if (openKids.value.has(task.id)) loadKids(result.task, true);
		toast.success(to === 'backlog' ? `${task.code} về Việc chờ xếp` : `${task.code} vào ${sprint?.name ?? 'đợt'}`);
		refreshSprints();
		emit('changed');
	}

	async function refreshSprints() {
		try {
			sprints.value = await service.listSprints(props.project.id);
		} catch {
			// giữ số cũ
		}
	}

	function onDrop(e: SortableDropEvent) {
		if (e.fromZone === e.toZone) return;
		const task = zones.value[e.fromZone]?.find(t => t.id === e.id);
		if (task) moveTask(task, e.fromZone, e.toZone);
	}

	function onMoveTo(task: TaskListItem, from: string, to: string) {
		moveTask(task, from, to);
	}

	// ─── Bắt đầu, đóng, tạo, sửa đợt ────────────────────────────────────────
	const busyId = ref<number | null>(null);
	async function start(s: TaskSprint) {
		busyId.value = s.id;
		try {
			await service.startSprint(props.project.id, s.id);
			toast.success(`Đã bắt đầu ${s.name}`);
			emit('changed');
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			busyId.value = null;
			load(true);
		}
	}

	const closing = ref<TaskSprint | null>(null);
	function onClosed(_r: TaskSprintCloseResult) {
		closing.value = null;
		load(true);
		emit('changed');
	}

	const editing = ref<TaskSprint | null>(null);
	const creating = ref(false);
	const suggested = computed(() => {
		const last = [...sprints.value].sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
		return { name: `Đợt ${sprints.value.length + 1}`, start: last ? timelineAddDays(last.endDate, 1) : today };
	});
	function onSaved() {
		creating.value = false;
		editing.value = null;
		load(true);
	}

	function onQuickCreated(t: TaskDetail) {
		zones.value = { ...zones.value, backlog: [...(zones.value.backlog ?? []), t] };
		totals.value = { ...totals.value, backlog: (totals.value.backlog ?? 0) + 1 };
		emit('changed');
	}

	function pointsLine(s: TaskSprint): string {
		const parts = (['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const).filter(k => s.points[k]).map(k => `${STATUS_LABELS[k]} ${s.points[k]}`);
		return parts.length ? parts.join(' · ') : 'Chưa có việc';
	}
	const backlogPoints = computed(() => (zones.value.backlog ?? []).reduce((n, t) => n + (t.points ?? 0), 0));

	function onPanelChanged() {
		load(true);
	}
</script>

<template>
	<div class="space-y-4" data-testid="sprint-planner">
		<div class="flex flex-wrap items-center gap-2">
			<h2 class="flex items-center gap-1 text-base font-semibold text-gray-900 dark:text-white">
				Đợt
				<span class="cursor-help text-sm font-normal text-gray-400" :title="TASK_HINTS.sprint" aria-label="Đợt là gì">ⓘ</span>
			</h2>
			<CommonAppButton v-if="canManage && !readOnly" size="sm" variant="secondary" class="ml-auto" data-testid="sprint-create" @click="creating = true">
				<Icon name="heroicons:plus" class="mr-1 h-4 w-4" />Tạo đợt
			</CommonAppButton>
		</div>
		<p v-if="canDrag" class="-mt-2 text-xs text-gray-500 dark:text-gray-400">
			Kéo việc giữa các khối để đưa vào đợt, hoặc bấm nút mũi tên trên dòng.
		</p>

		<div v-if="loading" class="space-y-3" aria-busy="true">
			<div v-for="i in 3" :key="i" class="h-32 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
		</div>
		<TaskEmptyState v-else-if="loadError" kind="error" title="Chưa tải được đợt" :description="loadError" action-label="Thử lại" @action="load()" />
		<template v-else>
			<TaskEmptyState
				v-if="!openSprints.length"
				kind="none"
				title="Chưa có đợt nào đang mở"
				:description="canManage ? 'Tạo đợt đầu tiên, chọn ngày bắt đầu và kết thúc, rồi kéo việc chờ xếp vào.' : 'Quản lý dự án sẽ tạo đợt. Việc của dự án đang nằm ở Việc chờ xếp.'"
				:action-label="canManage && !readOnly ? 'Tạo đợt đầu tiên' : undefined"
				@action="creating = true"
			/>

			<section
				v-for="s in openSprints"
				:key="s.id"
				class="rounded-xl border bg-white dark:bg-gray-900"
				:class="s.status === 'ACTIVE' ? 'border-brand-300 dark:border-brand-700' : 'border-gray-200 dark:border-gray-700'"
				:aria-label="s.name"
				:data-testid="`sprint-${s.id}`"
				data-tour="task-sprint"
			>
				<header
					class="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3"
					:class="collapsed.has(`s-${s.id}`) ? '' : 'border-b border-gray-100 dark:border-gray-800'"
				>
					<div class="min-w-0 flex-1">
						<h3 class="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
							<button
								type="button"
								class="-ml-1.5 flex min-w-0 items-center gap-1 rounded px-0.5 text-left hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:text-brand-300"
								:aria-expanded="!collapsed.has(`s-${s.id}`)"
								:aria-controls="`sprint-body-s-${s.id}`"
								:title="collapsed.has(`s-${s.id}`) ? 'Mở khối đợt' : 'Gập khối đợt'"
								:data-testid="`sprint-toggle-s-${s.id}`"
								@click="toggleZone(`s-${s.id}`)"
							>
								<Icon name="heroicons:chevron-down" class="h-4 w-4 shrink-0 transition-transform" :class="collapsed.has(`s-${s.id}`) ? '-rotate-90' : ''" aria-hidden="true" />
								<span class="min-w-0 break-words">{{ s.name }}</span>
							</button>
							<span
								class="rounded-full px-2 py-0.5 text-xs font-medium"
								:class="s.status === 'ACTIVE' ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-300' : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'"
							>
								{{ s.statusLabel }}
							</span>
							<span class="text-xs font-normal text-gray-500">{{ shortDate(s.startDate, today) }} tới {{ shortDate(s.endDate, today) }}</span>
						</h3>
						<p v-if="s.goal" class="mt-0.5 text-xs text-gray-600 dark:text-gray-300">{{ s.goal }}</p>
						<p class="mt-1 text-xs text-gray-600 dark:text-gray-300" :data-testid="`sprint-points-${s.id}`">
							<strong :data-testid="`sprint-summary-s-${s.id}`">{{
								zoneSummary({ total: totals[`s-${s.id}`] ?? 0, points: s.totalPoints, loaded: (zones[`s-${s.id}`] ?? []).length, pointsComplete: true })
							}}</strong>
							· {{ pointsLine(s) }}
						</p>
					</div>
					<div v-if="canManage && !readOnly" class="flex items-center gap-2">
						<CommonAppButton v-if="s.status === 'PLANNED'" size="sm" variant="outline" @click="editing = s">Sửa</CommonAppButton>
						<CommonAppButton
							v-if="s.status === 'PLANNED'"
							size="sm"
							:variant="hasActive ? 'outline' : 'primary'"
							:loading="busyId === s.id"
							:data-testid="`sprint-start-${s.id}`"
							:title="hasActive ? 'Dự án đang có đợt chạy; đóng đợt đó trước.' : undefined"
							@click="start(s)"
						>
							Bắt đầu đợt
						</CommonAppButton>
						<CommonAppButton v-if="s.status === 'ACTIVE'" size="sm" variant="outline" @click="editing = s">Sửa</CommonAppButton>
						<CommonAppButton v-if="s.status === 'ACTIVE'" size="sm" :data-testid="`sprint-close-${s.id}`" @click="closing = s">Đóng đợt</CommonAppButton>
					</div>
				</header>
				<div v-if="!collapsed.has(`s-${s.id}`)" :id="`sprint-body-s-${s.id}`">
					<TaskSprintZone
						:zone="`s-${s.id}`"
						:tasks="zones[`s-${s.id}`] ?? []"
						:group="dnd"
						:today="today"
						:targets="targets"
						:disabled="!canDrag"
						:active-code="panel.code.value"
						:open-kids="openKids"
						:kids="kids"
						:kids-loading="kidsLoading"
						:kids-error="kidsError"
						empty-text="Chưa có việc. Kéo việc chờ xếp vào đây."
						@drop="onDrop"
						@open="t => panel.open(t.code)"
						@move-to="(t, key) => onMoveTo(t, `s-${s.id}`, key)"
						@toggle-kids="toggleKids"
						@retry-kids="retryKids"
					/>
					<div v-if="remainingOf(`s-${s.id}`)" class="px-2 pb-2">
						<CommonAppButton
							size="sm"
							variant="outline"
							class="w-full"
							:loading="loadingMore === `s-${s.id}`"
							:data-testid="`sprint-more-s-${s.id}`"
							@click="loadMore(`s-${s.id}`)"
						>
							Tải thêm (còn {{ remainingOf(`s-${s.id}`) }} việc)
						</CommonAppButton>
					</div>
				</div>
			</section>

			<section class="rounded-xl border border-dashed border-gray-300 bg-gray-50/60 dark:border-gray-700 dark:bg-gray-800/30" aria-label="Việc chờ xếp" data-tour="task-backlog">
				<header class="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3">
					<h3 class="flex items-center gap-1 text-sm font-semibold text-gray-900 dark:text-gray-100">
						<button
							type="button"
							class="-ml-1.5 flex items-center gap-1 rounded px-0.5 hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:text-brand-300"
							:aria-expanded="!collapsed.has('backlog')"
							aria-controls="sprint-body-backlog"
							:title="collapsed.has('backlog') ? 'Mở khối Việc chờ xếp' : 'Gập khối Việc chờ xếp'"
							data-testid="sprint-toggle-backlog"
							@click="toggleZone('backlog')"
						>
							<Icon name="heroicons:chevron-down" class="h-4 w-4 shrink-0 transition-transform" :class="collapsed.has('backlog') ? '-rotate-90' : ''" aria-hidden="true" />
							Việc chờ xếp
						</button>
						<span class="cursor-help text-xs font-normal text-gray-400" :title="TASK_HINTS.backlog" aria-label="Việc chờ xếp là gì">ⓘ</span>
					</h3>
					<span class="text-xs text-gray-500" data-testid="sprint-summary-backlog">{{
						zoneSummary({ total: totals.backlog ?? 0, points: backlogPoints, loaded: (zones.backlog ?? []).length })
					}}</span>
				</header>
				<div v-if="!collapsed.has('backlog')" id="sprint-body-backlog">
					<TaskSprintZone
						zone="backlog"
						:tasks="zones.backlog ?? []"
						:group="dnd"
						:today="today"
						:targets="targets"
						:disabled="!canDrag"
						:active-code="panel.code.value"
						:open-kids="openKids"
						:kids="kids"
						:kids-loading="kidsLoading"
						:kids-error="kidsError"
						empty-text="Không còn việc chờ xếp."
						@drop="onDrop"
						@open="t => panel.open(t.code)"
						@move-to="(t, key) => onMoveTo(t, 'backlog', key)"
						@toggle-kids="toggleKids"
						@retry-kids="retryKids"
					/>
					<div v-if="remainingOf('backlog')" class="px-2 pb-2">
						<CommonAppButton
							size="sm"
							variant="outline"
							class="w-full"
							:loading="loadingMore === 'backlog'"
							data-testid="sprint-more-backlog"
							@click="loadMore('backlog')"
						>
							Tải thêm (còn {{ remainingOf('backlog') }} việc)
						</CommonAppButton>
					</div>
					<div v-if="canDrag && project.status === 'ACTIVE'" class="px-2 pb-2">
						<TaskQuickCreate :project-id="project.id" :default-assignee-id="defaultAssigneeId" @created="onQuickCreated" />
					</div>
				</div>
			</section>

			<section v-if="closedSprints.length" class="text-sm">
				<button
					type="button"
					class="flex items-center gap-1 font-medium text-gray-600 hover:text-gray-900 dark:text-gray-300"
					:aria-expanded="showClosed"
					@click="showClosed = !showClosed"
				>
					<Icon name="heroicons:chevron-down" class="h-4 w-4 transition-transform" :class="showClosed ? '' : '-rotate-90'" />
					Đợt đã đóng ({{ closedSprints.length }})
				</button>
				<ul v-if="showClosed" class="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-900">
					<li v-for="s in closedSprints" :key="s.id" class="flex flex-wrap items-center gap-x-3 px-4 py-2">
						<span class="font-medium text-gray-800 dark:text-gray-200">{{ s.name }}</span>
						<span class="text-xs text-gray-500">{{ shortDate(s.startDate, today) }} tới {{ shortDate(s.endDate, today) }}</span>
						<span class="ml-auto text-xs text-gray-600 dark:text-gray-300">xong {{ s.points.DONE }}/{{ s.totalPoints }} điểm</span>
					</li>
				</ul>
			</section>
		</template>

		<TaskSprintFormModal
			v-if="creating || editing"
			:project-id="project.id"
			:sprint="editing"
			:suggested-name="suggested.name"
			:suggested-start="suggested.start"
			@close="creating = false; editing = null"
			@saved="onSaved"
		/>
		<TaskSprintCloseModal v-if="closing" :project-id="project.id" :sprint="closing" :sprints="sprints" @close="closing = null" @closed="onClosed" />
		<TaskDetailPanel @changed="onPanelChanged" />
	</div>
</template>
