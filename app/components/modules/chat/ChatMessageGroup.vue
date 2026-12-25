<script setup lang="ts">
	import ChatMessageItem from '~/components/modules/chat/ChatMessageItem.vue';
	import type { ChatAttachment, ChatMessageView, ChatReactionKey } from '~/types/chat.types';
	import { messageActions, type ChatConversationContext } from '~/utils/chat-permissions.utils';
	import type { ChatSeenInfo } from '~/utils/chat.utils';

	/**
	 * Một khối tin liền nhau của cùng một người (ghép ở `groupMessages`): một ảnh, một tên, như Zalo. Tin của mình nằm bên
	 * phải, không ảnh không tên. Tin đang gửi mờ đi; tin gửi lỗi có nút Gửi lại và Bỏ. Khối chứa tin cuối của cuộc mà là tin
	 * của mình thì hiện "Đã xem" dưới khối (lô 1B).
	 *
	 * Từ 25/12/2026 (mục 23, chỗ chốt 49) giờ nằm trong bong bóng (`ChatMessageItem`), dòng dưới khối chỉ còn trạng thái:
	 * "Đang gửi…", lỗi gửi kèm Gửi lại, "Đã xem". Cũng từ 25/12/2026 (mục 27, chỗ chốt 83) chỉ tin cuối của khối có giờ
	 * (`showTime`), như Zalo: khối bị cắt khi người khác chen vào, khi hai tin cách nhau quá 5 phút, hay khi có vạch ngày,
	 * vạch giờ, tin hệ thống chen giữa, nên mỗi đoạn có giờ riêng. Tin mới vào khối thì thành tin cuối, giờ chuyển sang tin đó.
	 *
	 * Cũng từ 25/12/2026 (chủ dự án yêu cầu sau khi thử): mỗi tin là một dòng trải hết chiều ngang khung tin, để rê vào khoảng
	 * trống cạnh bong bóng cũng hiện nút nhanh của tin đó. Ảnh người gửi nằm ở dòng của tin CUỐI khối, mép trên ngang mép trên
	 * của tin đó như Zalo (không còn lệch xuống ngang dòng trạng thái); tên người gửi (nhóm) vẫn ở đầu khối.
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
	<div class="flex w-full flex-col gap-1" data-chat-group>
		<!-- Cột ảnh 32px cùng khoảng cách 8px ở bên trái: tên thẳng mép bong bóng. -->
		<p v-if="showName && !mine" class="pl-11 text-[11px] font-medium text-gray-500 dark:text-gray-400" data-chat-sender-name>
			{{ senderName }}
		</p>

		<ChatMessageItem
			v-for="(m, i) in messages"
			:key="keyOf(m)"
			:message="m"
			:mine="mine"
			:gutter="!mine"
			:show-avatar="!mine && i === messages.length - 1"
			:show-time="i === messages.length - 1"
			:avatar-url="avatarUrl"
			:sender-name="senderName"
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
		<!-- Dòng cuối khối chỉ còn trạng thái (mục 23, chỗ chốt 49): giờ đã nằm trong bong bóng của tin cuối khối (chỗ chốt 83). -->
		<div
			v-else-if="last && (sending || seen)"
			:class="['flex items-center gap-1.5 px-1', mine ? 'flex-row-reverse' : 'pl-11']"
			data-chat-group-status
		>
			<p v-if="sending" class="text-[11px] text-gray-400 dark:text-gray-500" data-chat-sending>Đang gửi…</p>
			<template v-else-if="seen">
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
</template>
