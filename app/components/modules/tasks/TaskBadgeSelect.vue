<script setup lang="ts">
	/**
	 * Ô chọn mang dáng nhãn (trạng thái, ưu tiên) ở Danh sách và chi tiết việc: `UiSelect` cỡ `mini` nhuộm
	 * theo màu nhãn, cùng dáng `TASK_BADGE` (cao 24px, bo nhẹ, chữ giữa) với nhãn chỉ xem để cột đồng đều.
	 *
	 * Chọn lựa chọn khác chỉ báo ra ngoài (`change`), ô vẫn hiện giá trị đang có cho tới khi nơi dùng đổi
	 * `value`: đổi trạng thái có thể phải qua hộp hỏi lý do, hoặc máy chủ từ chối.
	 */
	const props = defineProps<{
		value: string;
		options: { value: string; label: string }[];
		/** Màu của nhãn, VD `STATUS_TONE[status].badge`. */
		tone: string;
		ariaLabel: string;
	}>();
	const emit = defineEmits<{ change: [value: string] }>();

	function onPick(next: string | number | undefined) {
		if (next !== undefined && String(next) !== props.value) emit('change', String(next));
	}
</script>

<template>
	<UiSelect
		:model-value="value"
		:options="options"
		size="mini"
		:tone="tone"
		:aria-label="ariaLabel"
		@update:model-value="onPick"
	/>
</template>
