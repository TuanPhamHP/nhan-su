<script setup lang="ts">
	import TaskStatusBadge from '~/components/modules/tasks/TaskStatusBadge.vue';
	import { useTasksService } from '~/services/tasks.service';
	import type { TaskListItem, TaskReportQuery, TaskStatus } from '~/types/tasks.types';
	import { vnCalendarDate } from '~/utils/date';
	import { DUE_TONE_CLASS, dueTone, shortDate, taskErrorInfo, vnToday, statusName } from '~/utils/tasks.utils';

	/**
	 * Báo cáo công việc, cách xem Theo công việc (sửa 01/12/2026): mỗi dòng một việc của ô Được giao, như danh sách việc
	 * bên Jira. Lấy bằng `GET /task-reports/progress/tasks?metric=assigned` cùng bộ lọc với bảng Theo người, nên số dòng
	 * luôn bằng ô Được giao của dòng Tổng.
	 *
	 * Bấm tên cột để sắp xếp trên các việc đã tải; còn việc chưa tải thì nút Tải thêm ở cuối báo rõ.
	 */
	const props = defineProps<{ query: TaskReportQuery }>();
	const emit = defineEmits<{ open: [code: string] }>();

	type SortKey = 'code' | 'assignee' | 'project' | 'points' | 'status' | 'due' | 'accepted';

	const PAGE = 200;
	const STATUS_ORDER: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED'];
	const COLUMNS: Array<{ key: SortKey; label: string; class: string }> = [
		{ key: 'code', label: 'Công việc', class: 'min-w-[20rem] text-left' },
		{ key: 'assignee', label: 'Người thực hiện', class: 'w-48 text-left' },
		{ key: 'project', label: 'Dự án', class: 'w-40 text-left' },
		{ key: 'points', label: 'Điểm', class: 'w-20 text-right' },
		{ key: 'status', label: 'Trạng thái', class: 'w-36 text-left' },
		{ key: 'due', label: 'Hạn nộp', class: 'w-24 text-left' },
		{ key: 'accepted', label: 'Nghiệm thu', class: 'w-28 text-left' },
	];

	const service = useTasksService();
	const today = vnToday();
	const tasks = ref<TaskListItem[]>([]);
	const total = ref(0);
	const page = ref(1);
	const loading = ref(true);
	const loadingMore = ref(false);
	const error = ref('');
	const sort = ref<{ key: SortKey; dir: 1 | -1 } | null>(null);

	async function load(more = false) {
		if (more) loadingMore.value = true;
		else loading.value = true;
		error.value = '';
		try {
			const next = more ? page.value + 1 : 1;
			const res = await service.progressTasks({ ...props.query, metric: 'assigned', page: next, limit: PAGE });
			tasks.value = more ? [...tasks.value, ...res.data] : res.data;
			total.value = res.meta.total;
			page.value = next;
		} catch (err) {
			error.value = taskErrorInfo(err, 'Chưa tải được danh sách việc.').message;
		} finally {
			loading.value = false;
			loadingMore.value = false;
		}
	}
	watch(() => JSON.stringify(props.query), () => load(), { immediate: true });

	const acceptedDay = (t: TaskListItem) => (t.acceptedAt ? vnCalendarDate(t.acceptedAt) : '');

	/** Giá trị so sánh; trống luôn xuống cuối dù sắp tăng hay giảm. */
	function sortValue(t: TaskListItem, key: SortKey): string | number | null {
		switch (key) {
			case 'code':
				return null;
			case 'assignee':
				return t.assignee.fullName;
			case 'project':
				return t.project?.name ?? null;
			case 'points':
				return t.points;
			case 'status':
				return STATUS_ORDER.indexOf(t.status);
			case 'due':
				return t.dueDate;
			case 'accepted':
				return acceptedDay(t) || null;
		}
	}

	const rows = computed(() => {
		const s = sort.value;
		if (!s || s.key === 'code') return s?.dir === -1 ? [...tasks.value].reverse() : tasks.value;
		return [...tasks.value].sort((a, b) => {
			const x = sortValue(a, s.key);
			const y = sortValue(b, s.key);
			if (x === y) return 0;
			if (x === null) return 1;
			if (y === null) return -1;
			const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'vi');
			return cmp * s.dir;
		});
	});

	function toggleSort(key: SortKey) {
		const s = sort.value;
		if (!s || s.key !== key) sort.value = { key, dir: 1 };
		else if (s.dir === 1) sort.value = { key, dir: -1 };
		else sort.value = null;
	}
	const ariaSort = (key: SortKey) =>
		sort.value?.key === key ? (sort.value.dir === 1 ? 'ascending' : 'descending') : 'none';

	const pointSum = computed(() => tasks.value.reduce((n, t) => n + (t.points ?? 0), 0));
