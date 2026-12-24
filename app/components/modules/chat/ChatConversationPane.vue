<script setup lang="ts">
	import ChatComposer from '~/components/modules/chat/ChatComposer.vue';
	import ChatMessageGroup from '~/components/modules/chat/ChatMessageGroup.vue';
	import { useChatStore } from '~/stores/chat';
	import { useDirectoryStore } from '~/stores/directory';
	import {
		CHAT_BODY_MAX,
		canSendBody,
		chatShortName,
		conversationAvatar,
		conversationTitle,
		groupMessages,
		readOnlyNotice,
		typingLabel,
	} from '~/utils/chat.utils';

	/**
	 * Khung một cuộc trò chuyện (UI-01, bên phải màn Nhắn tin; màn hẹp thì chiếm cả màn hình, có nút quay lại).
	 *
	 * Mở cuộc thì tải chi tiết và 50 tin mới nhất; cuộn lên tải tin cũ mà không nhảy vị trí; đang thấy tin cuối thì báo đã
	 * đọc (store tự giới hạn 2 giây một lần). Tin mới qua socket do store gộp, khung chỉ lo cuộn và hiện.
	 */
	const props = defineProps<{ conversationId: number }>();

	const emit = defineEmits<{ back: [] }>();

	const store = useChatStore();
	const { activeDetail, activeConversation, messages, hasOlder, loadingMessages, loadingOlder, typing } = storeToRefs(store);
	const { user } = useAuth();
	const directory = useDirectoryStore();
	const { employees } = storeToRefs(directory);
	const toast = useToast();
	const { emitTyping } = useChatRealtime();

	const draft = ref('');
	const loadError = ref<string | null>(null);
	const composer = ref<InstanceType<typeof ChatComposer> | null>(null);

	const myId = computed(() => user.value?.id ?? null);
	const items = computed(() => groupMessages(messages.value, myId.value));
	const isGroup = computed(() => (activeConversation.value ?? activeDetail.value)?.type === 'GROUP');

	const { scroller, forceScroll, nearBottom, onScroll, showScrollDown, scrollToBottom, onComposerFocus, prependKeepingPosition } =
		useChatAutoScroll(
			() => {
				const last = messages.value[messages.value.length - 1];
				return `${messages.value.length}|${last?.id ?? ''}|${last?.localState ?? ''}`;
			},
			() => messages.value.length > 0,
		);

	/** Ảnh người gửi lấy từ danh bạ theo `sender.id` (đã ký qua `GET /employees`), rồi tới thành viên của cuộc. */
	const avatarById = computed(() => {
		const map = new Map<number, string | null>();
		for (const m of activeDetail.value?.members ?? []) map.set(m.employee.id, m.employee.avatarUrl);
		for (const e of employees.value) if (e.avatarUrl) map.set(e.id, e.avatarUrl);
		return map;
	});

	const title = computed(() => {
		const c = activeConversation.value;
		if (c) return conversationTitle(c);
		const d = activeDetail.value;
		if (!d) return '';
		return d.title ?? d.members.find(m => m.employee.id !== myId.value)?.employee.fullName ?? 'Cuộc trò chuyện';
	});

	const subtitle = computed(() => {
		const c = activeConversation.value;
		if (!c) return '';
		if (c.type === 'GROUP') return `${activeDetail.value?.members.length ?? c.memberCount} thành viên`;
		if (c.other?.status === 'INACTIVE') return 'Đã nghỉ việc';
		return 'Trò chuyện riêng';
	});

	const readOnly = computed(() => !!activeConversation.value?.readOnly);
	const canSend = computed(() => !readOnly.value && canSendBody(draft.value));

	const typingText = computed(() => {
		void typing.value;
		const ids = store.typingIn(props.conversationId);
		if (!ids.length) return '';
		const names = ids.map(id => {
			const member = activeDetail.value?.members.find(m => m.employee.id === id)?.employee.fullName;
			return chatShortName(member ?? employees.value.find(e => e.id === id)?.fullName ?? 'Ai đó');
		});
		return typingLabel(names);
	});

	function visible(): boolean {
		return document.visibilityState === 'visible';
	}

	/** Đang thấy tin cuối (ở sát đáy, tab đang mở) thì báo đã đọc. */
	function readIfSeen(): void {
		if (visible() && nearBottom()) store.markActiveRead();
	}

	async function open(id: number): Promise<void> {
		loadError.value = null;
		draft.value = '';
		forceScroll.value = true;
		try {
			await store.openConversation(id);
			if (id !== props.conversationId) return;
			await nextTick();
			scrollToBottom(false);
			readIfSeen();
			if (!readOnly.value && window.matchMedia('(min-width: 768px)').matches) composer.value?.focus();
		} catch (err) {
			if (id !== props.conversationId) return;
			loadError.value = err instanceof Error ? err.message : 'Chưa mở được cuộc trò chuyện.';
		}
	}

	watch(
		() => props.conversationId,
		id => void open(id),
		{ immediate: true },
	);

	// Tin mới vào cuộc đang mở: đang ở đáy thì khung tự cuộn (useChatAutoScroll), rồi báo đã đọc.
	watch(
		() => messages.value.length,
		() => void nextTick(readIfSeen),
	);

	async function onScrollMessages(): Promise<void> {
		onScroll();
		const el = scroller.value;
		if (!el) return;
		if (nearBottom()) readIfSeen();
		if (el.scrollTop < 120 && hasOlder.value && !loadingOlder.value) {
			try {
				await prependKeepingPosition(() => store.loadOlder());
			} catch (err) {
				toast.error(err instanceof Error ? err.message : 'Chưa tải được tin cũ.');
			}
		}
	}

	function onVisibility(): void {
		if (visible()) readIfSeen();
	}

	onMounted(() => {
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('focus', onVisibility);
	});
	onBeforeUnmount(() => {
		document.removeEventListener('visibilitychange', onVisibility);
		window.removeEventListener('focus', onVisibility);
		store.closeConversation(props.conversationId);
	});

	function onDraft(value: string): void {
		draft.value = value;
		if (value.trim()) emitTyping(props.conversationId);
	}

	async function send(): Promise<void> {
		if (!canSend.value) return;
		const text = draft.value;
		draft.value = '';
		forceScroll.value = true;
		try {
			await store.send(text);
		} catch {
			// Bong bóng tự hiện lỗi kèm nút Gửi lại; không toast thêm.
		}
	}

	async function retry(clientMessageId: string): Promise<void> {
		forceScroll.value = true;
		try {
			await store.retry(clientMessageId);
		} catch {
			// Như `send`.
		}
	}
