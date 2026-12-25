<script setup lang="ts">
	import { useForm } from 'vee-validate';
	import ChatMemberPicker from '~/components/modules/chat/ChatMemberPicker.vue';
	import { useChatStore } from '~/stores/chat';

	/**
	 * Hộp thoại Thêm thành viên (UI-03, lô 1B). Mọi thành viên thêm được người; ô "Cho người mới xem tin cũ" (mặc định bật)
	 * chỉ hiện với trưởng, phó nhóm: thành viên thường thêm thì người mới chỉ thấy từ tin "… đã thêm … vào nhóm".
	 *
	 * Từ 25/12/2026 (mục 23.3, chỗ chốt 47, 51) dùng bộ chọn người `ChatMemberPicker`: người đã ở nhóm hiện mờ, tích sẵn, ghi
	 * "Đã ở nhóm". Mở từ nút "Thêm thành viên" trên đầu khung cuộc (cả cửa sổ chat nổi) và trong khung thông tin. Hộp tự gửi
	 * `POST /conversations/:id/members` qua store, xong thì báo `added` cho nơi mở đóng hộp.
	 */
	const props = defineProps<{
		conversationId: number;
		/** Id những người đang ở nhóm. */
		memberIds: number[];
		showHistoryOption: boolean;
	}>();

	const emit = defineEmits<{
		close: [];
		added: [];
	}>();

	const store = useChatStore();
	const toast = useToast();

	interface FormValues {
		employeeIds: number[];
		showHistory: boolean;
	}

	const { handleSubmit, defineField, errors, setFieldError, isSubmitting } = useForm<FormValues>({
		initialValues: { employeeIds: [], showHistory: true },
		validationSchema: {
			employeeIds: (v: number[]) => (v?.length ?? 0) > 0 || 'Bạn chọn người để thêm vào nhóm.',
		},
	});
	const [employeeIds] = defineField('employeeIds');
	const [showHistory] = defineField('showHistory');

	const picked = computed<number[]>({
		get: () => employeeIds.value ?? [],
		set: v => (employeeIds.value = v),
	});
	/** Nhóm tối đa 500 người (bridge mục 2.3, 2.10). */
	const room = computed(() => Math.max(0, 500 - props.memberIds.length));

	const panelRef = ref<HTMLElement | null>(null);
	useFocusTrap(panelRef, () => panelRef.value?.querySelector<HTMLElement>('[data-chat-picker-search]'));
	useEscapeKey(
		() => emit('close'),
		() => !isSubmitting.value,
	);

	const submit = handleSubmit(async values => {
		try {
			await store.addMembers(props.conversationId, {
				employeeIds: values.employeeIds,
				...(props.showHistoryOption ? { showHistory: values.showHistory } : {}),
			});
			toast.success('Đã thêm thành viên vào nhóm.');
			emit('added');
		} catch (err) {
			setFieldError('employeeIds', err instanceof Error ? err.message : 'Chưa thêm được thành viên.');
		}
	});
</script>

<template>
	<Teleport to="body">
		<div
			class="fixed inset-0 z-[75] flex items-stretch justify-center bg-black/50 sm:items-center sm:p-4"
			@click.self="!isSubmitting && emit('close')"
		>
			<form
				ref="panelRef"
				role="dialog"
				aria-modal="true"
				aria-label="Thêm thành viên"
				class="flex h-[100dvh] w-full flex-col bg-white shadow-xl sm:h-[min(720px,calc(100dvh_-_2rem))] sm:max-w-[560px] sm:rounded-2xl dark:bg-gray-900"
				data-chat-add-members
				@submit.prevent="submit"
			>
				<div class="flex items-center justify-between border-b border-gray-100 px-4 py-3 sm:px-5 dark:border-gray-800">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">Thêm thành viên</h2>
					<button
						type="button"
						class="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
						aria-label="Đóng"
						:disabled="isSubmitting"
						@click="emit('close')"
					>
						<Icon name="heroicons:x-mark" class="h-5 w-5" />
					</button>
				</div>

				<ChatMemberPicker v-model="picked" class="pt-2" :locked-ids="memberIds" :max="room" :error="errors.employeeIds" />

				<div class="border-t border-gray-100 px-4 pt-3 sm:px-5 dark:border-gray-800">
					<label v-if="showHistoryOption" class="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200" data-chat-show-history>
						<input
							v-model="showHistory"
							type="checkbox"
							class="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
						/>
						<span class="flex items-center gap-1">
							Cho người mới xem tin cũ
							<span
								class="inline-flex cursor-help text-gray-400"
								title="Bật thì người mới đọc được toàn bộ tin từ trước khi vào nhóm. Tắt thì họ chỉ thấy tin từ lúc được thêm."
								aria-label="Bật thì người mới đọc được toàn bộ tin từ trước khi vào nhóm. Tắt thì họ chỉ thấy tin từ lúc được thêm."
							>
								<Icon name="heroicons:information-circle" class="h-4 w-4" />
							</span>
						</span>
					</label>
					<p v-else class="text-xs text-gray-500 dark:text-gray-400">Người mới thấy tin từ lúc được thêm vào nhóm.</p>
				</div>
				<div class="flex items-center justify-end gap-2 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
					<CommonAppButton variant="ghost" :disabled="isSubmitting" @click="emit('close')">Huỷ</CommonAppButton>
					<CommonAppButton type="submit" :loading="isSubmitting" :disabled="!picked.length" data-chat-add-members-submit>
						Thêm vào nhóm
					</CommonAppButton>
				</div>
			</form>
		</div>
	</Teleport>
</template>
