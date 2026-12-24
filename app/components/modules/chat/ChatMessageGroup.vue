<script setup lang="ts">
	import ChatBubble from '~/components/modules/chat/ChatBubble.vue';
	import ChatMessageText from '~/components/modules/chat/ChatMessageText.vue';
	import type { ChatMessageView } from '~/types/chat.types';
	import { formatChatClock, messageText } from '~/utils/chat.utils';

	/**
	 * Một khối tin liền nhau của cùng một người (ghép ở `groupMessages`): một ảnh, một tên, giờ dưới tin cuối, như Zalo.
	 * Tin của mình nằm bên phải, không ảnh không tên. Tin đang gửi mờ đi; tin gửi lỗi có nút Gửi lại và Bỏ.
	 */
	const props = defineProps<{
		messages: ChatMessageView[];
		mine: boolean;
		senderName: string;
		/** Ảnh người gửi lấy từ danh bạ theo `sender.id`; `null` thì hiện chữ cái đầu. */
		avatarUrl: string | null;
		/** Nhóm thì hiện tên người gửi trên khối; trò chuyện riêng thì không cần. */
		showName: boolean;
	}>();

	const emit = defineEmits<{
		retry: [clientMessageId: string];
		discard: [clientMessageId: string];
	}>();

	const last = computed(() => props.messages[props.messages.length - 1]);
	const failed = computed(() => props.messages.filter(m => m.localState === 'failed'));
	const sending = computed(() => props.messages.some(m => m.localState === 'sending'));

	function isMuted(m: ChatMessageView): boolean {
		return m.recalled || m.erased;
	}
</script>

<template>
	<div :class="['flex w-full gap-2', mine ? 'justify-end' : 'justify-start']" data-chat-group>
		<CommonAppAvatar v-if="!mine" :src="avatarUrl" :name="senderName" size="sm" class="mt-auto" />

		<div :class="['flex min-w-0 max-w-[80%] flex-col gap-1 sm:max-w-[70%]', mine ? 'items-end' : 'items-start']">
			<p v-if="showName && !mine" class="px-1 text-[11px] font-medium text-gray-500 dark:text-gray-400">
				{{ senderName }}
			</p>

			<ChatBubble
				v-for="m in messages"
				:key="m.clientMessageId && m.localState ? `c-${m.clientMessageId}` : `m-${m.id}`"
				:mine="mine"
				size="md"
				:data-chat-seq="m.localState ? undefined : m.seq"
				:class="[m.localState === 'sending' ? 'opacity-70' : '', m.localState === 'failed' ? 'ring-1 ring-red-400' : '']"
			>
				<span v-if="isMuted(m)" class="italic opacity-75">{{ messageText(m) }}</span>
				<ChatMessageText v-else :text="messageText(m)" :on-accent="mine" />
			</ChatBubble>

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
			<p v-else-if="last" class="px-1 text-[11px] text-gray-400 dark:text-gray-500">
				{{ sending ? 'Đang gửi…' : formatChatClock(last.createdAt) }}
			</p>
		</div>
	</div>
</template>
