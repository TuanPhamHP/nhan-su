<script setup lang="ts">
	import { useForm } from 'vee-validate';
	import { toTypedSchema } from '@vee-validate/zod';
	import * as z from 'zod';
	import { useChatService } from '~/services';
	import type { ChatEraseCounts } from '~/types/chat.types';
	import { eraseNameMatches } from '~/utils/chat-task.utils';

	/**
	 * Hộp xoá tin nhắn của nhân viên đã nghỉ (F-27, lô 1C, bridge mục 2.12, quyền `chat:erase`). Hiện số tin, số file, số cuộc
	 * (`erase-preview`, không có nội dung), câu cảnh báo không hoàn tác được, bắt gõ lý do và gõ lại họ tên trước khi xoá.
	 * Mở từ hồ sơ người đã nghỉ; người còn làm thì máy chủ trả 409 `CHAT_ERASE_ACTIVE_EMPLOYEE` và câu đó hiện trong hộp.
	 */
	const props = defineProps<{ employee: { id: number; fullName: string } }>();
	const emit = defineEmits<{ close: []; erased: [result: ChatEraseCounts] }>();

	const toast = useToast();
	const preview = ref<ChatEraseCounts | null>(null);
	const previewError = ref<string | null>(null);
	const loadingPreview = ref(true);

	async function loadPreview(): Promise<void> {
		loadingPreview.value = true;
		previewError.value = null;
		try {
			preview.value = await useChatService().erasePreview(props.employee.id);
		} catch (err) {
			previewError.value = err instanceof Error ? err.message : 'Chưa đếm được tin nhắn của người này.';
		} finally {
			loadingPreview.value = false;
		}
	}
	onMounted(loadPreview);

	const nothing = computed(() => !!preview.value && preview.value.messageCount === 0 && preview.value.attachmentCount === 0);

	const schema = toTypedSchema(
		z.object({
			reason: z
				.string({ required_error: 'Bạn ghi lý do xoá' })
				.trim()
				.min(1, 'Bạn ghi lý do xoá')
				.max(500, 'Lý do tối đa 500 ký tự'),
			confirmName: z
				.string({ required_error: 'Gõ lại họ tên để xác nhận' })
				.refine(v => eraseNameMatches(v, props.employee.fullName), 'Họ tên gõ lại chưa khớp'),
		}),
	);
	const { defineField, errors, handleSubmit, isSubmitting, values } = useForm({
		validationSchema: schema,
		initialValues: { reason: '', confirmName: '' },
	});
	const [reason] = defineField('reason');
	const [confirmName] = defineField('confirmName');
	const formError = ref<string | null>(null);

	const ready = computed(
		() =>
			!!preview.value &&
			!nothing.value &&
			!!values.reason?.trim() &&
			eraseNameMatches(values.confirmName ?? '', props.employee.fullName),
	);

	const onSubmit = handleSubmit(async v => {
		formError.value = null;
		try {
			const result = await useChatService().eraseMessages(props.employee.id, v.reason.trim());
			toast.success(
				`Đã xoá ${result.messageCount} tin nhắn và ${result.attachmentCount} file của ${props.employee.fullName}.`,
			);
			emit('erased', result);
		} catch (err) {
			formError.value = err instanceof Error ? err.message : 'Chưa xoá được tin nhắn. Bạn thử lại sau.';
		}
	});

	const panelRef = ref<HTMLElement | null>(null);
	useFocusTrap(panelRef);
	useEscapeKey(
		() => emit('close'),
		() => !isSubmitting.value,
	);
</script>

