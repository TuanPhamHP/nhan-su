<script setup lang="ts">
	import type { ChatConversationItem } from '~/types/chat.types';
	import {
		conversationAvatar,
		conversationPreview,
		conversationTitle,
		formatChatListTime,
		isMuted,
		unreadBadge,
	} from '~/utils/chat.utils';

	/**
	 * Một dòng cuộc trò chuyện: ảnh, tên, tin cuối, giờ, số chưa đọc (in đậm khi còn tin chưa đọc), dấu `@` khi có tin nhắc
	 * mình, chuông gạch khi tắt thông báo, ghim khi đã ghim (lô 1B). Dùng ở cột danh sách của màn Nhắn tin và mục "Gần đây"
	 * của khung nhắn nhanh (mục 22).
	 *
	 * `hoverMenu`: dòng có nút "…" hiện ra khi rê chuột (màn Nhắn tin), nên giờ ẩn đi nhường chỗ cho nút. Nút đó do nơi dùng
	 * vẽ, đặt trong một khối cha có lớp `group/row`.
	 *
	 * `active` (cuộc đang mở, chủ dự án yêu cầu 25/12/2026): nền màu chính nhạt như mục đang chọn ở thanh bên
	 * (`--color-nav-active-bg`; chế độ tối pha `--color-accent` với nền), vạch màu chính 3px ở mép trái, tên in đậm. Rê chuột
	 * vào dòng khác chỉ ra nền xám, không lẫn với dòng đang mở.
	 */
	const props = withDefaults(
		defineProps<{
			conversation: ChatConversationItem;
			active?: boolean;
			myId: number | null;
			now: Date;
			hoverMenu?: boolean;
		}>(),
		{ active: false, hoverMenu: false },
	);

	const c = computed(() => props.conversation);
	const muted = computed(() => isMuted(c.value, props.now));
</script>

<template>
	<button
		type="button"
		:data-chat-row="c.id"
		:data-pinned="c.pinnedAt ? 'true' : undefined"
		:data-muted="muted ? 'true' : undefined"
		:aria-current="active ? 'true' : undefined"
		:data-chat-row-active="active ? 'true' : undefined"
		:class="[
			'relative flex w-full items-center gap-3 px-3 py-2.5 text-left transition',
			active
				? 'bg-[var(--color-nav-active-bg)] dark:bg-[color-mix(in_srgb,var(--color-accent)_28%,transparent)]'
				: 'hover:bg-gray-100 dark:hover:bg-gray-700/50',
		]"
	>
		<span v-if="active" class="absolute inset-y-0 left-0 w-[3px] bg-[var(--color-accent)]" aria-hidden="true" />
		<div
			v-if="c.type === 'GROUP' && !conversationAvatar(c)"
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-nav-active-bg)] text-[var(--color-nav-active-text)] dark:bg-gray-700 dark:text-gray-200"
		>
			<Icon name="heroicons:user-group" class="h-5 w-5" />
		</div>
		<CommonAppAvatar v-else :src="conversationAvatar(c)" :name="conversationTitle(c)" size="md" />

		<div class="min-w-0 flex-1">
			<div class="flex items-baseline justify-between gap-2">
				<p
					:class="[
						'flex min-w-0 items-center gap-1 text-sm',
						c.unreadCount > 0 || active ? 'font-bold text-gray-900 dark:text-white' : 'font-medium text-gray-800 dark:text-gray-100',
					]"
				>
					<span class="truncate">{{ conversationTitle(c) }}</span>
					<Icon
						v-if="muted"
						name="heroicons:bell-slash"
						class="h-3.5 w-3.5 shrink-0 text-gray-400"
						aria-label="Đã tắt thông báo"
						data-chat-row-muted
					/>
				</p>
				<span class="flex shrink-0 items-center gap-1">
					<Icon v-if="c.pinnedAt" name="mdi:pin" class="h-3.5 w-3.5 text-gray-400" aria-label="Đã ghim" data-chat-row-pinned />
					<span
						v-if="c.lastMessage"
						:class="[
							'text-[11px]',
							hoverMenu ? '[@media(hover:hover)]:group-hover/row:invisible' : '',
							c.unreadCount > 0 && !muted
								? 'font-semibold text-[var(--color-accent)]'
								: active
									? 'text-gray-600 dark:text-gray-300'
									: 'text-gray-400 dark:text-gray-500',
						]"
					>
						{{ formatChatListTime(c.lastMessage.createdAt, now) }}
					</span>
				</span>
			</div>
			<div class="mt-0.5 flex items-center justify-between gap-2">
				<p
					:class="[
						'truncate text-xs',
						c.unreadCount > 0
							? 'font-semibold text-gray-800 dark:text-gray-100'
							: active
								? 'text-gray-700 dark:text-gray-200'
								: 'text-gray-500 dark:text-gray-400',
					]"
				>
					{{ conversationPreview(c, myId) }}
				</p>
				<span class="flex shrink-0 items-center gap-1">
					<span
						v-if="c.mentionedMe && c.unreadCount > 0"
						class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--color-accent)] text-[11px] font-bold text-white"
						aria-label="Có tin nhắc đến bạn"
						title="Có tin nhắc đến bạn"
						data-chat-row-mention
					>
						@
					</span>
					<span
						v-if="c.unreadCount > 0"
						:class="[
							'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold text-white',
							muted ? 'bg-gray-400 dark:bg-gray-600' : 'bg-red-500',
						]"
						:aria-label="`${c.unreadCount} tin chưa đọc`"
						data-chat-row-unread
					>
						{{ unreadBadge(c.unreadCount) }}
					</span>
					<Icon v-else-if="c.readOnly" name="heroicons:lock-closed" class="h-3.5 w-3.5 text-gray-400" :title="'Chỉ xem'" />
				</span>
			</div>
		</div>
	</button>
</template>
