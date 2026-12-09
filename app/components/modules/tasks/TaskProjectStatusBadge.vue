<script setup lang="ts">
	import type { TaskProject } from '~/types/tasks.types';
	import { TASK_BADGE } from '~/utils/tasks.utils';

	/**
	 * Nhãn trạng thái dự án (sửa 01/12/2026): Đang chạy, Tạm dừng, Hoàn thành; dự án đang chạy mà đã qua hạn chót hiện
	 * Quá hạn màu đỏ thay cho Đang chạy. Cùng khuôn với nhãn trạng thái việc (`TASK_BADGE`).
	 */
	const props = defineProps<{ project: Pick<TaskProject, 'status' | 'statusLabel' | 'overdue'> }>();

	const TONE: Record<string, { badge: string; icon: string }> = {
		OVERDUE: { badge: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:ring-rose-800', icon: 'heroicons:clock' },
		ACTIVE: {
			badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:ring-emerald-800',
			icon: 'heroicons:play-circle',
		},
		ON_HOLD: { badge: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:ring-amber-800', icon: 'heroicons:pause-circle' },
		CLOSED: { badge: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:ring-blue-800', icon: 'heroicons:check-circle' },
	};

	const key = computed(() => (props.project.overdue ? 'OVERDUE' : props.project.status));
	const label = computed(() => (props.project.overdue ? 'Quá hạn' : props.project.statusLabel));
</script>

<template>
	<span :class="[TASK_BADGE, TONE[key]?.badge]" data-testid="project-status">
		<Icon :name="TONE[key]?.icon ?? 'heroicons:play-circle'" class="h-3.5 w-3.5" aria-hidden="true" />{{ label }}
	</span>
</template>
