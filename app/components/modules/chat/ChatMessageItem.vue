<script setup lang="ts">
	import ChatAttachmentList from '~/components/modules/chat/ChatAttachmentList.vue';
	import ChatBubble from '~/components/modules/chat/ChatBubble.vue';
	import ChatMessageText from '~/components/modules/chat/ChatMessageText.vue';
	import ChatTaskCard from '~/components/modules/chat/ChatTaskCard.vue';
	import { EMOJI_MAP } from '~/types/announcement.types';
	import type { ChatAttachment, ChatMessageView, ChatReactionKey } from '~/types/chat.types';
	import { messageText, reactionChips, replyQuote } from '~/utils/chat.utils';

	/**
	 * Một tin trong khối tin của một người (lô 1B): khung trích tin được trả lời, ảnh và file, bong bóng chữ, "(đã sửa)", hàng
	 * cảm xúc. Rê chuột (máy tính) hiện ba nút nhanh: cảm xúc, trả lời, thêm; bấm chuột phải hay nhấn giữ (màn cảm ứng) mở
	 * menu của tin. Menu do khung cuộc vẽ một lần cho cả khung, ở đây chỉ báo vị trí.
	 */
	const props = defineProps<{
		message: ChatMessageView;
		mine: boolean;
		myId: number | null;
		/** Tin này có thao tác nào không (tin đang gửi, thu hồi, hệ thống thì không). */
		interactive: boolean;
		/** Thả cảm xúc được (cuộc không chỉ đọc). */
		canReact: boolean;
		canReply: boolean;
		/** Tên theo id để rê vào cảm xúc thấy ai đã thả. */
		names: Map<number, string>;
		highlighted: boolean;
	}>();

	const emit = defineEmits<{
		menu: [message: ChatMessageView, anchor: DOMRect, mode: 'menu' | 'react'];
		reply: [message: ChatMessageView];
		react: [message: ChatMessageView, key: ChatReactionKey | null];
		open: [message: ChatMessageView, attachment: ChatAttachment];
		jump: [seq: number];
	}>();

	const root = ref<HTMLElement | null>(null);
	const muted = computed(() => props.message.recalled || props.message.erased);
	/** Nội dung truyền cho `ChatMessageText`: còn token nhắc tên để tô màu. */
	const body = computed(() => {
		const m = props.message;
		if (!muted.value && m.kind === 'TEXT' && m.body != null) return m.body;
		return messageText(m);
	});
	/** Lô 1C: tin `TASK` hiện thẻ việc thay cho bong bóng chữ. Thu hồi, xoá thì về dòng mờ như tin thường. */
	const taskCard = computed(() => (!muted.value && props.message.kind === 'TASK' ? (props.message.task ?? null) : null));
	const showBubble = computed(() => !taskCard.value && (muted.value || !!body.value));
	const attachments = computed(() => (muted.value ? [] : (props.message.attachments ?? [])));
	const chips = computed(() => (muted.value ? [] : reactionChips(props.message.reactions, props.myId)));
	const quote = computed(() => (props.message.replyTo && !muted.value ? replyQuote(props.message.replyTo) : null));

	function chipTitle(ids: number[]): string {
		return ids.map(id => props.names.get(id) ?? 'Một người').join(', ');
	}

	function onChip(key: ChatReactionKey, mine: boolean): void {
		if (!props.canReact) return;
		emit('react', props.message, mine ? null : key);
	}

	function openMenu(anchor: HTMLElement | null, mode: 'menu' | 'react'): void {
		const rect = (anchor ?? root.value)?.getBoundingClientRect();
		if (rect && props.interactive) emit('menu', props.message, rect, mode);
	}

	// ─── Nhấn giữ trên màn cảm ứng ──────────────────────────────────────────
	const LONG_PRESS_MS = 450;
	let pressTimer: ReturnType<typeof setTimeout> | null = null;
	let pressAt: { x: number; y: number } | null = null;
	/** Nhấn giữ đã mở menu: bỏ qua `contextmenu` theo sau (Chrome Android bắn cả hai). */
	let pressedOpen = false;

	function cancelPress(): void {
		if (pressTimer) clearTimeout(pressTimer);
		pressTimer = null;
		pressAt = null;
	}

	function onTouchStart(e: TouchEvent): void {
		if (!props.interactive) return;
		const t = e.touches[0];
		pressedOpen = false;
		cancelPress();
		pressAt = t ? { x: t.clientX, y: t.clientY } : null;
		pressTimer = setTimeout(() => {
			pressTimer = null;
			pressedOpen = true;
			openMenu(root.value, 'menu');
		}, LONG_PRESS_MS);
	}

	function onTouchMove(e: TouchEvent): void {
		const t = e.touches[0];
		if (!pressAt || !t) return;
		if (Math.abs(t.clientX - pressAt.x) > 10 || Math.abs(t.clientY - pressAt.y) > 10) cancelPress();
	}

	function onContextMenu(e: MouseEvent): void {
		if (!props.interactive) return;
		e.preventDefault();
		if (pressedOpen) {
			pressedOpen = false;
			return;
		}
		openMenu(root.value, 'menu');
	}

	onBeforeUnmount(cancelPress);
</script>

