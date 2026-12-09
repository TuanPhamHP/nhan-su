<script setup lang="ts">
	import type { TaskStatus } from '~/types/tasks.types';
	import { STATUS_TONE } from '~/utils/tasks.utils';

	/**
	 * Bảng nhỏ trong một thẻ tóm tắt phòng: hàng Việc và hàng Điểm theo bốn cột trạng thái, dưới cùng là thanh
	 * tỉ lệ điểm, mỗi đoạn một màu trạng thái như nhãn trên Bảng việc.
	 */
	type Key = 'todo' | 'inProgress' | 'inReview' | 'done';

	const props = defineProps<{
		load: { count: Record<Key, number>; points: Record<Key, number> };
		columns: Array<{ key: Key; label: string; title: string; status: TaskStatus }>;
	}>();

	const totalPoints = computed(() => props.columns.reduce((s, c) => s + props.load.points[c.key], 0));
	const width = (key: Key) => `${totalPoints.value ? (props.load.points[key] / totalPoints.value) * 100 : 0}%`;
</script>

<template>
	<!-- Màu trạng thái là vạch ngắn dưới nhãn, không phải chấm cạnh chữ: cột hẹp, chấm làm nhãn dính sang cột bên. -->
	<span class="mt-2 grid grid-cols-[2.25rem_repeat(4,minmax(0,1fr))] items-center gap-x-1 gap-y-0.5 text-center text-xs tabular-nums">
		<span />
		<span
			v-for="c in columns"
			:key="c.key"
			class="flex min-w-0 flex-col items-center gap-0.5 text-[11px] text-gray-500 dark:text-gray-400"
			:title="c.title"
		>
			<span class="max-w-full truncate">{{ c.label }}</span>
			<span class="h-0.5 w-4 rounded-full" :class="STATUS_TONE[c.status].dot" aria-hidden="true" />
		</span>

		<span class="text-left text-gray-500 dark:text-gray-400">Việc</span>
		<span
			v-for="c in columns"
			:key="c.key"
			class="text-sm font-semibold"
			:class="load.count[c.key] ? 'text-gray-900 dark:text-gray-100' : 'text-gray-300 dark:text-gray-600'"
			:aria-label="`${c.title}: ${load.count[c.key]} việc`"
		>
			{{ load.count[c.key] }}
		</span>

		<span class="text-left text-gray-500 dark:text-gray-400">Điểm</span>
		<span
			v-for="c in columns"
			:key="c.key"
			:class="load.points[c.key] ? 'text-gray-700 dark:text-gray-300' : 'text-gray-300 dark:text-gray-600'"
			:aria-label="`${c.title}: ${load.points[c.key]} điểm`"
		>
			{{ load.points[c.key] }}
		</span>
	</span>
	<span
		class="mt-2 flex h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
		:title="`Tổng ${totalPoints} điểm`"
		aria-hidden="true"
	>
		<span v-for="c in columns" :key="c.key" class="h-full" :class="STATUS_TONE[c.status].dot" :style="{ width: width(c.key) }" />
	</span>
</template>
