<script setup lang="ts">
	import TaskReportDonut from '~/components/modules/tasks/TaskReportDonut.vue';
	import type { TaskStatus } from '~/types/tasks.types';
	import { STATUS_LABELS } from '~/utils/tasks.utils';

	/**
	 * Biểu đồ tròn việc theo trạng thái ở Báo cáo công việc: các việc ở ô Được giao của dòng Tổng, chia theo trạng thái
	 * hiện tại. Bốn trạng thái là các bước nối tiếp nhau (Chưa làm → Hoàn thành) nên tô một tông xanh từ nhạt tới đậm,
	 * càng gần xong càng đậm, không dùng màu nhãn trạng thái: xanh dương cạnh tím của nhãn gần như trùng với người mù
	 * màu. Dải màu đã qua bộ kiểm bảng màu (thứ bậc, sáng và tối). Việc đã huỷ không vào vòng, ghi riêng một dòng.
	 */
	const props = defineProps<{ counts: Record<TaskStatus, number> }>();

	const { isDark } = useColorMode();

	const STAGES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const;
	// Bước 250/400/500/650 (sáng) và 600/450/300/150 (tối) của dải xanh: trên nền tối thì bước xong là sáng nhất.
	const RAMP_LIGHT = ['#86b6ef', '#3987e5', '#256abf', '#104281'];
	const RAMP_DARK = ['#184f95', '#2a78d6', '#6da7ec', '#b7d3f6'];

	const items = computed(() => {
		const ramp = isDark.value ? RAMP_DARK : RAMP_LIGHT;
		return STAGES.map((k, i) => ({ key: k, label: STATUS_LABELS[k], value: props.counts[k], color: ramp[i] as string }));
	});
	const hasTasks = computed(() => items.value.some(i => i.value > 0));
</script>

<template>
	<TaskReportDonut v-if="hasTasks" title="Việc theo trạng thái" unit="việc" :items="items" test-id="report-status-chart">
		<template #footer>
			<p v-if="counts.CANCELLED" class="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
				Đã huỷ {{ counts.CANCELLED }} việc, không tính vào vòng.
			</p>
		</template>
	</TaskReportDonut>
</template>
