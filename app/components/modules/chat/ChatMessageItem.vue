<script setup lang="ts">
	import ChatAttachmentList from '~/components/modules/chat/ChatAttachmentList.vue';
	import ChatBubble from '~/components/modules/chat/ChatBubble.vue';
	import ChatLinkPreviewCard from '~/components/modules/chat/ChatLinkPreviewCard.vue';
	import ChatMessageText from '~/components/modules/chat/ChatMessageText.vue';
	import ChatTaskCard from '~/components/modules/chat/ChatTaskCard.vue';
	import { EMOJI_MAP } from '~/types/announcement.types';
	import type { ChatAttachment, ChatMessageView, ChatReactionKey } from '~/types/chat.types';
	import { chatStickerBox } from '~/utils/chat-sticker.utils';
	import { formatChatClock, formatChatTimeMark, messageText, reactionChips, replyQuote } from '~/utils/chat.utils';

	/**
	 * Một tin trong khối tin của một người (lô 1B): khung trích tin được trả lời, ảnh và file, bong bóng chữ, "(đã sửa)", hàng
	 * cảm xúc. Rê chuột (máy tính) hiện ba nút nhanh: cảm xúc, trả lời, thêm; bấm chuột phải hay nhấn giữ (màn cảm ứng) mở
	 * menu của tin. Menu do khung cuộc vẽ một lần cho cả khung, ở đây chỉ báo vị trí.
	 *
	 * Giờ "HH:mm" (mục 23, chỗ chốt 49) nhỏ ở góc dưới bên trong bong bóng, kèm "(đã sửa)". Tin chỉ có ảnh, file (không có
	 * chữ) thì giờ nằm dưới ảnh, file. Từ 25/12/2026 (mục 27, chỗ chốt 83) chỉ tin cuối của cụm (khối của `groupMessages`) có
	 * giờ (`showTime`), nên mười tin gửi liền trong một phút chỉ còn một dòng giờ. Tin không có giờ thì không chừa chỗ trống cho
	 * giờ, và rê chuột vào khối tin (bong bóng, ảnh, file) thì hiện giờ đầy đủ như "15:39 Hôm nay". "(đã sửa)" vẫn hiện ở tin đã
	 * sửa dù tin đó không có giờ. Thẻ việc luôn có giờ ở chân thẻ, dù đứng ở đâu trong cụm.
	 *
	 * Mỗi tin là một dòng trải hết chiều ngang khung tin (chủ dự án yêu cầu 25/12/2026): rê chuột vào bất kỳ chỗ nào trên dòng
	 * đó, kể cả khoảng trống bên cạnh bong bóng, là hiện nút nhanh của đúng tin đó. Bấm chuột phải, nhấn giữ thì vẫn chỉ nhận
	 * trên khối tin như trước. Tin của người khác có cột ảnh bên trái (`gutter`); tin cuối của khối hiện ảnh người gửi ở đó
	 * (`showAvatar`), mép trên của ảnh ngang mép trên của bong bóng chữ, ảnh, file hay thẻ việc của chính tin đó như Zalo.
	 * Tin trả lời thì khung trích là một dòng riêng phía trên, ảnh không ngang khung trích.
	 *
	 * Tin sticker (25/12/2026, bridge mục 2.14): không có bong bóng, ảnh cạnh dài 128 px giữ tỉ lệ `width`×`height` (khung giữ
	 * chỗ trước khi ảnh tải xong), ảnh động tự chạy, giờ ở dưới ảnh theo cùng luật tin cuối cụm như ảnh, file (giữa cụm thì rê
	 * chuột thấy giờ). Cảm xúc, trả lời, ghim, thu hồi như tin thường; không có Sửa, Sao chép (`messageActions` tự bỏ vì tin không
	 * có chữ). Thu hồi thì `sticker` null, hiện dòng mờ như tin thường.
	 */
	const props = defineProps<{
		message: ChatMessageView;
		mine: boolean;
		/** Cột ảnh người gửi bên trái (tin của người khác). */
		gutter?: boolean;
		/** Hiện ảnh người gửi trong cột đó (tin cuối của khối). */
		showAvatar?: boolean;
		/** Hiện giờ "HH:mm" trong bong bóng, hay dưới ảnh, file (tin cuối của cụm, chỗ chốt 83). Thẻ việc luôn có giờ. */
		showTime?: boolean;
		avatarUrl?: string | null;
		senderName?: string;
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

	/** Nút nhanh khi rê vào dòng tin: tròn 28px nền trắng, viền mảnh, bóng nhẹ, icon xám đậm (như Zalo). */
	const HOVER_BUTTON =
		'flex h-7 w-7 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 shadow-sm transition hover:bg-gray-50 hover:text-gray-800 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700 dark:hover:text-white';

	/** Bề rộng tối đa của khối tin và khung trích: chừa chỗ cho nút nhanh (và cột ảnh với tin người khác), xem chú thích ở template. */
	const widthClass = computed(() =>
		props.mine
			? 'max-w-[min(85%,calc(100%_-_96px))] sm:max-w-[min(75%,calc(100%_-_96px))]'
			: 'max-w-[min(85%,calc(100%_-_144px))] sm:max-w-[min(75%,calc(100%_-_144px))]',
	);

	/** Khối tin cùng các nút nhanh: chỗ nhận chuột phải, nhấn giữ, và là mốc đặt menu. */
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
	/** Tin `STICKER` có ảnh thì vẽ ảnh thay cho bong bóng; thiếu `sticker` (bất thường) thì về bong bóng `preview` "[Sticker]". */
	const sticker = computed(() => (!muted.value && props.message.kind === 'STICKER' ? (props.message.sticker ?? null) : null));
	const stickerSize = computed(() => (sticker.value ? chatStickerBox(sticker.value.width, sticker.value.height) : null));
	const showBubble = computed(() => !taskCard.value && !sticker.value && (muted.value || !!body.value));
	const attachments = computed(() => (muted.value ? [] : (props.message.attachments ?? [])));
	const chips = computed(() => (muted.value ? [] : reactionChips(props.message.reactions, props.myId)));
	const quote = computed(() => (props.message.replyTo && !muted.value ? replyQuote(props.message.replyTo) : null));
	const clock = computed(() => formatChatClock(props.message.createdAt));
	/** Xem trước link (bridge mục 2.13): máy chủ đã bỏ ở tin thu hồi, xoá; ở đây chặn thêm cho chắc. */
	const linkPreview = computed(() => (muted.value ? null : (props.message.linkPreview ?? null)));
	/**
	 * Tin không có bong bóng chữ mà có ảnh, file hay sticker: giờ hiện dưới nội dung, một chỗ chung cho cả ba (thẻ việc tự vẽ giờ
	 * ở chân thẻ, bong bóng thì giờ ở trong bong bóng). Chỉ ở tin cuối cụm (chỗ chốt 83).
	 */
	const timeBelowContent = computed(
		() => !!props.showTime && !showBubble.value && !taskCard.value && (attachments.value.length > 0 || !!sticker.value),
	);
	/** "(đã sửa)" vẫn hiện ở tin đã sửa dù tin không có giờ (chỗ chốt 83); tin thu hồi, xoá thì không. */
	const edited = computed(() => !!props.message.editedAt && !muted.value);
	/**
	 * Tin không hiện giờ (không phải tin cuối cụm, không phải thẻ việc): rê chuột vào khối tin (bong bóng, ảnh, file, sticker) thì
	 * hiện giờ đầy đủ như "15:39 Hôm nay" (chỗ chốt 83). Tin đang có giờ thì không cần.
	 */
	const timeTitle = computed(() => (props.showTime || taskCard.value ? null : formatChatTimeMark(props.message.createdAt)));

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
	<!-- Cả tin (khung trích nếu có, rồi dòng chính) là vùng rê chuột (`group/msg`) để hiện nút nhanh của tin này. -->
	<div
		class="group/msg relative flex w-full flex-col gap-1"
		:data-chat-seq="message.localState ? undefined : message.seq"
		:data-chat-message="message.localState ? undefined : message.id"
		:data-mine="mine ? 'true' : undefined"
		data-chat-message-row
	>
		<!--
			Khung trích của tin trả lời là một dòng riêng phía trên, thẳng mép bong bóng (chủ dự án yêu cầu 25/12/2026): ảnh người
			gửi ở dòng chính bên dưới nên ngang mép trên bong bóng chữ, file, ảnh hay thẻ việc của chính người gửi, không ngang
			khung trích. Chuột phải, nhấn giữ trên khung trích vẫn mở menu của tin như trước.
		-->
		<div v-if="quote && message.replyTo" :class="['flex w-full gap-2', mine ? 'flex-row-reverse' : 'flex-row']">
			<div v-if="gutter" class="w-8 shrink-0" aria-hidden="true" />
			<div
				:class="[
					'flex min-w-0 [@media(hover:none)]:select-none [@media(hover:none)]:[-webkit-touch-callout:none]',
					widthClass,
					mine ? 'justify-end' : 'justify-start',
				]"
				@contextmenu="onContextMenu"
				@touchstart.passive="onTouchStart"
				@touchmove.passive="onTouchMove"
				@touchend="cancelPress"
				@touchcancel="cancelPress"
			>
				<button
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
			</div>
		</div>

		<div :class="['flex w-full items-start gap-2', mine ? 'flex-row-reverse' : 'flex-row']">
			<div v-if="gutter" class="w-8 shrink-0" aria-hidden="true">
				<CommonAppAvatar v-if="showAvatar" :src="avatarUrl ?? null" :name="senderName ?? ''" size="sm" data-chat-avatar />
			</div>

			<!--
				Bề rộng tối đa của khối tin luôn chừa 96px ở phía có nút nhanh (3 nút tròn 28px, khe 4px, cách bong bóng 4px), với tin
				người khác cộng thêm cột ảnh 40px và 8px dư cho bóng của nút. Nút nhanh đặt tuyệt đối bên cạnh khối tin, nên hiện, ẩn
				nút không đổi cỡ hay chỗ của bong bóng, và tin rất dài thì nút vẫn nằm trong khung tin.
			-->
			<div
				ref="root"
				:class="[
					'relative flex min-w-0 [@media(hover:none)]:select-none [@media(hover:none)]:[-webkit-touch-callout:none]',
					widthClass,
				]"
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
					:title="timeTitle ?? undefined"
					data-chat-block
				>
					<ChatAttachmentList
						v-if="attachments.length"
						:attachments="attachments"
						:mine="mine"
						:sending="message.localState === 'sending'"
						:time-title="timeTitle"
						@open="a => emit('open', message, a)"
					/>
					<!-- Sticker: không bong bóng, đúng tỉ lệ, ảnh động tự chạy (tin sticker không có file nên không đứng cùng ảnh, file). -->
					<div v-if="sticker && stickerSize" class="flex max-w-full" data-chat-sticker-message :data-sticker-id="sticker.id">
						<img
							:src="sticker.url"
							alt="Sticker"
							:width="stickerSize.width"
							:height="stickerSize.height"
							:style="{ width: `${stickerSize.width}px`, height: `${stickerSize.height}px` }"
							:class="[
								'max-w-full object-contain',
								message.localState === 'sending' ? 'opacity-70' : '',
								message.localState === 'failed' ? 'rounded-xl ring-1 ring-red-400' : '',
							]"
							draggable="false"
						/>
					</div>
					<!-- Chỗ hiện giờ chung của tin không có bong bóng (ảnh, file, sticker). -->
					<time
						v-if="timeBelowContent"
						:datetime="message.createdAt"
						class="-mt-0.5 px-1 text-[10px] leading-none text-gray-400 tabular-nums dark:text-gray-500"
						data-chat-time
						>{{ clock }}</time
					>

					<ChatTaskCard v-if="taskCard" :card="taskCard" :mine="mine" :time="clock" :at="message.createdAt" />

					<!--
						Tin có xem trước link: bong bóng rộng cố định 360px (tối đa bằng chỗ còn lại), chữ và link dài xuống dòng trong
						bề rộng đó, khung xem trước rộng hết bong bóng, nên không còn khoảng trống bên phải khung.
					-->
					<ChatBubble
						v-if="showBubble"
						:mine="mine && !muted"
						soft
						size="md"
						:class="[
							linkPreview ? 'w-[360px]' : '',
							message.localState === 'sending' ? 'opacity-70' : '',
							message.localState === 'failed' ? 'ring-1 ring-red-400' : '',
							muted ? '!bg-transparent !shadow-none border border-dashed border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400' : '',
						]"
					>
						<span v-if="muted" class="italic" data-chat-recalled>{{ body }}</span>
						<ChatMessageText v-else :text="body" :mine="mine" :my-id="myId" />
						<!-- Xem trước link đầu tiên, dưới chữ trong bong bóng (bridge mục 2.13); tin thu hồi, xoá thì không có. -->
						<ChatLinkPreviewCard v-if="linkPreview" :preview="linkPreview" :mine="mine" />
						<!--
							Giờ ở góc dưới bên trong bong bóng, chỉ ở tin cuối cụm (chỗ chốt 83); "(đã sửa)" đứng cạnh giờ. Tin không có
							giờ mà cũng không sửa thì bỏ hẳn dòng này, không để lại khoảng trống.
						-->
						<span
							v-if="showTime || edited"
							:class="[
								'mt-1 flex items-center gap-1 text-[10px] leading-none whitespace-nowrap tabular-nums',
								mine ? 'justify-end' : 'justify-start',
								mine && !muted ? 'text-gray-500 dark:text-blue-200/80' : 'text-gray-400 dark:text-gray-500',
							]"
							data-chat-bubble-meta
						>
							<span v-if="edited" data-chat-edited>(đã sửa)</span>
							<time v-if="showTime" :datetime="message.createdAt" data-chat-time>{{ clock }}</time>
						</span>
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

				<!--
					Nút nhanh khi rê chuột vào cả dòng, chỉ trên máy có chuột (màn cảm ứng dùng nhấn giữ). Đặt tuyệt đối, giữa theo
					chiều dọc: tin của mình thì bên trái khối tin, tin người khác thì bên phải. Như Zalo (chủ dự án yêu cầu 25/12/2026):
					mỗi nút tròn 28px nền trắng, viền mảnh, bóng nhẹ, icon solid 16px xám đậm, nên rõ trên nền khung chat.
				-->
				<div
					v-if="interactive"
					:class="[
						'absolute top-1/2 hidden -translate-y-1/2 items-center gap-1 [@media(hover:hover)]:group-hover/msg:flex [@media(hover:hover)]:group-focus-within/msg:flex',
						mine ? 'right-full mr-1' : 'left-full ml-1',
					]"
					data-chat-hover-actions
				>
					<button
						v-if="canReact"
						type="button"
						:class="HOVER_BUTTON"
						title="Thả cảm xúc"
						aria-label="Thả cảm xúc"
						@click="openMenu($event.currentTarget as HTMLElement, 'react')"
					>
						<Icon name="heroicons:face-smile-20-solid" class="h-4 w-4" />
					</button>
					<button
						v-if="canReply"
						type="button"
						:class="HOVER_BUTTON"
						title="Trả lời"
						aria-label="Trả lời"
						@click="emit('reply', message)"
					>
						<Icon name="heroicons:arrow-uturn-left-20-solid" class="h-4 w-4" />
					</button>
					<button
						type="button"
						:class="HOVER_BUTTON"
						title="Thêm"
						aria-label="Thêm thao tác với tin nhắn"
						data-chat-more
						@click="openMenu($event.currentTarget as HTMLElement, 'menu')"
					>
						<Icon name="heroicons:ellipsis-horizontal-20-solid" class="h-4 w-4" />
					</button>
				</div>
			</div>
		</div>
	</div>
</template>