</script>

<template>
	<section class="flex min-h-0 min-w-0 flex-1 flex-col bg-gray-50 dark:bg-gray-900/30" aria-label="Cuộc trò chuyện">
		<header
			class="flex items-center gap-3 border-b border-gray-200 bg-white px-3 py-2.5 dark:border-gray-700 dark:bg-gray-800"
		>
			<button
				type="button"
				class="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 md:hidden dark:text-gray-400 dark:hover:bg-gray-700"
				aria-label="Quay lại danh sách"
				title="Quay lại"
				@click="emit('back')"
			>
				<Icon name="heroicons:arrow-left" class="h-5 w-5" />
			</button>
			<template v-if="activeConversation || activeDetail">
				<div
					v-if="isGroup && !(activeConversation && conversationAvatar(activeConversation))"
					class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-nav-active-bg)] text-[var(--color-nav-active-text)] dark:bg-gray-700 dark:text-gray-200"
				>
					<Icon name="heroicons:user-group" class="h-5 w-5" />
				</div>
				<CommonAppAvatar
					v-else
					:src="activeConversation ? conversationAvatar(activeConversation) : null"
					:name="title"
					size="sm"
				/>
				<div class="min-w-0">
					<h2 class="truncate text-sm font-semibold text-gray-900 dark:text-gray-50">{{ title }}</h2>
					<p class="truncate text-[11px] text-gray-500 dark:text-gray-400">{{ subtitle }}</p>
				</div>
			</template>
		</header>

		<div class="relative flex min-h-0 flex-1 flex-col">
			<div
				ref="scroller"
				class="flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4"
				data-chat-scroller
				@scroll.passive="onScrollMessages"
			>
				<div v-if="loadingMessages && !messages.length" class="flex h-full items-center justify-center gap-2 text-sm text-gray-400">
					<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />
					Đang tải tin nhắn…
				</div>
				<div v-else-if="loadError" class="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
					<p class="text-sm text-gray-600 dark:text-gray-300">{{ loadError }}</p>
					<CommonAppButton size="sm" variant="outline" @click="open(conversationId)">Thử lại</CommonAppButton>
				</div>
				<p v-else-if="!messages.length" class="flex h-full items-center justify-center px-6 text-center text-sm text-gray-500">
					Chưa có tin nhắn nào. Bạn gửi lời chào đầu tiên nhé.
				</p>

				<div v-else class="flex w-full flex-col gap-3">
					<template v-for="item in items" :key="item.key">
						<div v-if="item.type === 'day'" class="flex justify-center">
							<span class="rounded-full bg-gray-200/70 px-3 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-gray-700/60 dark:text-gray-300">
								{{ item.label }}
							</span>
						</div>
						<p
							v-else-if="item.type === 'system'"
							class="mx-auto max-w-[90%] text-center text-[12px] text-gray-500 dark:text-gray-400"
							:data-chat-seq="item.message.seq"
						>
							{{ item.message.preview }}
						</p>
						<ChatMessageGroup
							v-else
							:messages="item.messages"
							:mine="item.mine"
							:sender-name="item.senderName"
							:avatar-url="avatarById.get(item.senderId) ?? null"
							:show-name="isGroup"
							@retry="retry"
							@discard="store.discard"
						/>
					</template>
				</div>
			</div>

			<!-- Nổi trên khung, không chèn vào luồng tin: chèn vào sẽ đẩy tin đang đọc xuống rồi kéo lên khi tải xong. -->
			<div
				v-if="loadingOlder"
				class="pointer-events-none absolute top-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs text-gray-500 shadow dark:bg-gray-800 dark:text-gray-300"
			>
				<Icon name="heroicons:arrow-path" class="h-3.5 w-3.5 animate-spin" />
				Đang tải tin cũ…
			</div>

			<Transition
				enter-active-class="transition duration-150"
				enter-from-class="opacity-0 translate-y-1"
				leave-active-class="transition duration-150"
				leave-to-class="opacity-0 translate-y-1"
			>
				<button
					v-if="showScrollDown"
					type="button"
					title="Xuống tin mới nhất"
					aria-label="Cuộn xuống tin nhắn mới nhất"
					class="absolute bottom-3 left-1/2 z-10 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-md transition hover:text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:text-gray-50"
					@click="scrollToBottom()"
				>
					<Icon name="heroicons:arrow-down" class="h-4 w-4" />
				</button>
			</Transition>
		</div>

		<p class="h-5 truncate px-4 text-[11px] italic text-gray-500 dark:text-gray-400" aria-live="polite" data-chat-typing>
			{{ typingText }}
		</p>

		<div
			v-if="readOnly && activeConversation"
			class="flex items-center justify-center gap-2 border-t border-gray-200 bg-white px-4 py-4 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
			data-chat-readonly
		>
			<Icon name="heroicons:lock-closed" class="h-4 w-4 shrink-0" />
			{{ readOnlyNotice(activeConversation) }}
		</div>
		<ChatComposer
			v-else
			ref="composer"
			:model-value="draft"
			:can-send="canSend"
			:maxlength="CHAT_BODY_MAX"
			:disabled="!activeConversation"
			placeholder="Nhập tin nhắn…"
			send-title="Gửi tin"
			@update:model-value="onDraft"
			@send="send"
			@focus="onComposerFocus"
		/>
	</section>
</template>
