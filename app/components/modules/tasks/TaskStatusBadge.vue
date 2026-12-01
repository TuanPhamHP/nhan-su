<script setup lang="ts">
	import type { TaskStatus } from '~/types/tasks.types';
	import { STATUS_LABELS, STATUS_TONE, TASK_BADGE } from '~/utils/tasks.utils';

	/**
	 * Nhãn trạng thái việc; chữ lấy từ máy chủ (`statusLabel`) khi có. `fill` cho nhãn rộng bằng ô chứa,
	 * để ở Danh sách nhãn chỉ xem và ô chọn trạng thái rộng như nhau.
	 */
	const props = defineProps<{ status: TaskStatus; label?: string; fill?: boolean }>();
</script>

<template>
	<span :class="[TASK_BADGE, STATUS_TONE[props.status].badge, { 'w-full': props.fill }]">
		<Icon v-if="props.status === 'DONE'" name="heroicons:check" class="h-3 w-3" aria-hidden="true" />
		<span v-else class="h-1.5 w-1.5 shrink-0 rounded-full" :class="STATUS_TONE[props.status].dot" aria-hidden="true" />
		{{ props.label ?? STATUS_LABELS[props.status] }}
	</span>
</template>
