<script setup lang="ts">
	import TaskDeptLoadGrid from '~/components/modules/tasks/TaskDeptLoadGrid.vue';
	import { useTasksService } from '~/services/tasks.service';
	import type { TaskPersonLoad, TaskStatus } from '~/types/tasks.types';
	import { formatDate } from '~/utils/date';

	/**
	 * Dải tóm tắt theo người ở đầu phạm vi Phòng (bridge mục 26). Thẻ đầu là cả phòng, sau đó mỗi người một
	 * thẻ dạng bảng nhỏ: hàng Việc và hàng Điểm, bốn cột Chưa làm, Đang làm, Chờ nghiệm thu, Xong (từ đầu
	 * tháng), thêm một thanh tỉ lệ điểm theo trạng thái để nhìn lướt ai còn nặng việc. Số quá hạn là nhãn đỏ
	 * ở góc thẻ.
	 *
	 * Bấm thẻ một người thì lọc danh sách theo người đó, bấm nhãn quá hạn thì lọc thêm việc quá hạn, bấm lại
	 * thẻ đang chọn hay bấm thẻ cả phòng thì bỏ lọc. Số do máy chủ đếm (`GET /tasks/department-summary`),
	 * không tự cộng từ danh sách đang hiện vì danh sách có thể đang lọc hoặc mới tải một trang.
	 */
	const props = defineProps<{
		departmentId: number;
		/** Người đang lọc (id dạng chuỗi như trên đường dẫn), để tô thẻ đang chọn. */
		activeAssignee?: string;
		activeOverdue?: boolean;
	}>();
	const emit = defineEmits<{ pick: [employeeId: number | null, overdue: boolean] }>();

	type Key = 'todo' | 'inProgress' | 'inReview' | 'done';
	interface Load {
		count: Record<Key, number>;
		points: Record<Key, number>;
		overdue: number;
	}

	const COLUMNS: Array<{ key: Key; label: string; title: string; status: TaskStatus }> = [
		{ key: 'todo', label: 'Chưa làm', title: 'Chưa làm', status: 'TODO' },
		{ key: 'inProgress', label: 'Đang làm', title: 'Đang làm', status: 'IN_PROGRESS' },
		{ key: 'inReview', label: 'Chờ NT', title: 'Chờ nghiệm thu', status: 'IN_REVIEW' },
		{ key: 'done', label: 'Xong', title: 'Đã nghiệm thu từ đầu tháng', status: 'DONE' },
	];

	const service = useTasksService();
	const people = ref<TaskPersonLoad[]>([]);
	const doneSince = ref('');
	const loading = ref(true);

	/**
	 * Dải này chỉ là lối tắt lọc theo người, danh sách việc bên dưới vẫn đủ. Tải hỏng thì ẩn dải đi,
	 * không hiện dòng lỗi đỏ chen giữa tiêu đề và danh sách.
	 */
	async function load() {
		loading.value = true;
		try {
			const res = await service.departmentSummary(props.departmentId);
			people.value = res.people;
			doneSince.value = res.doneSince ?? '';
		} catch {
			people.value = [];
		} finally {
			loading.value = false;
		}
	}
	watch(() => props.departmentId, load, { immediate: true });

	const ZERO: Record<Key, number> = { todo: 0, inProgress: 0, inReview: 0, done: 0 };

	function loadOf(p: TaskPersonLoad): Load {
		return {
			count: { todo: p.todo, inProgress: p.inProgress, inReview: p.inReview, done: p.done ?? 0 },
			// Máy chủ cũ chưa chia điểm theo trạng thái: dồn điểm đang mở vào Chưa làm còn hơn hiện số sai.
			points: p.points ?? { ...ZERO, todo: p.openPoints },
			overdue: p.overdue,
		};
	}

	const team = computed<Load>(() => {
		const sum: Load = { count: { ...ZERO }, points: { ...ZERO }, overdue: 0 };
		for (const p of people.value) {
			const l = loadOf(p);
			for (const c of COLUMNS) {
				sum.count[c.key] += l.count[c.key];
				sum.points[c.key] += l.points[c.key];
			}
			sum.overdue += l.overdue;
		}
		return sum;
	});

	const noFilter = computed(() => !props.activeAssignee);
	function isActive(p: TaskPersonLoad) {
		return props.activeAssignee === String(p.employee.id);
	}
	function pickPerson(p: TaskPersonLoad) {
		emit('pick', isActive(p) && !props.activeOverdue ? null : p.employee.id, false);
	}
	function pickOverdue(p: TaskPersonLoad) {
		emit('pick', isActive(p) && props.activeOverdue ? null : p.employee.id, true);
	}

	const cardClass = (active: boolean) =>
		active ? 'border-brand-500 ring-1 ring-brand-500' : 'border-gray-200 hover:border-gray-300 dark:border-gray-700 dark:hover:border-gray-600';

	defineExpose({ reload: load });
