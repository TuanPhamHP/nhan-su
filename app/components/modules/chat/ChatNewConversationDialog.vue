<script setup lang="ts">
	import { useForm } from 'vee-validate';
	import ChatMemberPicker from '~/components/modules/chat/ChatMemberPicker.vue';
	import { useChatService } from '~/services';
	import { useChatStore } from '~/stores/chat';
	import { CHAT_GROUP_AVATAR_ACCEPT, checkChatGroupAvatar } from '~/utils/chat.utils';

	/**
	 * Hộp thoại tạo nhóm (UI-03). Trò chuyện riêng không qua hộp thoại này: màn Nhắn tin có mục "Đồng nghiệp", bấm một người
	 * là nhắn riêng (thiết kế `20-chat.md` mục 22, chỗ chốt 43).
	 *
	 * Từ 25/12/2026 (mục 23.3, chỗ chốt 47, 51): hàng đầu là ô ảnh nhóm (tuỳ chọn) và ô tên nhóm, dưới là bộ chọn người
	 * `ChatMemberPicker`. Nút "Tạo nhóm với {tên}" ở đầu trò chuyện riêng mở hộp thoại này với người kia chọn sẵn
	 * (`preselectedIds`). Hộp rộng 560 px, cao `min(720px, 100dvh - 2rem)`; điện thoại toàn màn hình.
	 *
	 * Nút "Tạo nhóm" bật khi có tên và từ 2 người (nhóm từ 3 người, tính cả mình); máy chủ vẫn kiểm và trả
	 * `CHAT_GROUP_SIZE_INVALID`, câu lỗi hiện ngay dưới hàng người đã chọn. Tạo xong mà có ảnh thì gửi ảnh bằng
	 * `POST /conversations/:id/avatar`; ảnh lỗi chỉ báo toast, nhóm vẫn được tạo và vẫn mở. Xong thì báo id cuộc cho nơi mở.
	 */
	const props = withDefaults(
		defineProps<{
			/** Người chọn sẵn ("Tạo nhóm với…" ở trò chuyện riêng). */
			preselectedIds?: number[];
		}>(),
		{ preselectedIds: () => [] },
	);

	const emit = defineEmits<{
		close: [];
		created: [conversationId: number];
	}>();

	const toast = useToast();
	const chat = useChatStore();

	interface FormValues {
		title: string;
		memberIds: number[];
	}

	const { handleSubmit, defineField, errors, isSubmitting, setFieldError } = useForm<FormValues>({
		initialValues: { title: '', memberIds: [...props.preselectedIds] },
		validationSchema: {
			title: (v: string) => {
				const t = (v ?? '').trim();
				if (!t) return 'Bạn đặt tên cho nhóm';
				if (t.length > 100) return 'Tên nhóm tối đa 100 ký tự';
				return true;
			},
			memberIds: (v: number[]) => (v?.length ?? 0) >= 2 || 'Nhóm cần ít nhất 3 người, tính cả bạn.',
		},
	});

	const [title, titleAttrs] = defineField('title');
	const [memberIds] = defineField('memberIds');
	const formError = ref<string | null>(null);

	const picked = computed<number[]>({
		get: () => memberIds.value ?? [],
		set: v => (memberIds.value = v),
	});
	const canCreate = computed(() => !!(title.value ?? '').trim() && picked.value.length >= 2);

	// ─── Ảnh nhóm (tuỳ chọn) ─────────────────────────────────────────────────
	const avatarPicker = ref<{ openPicker: () => void } | null>(null);
	const avatarFile = ref<File | null>(null);
	const avatarPreview = ref<string | null>(null);
	const avatarError = ref<string | null>(null);

	function clearAvatar(): void {
		if (avatarPreview.value) URL.revokeObjectURL(avatarPreview.value);
		avatarPreview.value = null;
		avatarFile.value = null;
	}

	/** Kiểm loại, cỡ ảnh ở máy trước khi gửi (JPG, PNG, tối đa 2 MB), rồi xem trước tròn. */
	function onAvatarPicked(value: File | File[] | null): void {
		const file = Array.isArray(value) ? value[0] : value;
		if (!file) return;
		const problem = checkChatGroupAvatar(file);
		if (problem) {
			avatarError.value = problem;
			return;
		}
		avatarError.value = null;
		clearAvatar();
		avatarFile.value = file;
		avatarPreview.value = URL.createObjectURL(file);
	}

	onBeforeUnmount(clearAvatar);

	// ─── Hộp thoại ───────────────────────────────────────────────────────────
	const panelRef = ref<HTMLElement | null>(null);
	useFocusTrap(panelRef, () => panelRef.value?.querySelector<HTMLElement>('#chat-group-title'));
	useEscapeKey(
		() => emit('close'),
		() => !isSubmitting.value,
	);

	const onSubmit = handleSubmit(async values => {
		if (!canCreate.value) return;
		formError.value = null;
		let id: number;
		try {
			({ id } = await useChatService().createGroup({ title: values.title.trim(), memberIds: values.memberIds }));
		} catch (err) {
			const code = (err as { data?: { error?: { code?: string } } } | null)?.data?.error?.code;
			const message = err instanceof Error ? err.message : 'Chưa tạo được nhóm. Bạn thử lại sau.';
			// Lỗi về người được chọn thì hiện ngay dưới hàng người đã chọn, để người dùng biết sửa ở đâu.
			if (code === 'CHAT_GROUP_SIZE_INVALID' || code === 'CHAT_RECIPIENT_INACTIVE' || code === 'EMPLOYEE_NOT_FOUND') {
				setFieldError('memberIds', message);
			} else {
				formError.value = message;
			}
			return;
		}
		if (avatarFile.value) {
			try {
				await chat.setGroupAvatar(id, avatarFile.value);
			} catch {
				toast.warning('Đã tạo nhóm nhưng chưa đặt được ảnh.');
			}
		}
		emit('created', id);
	});
