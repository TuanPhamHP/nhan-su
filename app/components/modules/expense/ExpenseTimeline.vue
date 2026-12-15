<script setup lang="ts">
	import type { ExpenseTimelineEntry } from '~/types/expense.types';
	import type { RequestStep } from '~/types/general-request.types';
	import { formatDateTime } from '~/utils/date';
	import { expenseTimelineGroups } from '~/utils/expense.utils';

	/**
	 * Dòng thời gian của phiếu chi, chia theo vòng (lô C, V-13). Nhãn hành động lấy nguyên `actionLabel` của máy chủ, nên
	 * dòng `AMEND` ("Sửa phiếu", kế toán sửa tài khoản) hiện như mọi dòng khác, đứng ngay trước "Nộp lại".
	 */
	const props = defineProps<{
		timeline: ExpenseTimelineEntry[];
		round: number;
		/** Các bước của vòng mới nhất, để ghi tên bước cạnh số bước. */
		steps: RequestStep[];
	}>();

	const groups = computed(() =>
		expenseTimelineGroups(props.timeline, props.round, Object.fromEntries(props.steps.map(s => [s.order, s.name]))),
	);
</script>

<template>
	<div class="space-y-5" data-testid="expense-timeline">
		<p v-if="!timeline.length" class="text-sm text-gray-500 dark:text-gray-400">Phiếu chưa gửi nên chưa có hoạt động nào.</p>
		<section v-for="group in groups" :key="group.round" class="space-y-2">
			<h4 v-if="group.heading" class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
				{{ group.heading }}
			</h4>
			<ol class="space-y-3">
				<li v-for="row in group.rows" :key="row.id" class="flex items-start gap-2.5" data-testid="expense-timeline-row">
					<span class="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full" :class="row.tone" />
					<div class="min-w-0 flex-1">
						<p class="text-sm text-gray-800 dark:text-gray-100">
							<span class="font-medium">{{ row.actionLabel }}</span>
							<span class="text-gray-500 dark:text-gray-400"> · {{ row.who }}</span>
						</p>
						<p v-if="row.stepText" class="text-xs text-gray-500 dark:text-gray-400">{{ row.stepText }}</p>
						<p v-if="row.onBehalfText" class="text-xs text-gray-500 dark:text-gray-400">{{ row.onBehalfText }}</p>
						<p v-if="row.detail" class="text-xs text-gray-600 dark:text-gray-300">{{ row.detail }}</p>
						<p
							v-if="row.note"
							class="mt-1 whitespace-pre-line break-words rounded-md bg-gray-50 px-2.5 py-1.5 text-sm text-gray-700 dark:bg-gray-800/60 dark:text-gray-200"
						>
							{{ row.note }}
						</p>
						<p class="mt-0.5 text-xs text-gray-400">{{ formatDateTime(row.createdAt) }}</p>
					</div>
				</li>
			</ol>
		</section>
	</div>
</template>
