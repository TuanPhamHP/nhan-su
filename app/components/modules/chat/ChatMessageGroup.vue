<script setup lang="ts">
	import ChatMessageItem from '~/components/modules/chat/ChatMessageItem.vue';
	import type { ChatAttachment, ChatMessageView, ChatReactionKey } from '~/types/chat.types';
	import { messageActions, type ChatConversationContext } from '~/utils/chat-permissions.utils';
	import { formatChatClock, type ChatSeenInfo } from '~/utils/chat.utils';

	/**
	 * Một khối tin liền nhau của cùng một người (ghép ở `groupMessages`): một ảnh, một tên, giờ dưới tin cuối, như Zalo.
	 * Tin của mình nằm bên phải, không ảnh không tên. Tin đang gửi mờ đi; tin gửi lỗi có nút Gửi lại và Bỏ. Khối chứa tin cuối
	 * của cuộc mà là tin của mình thì hiện "Đã xem" dưới giờ (lô 1B).
	 */
	const props = defineProps<{
		messages: ChatMessageView[];
		mine: boolean;
		senderName: string;
		/** Ảnh người gửi lấy từ danh bạ theo `sender.id`; `null` thì hiện chữ cái đầu. */
		avatarUrl: string | null;
		/** Nhóm thì hiện tên người gửi trên khối; trò chuyện riêng thì không cần. */
		showName: boolean;
		myId: number | null;
		ctx: ChatConversationContext;
		names: Map<number, string>;
		highlightSeq: number | null;
		/** "Đã xem" dưới tin cuối của khối (chỉ khối cuối của cuộc, tin của mình). */
		seen: ChatSeenInfo | null;
	}>();

	const emit = defineEmits<{
		retry: [clientMessageId: string];
		discard: [clientMessageId: string];
		menu: [message: ChatMessageView, anchor: DOMRect, mode: 'menu' | 'react'];
		reply: [message: ChatMessageView];
		react: [message: ChatMessageView, key: ChatReactionKey | null];
		open: [message: ChatMessageView, attachment: ChatAttachment];
		jump: [seq: number];
	}>();

	const last = computed(() => props.messages[props.messages.length - 1]);
	const failed = computed(() => props.messages.filter(m => m.localState === 'failed'));
	const sending = computed(() => props.messages.some(m => m.localState === 'sending'));

	/** Tính lại mỗi phút: quá 24 giờ thì nút Sửa, Thu hồi biến mất. */
	const now = ref(new Date());
	let clock: ReturnType<typeof setInterval> | null = null;
	onMounted(() => (clock = setInterval(() => (now.value = new Date()), 60_000)));
	onBeforeUnmount(() => {
		if (clock) clearInterval(clock);
	});

	const actionsById = computed(() => {
		const map = new Map<string, ReturnType<typeof messageActions>>();
		for (const m of props.messages) map.set(keyOf(m), messageActions(m, props.ctx, now.value));
		return map;
	});

	function keyOf(m: ChatMessageView): string {
		return m.clientMessageId && m.localState ? `c-${m.clientMessageId}` : `m-${m.id}`;
	}

	function interactive(m: ChatMessageView): boolean {
		const a = actionsById.value.get(keyOf(m));
		return !!a && Object.values(a).some(Boolean);
	}
</script>

<template>
	<div :class="['flex w-full gap-2', mine ? 'justify-end' : 'justify-start']" data-chat-group>
		<CommonAppAvatar v-if="!mine" :src="avatarUrl" :name="senderName" size="sm" class="mt-auto" />

		<div :class="['flex min-w-0 max-w-[85%] flex-col gap-1 sm:max-w-[75%]', mine ? 'items-end' : 'items-start']">
			<p v-if="showName && !mine" class="px-1 text-[11px] font-medium text-gray-500 dark:text-gray-400">
				{{ senderName }}
			</p>

			<ChatMessageItem
				v-for="m in messages"
				:key="keyOf(m)"
				:message="m"
				:mine="mine"
				:my-id="myId"
				:interactive="interactive(m)"
				:can-react="!!actionsById.get(keyOf(m))?.react"
				:can-reply="!!actionsById.get(keyOf(m))?.reply"
				:names="names"
				:highlighted="highlightSeq != null && !m.localState && m.seq === highlightSeq"
				@menu="(msg, rect, mode) => emit('menu', msg, rect, mode)"
				@reply="msg => emit('reply', msg)"
				@react="(msg, key) => emit('react', msg, key)"
				@open="(msg, a) => emit('open', msg, a)"
				@jump="seq => emit('jump', seq)"
			/>

			<div v-if="failed.length" class="flex flex-wrap items-center justify-end gap-x-2 px-1 text-[11px]">
				<span class="text-red-600 dark:text-red-400">{{ failed[0]?.localError || 'Chưa gửi được tin.' }}</span>
				<template v-for="m in failed" :key="m.clientMessageId">
					<button
						type="button"
						class="font-semibold text-[var(--color-accent)] hover:underline"
						@click="m.clientMessageId && emit('retry', m.clientMessageId)"
					>
						Gửi lại
					</button>
					<button
						type="button"
						class="text-gray-500 hover:underline dark:text-gray-400"
						@click="m.clientMessageId && emit('discard', m.clientMessageId)"
					>
						Bỏ
					</button>
				</template>
			</div>
			<div v-else-if="last" :class="['flex items-center gap-1.5 px-1', mine ? 'flex-row-reverse' : '']">
				<p class="text-[11px] text-gray-400 dark:text-gray-500">
					{{ sending ? 'Đang gửi…' : formatChatClock(last.createdAt) }}
				</p>
				<template v-if="seen && !sending">
					<span v-if="seen.kind === 'direct'" class="text-[11px] text-gray-500 dark:text-gray-400" data-chat-seen>Đã xem</span>
					<span v-else-if="seen.kind === 'count'" class="text-[11px] text-gray-500 dark:text-gray-400" data-chat-seen>
						Đã xem: {{ seen.count }}
					</span>
					<span
						v-else
						class="flex -space-x-1.5"
						data-chat-seen
						:title="`Đã xem: ${seen.people.map(p => p.fullName).join(', ')}`"
						:aria-label="`Đã xem: ${seen.people.map(p => p.fullName).join(', ')}`"
					>
						<CommonAppAvatar
							v-for="p in seen.people.slice(0, 6)"
							:key="p.id"
							:src="p.avatarUrl"
							:name="p.fullName"
							size="xs"
							class="!h-4 !w-4 !text-[8px] ring-2 ring-white dark:ring-gray-900"
						/>
						<span
							v-if="seen.people.length > 6"
							class="flex h-4 min-w-4 items-center justify-center rounded-full bg-gray-200 px-1 text-[10px] text-gray-600 ring-2 ring-white dark:bg-gray-700 dark:text-gray-300 dark:ring-gray-900"
						>
							+{{ seen.people.length - 6 }}
						</span>
					</span>
				</template>
			</div>
		</div>
	</div>
</template>
