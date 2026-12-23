<script setup lang="ts">
	import TaskPhaseFormModal from '~/components/modules/tasks/TaskPhaseFormModal.vue';
	import { useTasksService } from '~/services/tasks.service';
	import type { TaskGroup, TaskPhaseState, TaskProjectDetail } from '~/types/tasks.types';
	import { TASK_BADGE, shortDate, taskErrorInfo, vnToday } from '~/utils/tasks.utils';

	/**
	 * Thẻ Giai đoạn của một dự án (sửa 01/12/2026, trước là phần Nhóm việc trong Cài đặt): thẻ tóm tắt tổng trọng số,
	 * thời gian dự án, số giai đoạn, tiến độ dự án; bảng giai đoạn với trọng số, thời gian, tiến độ theo điểm, trạng thái
	 * máy chủ tự suy. Bấm tên giai đoạn sang thẻ Việc của dự án, lọc sẵn giai đoạn đó (cùng trang, từ 23/12/2026).
	 *
	 * Quản lý dự án (và ADMIN) thêm, sửa, kéo đổi thứ tự, cất giai đoạn. Không xoá: giai đoạn đã có việc thì cất để giữ
	 * lịch sử, việc cũ vẫn mang giai đoạn đó nhưng không chọn được cho việc mới.
	 */
	const props = withDefaults(defineProps<{ project: TaskProjectDetail; readOnly?: boolean }>(), { readOnly: false });
	const emit = defineEmits<{ changed: [] }>();

	const service = useTasksService();
	const toast = useToast();
	const today = vnToday();

	const canManage = computed(() => props.project.canManage && !props.readOnly);

	const phases = ref<TaskGroup[]>([]);
	const loading = ref(true);
	const loadError = ref('');
	async function load() {
		loadError.value = '';
		try {
			phases.value = await service.listGroups(props.project.id);
		} catch (err) {
			loadError.value = taskErrorInfo(err, 'Chưa tải được giai đoạn.').message;
		} finally {
			loading.value = false;
		}
	}
	onMounted(load);

	const active = computed(() => phases.value.filter(g => !g.archived).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id));
	const archived = computed(() => phases.value.filter(g => g.archived));
	const totalWeight = computed(() => active.value.reduce((s, g) => s + (g.weight ?? 0), 0));
	const weightNote = computed(() => {
		const t = totalWeight.value;
		if (!active.value.length) return null;
		if (t === 100) return { text: 'Đã cân đối', tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' };
		if (t === 0) return { text: 'Chưa đặt trọng số', tone: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300' };
		return t < 100
			? { text: `Còn thiếu ${100 - t}%`, tone: 'bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300' }
			: { text: `Vượt ${t - 100}%`, tone: 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300' };
	});
	const projectRange = computed(() => {
		const p = props.project;
		return p.startDate || p.endDate ? `${shortDate(p.startDate, today)} – ${shortDate(p.endDate, today)}` : 'Chưa đặt';
	});

	const STATE_TONE: Record<TaskPhaseState, string> = {
		NOT_STARTED: 'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-600',
		IN_PROGRESS: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:ring-blue-800',
		DONE: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:ring-emerald-800',
		OVERDUE: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:ring-rose-800',
	};

	/**
	 * Thẻ Việc của chính trang dự án, lọc sẵn giai đoạn (bridge mục 22.2, 37.5); Quay lại về thẻ Giai đoạn. Ghi thẳng
	 * `tab=tasks` để middleware của trang khỏi chuyển hướng (chuyển hướng thay bước lịch sử, Quay lại sẽ mất thẻ Giai đoạn).
	 */
	const tasksLink = (g: TaskGroup) => ({
		path: `/cong-viec/du-an/${props.project.code}`,
		query: { tab: 'tasks', taskGroup: String(g.id) },
	});
	const range = (g: TaskGroup) => (g.startDate || g.endDate ? `${shortDate(g.startDate, today)} → ${shortDate(g.endDate, today)}` : '—');

	// ─── Thêm, sửa, cất ──────────────────────────────────────────────────────
	const editing = ref<TaskGroup | null>(null);
	const showForm = ref(false);
	function openForm(g: TaskGroup | null) {
		editing.value = g;
		showForm.value = true;
	}
	const otherWeight = computed(() => active.value.filter(g => g.id !== editing.value?.id).reduce((s, g) => s + (g.weight ?? 0), 0));
	async function onSaved() {
		showForm.value = false;
		await load();
		emit('changed');
	}

	async function setArchived(g: TaskGroup, archived: boolean) {
		try {
			await service.updateGroup(props.project.id, g.id, { archived });
			toast.success(archived ? `Đã cất giai đoạn ${g.name}` : `Đã lấy lại giai đoạn ${g.name}`);
			await load();
			emit('changed');
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		}
	}

	// ─── Kéo đổi thứ tự ──────────────────────────────────────────────────────
	const listRef = ref<HTMLElement | null>(null);
	useSortableList(listRef, {
		group: 'project-phases',
		handle: '[data-drag-handle]',
		disabled: () => !canManage.value,
		onDrop: e => reorder(e.id, e.newIndex),
	});

	/** Đặt lại thứ tự 1, 2, 3… và chỉ gửi giai đoạn đổi chỗ; máy chủ từ chối thì tải lại cho đúng. */
	async function reorder(id: number, newIndex: number) {
		const list = [...active.value];
		const from = list.findIndex(g => g.id === id);
		if (from < 0 || from === newIndex) return;
		const [moved] = list.splice(from, 1);
		if (!moved) return;
		list.splice(newIndex, 0, moved);
		const changes = list.map((g, i) => ({ g, order: i + 1 })).filter(x => x.g.sortOrder !== x.order);
		phases.value = phases.value.map(g => {
			const c = changes.find(x => x.g.id === g.id);
			return c ? { ...g, sortOrder: c.order } : g;
		});
		try {
			await Promise.all(changes.map(c => service.updateGroup(props.project.id, c.g.id, { sortOrder: c.order })));
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
			await load();
		}
	}
</script>

<template>
	<div class="space-y-4" data-testid="project-phases">
		<!-- Thẻ tóm tắt -->
		<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
			<div class="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
				<p class="text-sm text-gray-500 dark:text-gray-400">Tổng trọng số</p>
				<p class="mt-1 flex flex-wrap items-center gap-2">
					<span class="text-2xl font-bold tabular-nums" :class="totalWeight === 100 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-900 dark:text-gray-100'">
						{{ totalWeight }}<span class="text-base font-medium text-gray-400"> / 100%</span>
					</span>
					<span v-if="weightNote" class="rounded-full px-2 py-0.5 text-xs font-medium" :class="weightNote.tone">{{ weightNote.text }}</span>
				</p>
			</div>
			<div class="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
				<p class="text-sm text-gray-500 dark:text-gray-400">Thời gian dự án</p>
				<p class="mt-1 text-lg font-bold tabular-nums" :class="project.overdue ? 'text-rose-600 dark:text-rose-400' : 'text-gray-900 dark:text-gray-100'">{{ projectRange }}</p>
			</div>
			<div class="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
				<p class="text-sm text-gray-500 dark:text-gray-400">Số giai đoạn</p>
				<p class="mt-1 text-2xl font-bold tabular-nums text-gray-900 dark:text-gray-100">{{ active.length }}</p>
			</div>
			<div class="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
				<p class="text-sm text-gray-500 dark:text-gray-400">Tiến độ dự án</p>
				<p class="mt-1 flex items-center gap-3">
					<span class="text-2xl font-bold tabular-nums text-gray-900 dark:text-gray-100">{{ project.progress.percent }}%</span>
					<span class="h-2 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
						<span class="block h-full rounded-full bg-brand-500" :style="{ width: `${project.progress.percent}%` }" />
					</span>
				</p>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<p class="min-w-0 flex-1 text-sm text-gray-600 dark:text-gray-300">
				Tiến độ dự án là trung bình tiến độ các giai đoạn theo trọng số; tiến độ giai đoạn tính theo điểm việc đã xong, việc
				chưa có điểm tính 1.
			</p>
			<CommonAppButton v-if="canManage" size="sm" data-testid="phase-add" @click="openForm(null)">
				<Icon name="heroicons:plus" class="mr-1 h-4 w-4" />Thêm giai đoạn
			</CommonAppButton>
		</div>

		<div v-if="loading" class="h-40 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" aria-busy="true" />
		<p v-else-if="loadError" class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-300">
			{{ loadError }}
			<button type="button" class="ml-2 font-medium underline" @click="load()">Thử lại</button>
		</p>
		<div
			v-else-if="!active.length"
			class="rounded-xl border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400"
		>
			<p class="font-medium text-gray-700 dark:text-gray-200">Dự án chưa chia giai đoạn</p>
			<p class="mt-1">Chia dự án thành các chặng (Khảo sát, Phát triển, Nghiệm thu…) có thời gian và trọng số để theo dõi tiến độ.</p>
		</div>
		<div v-else class="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
			<table class="w-full min-w-[52rem] text-sm">
				<thead class="border-b border-gray-200 bg-gray-50 text-left text-xs font-medium text-gray-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400">
					<tr>
						<th class="w-8 py-2.5 pl-3"><span class="sr-only">Kéo để đổi thứ tự</span></th>
						<th class="w-10 px-2 py-2.5">STT</th>
						<th class="px-3 py-2.5">Tên giai đoạn</th>
						<th class="w-24 px-3 py-2.5 text-right">Trọng số</th>
						<th class="w-48 px-3 py-2.5">Thời gian</th>
						<th class="w-48 px-3 py-2.5">Tiến độ</th>
						<th class="w-36 px-3 py-2.5">Trạng thái</th>
						<th class="w-28 px-3 py-2.5"><span class="sr-only">Thao tác</span></th>
					</tr>
				</thead>
				<tbody ref="listRef" data-sortable-zone="phases" class="divide-y divide-gray-100 dark:divide-gray-800">
					<tr v-for="(g, i) in active" :key="g.id" :data-sortable-id="g.id" class="bg-white hover:bg-gray-50 dark:bg-gray-900 dark:hover:bg-gray-800/40">
						<td class="py-3 pl-3">
							<button
								v-if="canManage"
								type="button"
								data-drag-handle
								class="cursor-grab rounded p-0.5 text-gray-300 hover:text-gray-600 active:cursor-grabbing dark:text-gray-600 dark:hover:text-gray-300"
								:aria-label="`Kéo để đổi thứ tự ${g.name}`"
							>
								<Icon name="heroicons:bars-3" class="h-4 w-4" />
							</button>
						</td>
						<td class="px-2 py-3 tabular-nums text-gray-500">{{ i + 1 }}</td>
						<td class="px-3 py-3">
							<NuxtLink
								:to="tasksLink(g)"
								class="font-semibold text-gray-900 hover:text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-gray-100 dark:hover:text-brand-300"
							>
								{{ g.name }}
							</NuxtLink>
						</td>
						<td class="px-3 py-3 text-right">
							<span v-if="g.weight != null" class="rounded-md bg-gray-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-gray-700 dark:bg-gray-800 dark:text-gray-200">{{ g.weight }}%</span>
							<span v-else class="text-gray-300 dark:text-gray-600">—</span>
						</td>
						<td class="whitespace-nowrap px-3 py-3 tabular-nums" :class="g.state === 'OVERDUE' ? 'text-rose-600 dark:text-rose-400' : 'text-gray-600 dark:text-gray-300'">
							{{ range(g) }}
						</td>
						<td class="px-3 py-3">
							<span class="flex items-center gap-2">
								<span class="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
									<span class="block h-full rounded-full bg-brand-500" :style="{ width: `${g.percent}%` }" />
								</span>
								<span class="w-9 text-right text-xs font-semibold tabular-nums text-gray-800 dark:text-gray-100">{{ g.percent }}%</span>
							</span>
							<span class="mt-0.5 block text-[11px] text-gray-500 dark:text-gray-400">
								{{ g.taskCount ? `${g.doneCount}/${g.taskCount} việc xong · ${g.points} điểm` : 'Chưa có việc' }}
							</span>
						</td>
						<td class="px-3 py-3">
							<span :class="[TASK_BADGE, STATE_TONE[g.state]]">{{ g.stateLabel }}</span>
						</td>
						<td class="px-3 py-3">
							<span class="flex justify-end gap-1">
								<NuxtLink
									:to="tasksLink(g)"
									class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-brand-700 dark:hover:bg-gray-800 dark:hover:text-brand-300"
									title="Xem việc"
									:aria-label="`Xem việc của ${g.name}`"
								>
									<Icon name="heroicons:view-columns" class="h-4 w-4" />
								</NuxtLink>
								<template v-if="canManage">
									<button
										type="button"
										class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"
										title="Sửa"
										:aria-label="`Sửa ${g.name}`"
										:data-testid="`phase-edit-${g.id}`"
										@click="openForm(g)"
									>
										<Icon name="heroicons:pencil-square" class="h-4 w-4" />
									</button>
									<button
										type="button"
										class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"
										title="Cất: việc cũ giữ giai đoạn, không chọn được cho việc mới"
										:aria-label="`Cất ${g.name}`"
										:data-testid="`phase-archive-${g.id}`"
										@click="setArchived(g, true)"
									>
										<Icon name="heroicons:archive-box" class="h-4 w-4" />
									</button>
								</template>
							</span>
						</td>
					</tr>
				</tbody>
			</table>
		</div>
		<p v-if="canManage && active.length > 1" class="text-xs text-gray-500 dark:text-gray-400">Kéo biểu tượng ☰ để đổi thứ tự giai đoạn.</p>

		<details v-if="archived.length" class="rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
			<summary class="cursor-pointer px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-200">Giai đoạn đã cất ({{ archived.length }})</summary>
			<ul class="divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-800 dark:border-gray-800">
				<li v-for="g in archived" :key="g.id" class="flex items-center gap-2 px-4 py-2 text-sm">
					<span class="min-w-0 flex-1 truncate text-gray-500">{{ g.name }}</span>
					<span class="text-xs text-gray-500">{{ g.doneCount }}/{{ g.taskCount }} việc xong</span>
					<button v-if="canManage" type="button" class="text-xs font-medium text-brand-600 hover:underline dark:text-brand-400" @click="setArchived(g, false)">Lấy lại</button>
				</li>
			</ul>
		</details>

		<TaskPhaseFormModal
			v-if="showForm"
			:project-id="project.id"
			:phase="editing"
			:other-weight="otherWeight"
			:project-start="project.startDate"
			:project-end="project.endDate"
			@close="showForm = false"
			@saved="onSaved"
		/>
	</div>
</template>
