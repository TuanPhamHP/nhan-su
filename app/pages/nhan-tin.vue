<script setup lang="ts">
	import ChatConversationList from '~/components/modules/chat/ChatConversationList.vue';
	import ChatNewConversationDialog from '~/components/modules/chat/ChatNewConversationDialog.vue';
	import { useChatStore, type ChatListFilter } from '~/stores/chat';
	import { useDirectoryStore } from '~/stores/directory';
	import type { ChatSettingsBody } from '~/types/chat.types';
	import {
		chatPeopleGroups,
		chatPeopleOpen,
		chatPeopleOpenKey,
		directPartnerIds,
		readChatPeopleOpen,
		writeChatPeopleOpen,
	} from '~/utils/chat-people.utils';

	/**
	 * Màn Nhắn tin (UI-01, `docs/backend/bridges/chat.md`): danh sách cuộc bên trái, cuộc đang mở bên phải
	 * (`nhan-tin/[id].vue`, `<NuxtPage />` bên dưới). Màn hẹp còn một cột: `/nhan-tin` là danh sách, `/nhan-tin/:id` là
	 * khung cuộc có nút quay lại.
	 *
	 * Trang cha giữ danh sách sống khi chuyển cuộc, nên bấm cuộc khác không tải lại cột trái.
	 *
	 * Từ 25/12/2026 (mục 22) dưới danh sách cuộc có mục "Đồng nghiệp": mọi người trong công ty chia phòng ban, bấm là nhắn
	 * riêng. Ô tìm lọc cả hai phần: phía cuộc tìm trên máy chủ như cũ, phía danh bạ lọc tại máy, không phân biệt dấu.
	 *
	 * Góp ý của chủ dự án 25/12/2026 (bản develop ở .118):
	 * - Vào trang thì thanh bên thu về dạng icon ở máy tính, rời trang thì trả lại như trước (`collapseSidebar`).
	 * - Danh sách chỉ hiện cuộc đã có tin: trò chuyện riêng vừa mở chưa có tin không có dòng, người đó vẫn ở "Đồng nghiệp".
	 * - Mục "Đồng nghiệp" đóng, mở được, nhớ lựa chọn theo công ty và người dùng.
	 * - Dòng của cuộc đang mở nổi rõ; cuộc đang mở lấy theo địa chỉ `/nhan-tin/:id`, đúng cuộc khung bên phải đang hiện.
	 */
	// `fullBleed`: layout bỏ lề quanh vùng chính, màn Nhắn tin chiếm trọn từ dưới thanh trên cùng tới đáy, sát thanh bên như
	// Zalo (chủ dự án yêu cầu 25/12/2026). `collapseSidebar`: layout thu thanh bên khi vào, trả lại khi rời (`useSidebar`).
	// Trang con `/nhan-tin/:id` nhận theo vì vue-router gộp `meta` của trang cha.
	definePageMeta({ title: 'Nhắn tin', fullBleed: true, collapseSidebar: true });

	const route = useRoute();
	const router = useRouter();
	const toast = useToast();
	const store = useChatStore();
	const { conversations, filter, search, listLoading, listLoaded, nextCursor, loadingMore } = storeToRefs(store);
	const { user, company } = useAuth();
	const directory = useDirectoryStore();
	const { employees, loaded: directoryLoaded, loading: directoryLoading } = storeToRefs(directory);
	const { start, reconnecting } = useChatRealtime();
	const { opening: openingPerson, openDirectChat } = useChatDirect();

	const openId = computed(() => {
		const raw = (route.params as { id?: string | string[] }).id;
		const n = Number(Array.isArray(raw) ? raw[0] : raw);
		return Number.isInteger(n) && n > 0 ? n : null;
	});

	/**
	 * Cuộc hiện ở danh sách: chỉ cuộc đã có tin. Store không còn thêm dòng tạm vào danh sách, lọc ở đây để chắc chắn không
	 * có dòng "Chưa có tin nhắn"; người kia của trò chuyện riêng chưa có tin vẫn ở mục "Đồng nghiệp".
	 */
	const listed = computed(() => conversations.value.filter(c => c.lastMessage));

	const searchText = ref(search.value);
	let searchTimer: ReturnType<typeof setTimeout> | null = null;

	async function reload(): Promise<void> {
		try {
			await store.loadConversations();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Chưa tải được danh sách cuộc trò chuyện.');
		}
	}

	function onSearch(value: string): void {
		searchText.value = value;
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			void store.setSearch(value).catch(err => toast.error(err instanceof Error ? err.message : 'Chưa tìm được.'));
		}, 300);
	}

	function onFilter(value: ChatListFilter): void {
		if (value === filter.value) return;
		void store.setFilter(value).catch(err => toast.error(err instanceof Error ? err.message : 'Chưa lọc được.'));
	}

	function onLoadMore(): void {
		void store.loadMoreConversations().catch(() => toast.error('Chưa tải thêm được cuộc trò chuyện.'));
	}

	function select(id: number): void {
		if (id === openId.value) return;
		void router.push(`/nhan-tin/${id}`);
	}

	/** Ghim, tắt thông báo từ menu của một dòng (lô 1B). */
	async function onSettings(id: number, body: ChatSettingsBody): Promise<void> {
		try {
			await store.updateSettings(id, body);
			if ('pinned' in body) toast.success(body.pinned ? 'Đã ghim cuộc trò chuyện lên đầu danh sách.' : 'Đã bỏ ghim cuộc trò chuyện.');
			else toast.success(body.mute ? 'Đã tắt thông báo.' : 'Đã bật lại thông báo.');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Chưa đổi được cài đặt.');
		}
	}

	// ─── Danh bạ: mục "Đồng nghiệp" (mục 22) ─────────────────────────────────
	/**
	 * Đã thử tải danh bạ ở trang này. Store danh bạ không giữ lỗi, và layout có thể đang tải dở khi trang gọi `load()` (lần
	 * gọi đó về ngay), nên "đã thử mà vẫn chưa có, không còn đang tải" nghĩa là lần tải gần nhất lỗi.
	 */
	const directoryTried = ref(false);
	const peopleError = computed(() => directoryTried.value && !directoryLoaded.value && !directoryLoading.value);

	async function loadPeople(): Promise<void> {
		directoryTried.value = true;
		try {
			await directory.load();
		} catch {
			// Mục "Đồng nghiệp" tự hiện dòng báo kèm nút Thử lại.
		}
	}

	/** Bỏ chính mình, người đã nghỉ, người đã có trò chuyện riêng trong danh sách cuộc đang hiện; lọc theo chữ đang gõ. */
	const peopleGroups = computed(() =>
		chatPeopleGroups(employees.value, {
			myId: user.value?.id ?? null,
			excludeIds: directPartnerIds(listed.value),
			search: searchText.value,
		}),
	);

	function onSelectPerson(employeeId: number): void {
		void openDirectChat(employeeId);
	}

	// ─── Mục "Đồng nghiệp" đóng, mở (chủ dự án yêu cầu 25/12/2026) ──────────
	function safeLocal(): Storage | null {
		try {
			return window.localStorage;
		} catch {
			return null;
		}
	}

	const peopleKey = computed(() => chatPeopleOpenKey(company.value?.code, user.value?.id));
	/** Lựa chọn người dùng đã tự bấm, nhớ theo công ty và người dùng; `null` là chưa bấm lần nào, dùng mặc định. */
	const peopleRemembered = ref<boolean | null>(null);
	watch(peopleKey, key => (peopleRemembered.value = readChatPeopleOpen(safeLocal(), key)), { immediate: true });

	/**
	 * Mặc định khi chưa bấm lần nào: có cuộc nào chưa. Chốt một lần, lúc danh sách Tất cả (không tìm) đã tải, để gửi tin đầu
	 * xong (danh sách từ rỗng thành một cuộc) mục không tự gập lại ngay dưới tay người dùng.
	 */
	const peopleHasConversations = ref<boolean | null>(null);
	watchEffect(() => {
		if (peopleHasConversations.value !== null) return;
		if (!listLoaded.value || listLoading.value || filter.value !== 'all' || search.value.trim()) return;
		peopleHasConversations.value = listed.value.length > 0;
	});

	const peopleOpen = computed(() =>
		chatPeopleOpen({
			search: searchText.value,
			remembered: peopleRemembered.value,
			hasConversations: peopleHasConversations.value ?? listed.value.length > 0,
		}),
	);

	function togglePeople(): void {
		const next = !peopleOpen.value;
		peopleRemembered.value = next;
		writeChatPeopleOpen(safeLocal(), peopleKey.value, next);
	}

	// ─── Tạo nhóm ─────────────────────────────────────────────────────────────
	const groupDialog = ref(false);

	/** Bộ chọn người trong hộp thoại tự tải danh bạ, tải lỗi thì tự báo kèm nút Thử lại (mục 23.3). */
	function openGroupDialog(): void {
		groupDialog.value = true;
	}

	function onCreated(id: number): void {
		groupDialog.value = false;
		void router.push(`/nhan-tin/${id}`);
	}

	onMounted(() => {
		start();
		void reload();
		void store.fetchUnreadCount().catch(() => undefined);
		void loadPeople();
	});

	onBeforeUnmount(() => {
		if (searchTimer) clearTimeout(searchTimer);
	});
