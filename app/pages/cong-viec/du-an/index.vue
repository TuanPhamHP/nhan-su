<script setup lang="ts">
	import TaskEmptyState from '~/components/modules/tasks/TaskEmptyState.vue';
	import TaskProjectFormModal from '~/components/modules/tasks/TaskProjectFormModal.vue';
	import TaskProjectStatusBadge from '~/components/modules/tasks/TaskProjectStatusBadge.vue';
	import TaskTopTabs from '~/components/modules/tasks/TaskTopTabs.vue';
	import { useAuthStore } from '~/stores/auth';
	import { useDirectoryStore } from '~/stores/directory';
	import { useTasksService } from '~/services/tasks.service';
	import { tasksProjectOpenTour } from '~/tours/tasks';
	import type { TaskProject, TaskProjectDetail, TaskProjectStatus, TaskProjectSummary } from '~/types/tasks.types';
	import { shortDate, taskErrorInfo, vnToday } from '~/utils/tasks.utils';

	/**
	 * UI-03 Danh sách dự án, thẻ Dự án của trang Công việc (thẻ kia là Việc của tôi, bridge tasks mục 22.2). Làm lại
	 * 01/12/2026 theo kiểu quản lý dự án: thẻ đếm Tổng, Đang chạy, Tạm dừng, Hoàn thành, Quá hạn (bấm để lọc), lọc theo
	 * loại hình, trạng thái, quản lý, và bảng có ngày bắt đầu, hạn chót, tiến độ theo điểm. Bấm tên dự án mở trang dự án ở
	 * thẻ Giai đoạn (thẻ đầu, bridge mục 37.5); hai nút cuối dòng mở thẳng thẻ Việc (`tab=tasks`), Tổng quan.
	 *
	 * Trạng thái rỗng có thêm nút Tạo dự án mẫu (D-Q4). Mỗi người một dự án mẫu; bấm lần hai thì máy chủ trả 409 kèm id
	 * dự án mẫu đang có, trang mở luôn dự án đó.
	 */
	useHead({ title: 'Dự án' });

	const service = useTasksService();
	const directoryStore = useDirectoryStore();
	const toast = useToast();
	const route = useRoute();
	const router = useRouter();
	const { canUse, canWrite } = useModuleAccess();
	const readOnly = computed(() => !canWrite('TASKS'));
	const today = vnToday();
	/** Nhập từ Jira (bridge mục 35) chỉ ADMIN dùng được, và không ở chế độ chỉ xem. */
	const authStore = useAuthStore();
	const canImportJira = computed(() => !readOnly.value && authStore.user?.role === 'ADMIN');

	type StatusFilter = TaskProjectStatus | 'OVERDUE' | '';

	/** Bộ lọc nằm trên đường dẫn: `status`, `category`, `manager`, `q`. */
	function setQuery(patch: Record<string, string | undefined>) {
		const next: Record<string, unknown> = { ...route.query, ...patch };
		for (const [k, v] of Object.entries(next)) if (v === undefined || v === '') delete next[k];
		router.replace({ query: next as Record<string, string> });
	}
	const status = computed<StatusFilter>(() => {
		const v = String(route.query.status ?? '');
		return (['ACTIVE', 'ON_HOLD', 'CLOSED', 'OVERDUE'] as const).find(s => s === v) ?? '';
	});
	const category = computed(() => String(route.query.category ?? ''));
	const manager = computed(() => String(route.query.manager ?? ''));
	const q = ref(String(route.query.q ?? ''));

	const projects = ref<TaskProject[]>([]);
	const total = ref(0);
	const page = ref(1);
	const loading = ref(true);
	const loadError = ref('');
	const summary = ref<TaskProjectSummary | null>(null);
	const categories = ref<string[]>([]);

	async function load(more = false) {
		if (!more) loading.value = true;
		loadError.value = '';
		try {
			const next = more ? page.value + 1 : 1;
			const res = await service.listProjects({
				status: status.value || undefined,
				category: category.value || undefined,
				managerId: manager.value ? Number(manager.value) : undefined,
				q: q.value.trim() || undefined,
				page: next,
				limit: 50,
			});
			projects.value = more ? [...projects.value, ...res.data] : res.data;
			total.value = res.meta.total;
			page.value = next;
		} catch (err) {
			loadError.value = taskErrorInfo(err, 'Chưa tải được danh sách dự án.').message;
		} finally {
			loading.value = false;
		}
	}

	/** Thẻ đếm và gợi ý loại hình không theo bộ lọc; hỏng thì ẩn, danh sách vẫn dùng được. */
	async function loadSide() {
		const [s, c] = await Promise.allSettled([service.projectSummary(), service.projectCategories()]);
		summary.value = s.status === 'fulfilled' ? s.value : null;
		categories.value = c.status === 'fulfilled' ? c.value : [];
	}

	let timer: ReturnType<typeof setTimeout> | null = null;
	watch(q, v => {
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => {
			setQuery({ q: v.trim() || undefined });
			load();
		}, 350);
	});
	watch(() => [status.value, category.value, manager.value], () => load());
	onMounted(() => {
		if (!canUse('TASKS')) {
			loading.value = false;
			return;
		}
		load();
		loadSide();
		directoryStore.load().catch(() => {});
	});

	const STAT_CARDS = computed(() => {
		const s = summary.value;
		if (!s) return [];
		return [
			{ key: '', label: 'Tổng số dự án', value: s.total, tone: 'text-gray-900 dark:text-gray-100' },
			{ key: 'ACTIVE', label: 'Đang chạy', value: s.active, tone: 'text-emerald-700 dark:text-emerald-400' },
			{ key: 'ON_HOLD', label: 'Tạm dừng', value: s.onHold, tone: 'text-amber-700 dark:text-amber-400' },
			{ key: 'CLOSED', label: 'Hoàn thành', value: s.closed, tone: 'text-blue-700 dark:text-blue-400' },
			{ key: 'OVERDUE', label: 'Quá hạn', value: s.overdue, tone: 'text-rose-600 dark:text-rose-400' },
		] as const;
	});

	const STATUS_OPTIONS = [
		{ value: '', label: 'Mọi trạng thái' },
		{ value: 'ACTIVE', label: 'Đang chạy' },
		{ value: 'ON_HOLD', label: 'Tạm dừng' },
		{ value: 'CLOSED', label: 'Hoàn thành' },
		{ value: 'OVERDUE', label: 'Quá hạn' },
	];
	const categoryOptions = computed(() => [
		{ value: '', label: 'Mọi loại hình' },
		...categories.value.map(c => ({ value: c, label: c })),
	]);
	/** Quản lý: danh bạ nếu đọc được, cộng các quản lý đang hiện trong danh sách. */
	const managerOptions = computed(() => {
		const people = new Map<number, string>();
		for (const p of projects.value) for (const m of p.managers) people.set(m.id, m.fullName);
		for (const e of directoryStore.employees) if (!people.has(e.id)) people.set(e.id, e.fullName);
		return [
			{ value: '', label: 'Mọi quản lý' },
			...[...people].sort((a, b) => a[1].localeCompare(b[1], 'vi')).map(([id, name]) => ({ value: String(id), label: name })),
		];
	});

	const showForm = ref(false);

	const creatingSample = ref(false);
	async function createSample() {
		creatingSample.value = true;
		try {
			const p = await service.createSampleProject();
			toast.success(`Đã tạo dự án mẫu ${p.code}`);
			router.push(`/cong-viec/du-an/${p.code}`);
		} catch (err) {
			const info = taskErrorInfo(err);
			const existing = (err as { data?: { error?: { details?: { projectId?: number } } } })?.data?.error?.details?.projectId;
			if (info.code === 'TASK_SAMPLE_EXISTS' && existing) {
				toast.info(info.message);
				try {
					const p = await service.getProject(existing);
					router.push(`/cong-viec/du-an/${p.code}`);
				} catch {
					// không mở được thì chỉ báo câu
				}
			} else toast.error(info.message);
		} finally {
			creatingSample.value = false;
		}
	}
	// ─── Hướng dẫn ──────────────────────────────────────────────────────────
	/**
	 * Hướng dẫn chạy trong trang một dự án: bắt đầu ở đây bằng bước mở dự án đầu tiên, trang dự án chạy tiếp.
	 * Tiến độ không còn ở đây: nó chạy ở trang Công việc, phạm vi nào cũng có.
	 */
	const PROJECT_TOURS = ['tasks-sprints'];
	const tour = useTour();
	const openTourContext = { hasProjects: () => projects.value.length > 0, isLoading: () => loading.value };
	for (const id of PROJECT_TOURS) useGuideTour(id, () => tasksProjectOpenTour(id, openTourContext));

	/** Đổi trang là tour tắt: xếp hướng dẫn đang chạy vào hàng chờ để trang dự án chạy tiếp phần của nó. */
	function handOffTour() {
		const id = tour.state.value?.tour.id;
		if (id && PROJECT_TOURS.includes(id)) tour.pending.value = id;
	}

	/** Bấm tên dự án mở trang dự án ở thẻ Giai đoạn; riêng lúc chạy hướng dẫn Đợt thì mở thẳng thẻ Đợt, nơi hướng dẫn chạy tiếp. */
	function projectLink(code: string) {
		return tour.state.value?.tour.id === 'tasks-sprints' ? `/cong-viec/du-an/${code}?tab=sprints` : `/cong-viec/du-an/${code}`;
	}

	function onSaved(p: TaskProjectDetail) {
		showForm.value = false;
		router.push(`/cong-viec/du-an/${p.code}`);
	}

	const filtered = computed(() => !!(q.value.trim() || status.value || category.value || manager.value));
	function clearFilters() {
		q.value = '';
		setQuery({ q: undefined, status: undefined, category: undefined, manager: undefined });
	}
	const dateRange = (p: TaskProject) => (p.startDate || p.endDate ? `${shortDate(p.startDate, today)} – ${shortDate(p.endDate, today)}` : '');
