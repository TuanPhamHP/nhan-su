<script setup lang="ts">
	import type { ExpenseRequestStatus } from '~/types/expense.types';
	import { EXPENSE_STATUS_CLASS } from '~/utils/expense.utils';

	/** Nhãn trạng thái phiếu chi. Chữ là `statusLabel` của máy chủ, ở đây chỉ chọn màu theo mã. */
	const props = defineProps<{
		status: ExpenseRequestStatus;
		statusLabel: string;
	}>();

	const tone = computed(() => EXPENSE_STATUS_CLASS[props.status] ?? 'bg-gray-100 text-gray-600');
</script>

<template>
	<span class="inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium" :class="tone">
		{{ statusLabel }}
	</span>
</template>
