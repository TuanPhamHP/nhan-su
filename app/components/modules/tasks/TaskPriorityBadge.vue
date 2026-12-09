<script setup lang="ts">
	import type { TaskPriority } from '~/types/tasks.types';
	import { PRIORITY_LABELS, PRIORITY_TONE, TASK_BADGE } from '~/utils/tasks.utils';

	/** Ưu tiên; trên thẻ bảng việc chỉ hiện khi Cao hoặc Gấp (`onlyHigh`). `fill` như ở `TaskStatusBadge`. */
	const props = defineProps<{ priority: TaskPriority; onlyHigh?: boolean; fill?: boolean }>();

	const visible = computed(() => !props.onlyHigh || props.priority === 'HIGH' || props.priority === 'URGENT');
</script>

<template>
	<span v-if="visible" :class="[TASK_BADGE, PRIORITY_TONE[props.priority].badge, { 'w-full': props.fill }]">
		<Icon :name="PRIORITY_TONE[props.priority].icon" class="h-3.5 w-3.5" aria-hidden="true" />
		{{ PRIORITY_LABELS[props.priority] }}
	</span>
</template>