</script>

<template>
	<div data-testid="report-task-table">
		<div v-if="loading" class="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" aria-busy="true" />
		<p v-else-if="error" class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-300">
			{{ error }}
			<button type="button" class="ml-2 font-medium underline" @click="load()">Thử lại</button>
		</p>
		<div v-else class="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
			<table class="w-full min-w-[60rem] text-sm">
				<thead class="border-b border-gray-200 bg-gray-50 text-xs font-medium text-gray-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400">
					<tr>
						<th v-for="c in COLUMNS" :key="c.key" class="px-3 py-2.5 first:pl-4" :class="c.class" :aria-sort="ariaSort(c.key)">
							<button
								type="button"
								class="inline-flex items-center gap-1 rounded hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:text-gray-100"
								:class="sort?.key === c.key ? 'text-gray-900 dark:text-gray-100' : ''"
								:data-testid="`report-task-sort-${c.key}`"
								@click="toggleSort(c.key)"
							>
								{{ c.label }}
								<Icon
									:name="sort?.key === c.key && sort.dir === -1 ? 'heroicons:arrow-down' : 'heroicons:arrow-up'"
									class="h-3 w-3"
									:class="sort?.key === c.key ? '' : 'opacity-0'"
									aria-hidden="true"
								/>
							</button>
						</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-gray-100 dark:divide-gray-800">
					<tr v-if="!rows.length">
						<td :colspan="COLUMNS.length" class="px-4 py-8 text-center text-sm text-gray-500">Không có việc nào trong khoảng này.</td>
					</tr>
					<tr v-for="t in rows" :key="t.id" class="hover:bg-gray-50 dark:hover:bg-gray-800/40" :data-task-code="t.code">
						<td class="py-2 pl-4 pr-3">
							<button
								type="button"
								class="flex max-w-[32rem] items-baseline gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
								@click="emit('open', t.code)"
							>
								<span
									class="shrink-0 text-xs font-semibold text-brand-700 dark:text-brand-300"
									:class="{ 'line-through': t.status === 'DONE' || t.status === 'CANCELLED' }"
								>
									{{ t.code }}
								</span>
								<span class="truncate text-gray-900 hover:underline dark:text-gray-100">{{ t.title }}</span>
							</button>
						</td>
						<td class="px-3 py-2">
							<span class="flex min-w-0 items-center gap-2">
								<CommonAppAvatar :src="t.assignee.avatarUrl" :name="t.assignee.fullName" size="xs" />
								<span class="truncate text-gray-700 dark:text-gray-200">{{ t.assignee.fullName }}</span>
							</span>
						</td>
						<td class="max-w-[10rem] truncate px-3 py-2 text-gray-600 dark:text-gray-300">{{ t.project?.name ?? '—' }}</td>
						<td class="px-3 py-2 text-right">
							<span
								v-if="t.points != null"
								class="inline-block min-w-[1.5rem] rounded bg-gray-100 px-1.5 text-center text-xs font-medium tabular-nums leading-5 text-gray-700 dark:bg-gray-800 dark:text-gray-200"
							>
								{{ t.points }}
							</span>
							<span v-else class="text-gray-300 dark:text-gray-600">—</span>
						</td>
						<td class="px-3 py-2"><TaskStatusBadge :status="t.status" :label="statusName(t)" /></td>
						<td class="whitespace-nowrap px-3 py-2 tabular-nums" :class="t.dueDate ? DUE_TONE_CLASS[dueTone(t, today)] : 'text-gray-400'">
							{{ t.dueDate ? shortDate(t.dueDate, today) : 'Chưa có' }}
						</td>
						<td class="whitespace-nowrap px-3 py-2 tabular-nums text-gray-600 dark:text-gray-300">
							{{ acceptedDay(t) ? shortDate(acceptedDay(t), today) : '—' }}
						</td>
					</tr>
				</tbody>
			</table>
			<div class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 px-4 py-2.5 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
				<span data-testid="report-task-count">{{ tasks.length }} / {{ total }} việc · tổng {{ pointSum }} điểm</span>
				<CommonAppButton v-if="tasks.length < total" size="sm" variant="secondary" :loading="loadingMore" @click="load(true)">
					Tải thêm
				</CommonAppButton>
			</div>
		</div>
	</div>
</template>