</script>

<template>
	<Teleport to="body">
		<div
			class="fixed inset-0 z-[60] flex items-stretch justify-center bg-black/50 sm:items-center sm:p-4"
			@click.self="!isSubmitting && emit('close')"
		>
			<form
				ref="panelRef"
				role="dialog"
				aria-modal="true"
				aria-label="Tạo nhóm"
				class="flex h-[100dvh] w-full flex-col bg-white shadow-xl sm:h-[min(720px,calc(100dvh_-_2rem))] sm:max-w-[560px] sm:rounded-2xl dark:bg-gray-900"
				data-chat-new-group
				@submit.prevent="onSubmit"
			>
				<div class="flex items-center justify-between border-b border-gray-100 px-4 py-3 sm:px-5 dark:border-gray-800">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">Tạo nhóm</h2>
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

				<!-- Ảnh nhóm và tên nhóm. -->
				<div class="flex items-start gap-3 px-4 pt-3 pb-2 sm:px-5">
					<div class="relative shrink-0">
						<button
							type="button"
							class="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full border border-dashed border-gray-300 bg-gray-50 text-gray-500 transition hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] dark:border-gray-600 dark:bg-gray-800 dark:text-gray-400"
							:title="avatarPreview ? 'Đổi ảnh nhóm' : 'Chọn ảnh nhóm'"
							:aria-label="avatarPreview ? 'Đổi ảnh nhóm' : 'Chọn ảnh nhóm'"
							:disabled="isSubmitting"
							data-chat-group-avatar
							@click="avatarPicker?.openPicker()"
						>
							<img v-if="avatarPreview" :src="avatarPreview" alt="Ảnh nhóm" class="h-full w-full object-cover" data-chat-group-avatar-preview />
							<Icon v-else name="heroicons:camera" class="h-5 w-5" />
						</button>
						<button
							v-if="avatarPreview"
							type="button"
							class="absolute -top-1 -right-1 rounded-full bg-black/60 p-0.5 text-white hover:bg-black/80"
							aria-label="Bỏ ảnh nhóm"
							title="Bỏ ảnh nhóm"
							:disabled="isSubmitting"
							@click="clearAvatar"
						>
							<Icon name="heroicons:x-mark" class="h-3 w-3" />
						</button>
					</div>
					<UiFileDropzone
						ref="avatarPicker"
						:model-value="null"
						:zone="false"
						:validate="false"
						:accept="CHAT_GROUP_AVATAR_ACCEPT"
						@update:model-value="onAvatarPicked"
					/>
					<div class="min-w-0 flex-1">
						<label for="chat-group-title" class="sr-only">Tên nhóm</label>
						<CommonAppInput
							id="chat-group-title"
							v-model="title"
							v-bind="titleAttrs"
							placeholder="Tên nhóm"
							:error="errors.title"
						/>
						<p v-if="avatarError" class="mt-1 text-xs text-rose-600 dark:text-rose-400" data-chat-group-avatar-error>
							{{ avatarError }}
						</p>
					</div>
				</div>

				<ChatMemberPicker v-model="picked" :max="499" :error="errors.memberIds" />

				<p v-if="formError" class="px-4 pt-2 text-sm text-rose-600 sm:px-5 dark:text-rose-400">{{ formError }}</p>

				<div
					class="flex items-center gap-2 border-t border-gray-100 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 dark:border-gray-800"
				>
					<p class="min-w-0 flex-1 text-xs text-gray-500 dark:text-gray-400">
						<template v-if="picked.length < 2">Nhóm cần ít nhất 3 người, tính cả bạn.</template>
					</p>
					<CommonAppButton variant="ghost" :disabled="isSubmitting" @click="emit('close')">Huỷ</CommonAppButton>
					<CommonAppButton type="submit" :loading="isSubmitting" :disabled="!canCreate" data-chat-create-group>Tạo nhóm</CommonAppButton>
				</div>
			</form>
		</div>
	</Teleport>
</template>
