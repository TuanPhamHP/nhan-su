<script setup lang="ts">
	import ChatConversationRow from '~/components/modules/chat/ChatConversationRow.vue';
	import ChatPeopleList from '~/components/modules/chat/ChatPeopleList.vue';
	import { useChatService } from '~/services';
	import { useChatStore } from '~/stores/chat';
	import { useChatDockStore } from '~/stores/chat-dock';
	import { useDirectoryStore } from '~/stores/directory';
	import type { ChatConversationItem } from '~/types/chat.types';
	import { chatPeopleGroups, directPartnerIds } from '~/utils/chat-people.utils';

	/**
	 * Khung nhắn nhanh, xổ xuống từ biểu tượng Nhắn tin ở thanh trên cùng (thiết kế `20-chat.md` mục 22, chỗ chốt 34, 38,
	 * 39, 44). Từ trên xuống: tiêu đề, ô tìm, "Gần đây" (8 cuộc), "Đồng nghiệp" chia phòng ban, cuối khung là link mở trang
	 * Nhắn tin.
	 *
	 * "Gần đây" khung tự tải bằng `GET /chat/conversations?limit=8&search=` mỗi lần mở hoặc gõ tìm, không dùng danh sách và
	 * bộ lọc của màn Nhắn tin (đụng bộ lọc chung thì màn đó đổi theo). Danh sách của store đã tải thì dòng lấy bản của store,
	 * vì bản đó được kênh `/chat` giữ cho đúng số chưa đọc.
	 *
	 * Bấm một dòng: ở màn Nhắn tin hay màn hẹp dưới 768px thì sang `/nhan-tin/:id`, còn lại mở cửa sổ chat nổi. Bấm đồng
	 * nghiệp thì mở trò chuyện riêng trước; đang mở một người thì bấm người khác bị bỏ qua.
	 */
	const props = defineProps<{ open: boolean }>();
	const emit = defineEmits<{ close: [] }>();

	/** "Gần đây" tối đa 8 cuộc (chỗ chốt 34). */
	const RECENT_LIMIT = 8;
	const SEARCH_DELAY_MS = 300;

	const router = useRouter();
	const { user } = useAuth();
	const chat = useChatStore();
	const { conversations: storeConversations, listLoaded } = storeToRefs(chat);
	const dock = useChatDockStore();
	const { canDock } = useChatDockPlace();
	const directory = useDirectoryStore();
	const { employees, loaded: directoryLoaded, loading: directoryLoading } = storeToRefs(directory);
	const { opening, openDirect } = useChatDirect();

	const input = ref<HTMLInputElement | null>(null);
	const searchText = ref('');
	const now = ref(new Date());
	let searchTimer: ReturnType<typeof setTimeout> | null = null;

	// ─── Gần đây ────────────────────────────────────────────────────────────
	const recent = ref<ChatConversationItem[]>([]);
	const recentLoading = ref(false);
	const recentError = ref(false);
	/** Lượt tải mới nhất: gõ nhanh thì kết quả của lượt cũ về sau bị bỏ. */
	let recentRequest = 0;

	async function loadRecent(): Promise<void> {
		const request = ++recentRequest;
		recentLoading.value = true;
		recentError.value = false;
		try {
			const page = await useChatService().listConversations({ limit: RECENT_LIMIT, search: searchText.value });
			if (request !== recentRequest) return;
			recent.value = page.data;
		} catch {
			if (request !== recentRequest) return;
			recentError.value = true;
		} finally {
			if (request === recentRequest) recentLoading.value = false;
		}
	}

	/** Chỉ cuộc đã có tin: trò chuyện riêng chưa có tin không hiện, người đó vẫn ở mục "Đồng nghiệp" (25/12/2026). */
	const recentRows = computed(() =>
		recent.value
			.map(r => (listLoaded.value ? storeConversations.value.find(c => c.id === r.id) : undefined) ?? r)
			.filter(c => c.lastMessage),
	);

	// ─── Đồng nghiệp ────────────────────────────────────────────────────────
	/** Như màn Nhắn tin: store danh bạ không giữ lỗi, nên "đã thử, chưa có, không còn đang tải" là lần tải gần nhất lỗi. */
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

	/** Người đã có trò chuyện riêng ở "Gần đây" thì không lặp lại; lọc tại máy theo chữ đang gõ, không phân biệt dấu. */
	const peopleGroups = computed(() =>
		chatPeopleGroups(employees.value, {
			myId: user.value?.id ?? null,
			excludeIds: directPartnerIds(recentRows.value),
			search: searchText.value,
		}),
	);

	// ─── Mở, tìm, đóng ──────────────────────────────────────────────────────
	watch(
		() => props.open,
		async open => {
			if (searchTimer) clearTimeout(searchTimer);
			if (!open) return;
			searchText.value = '';
			now.value = new Date();
			void loadRecent();
			void loadPeople();
			await nextTick();
			input.value?.focus();
		},
	);

	function onSearch(value: string): void {
		searchText.value = value;
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => void loadRecent(), SEARCH_DELAY_MS);
	}

	useEscapeKey(
		() => emit('close'),
		() => props.open,
	);

	onBeforeUnmount(() => {
		if (searchTimer) clearTimeout(searchTimer);
	});

	/** Mở cuộc ở cửa sổ chat nổi khi được (chỗ chốt 38, 39), không thì sang màn Nhắn tin. */
	function show(conversationId: number): void {
		if (canDock.value) dock.open(conversationId);
		else void router.push(`/nhan-tin/${conversationId}`);
		emit('close');
	}

	function selectConversation(id: number): void {
		if (opening.value !== null) return;
		show(id);
	}

	function selectPerson(employeeId: number): void {
		void openDirect(employeeId, id => show(id));
	}