<template>
	<div
		ref="root"
		:class="[
			'group/msg relative flex w-full items-center gap-1 [@media(hover:none)]:select-none [@media(hover:none)]:[-webkit-touch-callout:none]',
			mine ? 'flex-row-reverse' : 'flex-row',
		]"
		:data-chat-seq="message.localState ? undefined : message.seq"
		:data-chat-message="message.localState ? undefined : message.id"
		@contextmenu="onContextMenu"
		@touchstart.passive="onTouchStart"
		@touchmove.passive="onTouchMove"
		@touchend="cancelPress"
		@touchcancel="cancelPress"
	>
		<div
			:class="[
				'flex min-w-0 max-w-full flex-col gap-1 rounded-2xl transition-colors duration-700',
				mine ? 'items-end' : 'items-start',
				highlighted ? 'bg-amber-100/80 ring-4 ring-amber-300/70 dark:bg-amber-500/20 dark:ring-amber-500/40' : '',
			]"
		>
			<button
				v-if="quote && message.replyTo"
				type="button"
				:class="[
					'flex max-w-full min-w-0 flex-col rounded-xl border-l-4 px-2.5 py-1 text-left text-xs transition',
					'border-[var(--color-accent)] bg-gray-100 hover:bg-gray-200 dark:bg-gray-700/60 dark:hover:bg-gray-700',
				]"
				data-chat-quote
				:title="message.replyTo.unavailable ? undefined : 'Mở tới tin được trả lời'"
				:disabled="message.replyTo.unavailable"
				@click="emit('jump', message.replyTo.seq)"
			>
				<span v-if="quote.name" class="truncate font-semibold text-gray-700 dark:text-gray-200">{{ quote.name }}</span>
				<span :class="['line-clamp-2 text-gray-500 dark:text-gray-400', message.replyTo.unavailable ? 'italic' : '']">
					{{ quote.text }}
				</span>
			</button>

			<ChatAttachmentList
				v-if="attachments.length"
				:attachments="attachments"
				:mine="mine"
				:sending="message.localState === 'sending'"
				@open="a => emit('open', message, a)"
			/>

			<ChatTaskCard v-if="taskCard" :card="taskCard" :mine="mine" />

			<ChatBubble
				v-if="showBubble"
				:mine="mine && !muted"
				size="md"
				:class="[
					message.localState === 'sending' ? 'opacity-70' : '',
					message.localState === 'failed' ? 'ring-1 ring-red-400' : '',
					muted ? '!bg-transparent !shadow-none border border-dashed border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400' : '',
				]"
			>
				<span v-if="muted" class="italic" data-chat-recalled>{{ body }}</span>
				<template v-else>
					<ChatMessageText :text="body" :on-accent="mine" :my-id="myId" />
					<span
						v-if="message.editedAt"
						:class="['ml-1.5 whitespace-nowrap text-[10px]', mine ? 'text-white/75' : 'text-gray-400']"
						data-chat-edited
						>(đã sửa)</span
					>
				</template>
			</ChatBubble>

			<div v-if="chips.length" :class="['-mt-0.5 flex flex-wrap gap-1', mine ? 'justify-end' : 'justify-start']" data-chat-reactions>
				<button
					v-for="c in chips"
					:key="c.key"
					type="button"
					:class="[
						'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-medium shadow-sm transition',
						c.mine
							? 'border-[var(--color-accent)] bg-[var(--color-nav-hover-bg)] text-[var(--color-accent)] dark:bg-gray-700'
							: 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300',
						canReact ? '' : 'cursor-default',
					]"
					:title="chipTitle(c.employeeIds)"
					:aria-label="`${EMOJI_MAP[c.key].label}: ${chipTitle(c.employeeIds)}`"
					:aria-pressed="c.mine"
					:data-chat-reaction="c.key"
					:data-mine="c.mine ? 'true' : undefined"
					@click="onChip(c.key, c.mine)"
				>
					<img :src="EMOJI_MAP[c.key].src" :alt="EMOJI_MAP[c.key].label" class="h-4 w-4" draggable="false" />
					{{ c.count }}
				</button>
			</div>
		</div>

		<!-- Nút nhanh khi rê chuột, chỉ trên máy có chuột (màn cảm ứng dùng nhấn giữ). -->
		<div
			v-if="interactive"
			class="hidden shrink-0 items-center gap-0.5 self-center [@media(hover:hover)]:group-hover/msg:flex [@media(hover:hover)]:group-focus-within/msg:flex"
			data-chat-hover-actions
		>
			<button
				v-if="canReact"
				type="button"
				class="rounded-full p-1.5 text-gray-400 transition hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200"
				title="Thả cảm xúc"
				aria-label="Thả cảm xúc"
				@click="openMenu($event.currentTarget as HTMLElement, 'react')"
			>
				<Icon name="heroicons:face-smile" class="h-4 w-4" />
			</button>
			<button
				v-if="canReply"
				type="button"
				class="rounded-full p-1.5 text-gray-400 transition hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200"
				title="Trả lời"
				aria-label="Trả lời"
				@click="emit('reply', message)"
			>
				<Icon name="heroicons:arrow-uturn-left" class="h-4 w-4" />
			</button>
			<button
				type="button"
				class="rounded-full p-1.5 text-gray-400 transition hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200"
				title="Thêm"
				aria-label="Thêm thao tác với tin nhắn"
				data-chat-more
				@click="openMenu($event.currentTarget as HTMLElement, 'menu')"
			>
				<Icon name="heroicons:ellipsis-horizontal" class="h-4 w-4" />
			</button>
		</div>
	</div>
</template>