</script>

<template>
	<div class="space-y-4 pb-24">
		<UiPageHeader
			title="Công việc"
			description="Dự án gom các việc cùng một mục tiêu, chia thành giai đoạn. Bạn thấy dự án mình là thành viên; người tạo dự án là quản lý dự án. Mở một dự án là thấy ngay việc của dự án đó."
		>
			<template #after-title><TaskTopTabs active="projects" /></template>
			<CommonAppButton v-if="canImportJira" size="sm" variant="outline" data-testid="project-jira-import-open" @click="router.push('/cong-viec/du-an/nhap-jira')">
				<Icon name="heroicons:arrow-down-tray" class="mr-1 h-4 w-4" />Nhập từ Jira
			</CommonAppButton>
			<CommonAppButton v-if="!readOnly" size="sm" data-testid="project-create-open" @click="showForm = true">
				<Icon name="heroicons:plus" class="mr-1 h-4 w-4" />Tạo dự án
			</CommonAppButton>
		</UiPageHeader>
		<CommonAppModuleNotice module="TASKS" />

		<!-- Thẻ đếm: bấm để lọc theo trạng thái đó -->
		<div v-if="STAT_CARDS.length" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="project-summary">
			<button
				v-for="c in STAT_CARDS"
				:key="c.label"
				type="button"
				class="rounded-xl border bg-white p-4 text-left transition-colors hover:border-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:bg-gray-900 dark:hover:border-gray-600"
				:class="status === c.key ? 'border-brand-500 ring-1 ring-brand-500' : 'border-gray-200 dark:border-gray-700'"
				:aria-pressed="status === c.key"
				@click="setQuery({ status: c.key || undefined })"
			>
				<span class="block text-sm text-gray-500 dark:text-gray-400">{{ c.label }}</span>
				<span class="mt-1 block text-2xl font-bold tabular-nums" :class="c.tone">{{ c.value }}</span>
			</button>
		</div>

		<div class="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
			<div class="relative sm:w-72">
				<Icon name="heroicons:magnifying-glass" class="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" aria-hidden="true" />
				<input
					v-model="q"
					type="search"
					placeholder="Tìm theo tên hoặc mã dự án"
					aria-label="Tìm dự án"
					class="h-9 w-full rounded-lg border border-gray-200 bg-white pl-8 pr-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
				/>
			</div>
			<UiSelect
				v-if="categories.length"
				class="sm:w-44"
				size="sm"
				:model-value="category"
				:options="categoryOptions"
				data-testid="project-filter-category"
				@update:model-value="v => setQuery({ category: v ? String(v) : undefined })"
			/>
			<UiSelect
				class="sm:w-44"
				size="sm"
				:model-value="status"
				:options="STATUS_OPTIONS"
				data-testid="project-filter-status"
				@update:model-value="v => setQuery({ status: v ? String(v) : undefined })"
			/>
			<UiSelect
				class="sm:w-52"
				size="sm"
				:model-value="manager"
				:options="managerOptions"
				searchable
				search-placeholder="Tìm theo tên"
				data-testid="project-filter-manager"
				@update:model-value="v => setQuery({ manager: v ? String(v) : undefined })"
			/>
		</div>

		<div v-if="loading" class="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" aria-busy="true" />
		<TaskEmptyState v-else-if="loadError" kind="error" title="Chưa tải được dự án" :description="loadError" action-label="Thử lại" @action="load()" />
		<TaskEmptyState
			v-else-if="!projects.length && filtered"
			kind="filtered"
			title="Không có dự án khớp bộ lọc"
			description="Bạn thử từ khoá khác hoặc bỏ bớt điều kiện lọc."
			action-label="Xoá bộ lọc"
			@action="clearFilters"
		/>
		<TaskEmptyState
			v-else-if="!projects.length"
			kind="none"
			title="Bạn chưa ở trong dự án nào"
			description="Tạo dự án khi có nhiều việc cùng một mục tiêu, ví dụ thông quan một lô hàng hay chốt sổ tháng."
			:action-label="readOnly ? undefined : 'Tạo dự án'"
			:secondary-label="readOnly ? undefined : creatingSample ? 'Đang tạo…' : 'Tạo dự án mẫu'"
			@action="showForm = true"
			@secondary="!creatingSample && createSample()"
		/>
		<p v-if="!loading && !loadError && !projects.length && !filtered && !readOnly" class="-mt-2 text-center text-xs text-gray-500 dark:text-gray-400">
			Dự án mẫu có sẵn giai đoạn, việc phụ và việc phải chờ để bạn thử đủ bốn cách xem. Thử xong thì xoá.
		</p>
		<template v-else-if="projects.length">
			<!-- Màn hẹp: mỗi dự án một thẻ -->
			<ul class="space-y-2 sm:hidden" data-testid="project-cards">
				<li v-for="(p, idx) in projects" :key="p.id" class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
					<NuxtLink
						:to="projectLink(p.code)"
						:data-tour="idx === 0 ? 'project-card' : undefined"
						class="block focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
						@click="handOffTour"
					>
						<span class="flex items-center justify-between gap-2">
							<span class="rounded bg-brand-50 px-1.5 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">{{ p.code }}</span>
							<TaskProjectStatusBadge :project="p" />
						</span>
						<span class="mt-1.5 block font-semibold text-gray-900 dark:text-gray-100">{{ p.name }}</span>
						<span v-if="p.category || dateRange(p)" class="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
							{{ [p.category, dateRange(p)].filter(Boolean).join(' · ') }}
						</span>
						<span class="mt-2 flex items-center gap-2">
							<span class="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
								<span class="block h-full rounded-full bg-brand-500" :style="{ width: `${p.progress.percent}%` }" />
							</span>
							<span class="text-xs font-semibold tabular-nums text-gray-700 dark:text-gray-200">{{ p.progress.percent }}%</span>
						</span>
					</NuxtLink>
				</li>
			</ul>

			<div class="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white sm:block dark:border-gray-700 dark:bg-gray-900" data-testid="project-list">
				<table class="w-full min-w-[60rem] text-sm">
					<thead class="border-b border-gray-200 bg-gray-50 text-left text-xs font-medium text-gray-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400">
						<tr>
							<th class="px-4 py-2.5">Dự án</th>
							<th class="w-32 px-3 py-2.5">Quản lý</th>
							<th class="w-28 px-3 py-2.5">Bắt đầu</th>
							<th class="w-28 px-3 py-2.5">Hạn chót</th>
							<th class="w-48 px-3 py-2.5">Tiến độ</th>
							<th class="w-32 px-3 py-2.5">Trạng thái</th>
							<th class="w-24 px-3 py-2.5 text-right"><span class="sr-only">Thao tác</span></th>
						</tr>
					</thead>
					<tbody class="divide-y divide-gray-100 dark:divide-gray-800">
						<tr v-for="(p, idx) in projects" :key="p.id" class="hover:bg-gray-50 dark:hover:bg-gray-800/40">
							<td class="px-4 py-3">
								<NuxtLink
									:to="projectLink(p.code)"
									:data-tour="idx === 0 ? 'project-card' : undefined"
									class="group flex items-start gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
									@click="handOffTour"
								>
									<span class="mt-0.5 shrink-0 rounded bg-brand-50 px-1.5 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">{{ p.code }}</span>
									<span class="min-w-0">
										<span class="block font-semibold text-gray-900 group-hover:text-brand-700 group-hover:underline dark:text-gray-100 dark:group-hover:text-brand-300">
											{{ p.name }}
											<span v-if="p.isSample" class="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">Mẫu</span>
										</span>
										<span class="block text-xs text-gray-500 dark:text-gray-400">
											{{ [p.category ? `Loại: ${p.category}` : '', p.department?.name, `${p.memberCount} thành viên`].filter(Boolean).join(' · ') }}
										</span>
									</span>
								</NuxtLink>
							</td>
							<td class="px-3 py-3">
								<span class="flex -space-x-1.5">
									<span v-for="m in p.managers.slice(0, 3)" :key="m.id" :title="m.fullName" class="rounded-full ring-2 ring-white dark:ring-gray-900">
										<CommonAppAvatar :src="m.avatarUrl" :name="m.fullName" size="xs" />
									</span>
									<span
										v-if="p.managers.length > 3"
										class="flex h-6 w-6 items-center justify-center rounded-full bg-gray-100 text-[10px] font-semibold text-gray-600 ring-2 ring-white dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-900"
									>
										+{{ p.managers.length - 3 }}
									</span>
								</span>
							</td>
							<td class="whitespace-nowrap px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300">{{ shortDate(p.startDate, today) }}</td>
							<td
								class="whitespace-nowrap px-3 py-3 tabular-nums"
								:class="p.overdue ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-gray-600 dark:text-gray-300'"
							>
								{{ shortDate(p.endDate, today) }}
							</td>
							<td class="px-3 py-3">
								<span class="flex items-center gap-2">
									<span class="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
										<span class="block h-full rounded-full bg-brand-500" :style="{ width: `${p.progress.percent}%` }" />
									</span>
									<span class="w-9 text-right text-xs font-semibold tabular-nums text-gray-800 dark:text-gray-100">{{ p.progress.percent }}%</span>
								</span>
								<span class="mt-0.5 block text-[11px] text-gray-500 dark:text-gray-400">
									{{ p.progress.taskTotal ? `${p.progress.taskDone}/${p.progress.taskTotal} việc xong` : 'Chưa có việc' }}
								</span>
							</td>
							<td class="px-3 py-3"><TaskProjectStatusBadge :project="p" /></td>
							<td class="px-3 py-3">
								<span class="flex justify-end gap-1">
									<NuxtLink
										:to="`/cong-viec/du-an/${p.code}?tab=tasks`"
										class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-gray-800 dark:hover:text-brand-300"
										title="Xem việc"
										:aria-label="`Việc của ${p.name}`"
										:data-testid="`project-tasks-${p.code}`"
									>
										<Icon name="heroicons:queue-list" class="h-4 w-4" />
									</NuxtLink>
									<NuxtLink
										:to="`/cong-viec/du-an/${p.code}?tab=overview`"
										class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-gray-800 dark:hover:text-brand-300"
										title="Tổng quan"
										:aria-label="`Tổng quan ${p.name}`"
										:data-testid="`project-overview-${p.code}`"
									>
										<Icon name="heroicons:chart-pie" class="h-4 w-4" />
									</NuxtLink>
								</span>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
		</template>
		<div v-if="projects.length < total && !loading" class="text-center">
			<CommonAppButton variant="secondary" size="sm" @click="load(true)">Tải thêm</CommonAppButton>
		</div>

		<TaskProjectFormModal v-if="showForm" :categories="categories" @close="showForm = false" @saved="onSaved" />
	</div>
</template>
