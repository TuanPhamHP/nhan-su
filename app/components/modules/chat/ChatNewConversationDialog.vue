<script setup lang="ts">
	import { useForm } from 'vee-validate';
	import EmployeePicker, { type PickablePerson } from '~/components/modules/general-request/EmployeePicker.vue';
	import { useChatService } from '~/services';

	/**
	 * Hộp thoại mở cuộc mới (UI-03): "Trò chuyện riêng" chọn một đồng nghiệp, "Tạo nhóm" đặt tên và chọn thành viên.
	 *
	 * Luật số người của nhóm (3–500, tính cả mình) để máy chủ kiểm: chọn thiếu người thì máy chủ trả
	 * `CHAT_GROUP_SIZE_INVALID` và câu lỗi hiện ngay dưới ô chọn người. Xong thì báo id cuộc cho nơi mở để chuyển tới.
	 */
	const props = defineProps<{
		mode: 'direct' | 'group';
		/** Đồng nghiệp chọn được (danh bạ, đã bỏ chính mình). */
		people: PickablePerson[];
	}>();

	const emit = defineEmits<{
		close: [];
		created: [conversationId: number];
	}>();

	interface FormValues {
		title: string;
		memberIds: number[];
	}

	const isGroup = computed(() => props.mode === 'group');

	const { handleSubmit, defineField, errors, isSubmitting, setFieldError } = useForm<FormValues>({
		initialValues: { title: '', memberIds: [] },
		validationSchema: {
			title: (v: string) => {
				if (!isGroup.value) return true;
				const t = (v ?? '').trim();
				if (!t) return 'Bạn đặt tên cho nhóm';
				if (t.length > 100) return 'Tên nhóm tối đa 100 ký tự';
				return true;
			},
			memberIds: (v: number[]) =>
				(v?.length ?? 0) > 0 || (isGroup.value ? 'Bạn chọn người vào nhóm' : 'Bạn chọn người để nhắn tin'),
		},
	});

	const [title, titleAttrs] = defineField('title');
	const [memberIds] = defineField('memberIds');
	const formError = ref<string | null>(null);

	const panelRef = ref<HTMLElement | null>(null);
	useFocusTrap(panelRef);
	useEscapeKey(
		() => emit('close'),
		() => !isSubmitting.value,
	);

	const onSubmit = handleSubmit(async values => {
		formError.value = null;
		const service = useChatService();
		try {
			if (isGroup.value) {
				const { id } = await service.createGroup({ title: values.title.trim(), memberIds: values.memberIds });
				emit('created', id);
			} else {
				const employeeId = values.memberIds[0];
				if (!employeeId) return;
				const { id } = await service.openDirect(employeeId);
				emit('created', id);
			}
		} catch (err) {
			const code = (err as { data?: { error?: { code?: string } } } | null)?.data?.error?.code;
			const message = err instanceof Error ? err.message : 'Chưa tạo được cuộc trò chuyện. Bạn thử lại sau.';
			// Lỗi về người được chọn thì hiện ngay dưới ô chọn người, để người dùng biết sửa ở đâu.
			if (code === 'CHAT_GROUP_SIZE_INVALID' || code === 'CHAT_RECIPIENT_INACTIVE' || code === 'EMPLOYEE_NOT_FOUND') {
				setFieldError('memberIds', message);
			} else {
				formError.value = message;
			}
		}
	});

	const dialogTitle = computed(() => (isGroup.value ? 'Tạo nhóm' : 'Trò chuyện riêng'));
</script>

<template>
	<Teleport to="body">
		<div
			class="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
			@click.self="!isSubmitting && emit('close')"
		>
			<form
				ref="panelRef"
				role="dialog"
				aria-modal="true"
				:aria-label="dialogTitle"
				class="flex max-h-[calc(100dvh-2rem)] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:max-w-md sm:rounded-2xl dark:bg-gray-900"
				@submit.prevent="onSubmit"
			>
				<div class="flex items-center justify-between px-5 pt-5">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">{{ dialogTitle }}</h2>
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

				<div class="flex-1 space-y-4 overflow-y-auto px-5 py-4">
					<CommonAppInput
						v-if="isGroup"
						v-model="title"
						v-bind="titleAttrs"
						label="Tên nhóm"
						placeholder="Ví dụ: Dự án CMS"
						required
						:error="errors.title"
					/>
					<EmployeePicker
						v-model="memberIds"
						:people="people"
						:single="!isGroup"
						:max="499"
						:label="isGroup ? 'Thành viên' : 'Nhắn cho'"
						placeholder="Gõ tên để tìm đồng nghiệp"
						:error="errors.memberIds"
						:hint="isGroup ? 'Nhóm cần ít nhất 3 người, tính cả bạn.' : null"
					/>
					<p v-if="formError" class="text-sm text-rose-600 dark:text-rose-400">{{ formError }}</p>
				</div>

				<div class="flex flex-col-reverse gap-2 border-t border-gray-100 px-5 py-3 sm:flex-row sm:justify-end dark:border-gray-800">
					<CommonAppButton variant="ghost" :disabled="isSubmitting" @click="emit('close')">Huỷ</CommonAppButton>
					<CommonAppButton type="submit" :loading="isSubmitting">
						{{ isGroup ? 'Tạo nhóm' : 'Nhắn tin' }}
					</CommonAppButton>
				</div>
			</form>
		</div>
	</Teleport>
</template>
