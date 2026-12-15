<script setup lang="ts">
	import type { ExpenseAttachment } from '~/types/expense.types';
	import { fileSizeText } from '~/utils/general-request.utils';

	/**
	 * Một chứng từ trên biểu mẫu phiếu chi: tên, cỡ, nút Xem, ô chuyển sang dòng khác hay thành chứng từ chung, nút Gỡ.
	 * Gọi máy chủ là việc của biểu mẫu; ô này chỉ phát sự kiện để biểu mẫu giữ một chỗ xử lý lỗi.
	 */
	const props = defineProps<{
		attachment: ExpenseAttachment;
		/** Lựa chọn "Gắn vào": `0` là chứng từ chung, còn lại là id dòng đã lưu. */
		placeOptions: { value: number; label: string }[];
		/** Câu phụ khi chứng từ đang gắn với dòng vừa bị bỏ trên biểu mẫu. */
		warning?: string | null;
		busy?: boolean;
	}>();

	const emit = defineEmits<{ open: []; move: [lineId: number | null]; remove: [] }>();

	const current = computed(() => props.attachment.lineId ?? 0);

	/** Chứng từ của dòng vừa bỏ trên biểu mẫu: dòng đó không còn trong danh sách, vẫn ghi tên để ô không trống. */
	const options = computed(() =>
		props.placeOptions.some(o => o.value === current.value)
			? props.placeOptions
			: [{ value: current.value, label: 'Dòng đã bỏ' }, ...props.placeOptions],
	);

	function onMove(value: string | number | undefined) {
		const next = Number(value ?? 0);
		if (next === current.value) return;
		emit('move', next === 0 ? null : next);
	}
</script>

<template>
	<li
		class="flex flex-col gap-2 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-800 sm:flex-row sm:items-center sm:justify-between"
		data-testid="expense-attachment"
	>
		<div class="flex min-w-0 items-center gap-2">
			<Icon
				:name="attachment.mimeType === 'application/pdf' ? 'heroicons:document-text' : 'heroicons:photo'"
				class="h-4 w-4 flex-shrink-0 text-gray-400"
			/>
			<div class="min-w-0">
				<p class="truncate text-sm font-medium text-gray-900 dark:text-white" :title="attachment.fileName">{{ attachment.fileName }}</p>
				<p class="text-xs text-gray-500 dark:text-gray-400">{{ fileSizeText(attachment.size) }}</p>
				<p v-if="warning" class="text-xs text-amber-700 dark:text-amber-300">{{ warning }}</p>
			</div>
		</div>
		<div class="flex items-center gap-1.5">
			<div class="min-w-0 flex-1 sm:w-48 sm:flex-none">
				<UiSelect
					:model-value="current"
					:options="options"
					size="sm"
					:disabled="busy"
					:aria-label="`Gắn chứng từ ${attachment.fileName} vào`"
					@update:model-value="onMove"
				/>
			</div>
			<button
				type="button"
				class="rounded-md px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-700"
				:disabled="busy"
				@click="emit('open')"
			>
				Xem
			</button>
			<button
				type="button"
				class="rounded-md px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-400 dark:hover:bg-rose-900/20"
				:disabled="busy"
				@click="emit('remove')"
			>
				Gỡ
			</button>
		</div>
	</li>
</template>