</script>

<template>
	<Transition
		enter-active-class="transition-all duration-200 ease-out"
		enter-from-class="opacity-0 scale-95 -translate-y-2"
		enter-to-class="opacity-100 scale-100 translate-y-0"
		leave-active-class="transition-all duration-150 ease-in"
		leave-from-class="opacity-100 scale-100 translate-y-0"
		leave-to-class="opacity-0 scale-95 -translate-y-2"
	>
		<div
			v-if="open"
			class="fixed inset-x-2 top-[68px] z-50 flex max-h-[70vh] max-w-[calc(100vw-1rem)] flex-col rounded-xl border border-gray-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[360px] dark:border-gray-700 dark:bg-gray-800"
			role="dialog"
			aria-label="Nhắn tin"
			data-chat-quick-panel
		>
			<div class="flex-shrink-0 space-y-2 border-b border-gray-100 px-4 pt-3 pb-3 dark:border-gray-700">
				<p class="text-sm font-semibold text-gray-800 dark:text-gray-200">Nhắn tin</p>
				<label class="relative block">
					<span class="sr-only">Tìm người hoặc nhóm</span>
					<Icon
						name="heroicons:magnifying-glass"
						class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400"
					/>
					<input
						ref="input"
						:value="searchText"
						type="search"
						placeholder="Tìm người hoặc nhóm"
						class="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pr-3 pl-9 text-base text-gray-900 placeholder-gray-400 transition focus:border-transparent focus:bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none sm:text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
						data-chat-quick-search
						@input="onSearch(($event.target as HTMLInputElement).value)"
					/>
				</label>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-1">
				<!-- Gần đây: tìm không ra cuộc nào thì ẩn hẳn, phần Đồng nghiệp bên dưới vẫn báo khi không ai khớp. -->
				<section v-if="recentLoading || recentError || recentRows.length || !searchText.trim()" aria-label="Gần đây" data-chat-quick-recent>
					<h3 class="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Gần đây</h3>
					<div v-if="recentLoading && !recentRows.length" class="flex items-center gap-2 px-4 py-3 text-sm text-gray-400">
						<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />
						Đang tải…
					</div>
					<div v-else-if="recentError && !recentRows.length" class="flex items-center justify-between gap-3 px-4 py-3">
						<p class="text-sm text-gray-600 dark:text-gray-300">Chưa tải được cuộc trò chuyện.</p>
						<CommonAppButton size="sm" variant="outline" @click="loadRecent">Thử lại</CommonAppButton>
					</div>
					<p v-else-if="!recentRows.length" class="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">Chưa có cuộc trò chuyện nào.</p>
					<ChatConversationRow
						v-for="c in recentRows"
						:key="c.id"
						:conversation="c"
						:my-id="user?.id ?? null"
						:now="now"
						@click="selectConversation(c.id)"
					/>
				</section>

				<ChatPeopleList
					:class="recentRows.length || !searchText.trim() ? 'mt-1 border-t border-gray-100 dark:border-gray-700' : ''"
					:groups="peopleGroups"
					:loading="directoryLoading"
					:error="peopleError"
					:search="searchText"
					:opening-id="opening"
					@select="selectPerson"
					@retry="loadPeople"
				/>
			</div>

			<div class="flex-shrink-0 border-t border-gray-100 dark:border-gray-700">
				<NuxtLink
					to="/nhan-tin"
					class="flex items-center justify-center py-2.5 text-xs font-medium text-brand-600 transition-colors hover:bg-gray-50 dark:text-brand-400 dark:hover:bg-gray-700/50 rounded-b-xl"
					data-chat-quick-open-page
					@click="emit('close')"
				>
					Mở trang Nhắn tin
				</NuxtLink>
			</div>
		</div>
	</Transition>
</template>