<template>
	<Teleport to="body">
		<div
			class="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
			@click.self="!isSubmitting && emit('close')"
		>
			<form
				ref="panelRef"
				role="alertdialog"
				aria-modal="true"
				aria-labelledby="chat-erase-title"
				class="flex max-h-[calc(100dvh-1rem)] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:max-w-lg sm:rounded-2xl dark:bg-gray-900"
				data-chat-erase-dialog
				@submit.prevent="onSubmit"
			>
				<div class="flex items-start justify-between gap-3 px-5 pt-5">
					<div class="flex items-start gap-3">
						<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 dark:bg-red-900/30">
							<Icon name="heroicons:trash" class="h-5 w-5 text-red-600 dark:text-red-400" />
						</div>
						<div>
							<h2 id="chat-erase-title" class="text-base font-semibold text-gray-900 dark:text-white">Xoá tin nhắn</h2>
							<p class="text-sm text-gray-500 dark:text-gray-400">{{ employee.fullName }}</p>
						</div>
					</div>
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

				<div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
					<div v-if="loadingPreview" class="flex items-center gap-2 text-sm text-gray-500">
						<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />
						Đang đếm tin nhắn…
					</div>
					<div
						v-else-if="previewError"
						class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-300"
						role="alert"
						data-chat-erase-preview-error
					>
						{{ previewError }}
					</div>
					<template v-else-if="preview">
						<dl class="grid grid-cols-3 gap-2 text-center" data-chat-erase-counts>
							<div class="rounded-xl bg-gray-50 px-2 py-2 dark:bg-gray-800">
								<dt class="text-xs text-gray-500 dark:text-gray-400">Tin nhắn</dt>
								<dd class="text-lg font-semibold text-gray-900 dark:text-white" data-chat-erase-messages>{{ preview.messageCount }}</dd>
							</div>
							<div class="rounded-xl bg-gray-50 px-2 py-2 dark:bg-gray-800">
								<dt class="text-xs text-gray-500 dark:text-gray-400">File</dt>
								<dd class="text-lg font-semibold text-gray-900 dark:text-white" data-chat-erase-files>{{ preview.attachmentCount }}</dd>
							</div>
							<div class="rounded-xl bg-gray-50 px-2 py-2 dark:bg-gray-800">
								<dt class="text-xs text-gray-500 dark:text-gray-400">Cuộc trò chuyện</dt>
								<dd class="text-lg font-semibold text-gray-900 dark:text-white" data-chat-erase-conversations>
									{{ preview.conversationCount }}
								</dd>
							</div>
						</dl>

						<p v-if="nothing" class="text-sm text-gray-600 dark:text-gray-300" data-chat-erase-nothing>
							Không còn tin nhắn hay file nào của {{ employee.fullName }} để xoá.
						</p>
						<div
							v-else
							class="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100"
							data-chat-erase-warning
						>
							<p class="font-semibold">Không hoàn tác được.</p>
							<ul class="mt-1 list-disc space-y-0.5 pl-5">
								<li>Nội dung và file của mọi tin {{ employee.fullName }} đã gửi bị xoá hẳn, mọi người thấy dòng "Tin nhắn đã bị xoá".</li>
								<li>Tin của người khác trong các cuộc đó giữ nguyên.</li>
								<li>Bản sao lưu cũ vẫn còn tới khi hết hạn giữ.</li>
								<li>Không ai xem được nội dung trước khi xoá, kể cả bạn.</li>
							</ul>
						</div>

						<template v-if="!nothing">
							<div>
								<label for="chat-erase-reason" class="block text-sm font-medium text-gray-700 dark:text-gray-300">
									Lý do xoá <span class="text-red-500">*</span>
								</label>
								<textarea
									id="chat-erase-reason"
									v-model="reason"
									rows="2"
									class="mt-1 w-full resize-y rounded-lg border bg-white px-3 py-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm dark:bg-gray-800 dark:text-gray-100"
									:class="errors.reason ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600'"
									placeholder="Ví dụ: Nhân viên đã nghỉ yêu cầu xoá dữ liệu cá nhân"
									data-chat-erase-reason
								/>
								<p v-if="errors.reason" class="mt-1 text-xs text-rose-600">{{ errors.reason }}</p>
								<p v-else class="mt-1 text-xs text-gray-500">Lý do được ghi vào nhật ký hệ thống.</p>
							</div>
							<div>
								<label for="chat-erase-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300">
									Gõ lại họ tên <span class="font-semibold">{{ employee.fullName }}</span> để xác nhận
								</label>
								<input
									id="chat-erase-name"
									v-model="confirmName"
									type="text"
									autocomplete="off"
									class="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm dark:bg-gray-800 dark:text-gray-100"
									:class="errors.confirmName ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600'"
									data-chat-erase-name
								/>
								<p v-if="errors.confirmName" class="mt-1 text-xs text-rose-600">{{ errors.confirmName }}</p>
							</div>
						</template>
					</template>

					<div
						v-if="formError"
						class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-300"
						role="alert"
						data-chat-erase-error
					>
						{{ formError }}
					</div>
				</div>

				<div class="flex flex-col-reverse gap-2 border-t border-gray-100 px-5 py-3 sm:flex-row sm:justify-end dark:border-gray-800">
					<CommonAppButton variant="ghost" :disabled="isSubmitting" @click="emit('close')">Huỷ</CommonAppButton>
					<CommonAppButton
						v-if="preview && !nothing"
						type="submit"
						variant="danger"
						:loading="isSubmitting"
						:disabled="!ready"
						data-chat-erase-submit
					>
						Xoá hẳn tin nhắn
					</CommonAppButton>
				</div>
			</form>
		</div>
	</Teleport>
</template>
