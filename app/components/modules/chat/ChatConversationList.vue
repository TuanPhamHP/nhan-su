<script setup lang="ts">
	import ChatConversationMenu from '~/components/modules/chat/ChatConversationMenu.vue';
	import ChatConversationRow from '~/components/modules/chat/ChatConversationRow.vue';
	import ChatPeopleList from '~/components/modules/chat/ChatPeopleList.vue';
	import type { ChatListFilter } from '~/stores/chat';
	import type { ChatConversationItem, ChatSettingsBody } from '~/types/chat.types';
	import type { ChatPeopleGroup } from '~/utils/chat-people.utils';
	import { conversationTitle } from '~/utils/chat.utils';

	/**
	 * Cột danh sách cuộc của màn Nhắn tin (UI-01, F-02): tìm theo tên người hoặc tên nhóm (máy chủ so không dấu), lọc Tất
	 * cả / Chưa đọc, cuộc có tin mới nhất lên đầu, cuộc chưa đọc in đậm kèm số. Đây là cách nhân viên biết có tin mới, thay
	 * cho chuông thông báo.
	 *
	 * Lô 1B: cuộc ghim đứng đầu (biểu tượng ghim), cuộc tắt thông báo có chuông gạch và số chưa đọc màu xám, dấu `@` khi có
	 * tin nhắc mình. Nút "…" (hay chuột phải) mở menu Ghim, Tắt thông báo.
	 *
	 * Lối vào nhanh (mục 22, chỗ chốt 42, 43): dưới các cuộc là mục "Đồng nghiệp" chia phòng ban, bấm một người là nhắn
	 * riêng, nên không còn nút bút "Trò chuyện riêng". Mục này chỉ hiện ở bộ lọc Tất cả, và khi đã tải hết các trang cuộc:
	 * cuộn tới cuối thì tải nốt cuộc trước rồi mới tới danh bạ.
	 *
	 * Chủ dự án yêu cầu 25/12/2026: danh sách chỉ nhận cuộc đã có tin (trang lọc trước khi truyền vào); mục "Đồng nghiệp"
	 * đóng, mở được (`peopleOpen`, bấm tiêu đề thì báo `toggle-people`); dòng của cuộc đang mở nổi rõ (`ChatConversationRow`).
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
		/** Danh bạ đã dựng (bỏ chính mình, người đã nghỉ, người đã có trò chuyện riêng ở trên, lọc theo chữ tìm). */
		peopleGroups: ChatPeopleGroup[];
		peopleLoading: boolean;
		peopleError: boolean;
		/** Người đang được mở cuộc. */
		openingPerson: number | null;
		/** Mục "Đồng nghiệp" đang mở (`chatPeopleOpen`: đang tìm thì luôn mở). */
		peopleOpen: boolean;
	}>();

	const emit = defineEmits<{
		select: [id: number];
		'update:filter': [value: ChatListFilter];
		'update:search': [value: string];
		'load-more': [];
		'new-group': [];
		settings: [id: number, body: ChatSettingsBody];
		'select-person': [employeeId: number];
		'retry-people': [];
		'toggle-people': [];
	}>();

	const showPeople = computed(() => props.filter === 'all' && props.loaded && !props.hasMore);

	/** Menu Ghim, Tắt thông báo của một dòng. */
	const rowMenu = ref<{ conversation: ChatConversationItem; anchor: DOMRect } | null>(null);

	function openRowMenu(c: ChatConversationItem, anchor: DOMRect): void {
		rowMenu.value = { conversation: c, anchor };
	}

	function onRowContext(e: MouseEvent, c: ChatConversationItem): void {
		e.preventDefault();
		openRowMenu(c, new DOMRect(e.clientX, e.clientY, 0, 0));
	}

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
		return 'Chưa có cuộc trò chuyện nào. Bấm vào một đồng nghiệp bên dưới để nhắn.';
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

			<div v-for="c in conversations" :key="c.id" class="group/row relative" @contextmenu="onRowContext($event, c)">
				<ChatConversationRow
					:conversation="c"
					:active="c.id === activeId"
					:my-id="myId"
					:now="now"
					hover-menu
					@click="emit('select', c.id)"
				/>
				<!-- Máy có chuột: rê vào dòng hiện nút "…"; màn cảm ứng dùng nhấn giữ (chuột phải). -->
				<button
					type="button"
					class="absolute top-1.5 right-2 hidden rounded-lg bg-white/90 p-1 text-gray-500 shadow-sm hover:text-gray-800 [@media(hover:hover)]:group-hover/row:block dark:bg-gray-800/90 dark:text-gray-300"
					:aria-label="`Cài đặt cuộc ${conversationTitle(c)}`"
					title="Ghim, tắt thông báo"
					:data-chat-row-more="c.id"
					@click.stop="openRowMenu(c, ($event.currentTarget as HTMLElement).getBoundingClientRect())"
				>
					<Icon name="heroicons:ellipsis-horizontal" class="h-4 w-4" />
				</button>
			</div>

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

			<ChatPeopleList
				v-if="showPeople"
				:class="conversations.length ? 'mt-1 border-t border-gray-100 dark:border-gray-700' : ''"
				:groups="peopleGroups"
				:loading="peopleLoading"
				:error="peopleError"
				:search="search"
				:opening-id="openingPerson"
				collapsible
				:open="peopleOpen"
				@select="id => emit('select-person', id)"
				@retry="emit('retry-people')"
				@toggle="emit('toggle-people')"
			/>
		</div>

		<ChatConversationMenu
			v-if="rowMenu"
			:conversation="rowMenu.conversation"
			:anchor="rowMenu.anchor"
			@close="rowMenu = null"
			@settings="body => rowMenu && emit('settings', rowMenu.conversation.id, body)"
		/>
	</div>
</template>