</script>

<template>
	<section aria-label="Tóm tắt theo người" data-testid="dept-summary">
		<div v-if="loading" class="flex gap-2 overflow-hidden" aria-busy="true">
			<div v-for="i in 4" :key="i" class="h-32 w-[18.5rem] shrink-0 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
		</div>
		<template v-else-if="people.length">
			<p class="mb-1.5 text-xs text-gray-500 dark:text-gray-400">
				<span class="font-medium text-gray-700 dark:text-gray-200">Theo người</span>
				<template v-if="doneSince"> · Chờ NT là chờ nghiệm thu, cột Xong tính từ {{ formatDate(doneSince, 'dd/MM') }}</template>
			</p>
			<ul class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
				<!-- Cả phòng: tổng của mọi người, bấm để bỏ lọc theo người -->
				<li class="w-[18.5rem] shrink-0 rounded-xl border bg-gray-50 transition-colors dark:bg-gray-800/60" :class="cardClass(noFilter)">
					<button
						type="button"
						class="block w-full rounded-xl px-3 py-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
						:aria-pressed="noFilter"
						aria-label="Xem việc của cả phòng"
						data-testid="dept-summary-all"
						@click="emit('pick', null, false)"
					>
						<span class="flex h-6 items-center gap-2">
							<Icon name="heroicons:user-group" class="h-5 w-5 text-gray-500 dark:text-gray-400" aria-hidden="true" />
							<span class="text-sm font-semibold text-gray-900 dark:text-gray-100">Cả phòng</span>
							<span class="text-xs text-gray-500 dark:text-gray-400">{{ people.length }} người</span>
							<span
								v-if="team.overdue"
								class="ml-auto rounded-md bg-rose-50 px-1.5 py-0.5 text-xs font-semibold text-rose-600 dark:bg-rose-900/30 dark:text-rose-400"
							>
								{{ team.overdue }} quá hạn
							</span>
						</span>
						<TaskDeptLoadGrid :load="team" :columns="COLUMNS" />
					</button>
				</li>

				<li
					v-for="p in people"
					:key="p.employee.id"
					class="relative w-[18.5rem] shrink-0 rounded-xl border bg-white transition-colors dark:bg-gray-900"
					:class="cardClass(isActive(p))"
					:data-testid="`dept-summary-${p.employee.id}`"
				>
					<button
						type="button"
						class="block w-full rounded-xl px-3 py-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
						:aria-pressed="isActive(p) && !activeOverdue"
						:aria-label="`Lọc việc của ${p.employee.fullName}`"
						data-testid="dept-summary-person"
						@click="pickPerson(p)"
					>
						<span class="flex h-6 items-center gap-2 pr-16">
							<CommonAppAvatar :src="p.employee.avatarUrl" :name="p.employee.fullName" size="xs" />
							<span class="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{{ p.employee.fullName }}</span>
						</span>
						<TaskDeptLoadGrid :load="loadOf(p)" :columns="COLUMNS" />
					</button>
					<!-- Nằm ngoài nút thẻ: nút lồng trong nút không hợp lệ -->
					<button
						v-if="p.overdue"
						type="button"
						class="absolute right-2.5 top-2.5 rounded-md px-1.5 py-0.5 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
						:class="
							isActive(p) && activeOverdue
								? 'bg-rose-600 text-white'
								: 'bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-900/30 dark:text-rose-400'
						"
						:aria-pressed="isActive(p) && activeOverdue"
						:title="`Chỉ xem việc quá hạn của ${p.employee.fullName}`"
						data-testid="dept-summary-overdue"
						@click="pickOverdue(p)"
					>
						{{ p.overdue }} quá hạn
					</button>
				</li>
			</ul>
		</template>
	</section>
</template>