</script>

<template>
	<!--
		Máy tính: hai cột chiếm trọn vùng chính (layout bỏ lề nhờ `fullBleed`), không bo góc, viền hay bóng; chỉ còn đường kẻ
		mảnh ngăn hai cột.
		Điện thoại: khung cố định ngay dưới thanh trên cùng tới đáy màn hình, để ô soạn luôn nằm sát đáy
		và trang không cuộn theo lề dưới dành cho nút nổi.
	-->
	<div
		class="fixed inset-x-0 top-16 bottom-0 z-10 flex flex-col overflow-hidden bg-white md:static md:z-auto md:min-h-0 md:flex-1 dark:bg-gray-800"
		:style="{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }"
	>
		<div
			v-if="reconnecting"
			class="flex items-center justify-center gap-2 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
			role="status"
			data-chat-reconnecting
		>
			<Icon name="heroicons:arrow-path" class="h-3.5 w-3.5 animate-spin" />
			Đang kết nối lại…
		</div>

		<div class="flex min-h-0 flex-1">
			<ChatConversationList
				:class="[
					'w-full border-gray-200 md:flex md:w-80 md:shrink-0 md:border-r lg:w-96 dark:border-gray-700',
					openId ? 'hidden' : 'flex',
				]"
				:conversations="listed"
				:active-id="openId"
				:my-id="user?.id ?? null"
				:filter="filter"
				:search="searchText"
				:loading="listLoading"
				:loaded="listLoaded"
				:has-more="!!nextCursor"
				:loading-more="loadingMore"
				:people-groups="peopleGroups"
				:people-loading="directoryLoading"
				:people-error="peopleError"
				:opening-person="openingPerson"
				:people-open="peopleOpen"
				@select="select"
				@update:filter="onFilter"
				@update:search="onSearch"
				@load-more="onLoadMore"
				@new-group="openGroupDialog"
				@settings="onSettings"
				@select-person="onSelectPerson"
				@retry-people="loadPeople"
				@toggle-people="togglePeople"
			/>

			<div :class="['min-w-0 flex-1 md:flex', openId ? 'flex' : 'hidden']">
				<NuxtPage />
			</div>
		</div>

		<ChatNewConversationDialog v-if="groupDialog" @close="groupDialog = false" @created="onCreated" />
	</div>
</template>
