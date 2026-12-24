<script setup lang="ts">
	import type { ChatListFilter } from '~/stores/chat';
	import type { ChatConversationItem } from '~/types/chat.types';
	import {
		conversationAvatar,
		conversationPreview,
		conversationTitle,
		formatChatListTime,
		unreadBadge,
	} from '~/utils/chat.utils';

	/**
	 * Cột danh sách cuộc của màn Nhắn tin (UI-01, F-02): tìm theo tên người hoặc tên nhóm (máy chủ so không dấu), lọc Tất
	 * cả / Chưa đọc, cuộc có tin mới nhất lên đầu, cuộc chưa đọc in đậm kèm số. Đây là cách nhân viên biết có tin mới, thay
	 * cho chuông thông báo.
	 */
	const props = defineProps<{
		conversations: ChatConversationItem[];
		activeId: number | null;
		myId: number | null;
		filter: ChatListFilter;
		search: string;
		loading: boolean;
		loaded: boolean;
		hasMore: boolean;
		loadingMore: boolean;
	}>();

	const emit = defineEmits<{
		select: [id: number];
		'update:filter': [value: ChatListFilter];
		'update:search': [value: string];
		'load-more': [];
		'new-direct': [];
		'new-group': [];
	}>();

	const FILTERS: { value: ChatListFilter; label: string }[] = [
		{ value: 'all', label: 'Tất cả' },
		{ value: 'unread', label: 'Chưa đọc' },
	];

	/** Giờ bên phải đổi theo ngày ("08:05" thành "Hôm qua"), nên tính lại mỗi phút. */
	const now = ref(new Date());
	let clock: ReturnType<typeof setInterval> | null = null;

	const sentinel = ref<HTMLElement | null>(null);
	let observer: IntersectionObserver | null = null;

	onMounted(() => {
		clock = setInterval(() => (now.value = new Date()), 60_000);
		if (typeof IntersectionObserver === 'undefined') return;
		observer = new IntersectionObserver(entries => {
			if (entries.some(e => e.isIntersecting) && props.hasMore && !props.loadingMore) emit('load-more');
		});
		if (sentinel.value) observer.observe(sentinel.value);
	});
	watch(sentinel, (el, prev) => {
		if (prev) observer?.unobserve(prev);
		if (el) observer?.observe(el);
	});
	onBeforeUnmount(() => {
		if (clock) clearInterval(clock);
		observer?.disconnect();
	});

	const emptyText = computed(() => {
		if (props.search.trim()) return 'Không tìm thấy cuộc trò chuyện nào khớp.';
		if (props.filter === 'unread') return 'Bạn đã đọc hết tin nhắn.';
		return 'Chưa có cuộc trò chuyện nào. Bấm nút bút để nhắn cho một đồng nghiệp, hoặc tạo nhóm.';
	});
</script>

<template>
	<div class="flex min-h-0 flex-col">
		<div class="space-y-3 border-b border-gray-200 px-3 pt-3 pb-2 dark:border-gray-700">
			<div class="flex items-center justify-between gap-2 px-1">
				<h1 class="text-base font-semibold text-gray-900 dark:text-gray-50">Nhắn tin</h1>
				<div class="flex items-center gap-1">
					<button
						type="button"
						class="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
						title="Trò chuyện riêng"
						aria-label="Nhắn tin riêng cho một đồng nghiệp"
						@click="emit('new-direct')"
					>
						<Icon name="heroicons:pencil-square" class="h-5 w-5" />
					</button>
					<button
						type="button"
						class="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
						title="Tạo nhóm"
						aria-label="Tạo nhóm"
						@click="emit('new-group')"
					>
						<Icon name="heroicons:user-group" class="h-5 w-5" />
					</button>
				</div>
			</div>

			<label class="relative block">
				<span class="sr-only">Tìm cuộc trò chuyện</span>
				<Icon
					name="heroicons:magnifying-glass"
					class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400"
				/>
				<input
					:value="search"
					type="search"
					placeholder="Tìm theo tên người hoặc tên nhóm"
					class="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pr-3 pl-9 text-base text-gray-900 placeholder-gray-400 transition focus:border-transparent focus:bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none sm:text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
					@input="emit('update:search', ($event.target as HTMLInputElement).value)"
				/>
			</label>

			<div class="flex gap-1" role="tablist" aria-label="Lọc cuộc trò chuyện">
				<button
					v-for="f in FILTERS"
					:key="f.value"
					type="button"
					role="tab"
					:aria-selected="filter === f.value"
					:class="[
						'rounded-full px-3 py-1 text-xs font-medium transition',
						filter === f.value
							? 'bg-[var(--color-accent)] text-white'
							: 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700',
					]"
					@click="emit('update:filter', f.value)"
				>
					{{ f.label }}
				</button>
			</div>
		</div>

		<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1" data-chat-list>
			<div v-if="loading && !conversations.length" class="flex items-center justify-center gap-2 py-10 text-sm text-gray-400">
				<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />
				Đang tải…
			</div>
			<p v-else-if="loaded && !conversations.length" class="px-6 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
				{{ emptyText }}
			</p>

			<button
				v-for="c in conversations"
				:key="c.id"
				type="button"
				:data-chat-row="c.id"
				:aria-current="c.id === activeId ? 'true' : undefined"
				:class="[
					'flex w-full items-center gap-3 px-3 py-2.5 text-left transition',
					c.id === activeId
						? 'bg-[var(--color-nav-hover-bg)] dark:bg-gray-700/60'
						: 'hover:bg-gray-50 dark:hover:bg-gray-700/40',
				]"
				@click="emit('select', c.id)"
			>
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
								'truncate text-sm',
								c.unreadCount > 0 ? 'font-bold text-gray-900 dark:text-white' : 'font-medium text-gray-800 dark:text-gray-100',
							]"
						>
							{{ conversationTitle(c) }}
						</p>
						<span
							v-if="c.lastMessage"
							:class="[
								'shrink-0 text-[11px]',
								c.unreadCount > 0 ? 'font-semibold text-[var(--color-accent)]' : 'text-gray-400 dark:text-gray-500',
							]"
						>
							{{ formatChatListTime(c.lastMessage.createdAt, now) }}
						</span>
					</div>
					<div class="mt-0.5 flex items-center justify-between gap-2">
						<p
							:class="[
								'truncate text-xs',
								c.unreadCount > 0 ? 'font-semibold text-gray-800 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400',
							]"
						>
							{{ conversationPreview(c, myId) }}
						</p>
						<span
							v-if="c.unreadCount > 0"
							class="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white"
							:aria-label="`${c.unreadCount} tin chưa đọc`"
						>
							{{ unreadBadge(c.unreadCount) }}
						</span>
						<Icon
							v-else-if="c.readOnly"
							name="heroicons:lock-closed"
							class="h-3.5 w-3.5 shrink-0 text-gray-400"
							:title="'Chỉ xem'"
						/>
					</div>
				</div>
			</button>

			<div v-if="hasMore" ref="sentinel" class="flex justify-center py-3">
				<button
					type="button"
					class="text-xs font-medium text-[var(--color-accent)] hover:underline disabled:opacity-50"
					:disabled="loadingMore"
					@click="emit('load-more')"
				>
					{{ loadingMore ? 'Đang tải…' : 'Xem thêm' }}
				</button>
			</div>
		</div>
	</div>
</template>
