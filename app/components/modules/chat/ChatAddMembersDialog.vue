<script setup lang="ts">
	import { useForm } from 'vee-validate';
	import EmployeePicker, { type PickablePerson } from '~/components/modules/general-request/EmployeePicker.vue';

	/**
	 * Hộp thoại Thêm thành viên (UI-03, lô 1B). Mọi thành viên thêm được người; ô "Cho người mới xem tin cũ" (mặc định bật)
	 * chỉ hiện với trưởng, phó nhóm: thành viên thường thêm thì người mới chỉ thấy từ tin "… đã thêm … vào nhóm".
	 */
	const props = defineProps<{
		/** Đồng nghiệp đang làm, đã bỏ người đang ở nhóm. */
		people: PickablePerson[];
		showHistoryOption: boolean;
		/** Số người đang ở nhóm, để báo trước khi vượt 500. */
		memberCount: number;
	}>();

	const emit = defineEmits<{
		close: [];
		submit: [payload: { employeeIds: number[]; showHistory?: boolean }, done: (error?: string) => void];
	}>();

	interface FormValues {
		employeeIds: number[];
		showHistory: boolean;
	}

	const { handleSubmit, defineField, errors, setFieldError } = useForm<FormValues>({
		initialValues: { employeeIds: [], showHistory: true },
		validationSchema: {
			employeeIds: (v: number[]) => (v?.length ?? 0) > 0 || 'Bạn chọn người để thêm vào nhóm.',
		},
	});
	const [picked] = defineField('employeeIds');
	const [showHistory] = defineField('showHistory');
	const busy = ref(false);

	const panelRef = ref<HTMLElement | null>(null);
	useFocusTrap(panelRef);
	useEscapeKey(
		() => emit('close'),
		() => !busy.value,
	);

	const submit = handleSubmit(values => {
		busy.value = true;
		emit(
			'submit',
			{ employeeIds: values.employeeIds, ...(props.showHistoryOption ? { showHistory: values.showHistory } : {}) },
			err => {
				busy.value = false;
				if (err) setFieldError('employeeIds', err);
			},
		);
	});
</script>

<template>
	<Teleport to="body">
		<div class="fixed inset-0 z-[75] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" @click.self="!busy && emit('close')">
			<form
				ref="panelRef"
				role="dialog"
				aria-modal="true"
				aria-label="Thêm thành viên"
				class="flex max-h-[calc(100dvh-2rem)] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:max-w-md sm:rounded-2xl dark:bg-gray-900"
				data-chat-add-members
				@submit.prevent="submit"
			>
				<div class="flex items-center justify-between px-5 pt-5">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">Thêm thành viên</h2>
					<button
						type="button"
						class="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
						aria-label="Đóng"
						:disabled="busy"
						@click="emit('close')"
					>
						<Icon name="heroicons:x-mark" class="h-5 w-5" />
					</button>
				</div>
				<div class="flex-1 space-y-4 overflow-y-auto px-5 py-4">
					<EmployeePicker
						v-model="picked"
						:people="people"
						:max="Math.max(1, 500 - memberCount)"
						label="Người được thêm"
						placeholder="Gõ tên để tìm đồng nghiệp"
						:error="errors.employeeIds"
					/>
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
				<div class="flex flex-col-reverse gap-2 border-t border-gray-100 px-5 py-3 sm:flex-row sm:justify-end dark:border-gray-800">
					<CommonAppButton variant="ghost" :disabled="busy" @click="emit('close')">Huỷ</CommonAppButton>
					<CommonAppButton type="submit" :loading="busy">Thêm thành viên</CommonAppButton>
				</div>
			</form>
		</div>
	</Teleport>
</template>
