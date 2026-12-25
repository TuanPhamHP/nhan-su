<script setup lang="ts">
	import ChatConversationPane from '~/components/modules/chat/ChatConversationPane.vue';
	import { useChatStore } from '~/stores/chat';
	import { useChatDockStore } from '~/stores/chat-dock';
	import { conversationAvatar, conversationTitle, unreadBadge } from '~/utils/chat.utils';

	/**
	 * Cửa sổ chat nổi (thiết kế `20-chat.md` mục 22, chỗ chốt 35–41): một cuộc ở góc dưới phải, nhắn được mà không rời trang
	 * đang làm. Mở từ khung nhắn nhanh ở thanh trên cùng. Đặt trong `default.vue`, `employee.vue`, dưới `<ClientOnly>`.
	 *
	 * - Cách mép phải 96px để không che nút Trợ lý AI (`right-6 bottom-6`). Lớp `z-30`, nằm TRƯỚC nút Trợ lý và tab Hướng
	 *   dẫn trong layout: hai nút đó cũng `z-30` và menu của chúng bung sang trái, đè lên chỗ cửa sổ, nên đứng sau trong DOM
	 *   thì menu nằm trên cửa sổ. Thử `z-40` (như bàn giao ghi) thì menu "Chat nhanh" của Trợ lý bị cửa sổ che, không bấm
	 *   được (W-59). Cửa sổ chat nhanh của Trợ lý (`z-40`), khung xổ xuống ở thanh trên cùng (`z-50`), hộp thoại (`z-[60]`)
	 *   vẫn nằm trên cửa sổ.
	 * - Không hiện ở màn Nhắn tin và màn dưới 768px. Ẩn như vậy không đóng cửa sổ: rời màn Nhắn tin thì hiện lại đúng cuộc.
	 * - Thu nhỏ thì khung cuộc được gỡ, nên cuộc đóng trong store Nhắn tin: tin đến không bị đánh dấu đã đọc, số chưa đọc
	 *   trên thanh (lấy từ danh sách cuộc của store) và trên biểu tượng tăng như thường.
	 */
	const dock = useChatDockStore();
	const { conversationId, minimized } = storeToRefs(dock);
	const chat = useChatStore();
	const { conversations, listLoaded, listLoading, activeId, activeConversation } = storeToRefs(chat);
	const router = useRouter();
	const { canDock } = useChatDockPlace();

	const shown = computed(() => conversationId.value !== null && canDock.value);

	/** Dòng của cuộc ở danh sách cuộc (số chưa đọc của thanh thu nhỏ). */
	const row = computed(() => conversations.value.find(c => c.id === conversationId.value) ?? null);

	/**
	 * Tên, ảnh của cuộc lấy lúc khung đang mở. Trò chuyện riêng chưa có tin không có dòng ở danh sách, chỉ có dòng tạm của
	 * cuộc đang mở, dòng đó bị bỏ khi khung gỡ (thu nhỏ), nên thanh thu nhỏ cần chỗ nhớ riêng.
	 */
	const lastKnown = ref<{ id: number; title: string; avatar: string | null; group: boolean } | null>(null);
	watch(
		[activeConversation, activeId],
		([c]) => {
			if (c && c.id === conversationId.value) {
				lastKnown.value = { id: c.id, title: conversationTitle(c), avatar: conversationAvatar(c), group: c.type === 'GROUP' };
			}
		},
		{ immediate: true },
	);

	const bar = computed(() => {
		const id = conversationId.value;
		if (id === null) return null;
		const c = row.value;
		if (c) return { title: conversationTitle(c), avatar: conversationAvatar(c), group: c.type === 'GROUP', unread: c.unreadCount };
		const known = lastKnown.value?.id === id ? lastKnown.value : null;
		return { title: known?.title ?? 'Cuộc trò chuyện', avatar: known?.avatar ?? null, group: !!known?.group, unread: 0 };
	});

	// Thanh thu nhỏ đếm chưa đọc theo danh sách cuộc của store: chưa tải (đang ở trang khác) thì tải khi mở cửa sổ.
	watch(
		conversationId,
		id => {
			if (id !== null && !listLoaded.value && !listLoading.value) void chat.loadConversations().catch(() => undefined);
		},
		{ immediate: true },
	);

	/** Mở rộng: đóng cửa sổ rồi sang màn Nhắn tin đúng cuộc, để không có hai khung cùng một cuộc. */
	function expand(): void {
		const id = conversationId.value;
		dock.close();
		if (id !== null) void router.push(`/nhan-tin/${id}`);
	}
</script>

<template>
	<template v-if="shown && conversationId !== null">
		<section
			v-if="!minimized"
			class="fixed right-24 bottom-0 z-30 flex h-[520px] max-h-[calc(100dvh-6rem)] w-[360px] flex-col overflow-hidden rounded-t-xl border border-b-0 border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-800"
			aria-label="Cửa sổ nhắn tin"
			data-chat-dock
			:data-chat-dock-conversation="conversationId"
		>
			<ChatConversationPane
				:key="conversationId"
				:conversation-id="conversationId"
				compact
				@minimize="dock.minimize()"
				@expand="expand"
				@close="dock.close()"
			/>
		</section>

		<div
			v-else-if="bar"
			class="fixed right-24 bottom-0 z-30 flex w-[280px] items-center rounded-t-xl border border-b-0 border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-800"
			data-chat-dock-bar
			:data-chat-dock-conversation="conversationId"
		>
			<button
				type="button"
				class="flex min-w-0 flex-1 items-center gap-2 rounded-tl-xl py-2 pr-1 pl-3 text-left transition hover:bg-gray-50 dark:hover:bg-gray-700/40"
				:aria-label="bar.unread > 0 ? `Mở lại cuộc ${bar.title}, ${bar.unread} tin chưa đọc` : `Mở lại cuộc ${bar.title}`"
				data-chat-dock-restore
				@click="dock.restore()"
			>
				<div
					v-if="bar.group && !bar.avatar"
					class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-nav-active-bg)] text-[var(--color-nav-active-text)] dark:bg-gray-700 dark:text-gray-200"
				>
					<Icon name="heroicons:user-group" class="h-4 w-4" />
				</div>
				<CommonAppAvatar v-else :src="bar.avatar" :name="bar.title" size="sm" />
				<span
					:class="[
						'min-w-0 flex-1 truncate text-sm',
						bar.unread > 0 ? 'font-bold text-gray-900 dark:text-white' : 'font-medium text-gray-800 dark:text-gray-100',
					]"
				>
					{{ bar.title }}
				</span>
				<span
					v-if="bar.unread > 0"
					class="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white"
					data-chat-dock-unread
				>
					{{ unreadBadge(bar.unread) }}
				</span>
			</button>
			<button
				type="button"
				class="mr-1.5 rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
				title="Đóng"
				aria-label="Đóng"
				data-chat-dock-bar-close
				@click="dock.close()"
			>
				<Icon name="heroicons:x-mark" class="h-4 w-4" />
			</button>
		</div>
	</template>
</template>
