<script setup lang="ts">
	/**
	 * Hộp hỏi lại trước khi làm việc không quay lại được ở màn Nhắn tin: thu hồi tin, mời ra khỏi nhóm, rời nhóm, giải tán,
	 * chuyển quyền trưởng nhóm. Nút Huỷ được chọn sẵn, vì bấm Enter theo thói quen thì không được làm mất gì.
	 */
	const props = withDefaults(
		defineProps<{
			title: string;
			message: string;
			confirmLabel: string;
			/** Việc mất dữ liệu hay mất quyền: nút xác nhận màu đỏ. */
			danger?: boolean;
			busy?: boolean;
		}>(),
		{ danger: false, busy: false },
	);

	const emit = defineEmits<{ confirm: []; cancel: [] }>();

	const cancelRef = ref<{ $el?: HTMLElement } | null>(null);
	onMounted(() => void nextTick(() => cancelRef.value?.$el?.focus()));
	useEscapeKey(
		() => emit('cancel'),
		() => !props.busy,
	);
</script>

<template>
	<Teleport to="body">
		<div class="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" @click.self="!busy && emit('cancel')">
			<div
				role="alertdialog"
				aria-modal="true"
				aria-labelledby="chat-confirm-title"
				aria-describedby="chat-confirm-desc"
				class="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-900"
				data-chat-confirm
			>
				<h3 id="chat-confirm-title" class="text-base font-semibold text-gray-900 dark:text-white">{{ title }}</h3>
				<p id="chat-confirm-desc" class="mt-1 text-sm text-gray-600 dark:text-gray-300">{{ message }}</p>
				<div class="mt-4 flex justify-end gap-2">
					<CommonAppButton ref="cancelRef" variant="ghost" :disabled="busy" @click="emit('cancel')">Huỷ</CommonAppButton>
					<CommonAppButton
						:variant="danger ? 'danger' : 'primary'"
						:loading="busy"
						data-chat-confirm-ok
						@click="emit('confirm')"
					>
						{{ confirmLabel }}
					</CommonAppButton>
				</div>
			</div>
		</div>
	</Teleport>
</template>
