<script setup lang="ts">
	import { useAuthStore } from '~/stores/auth';

	/**
	 * Nút "Nhắn tin" (F-25) cho danh bạ, hồ sơ nhân viên, người làm trong chi tiết việc: mở trò chuyện riêng với người đó.
	 * Không hiện với chính mình. Người đã nghỉ (`status` INACTIVE) chỉ hiện khi đã có cuộc từ trước (mở lại để đọc); nơi
	 * không biết trạng thái (người làm của việc) thì cứ hiện, máy chủ trả câu lỗi nếu không mở được.
	 *
	 * `variant`: `button` nút có chữ (hồ sơ), `icon` nút tròn nhỏ (dòng danh bạ, người làm).
	 */
	const props = withDefaults(
		defineProps<{
			employee: { id: number; fullName: string; status?: string | null };
			variant?: 'button' | 'icon';
		}>(),
		{ variant: 'button' },
	);

	const authStore = useAuthStore();
	const { opening, openDirectChat, hasDirectWith } = useChatDirect();

	const isSelf = computed(() => authStore.user?.id === props.employee.id);
	const inactive = computed(() => props.employee.status === 'INACTIVE');
	/** Người đã nghỉ: có cuộc cũ không (hỏi một lần). */
	const hasOld = ref(false);

	watch(
		() => [props.employee.id, inactive.value, isSelf.value] as const,
		async ([id, off, self]) => {
			hasOld.value = false;
			if (!off || self) return;
			const found = await hasDirectWith(props.employee);
			if (id === props.employee.id) hasOld.value = found;
		},
		{ immediate: true },
	);

	const visible = computed(() => !isSelf.value && (!inactive.value || hasOld.value));
	const busy = computed(() => opening.value === props.employee.id);
	const label = computed(() => `Nhắn tin cho ${props.employee.fullName}`);
</script>

<template>
	<template v-if="visible">
		<CommonAppButton
			v-if="variant === 'button'"
			variant="outline"
			size="sm"
			:loading="busy"
			:aria-label="label"
			data-chat-direct
			:data-employee-id="employee.id"
			@click="openDirectChat(employee.id)"
		>
			<Icon name="heroicons:chat-bubble-left-right" class="h-4 w-4" />
			Nhắn tin
		</CommonAppButton>
		<button
			v-else
			type="button"
			class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-[var(--color-accent)] disabled:opacity-50 dark:text-gray-400 dark:hover:bg-gray-800"
			:title="label"
			:aria-label="label"
			:disabled="busy"
			data-chat-direct
			:data-employee-id="employee.id"
			@click.stop="openDirectChat(employee.id)"
		>
			<Icon :name="busy ? 'heroicons:arrow-path' : 'heroicons:chat-bubble-left-right'" :class="['h-4 w-4', busy ? 'animate-spin' : '']" />
		</button>
	</template>
</template>
