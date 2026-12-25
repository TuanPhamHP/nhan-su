<script setup lang="ts">
	import ChatAddMembersDialog from '~/components/modules/chat/ChatAddMembersDialog.vue';
	import ChatConfirmDialog from '~/components/modules/chat/ChatConfirmDialog.vue';
	import ChatImageViewer from '~/components/modules/chat/ChatImageViewer.vue';
	import ChatInfoPanel from '~/components/modules/chat/ChatInfoPanel.vue';
	import ChatMessageComposer from '~/components/modules/chat/ChatMessageComposer.vue';
	import ChatMessageGroup from '~/components/modules/chat/ChatMessageGroup.vue';
	import ChatMessageMenu, { type ChatMessageAction } from '~/components/modules/chat/ChatMessageMenu.vue';
	import ChatNewConversationDialog from '~/components/modules/chat/ChatNewConversationDialog.vue';
	import ChatTaskDialog from '~/components/modules/chat/ChatTaskDialog.vue';
	import { useChatService } from '~/services';
	import { useAuthStore } from '~/stores/auth';
	import { useChatStore } from '~/stores/chat';
	import { useChatDockStore } from '~/stores/chat-dock';
	import { useChatStickerStore } from '~/stores/chat-stickers';
	import { useDirectoryStore } from '~/stores/directory';
	import type {
		ChatAttachment,
		ChatGalleryItem,
		ChatLinkPreview,
		ChatMessageView,
		ChatReactionKey,
		ChatSticker,
	} from '~/types/chat.types';
	import { isChatStickerUnavailable } from '~/utils/chat-sticker.utils';
	import { groupPermissions, messageActions, type ChatConversationContext } from '~/utils/chat-permissions.utils';
	import { canAssignFromMessage, tasksModuleEnabled } from '~/utils/chat-task.utils';
	import {
		chatDaySections,
		chatShortName,
		conversationAvatar,
		conversationTitle,
		groupMessages,
		myReaction,
		readOnlyNotice,
		seenInfo,
		stripMentionTokens,
		systemJumpSeq,
		typingLabel,
	} from '~/utils/chat.utils';

	/**
	 * Khung một cuộc trò chuyện (UI-01, bên phải màn Nhắn tin; màn hẹp thì chiếm cả màn hình, có nút quay lại).
	 *
	 * Mở cuộc thì tải chi tiết, 50 tin mới nhất và tin ghim; cuộn lên tải tin cũ mà không nhảy vị trí; đang thấy tin cuối thì
	 * báo đã đọc (store tự giới hạn 2 giây một lần). Tin mới qua socket do store gộp, khung chỉ lo cuộn và hiện.
	 *
	 * Lô 1B: menu của tin (rê chuột, chuột phải, nhấn giữ), trả lời, sửa, thu hồi, cảm xúc, ghim; ảnh, file (kéo thả vào
	 * khung, dán, nút đính kèm); khung tin ghim trên cùng; mở tới một tin (`aroundSeq`) rồi tô sáng; khung thông tin bên phải
	 * (màn hẹp phủ cả khung).
	 *
	 * Lô 1C: nút Giao việc ở ô soạn và mục "Giao việc từ tin này" trong menu tin (chỉ khi công ty có module Công việc), thẻ
	 * việc trong khung (`ChatTaskCard`, tự đổi theo `message.updated`).
	 *
	 * Chế độ gọn `compact` (mục 22, chỗ chốt 40) cho cửa sổ chat nổi: không có nút quay lại, nút tìm tin, khung thông tin;
	 * đầu khung có ba nút của cửa sổ (thu nhỏ, mở rộng, đóng). Bị mời ra hay rời nhóm từ máy khác thì báo rồi `close` thay
	 * cho chuyển về `/nhan-tin`. Các hộp thoại giao việc, xem ảnh, xác nhận vẫn teleport ra `body` như cũ.
	 *
	 * Mỗi khung mở và đóng cuộc bằng mã riêng của mình (`owner`): khung gỡ ra không đóng cuộc mà khung khác vừa mở lại.
	 *
	 * Chỉnh theo Zalo (mục 23, chỗ chốt 46–49): dòng hệ thống ghim, bỏ ghim có link "Xem" nhảy tới tin; nút "Thêm thành
	 * viên" trên đầu khung (cả chế độ gọn), ở trò chuyện riêng là "Tạo nhóm với {tên}"; vạch ngày "T4 23/12/2026", vạch giờ
	 * khi hai tin cách nhau từ 60 phút, giờ trong từng bong bóng. Vạch ngày cũ dính ở mép trên khung tin khi đang cuộn qua
	 * ngày đó (`chatDaySections`), "Hôm nay" thì không dính.
	 */
	const props = withDefaults(
		defineProps<{
			conversationId: number;
			compact?: boolean;
			/** Mở xong thì nhảy tới tin `seq` này và tô sáng (link "Xem tin nhắn gốc" của việc giao từ Nhắn tin). */
			focusSeq?: number | null;
		}>(),
		{ compact: false, focusSeq: null },
	);

	const emit = defineEmits<{ back: []; minimize: []; expand: []; close: []; focused: [] }>();

	/** Mã riêng của khung này cho `openConversation` / `closeConversation`. */
	const owner = Symbol('chat-pane');

	const store = useChatStore();
	const {
		activeDetail,
		activeConversation,
		messages,
		hasOlder,
		hasNewer,
		loadingMessages,
		loadingOlder,
		loadingNewer,
		typing,
		pins,
		highlightSeq,
		removedNotice,
	} = storeToRefs(store);
	const { user } = useAuth();
	const { modules } = storeToRefs(useAuthStore());
	const directory = useDirectoryStore();
	const { employees } = storeToRefs(directory);
	const stickerStore = useChatStickerStore();
	const toast = useToast();
	const router = useRouter();
	const { emitTyping } = useChatRealtime();

	const loadError = ref<string | null>(null);
	const composer = ref<InstanceType<typeof ChatMessageComposer> | null>(null);
	const replyTo = ref<ChatMessageView | null>(null);
	const editing = ref<ChatMessageView | null>(null);
	const narrow = useNarrowScreen();
	/** Menu của một tin đang mở (một menu cho cả khung). */
	const menu = ref<{ message: ChatMessageView; anchor: DOMRect; mode: 'menu' | 'react' } | null>(null);
	const infoOpen = ref(false);
	const infoSearch = ref(false);

	const myId = computed(() => user.value?.id ?? null);
	const items = computed(() => groupMessages(messages.value, myId.value));
	/** Chia theo ngày để vạch ngày cũ dính ở mép trên khi cuộn (chủ dự án yêu cầu 25/12/2026). */
	const sections = computed(() => chatDaySections(items.value));
	const isGroup = computed(() => (activeConversation.value ?? activeDetail.value)?.type === 'GROUP');

	const ctx = computed<ChatConversationContext>(() => ({
		myId: myId.value,
		type: activeDetail.value?.type ?? activeConversation.value?.type ?? 'DIRECT',
		myRole: activeDetail.value?.myRole ?? activeConversation.value?.myRole ?? 'MEMBER',
		readOnly: !!activeConversation.value?.readOnly || !!activeDetail.value?.dissolvedAt,
	}));

	const { scroller, forceScroll, nearBottom, onScroll, showScrollDown, scrollToBottom, onComposerFocus, prependKeepingPosition } =
		useChatAutoScroll(
			() => {
				// Tin cuối cao thêm (cảm xúc, sửa, thu hồi, dòng "Đã xem", xem trước link tới sau) cũng tính là nội dung mới: đang ở
				// đáy thì kéo theo.
				const last = messages.value[messages.value.length - 1];
				const reads = activeDetail.value?.members.map(m => m.lastReadSeq).join(',') ?? '';
				return `${messages.value.length}|${last?.id ?? ''}|${last?.localState ?? ''}|${last?.reactions?.length ?? 0}|${last?.editedAt ?? ''}|${last?.recalled ?? ''}|${last?.erased ?? ''}|${last?.task?.status ?? ''}|${last?.linkPreview?.url ?? ''}|${reads}`;
			},
			() => messages.value.length > 0,
		);

	// ─── Giữ ở đáy khi nội dung đổi chiều cao (chủ dự án yêu cầu 25/12/2026) ──
	/**
	 * Khối tin của cuộc đang mở. Ảnh, thẻ việc, khung xem trước link, phần chia theo ngày dựng xong sau lần cuộn đầu và làm
	 * khối cao thêm; ô soạn cao thêm (xem trước link, trả lời, file chờ gửi) làm khung tin thấp đi. Cả hai đổi mà không có sự
	 * kiện cuộn, nên tin cuối từng bị che một nửa. Theo dõi bằng `ResizeObserver` (khối tin và khung tin), đang ở đáy thì
	 * kéo lại xuống đáy.
	 */
	const listEl = ref<HTMLElement | null>(null);
	/** Đang ở đáy: vừa mở cuộc, vừa gửi, bấm xuống cuối, hay tự cuộn tới sát đáy. Đang đọc tin cũ ở giữa thì false. */
	let pinned = true;
	let resizeObserver: ResizeObserver | null = null;

	function keepBottom(): void {
		const el = scroller.value;
		if (!el || !pinned || hasNewer.value) return;
		el.scrollTop = el.scrollHeight;
	}

	watch(listEl, (el, prev) => {
		if (prev) resizeObserver?.unobserve(prev);
		if (el) resizeObserver?.observe(el);
	});

	/** Ảnh người gửi lấy từ danh bạ theo `sender.id` (đã ký qua `GET /employees`), rồi tới thành viên của cuộc. */
	const avatarById = computed(() => {
		const map = new Map<number, string | null>();
		for (const m of activeDetail.value?.members ?? []) map.set(m.employee.id, m.employee.avatarUrl);
		for (const e of employees.value) if (e.avatarUrl) map.set(e.id, e.avatarUrl);
		return map;
	});

	/** Tên theo id: rê vào cảm xúc thấy ai đã thả. */
	const nameById = computed(() => {
		const map = new Map<number, string>();
		for (const e of employees.value) map.set(e.id, e.fullName);
		for (const m of activeDetail.value?.members ?? []) map.set(m.employee.id, m.employee.fullName);
		if (user.value) map.set(user.value.id, 'Bạn');
		return map;
	});

	const title = computed(() => {
		const c = activeConversation.value;
		if (c) return conversationTitle(c);
		const d = activeDetail.value;
		if (!d) return '';
		return d.title ?? d.members.find(m => m.employee.id !== myId.value)?.employee.fullName ?? 'Cuộc trò chuyện';
	});

	const headerAvatar = computed(() =>
		activeConversation.value ? conversationAvatar(activeConversation.value) : (activeDetail.value?.avatarUrl ?? null),
	);

	const subtitle = computed(() => {
		const c = activeConversation.value;
		if (!c) return '';
		if (c.type === 'GROUP') return `${activeDetail.value?.members.length ?? c.memberCount} thành viên`;
		if (c.other?.status === 'INACTIVE') return 'Đã nghỉ việc';
		return 'Trò chuyện riêng';
	});

	const readOnly = computed(() => !!activeConversation.value?.readOnly);

	/** Lô 1C: công ty có module Công việc thì có nút Giao việc và mục "Giao việc từ tin này". */
	const tasksEnabled = computed(() => tasksModuleEnabled(modules.value));
	const canAssign = computed(() => tasksEnabled.value && !readOnly.value && !!activeConversation.value && !!activeDetail.value);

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

	/** "Đã xem" dưới tin cuối nếu đó là tin của mình (tin hệ thống phía sau không tính). */
	const seenFor = computed(() => {
		if (hasNewer.value) return null;
		const last = [...messages.value].reverse().find(m => m.kind !== 'SYSTEM');
		if (!last || last.localState || last.sender?.id !== myId.value) return null;
		return { id: last.id, info: seenInfo(activeDetail.value, last.seq, myId.value) };
	});

	function groupSeen(groupMessagesList: ChatMessageView[]) {
		const s = seenFor.value;
		if (!s) return null;
		return groupMessagesList.some(m => m.id === s.id) ? s.info : null;
	}

	function visible(): boolean {
		return document.visibilityState === 'visible';
	}

	/** Đang thấy tin cuối (ở sát đáy, tab đang mở) thì báo đã đọc. */
	function readIfSeen(): void {
		if (visible() && nearBottom() && !hasNewer.value) store.markActiveRead();
	}

	async function open(id: number): Promise<void> {
		loadError.value = null;
		replyTo.value = null;
		editing.value = null;
		menu.value = null;
		forceScroll.value = true;
		pinned = true;
		try {
			await store.openConversation(id, owner);
			if (id !== props.conversationId) return;
			await nextTick();
			scrollToBottom(false);
			readIfSeen();
			if (!readOnly.value && window.matchMedia('(min-width: 768px)').matches) composer.value?.focus();
			await focusAsked(id);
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

	// Bị mời ra (hay rời từ máy khác) trong lúc đang mở: đóng khung, báo, về danh sách (cửa sổ chat nổi thì đóng cửa sổ).
	watch(removedNotice, id => {
		if (id == null || id !== props.conversationId) return;
		toast.info('Bạn không còn ở nhóm này.');
		infoOpen.value = false;
		if (props.compact) emit('close');
		else void router.push('/nhan-tin');
	});

	async function onScrollMessages(): Promise<void> {
		onScroll();
		// Cuộn lên đọc tin cũ thì thôi giữ ở đáy; cuộn về sát đáy (kể cả khung tự kéo xuống) thì giữ lại.
		pinned = nearBottom();
		const el = scroller.value;
		if (!el) return;
		if (nearBottom()) {
			readIfSeen();
			// Vừa mở tới một tin: khung còn đang cuộn tới đó, chưa tải tin mới hơn kẻo kéo khung xuống đáy.
			if (hasNewer.value && !loadingNewer.value && !jumping) {
				try {
					await store.loadNewer();
				} catch (err) {
					toast.error(err instanceof Error ? err.message : 'Chưa tải được tin mới hơn.');
				}
			}
		}
		if (el.scrollTop < 120 && hasOlder.value && !loadingOlder.value) {
			try {
				await prependKeepingPosition(() => store.loadOlder());
			} catch (err) {
				toast.error(err instanceof Error ? err.message : 'Chưa tải được tin cũ.');
			}
		}
	}

	async function toLatest(): Promise<void> {
		pinned = true;
		if (hasNewer.value) {
			try {
				await store.jumpToLatest();
			} catch (err) {
				toast.error(err instanceof Error ? err.message : 'Chưa tải được tin mới nhất.');
				return;
			}
			await nextTick();
		}
		scrollToBottom();
	}

	function onVisibility(): void {
		if (visible()) readIfSeen();
	}

	onMounted(() => {
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('focus', onVisibility);
		resizeObserver = new ResizeObserver(keepBottom);
		if (scroller.value) resizeObserver.observe(scroller.value);
		if (listEl.value) resizeObserver.observe(listEl.value);
	});
	onBeforeUnmount(() => {
		document.removeEventListener('visibilitychange', onVisibility);
		window.removeEventListener('focus', onVisibility);
		resizeObserver?.disconnect();
		resizeObserver = null;
		if (highlightTimer) clearTimeout(highlightTimer);
		if (jumpTimer) clearTimeout(jumpTimer);
		store.closeConversation(props.conversationId, owner);
	});

	// ─── Gửi, sửa, gửi lại ──────────────────────────────────────────────────

	async function send(payload: {
		body: string;
		attachments: ChatAttachment[];
		mentionIds: number[];
		linkPreview?: false;
		preview?: ChatLinkPreview | null;
	}): Promise<void> {
		if (readOnly.value) return;
		const reply = replyTo.value;
		replyTo.value = null;
		forceScroll.value = true;
		pinned = true;
		try {
			await store.send({ ...payload, replyTo: reply });
		} catch {
			// Bong bóng tự hiện lỗi kèm nút Gửi lại; không toast thêm.
		}
	}

	/**
	 * Gửi sticker vừa bấm ở bảng chọn (25/12/2026, bridge mục 2.14): kèm tin đang trả lời rồi đóng thanh trả lời. Sticker đã gỡ
	 * (`CHAT_STICKER_UNAVAILABLE`) thì toast câu của máy chủ, bỏ khỏi "Gần đây", tải lại bảng chọn; tin tạm thành lỗi. Lỗi khác
	 * thì như `send`: bong bóng tự hiện lỗi kèm nút Gửi lại.
	 */
	async function sendSticker(sticker: ChatSticker): Promise<void> {
		if (readOnly.value) return;
		const reply = replyTo.value;
		replyTo.value = null;
		forceScroll.value = true;
		pinned = true;
		try {
			await store.sendSticker(sticker, reply);
		} catch (err) {
			if (!isChatStickerUnavailable(err)) return;
			toast.error(err instanceof Error ? err.message : 'Sticker này không còn dùng được.');
			stickerStore.forgetRecent(sticker.id);
			void stickerStore.load({ force: true }).catch(() => undefined);
		}
	}

	async function saveEdit(payload: { body: string }): Promise<void> {
		const target = editing.value;
		if (!target) return;
		try {
			await store.editMessage(target.id, payload.body);
			editing.value = null;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Chưa sửa được tin.');
		}
	}

	async function retry(clientMessageId: string): Promise<void> {
		forceScroll.value = true;
		pinned = true;
		try {
			await store.retry(clientMessageId);
		} catch {
			// Như `send`.
		}
	}

	// ─── Menu của tin ───────────────────────────────────────────────────────

	const menuActions = computed(() => (menu.value ? messageActions(menu.value.message, ctx.value) : null));
	const menuCanAssign = computed(
		() =>
			!!menu.value &&
			canAssign.value &&
			canAssignFromMessage(menu.value.message, { tasksEnabled: tasksEnabled.value, readOnly: ctx.value.readOnly }),
	);

	// ─── Giao việc (lô 1C) ──────────────────────────────────────────────────

	/** Form Giao việc đang mở; `source` là tin gốc khi "Giao việc từ tin này". */
	const taskDialog = ref<{ source: ChatMessageView | null } | null>(null);

	function openAssign(source: ChatMessageView | null): void {
		if (!canAssign.value) return;
		editing.value = null;
		void directory.load().catch(() => undefined);
		taskDialog.value = { source };
	}

	async function onTaskCreated(): Promise<void> {
		taskDialog.value = null;
		forceScroll.value = true;
		pinned = true;
		await nextTick();
		scrollToBottom();
	}

	function onMenu(message: ChatMessageView, anchor: DOMRect, mode: 'menu' | 'react'): void {
		menu.value = { message, anchor, mode };
	}

	async function react(message: ChatMessageView, key: ChatReactionKey | null): Promise<void> {
		menu.value = null;
		try {
			await store.react(message.id, key);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Chưa thả được cảm xúc.');
		}
	}

	const recallTarget = ref<ChatMessageView | null>(null);
	const recallBusy = ref(false);

	async function onAction(action: ChatMessageAction): Promise<void> {
		const m = menu.value?.message;
		menu.value = null;
		if (!m) return;
		if (action === 'reply') {
			editing.value = null;
			replyTo.value = m;
			composer.value?.focus();
		} else if (action === 'assign') {
			openAssign(m);
		} else if (action === 'copy') {
			try {
				await navigator.clipboard.writeText(stripMentionTokens(m.body ?? ''));
				toast.success('Đã sao chép tin nhắn.');
			} catch {
				toast.error('Trình duyệt chưa cho sao chép. Bạn chọn chữ rồi sao chép bằng tay nhé.');
			}
		} else if (action === 'edit') {
			replyTo.value = null;
			editing.value = m;
		} else if (action === 'recall') {
			recallTarget.value = m;
		} else if (action === 'pin' || action === 'unpin') {
			try {
				if (action === 'pin') await store.pinMessage(m.id);
				else await store.unpinMessage(m.id);
				toast.success(action === 'pin' ? 'Đã ghim tin nhắn.' : 'Đã bỏ ghim tin nhắn.');
			} catch (err) {
				toast.error(err instanceof Error ? err.message : 'Chưa ghim được tin.');
			}
		}
	}

	async function confirmRecall(): Promise<void> {
		const m = recallTarget.value;
		if (!m) return;
		recallBusy.value = true;
		try {
			await store.recallMessage(m.id);
			if (editing.value?.id === m.id) editing.value = null;
			if (replyTo.value?.id === m.id) replyTo.value = null;
			recallTarget.value = null;
		} catch (err) {
			recallTarget.value = null;
			toast.error(err instanceof Error ? err.message : 'Chưa thu hồi được tin.');
		} finally {
			recallBusy.value = false;
		}
	}

	// ─── Mở tới một tin, tô sáng ────────────────────────────────────────────

	let highlightTimer: ReturnType<typeof setTimeout> | null = null;
	let jumping = false;
	let jumpTimer: ReturnType<typeof setTimeout> | null = null;

	async function jump(seq: number): Promise<void> {
		if (narrow.value) infoOpen.value = false;
		jumping = true;
		// Mở tới một tin ở giữa: thôi giữ ở đáy, kẻo ảnh tải xong lại kéo khung đi mất.
		pinned = false;
		if (jumpTimer) clearTimeout(jumpTimer);
		try {
			const found = await store.jumpTo(seq);
			if (!found) {
				jumping = false;
				toast.info('Tin nhắn này không còn.');
				return;
			}
		} catch (err) {
			jumping = false;
			toast.error(err instanceof Error ? err.message : 'Chưa mở được tin nhắn.');
			return;
		}
		await nextTick();
		await nextTick();
		const el = scroller.value?.querySelector<HTMLElement>(`[data-chat-message][data-chat-seq="${seq}"]`);
		el?.scrollIntoView({ block: 'center' });
		jumpTimer = setTimeout(() => (jumping = false), 800);
		if (highlightTimer) clearTimeout(highlightTimer);
		highlightTimer = setTimeout(() => store.clearHighlight(), 2500);
	}

	/** Nhảy tới tin `focusSeq` (nếu trang yêu cầu) khi cuộc `id` đã mở xong, rồi báo trang bỏ `?seq` khỏi địa chỉ. */
	async function focusAsked(id: number): Promise<void> {
		const seq = props.focusSeq;
		if (seq == null || id !== props.conversationId) return;
		await jump(seq);
		emit('focused');
	}

	// Đang mở đúng cuộc đó mà bấm link "Xem tin nhắn gốc" lần nữa: chỉ `?seq` đổi, nhảy luôn không tải lại cuộc.
	watch(
		() => props.focusSeq,
		seq => {
			if (seq != null && !loadingMessages.value && activeDetail.value?.id === props.conversationId) void focusAsked(props.conversationId);
		},
	);

	// ─── Ảnh, file ──────────────────────────────────────────────────────────

	/**
	 * Album ảnh của cả cuộc đang mở (chủ dự án yêu cầu 25/12/2026): `seed` là ảnh của tin vừa bấm (hay của mục Ảnh), hiện
	 * ngay trong lúc album tải ảnh của cả cuộc.
	 */
	const viewer = ref<{ seed: ChatGalleryItem[]; startId: number } | null>(null);

	/** Ảnh đại diện theo tên cho album (dòng album của máy chủ chỉ có `senderName`): thành viên của cuộc, rồi danh bạ. */
	const avatarByName = computed(() => {
		const map = new Map<string, string | null>();
		for (const e of employees.value) if (e.avatarUrl) map.set(e.fullName, e.avatarUrl);
		for (const m of activeDetail.value?.members ?? []) if (m.employee.avatarUrl) map.set(m.employee.fullName, m.employee.avatarUrl);
		return map;
	});

	function albumAvatar(name: string | null): string | null {
		return name ? (avatarByName.value.get(name) ?? null) : null;
	}

	async function openAttachment(message: ChatMessageView, a: ChatAttachment): Promise<void> {
		if (message.localState) return;
		if (a.kind === 'IMAGE') {
			const seed = (message.attachments ?? [])
				.filter(x => x.kind === 'IMAGE')
				.map(x => ({ ...x, messageId: message.id, seq: message.seq, senderName: message.sender?.fullName ?? null, createdAt: message.createdAt }));
			viewer.value = { seed, startId: a.id };
			return;
		}
		// Mở cửa sổ trước khi chờ mạng, kẻo trình duyệt chặn cửa sổ bật lên. PDF mở xem được, file khác thì tải về.
		const win = window.open('', '_blank');
		// Tab mới không giữ tham chiếu ngược về trang chat (mở trống trước để trình duyệt không chặn cửa sổ bật lên).
		if (win) win.opener = null;
		try {
			const { url } = await useChatService().attachmentUrl(a.id);
			if (win) win.location.href = url;
			else window.location.href = url;
		} catch (err) {
			win?.close();
			toast.error(err instanceof Error ? err.message : 'Chưa mở được file.');
		}
	}

	/** Mục Ảnh của khung thông tin: mở cùng album đó, ở đúng ảnh vừa bấm. */
	function openGallery(item: ChatGalleryItem, images: ChatGalleryItem[]): void {
		viewer.value = { seed: images, startId: item.id };
	}

	// Kéo thả file vào cả khung cuộc.
	const dragging = ref(false);
	let dragDepth = 0;

	function hasFiles(e: DragEvent): boolean {
		return Array.from(e.dataTransfer?.types ?? []).includes('Files');
	}
	function onDragEnter(e: DragEvent): void {
		if (readOnly.value || !hasFiles(e)) return;
		dragDepth += 1;
		dragging.value = true;
	}
	function onDragLeave(): void {
		dragDepth = Math.max(0, dragDepth - 1);
		if (!dragDepth) dragging.value = false;
	}
	function onDrop(e: DragEvent): void {
		dragDepth = 0;
		dragging.value = false;
		if (readOnly.value) return;
		composer.value?.addFiles(e.dataTransfer?.files ?? null);
	}

	// ─── Khung tin ghim, khung thông tin ────────────────────────────────────

	const pinsOpen = ref(false);
	const latestPin = computed(() => pins.value[0] ?? null);

	function openInfo(search = false): void {
		infoSearch.value = search;
		infoOpen.value = true;
		void directory.load().catch(() => undefined);
	}

	// ─── Thêm thành viên, tạo nhóm với người kia (mục 23, chỗ chốt 47) ─────

	/** Người kia của trò chuyện riêng (lấy từ dòng danh sách, chưa có thì từ chi tiết cuộc). */
	const otherPerson = computed(() => {
		if (isGroup.value) return null;
		const other = activeConversation.value?.other;
		if (other) return other;
		return activeDetail.value?.members.find(m => m.employee.id !== myId.value)?.employee ?? null;
	});

	const perms = computed(() => groupPermissions(ctx.value));

	/** Nút trên đầu khung: nhóm thì "Thêm thành viên", trò chuyện riêng thì "Tạo nhóm với {tên}"; cuộc chỉ đọc không có nút. */
	const addPeople = computed<{ label: string } | null>(() => {
		if (ctx.value.readOnly || !(activeConversation.value || activeDetail.value)) return null;
		if (isGroup.value) return perms.value.addMembers && activeDetail.value ? { label: 'Thêm thành viên' } : null;
		const other = otherPerson.value;
		if (!other || other.status === 'INACTIVE') return null;
		return { label: `Tạo nhóm với ${other.fullName}` };
	});

	const addMembersOpen = ref(false);
	const newGroupWith = ref<number[] | null>(null);
	const memberIds = computed(() => activeDetail.value?.members.map(m => m.employee.id) ?? []);

	function onAddPeople(): void {
		if (!addPeople.value) return;
		if (isGroup.value) addMembersOpen.value = true;
		else if (otherPerson.value) newGroupWith.value = [otherPerson.value.id];
	}

	/** Nhóm mới tạo từ trò chuyện riêng: ở trang thì sang `/nhan-tin/:id`, ở cửa sổ chat nổi thì mở nhóm ngay trong cửa sổ. */
	function onGroupCreated(id: number): void {
		newGroupWith.value = null;
		if (props.compact) useChatDockStore().open(id);
		else void router.push(`/nhan-tin/${id}`);
	}

	function onLeft(): void {
		infoOpen.value = false;
		if (props.compact) emit('close');
		else void router.push('/nhan-tin');
	}

	watch(
		() => props.conversationId,
		() => {
			pinsOpen.value = false;
			viewer.value = null;
			recallTarget.value = null;
			taskDialog.value = null;
			addMembersOpen.value = false;
			newGroupWith.value = null;
		},
	);

	// Cuộc vừa thành chỉ đọc (nhóm giải tán, người kia nghỉ việc): đóng hộp thêm người.
	watch(addPeople, v => {
		if (!v) {
			addMembersOpen.value = false;
			newGroupWith.value = null;
		}
	});

	// Cuộc vừa thành chỉ đọc (nhóm giải tán, người kia nghỉ việc) hay công ty tắt module Công việc: đóng form Giao việc.
	watch(canAssign, ok => {
		if (!ok) taskDialog.value = null;
	});
</script>

<template>
	<div class="relative flex min-h-0 min-w-0 flex-1">
		<section
			class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-gray-50 dark:bg-gray-900/30"
			aria-label="Cuộc trò chuyện"
			@dragenter.prevent="onDragEnter"
			@dragover.prevent
			@dragleave.prevent="onDragLeave"
			@drop.prevent="onDrop"
		>
			<header
				:class="[
					'flex items-center border-b border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800',
					compact ? 'gap-2 py-2 pr-1.5 pl-3' : 'gap-3 px-3 py-2.5',
				]"
			>
				<button
					v-if="!compact"
					type="button"
					class="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 md:hidden dark:text-gray-400 dark:hover:bg-gray-700"
					aria-label="Quay lại danh sách"
					title="Quay lại"
					@click="emit('back')"
				>
					<Icon name="heroicons:arrow-left" class="h-5 w-5" />
				</button>
				<div v-if="compact && !(activeConversation || activeDetail)" class="min-w-0 flex-1" />
				<template v-if="activeConversation || activeDetail">
					<div
						v-if="isGroup && !headerAvatar"
						class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-nav-active-bg)] text-[var(--color-nav-active-text)] dark:bg-gray-700 dark:text-gray-200"
					>
						<Icon name="heroicons:user-group" class="h-5 w-5" />
					</div>
					<CommonAppAvatar v-else :src="headerAvatar" :name="title" size="sm" />
					<div class="min-w-0 flex-1">
						<h2 class="truncate text-sm font-semibold text-gray-900 dark:text-gray-50" data-chat-pane-title>{{ title }}</h2>
						<p class="truncate text-[11px] text-gray-500 dark:text-gray-400">{{ subtitle }}</p>
					</div>
					<!-- Thêm thành viên (nhóm) hay tạo nhóm với người kia (trò chuyện riêng); cả ở cửa sổ chat nổi. -->
					<button
						v-if="addPeople"
						type="button"
						class="shrink-0 rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
						:title="addPeople.label"
						:aria-label="addPeople.label"
						:data-chat-add-people="isGroup ? 'group' : 'direct'"
						@click="onAddPeople"
					>
						<Icon name="heroicons:user-plus" class="h-5 w-5" />
					</button>
					<template v-if="!compact">
						<button
							type="button"
							class="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
							title="Tìm tin nhắn"
							aria-label="Tìm tin nhắn trong cuộc"
							data-chat-open-search
							@click="openInfo(true)"
						>
							<Icon name="heroicons:magnifying-glass" class="h-5 w-5" />
						</button>
						<button
							type="button"
							:class="[
								'rounded-lg p-1.5 transition hover:bg-gray-100 hover:text-gray-800 dark:hover:bg-gray-700',
								infoOpen ? 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400',
							]"
							title="Thông tin cuộc trò chuyện"
							aria-label="Thông tin cuộc trò chuyện"
							:aria-expanded="infoOpen"
							data-chat-open-info
							@click="infoOpen ? (infoOpen = false) : openInfo(false)"
						>
							<Icon name="heroicons:information-circle" class="h-5 w-5" />
						</button>
					</template>
				</template>
				<!-- Ba nút của cửa sổ chat nổi. -->
				<div v-if="compact" class="flex shrink-0 items-center">
					<button
						type="button"
						class="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
						title="Thu nhỏ"
						aria-label="Thu nhỏ"
						data-chat-dock-minimize
						@click="emit('minimize')"
					>
						<Icon name="heroicons:minus" class="h-5 w-5" />
					</button>
					<button
						type="button"
						class="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
						title="Mở rộng"
						aria-label="Mở rộng"
						data-chat-dock-expand
						@click="emit('expand')"
					>
						<Icon name="heroicons:arrows-pointing-out" class="h-5 w-5" />
					</button>
					<button
						type="button"
						class="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
						title="Đóng"
						aria-label="Đóng"
						data-chat-dock-close
						@click="emit('close')"
					>
						<Icon name="heroicons:x-mark" class="h-5 w-5" />
					</button>
				</div>
			</header>

			<!-- Tin ghim mới nhất; bấm mở danh sách. -->
			<div v-if="latestPin" class="relative z-20 border-b border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800" data-chat-pinned-bar>
				<button
					type="button"
					class="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-gray-50 dark:hover:bg-gray-700/40"
					:aria-expanded="pinsOpen"
					@click="pinsOpen = !pinsOpen"
				>
					<Icon name="mdi:pin-outline" class="h-4 w-4 shrink-0 text-[var(--color-accent)]" />
					<span class="min-w-0 flex-1">
						<span class="block text-[11px] font-semibold text-gray-500 dark:text-gray-400">
							Tin đã ghim<template v-if="pins.length > 1"> ({{ pins.length }})</template>
						</span>
						<span class="block truncate text-xs text-gray-700 dark:text-gray-200" data-chat-pinned-latest>
							{{ latestPin.sender?.fullName ? `${chatShortName(latestPin.sender.fullName)}: ` : '' }}{{ stripMentionTokens(latestPin.body ?? latestPin.preview) }}
						</span>
					</span>
					<Icon :name="pinsOpen ? 'heroicons:chevron-up' : 'heroicons:chevron-down'" class="h-4 w-4 shrink-0 text-gray-400" />
				</button>
				<div
					v-if="pinsOpen"
					class="absolute inset-x-0 top-full max-h-72 overflow-y-auto border-b border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-800"
					data-chat-pins-list
				>
					<button
						v-for="p in pins"
						:key="p.id"
						type="button"
						class="flex w-full items-center gap-2 px-4 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-700/40"
						:data-chat-pin-item="p.seq"
						@click="
							pinsOpen = false;
							jump(p.seq);
						"
					>
						<span class="min-w-0 flex-1">
							<span class="block truncate text-xs font-semibold text-gray-700 dark:text-gray-200">{{ p.sender?.fullName }}</span>
							<span class="block truncate text-sm text-gray-600 dark:text-gray-300">{{ stripMentionTokens(p.body ?? p.preview) }}</span>
						</span>
					</button>
				</div>
			</div>

			<div class="relative flex min-h-0 flex-1 flex-col">
				<div
					ref="scroller"
					class="flex-1 overflow-y-auto overscroll-contain px-3 pt-4 pb-3 sm:px-4"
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

					<div v-else ref="listEl" class="flex w-full flex-col gap-3" data-chat-message-list>
						<!--
							Mỗi ngày một phần: vạch ngày của ngày cũ dính ở mép trên khung tin khi đang cuộn qua ngày đó, sang ngày sau thì
							vạch mới đẩy vạch cũ lên. "Hôm nay" và vạch giờ không dính. Trình duyệt tính chỗ dính từ sau lề trên 16px của
							khung tin (`py-4`), nên `-top-2` đặt vạch cách mép trên 8px.
						-->
						<section v-for="sec in sections" :key="sec.key" class="flex flex-col gap-3" data-chat-day-section>
							<div
								v-if="sec.label"
								:class="['pointer-events-none flex justify-center', sec.sticky ? 'sticky -top-2 z-[5]' : '']"
								data-chat-day
								:data-sticky="sec.sticky ? 'true' : undefined"
							>
								<span
									class="rounded-full bg-gray-200/70 px-3 py-0.5 text-[11px] font-medium text-gray-600 backdrop-blur-sm dark:bg-gray-700/60 dark:text-gray-300"
								>
									{{ sec.label }}
								</span>
							</div>
							<template v-for="item in sec.items" :key="item.key">
								<!-- Vạch giờ: hai tin trong cùng ngày cách nhau từ 60 phút. -->
								<div v-if="item.type === 'time'" class="flex justify-center" data-chat-time-mark>
									<span class="px-3 text-[11px] text-gray-400 dark:text-gray-500">{{ item.label }}</span>
								</div>
								<p
									v-else-if="item.type === 'system'"
									:class="[
										'mx-auto max-w-[90%] rounded-full px-2 text-center text-[12px] text-gray-500 transition-colors dark:text-gray-400',
										highlightSeq === item.message.seq ? 'bg-amber-100 dark:bg-amber-500/20' : '',
									]"
									:data-chat-seq="item.message.seq"
									:data-chat-system-event="item.message.system?.event"
									data-chat-message
									data-chat-system
								>
									<span>{{ item.message.preview }}</span>
									<template v-if="systemJumpSeq(item.message) !== null">
										·
										<button
											type="button"
											class="font-semibold text-[var(--color-accent)] hover:underline"
											:aria-label="`Xem tin nhắn được ${item.message.system?.event === 'MESSAGE_UNPINNED' ? 'bỏ ghim' : 'ghim'}`"
											data-chat-system-jump
											@click="jump(systemJumpSeq(item.message) as number)"
										>
											Xem
										</button>
									</template>
								</p>
								<ChatMessageGroup
									v-else
									:messages="item.messages"
									:mine="item.mine"
									:sender-name="item.senderName"
									:avatar-url="avatarById.get(item.senderId) ?? null"
									:show-name="isGroup"
									:my-id="myId"
									:ctx="ctx"
									:names="nameById"
									:highlight-seq="highlightSeq"
									:seen="groupSeen(item.messages)"
									@retry="retry"
									@discard="store.discard"
									@menu="onMenu"
									@reply="m => { editing = null; replyTo = m; }"
									@react="react"
									@open="openAttachment"
									@jump="jump"
								/>
							</template>
						</section>
						<div v-if="loadingNewer" class="flex justify-center py-2 text-xs text-gray-400">
							<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />
						</div>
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
						v-if="showScrollDown || hasNewer"
						type="button"
						title="Xuống tin mới nhất"
						aria-label="Cuộn xuống tin nhắn mới nhất"
						class="absolute bottom-3 left-1/2 z-10 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-md transition hover:text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:text-gray-50"
						data-chat-scroll-down
						@click="toLatest"
					>
						<Icon name="heroicons:arrow-down" class="h-4 w-4" />
					</button>
				</Transition>

				<div
					v-if="dragging"
					class="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-[var(--color-accent)] bg-white/80 text-sm font-medium text-gray-700 dark:bg-gray-900/80 dark:text-gray-100"
				>
					Thả ảnh, file vào đây để gửi
				</div>
			</div>

			<!-- Chỉ chiếm chỗ khi có người đang soạn, để tin cuối nằm sát ô soạn; vẫn luôn có mặt cho `aria-live`. -->
			<p
				:class="['truncate px-4 text-[11px] italic text-gray-500 dark:text-gray-400', typingText ? 'h-5' : 'h-0']"
				aria-live="polite"
				data-chat-typing
			>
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
			<ChatMessageComposer
				v-else
				ref="composer"
				:conversation-id="conversationId"
				:is-group="isGroup"
				:disabled="!activeConversation"
				:reply-to="replyTo"
				:editing="editing"
				:can-assign="canAssign"
				@send="send"
				@sticker="sendSticker"
				@assign="openAssign(null)"
				@save-edit="saveEdit"
				@cancel-reply="replyTo = null"
				@cancel-edit="editing = null"
				@typing="emitTyping(conversationId)"
				@focus="onComposerFocus"
			/>
		</section>

		<!-- Khung thông tin: cột phải ở màn rộng, phủ cả khung cuộc ở màn hẹp. -->
		<ChatInfoPanel
			v-if="infoOpen && !compact"
			class="absolute inset-0 z-30 lg:static lg:z-auto lg:w-80 lg:shrink-0 lg:border-l"
			:conversation="activeConversation"
			:detail="activeDetail"
			:pins="pins"
			:my-id="myId"
			:start-in-search="infoSearch"
			@close="infoOpen = false"
			@jump="jump"
			@open-gallery="openGallery"
			@left="onLeft"
		/>

		<ChatMessageMenu
			v-if="menu && menuActions"
			:anchor="menu.anchor"
			:mode="menu.mode"
			:actions="menuActions"
			:my-reaction="myReaction(menu.message.reactions, myId)"
			:sheet="!!narrow"
			:can-assign="menuCanAssign"
			@close="menu = null"
			@react="key => menu && react(menu.message, key)"
			@action="onAction"
		/>

		<ChatConfirmDialog
			v-if="recallTarget"
			title="Thu hồi tin nhắn?"
			message="Mọi người sẽ thấy dòng Tin nhắn đã được thu hồi. Ảnh, file kèm theo không mở được nữa."
			confirm-label="Thu hồi"
			danger
			:busy="recallBusy"
			@cancel="recallTarget = null"
			@confirm="confirmRecall"
		/>

		<ChatImageViewer
			v-if="viewer"
			:conversation-id="conversationId"
			:title="title"
			:start-id="viewer.startId"
			:seed="viewer.seed"
			:avatar-of="albumAvatar"
			@close="viewer = null"
		/>

		<ChatAddMembersDialog
			v-if="addMembersOpen && activeDetail"
			:conversation-id="conversationId"
			:member-ids="memberIds"
			:show-history-option="perms.showHistoryOption"
			@close="addMembersOpen = false"
			@added="addMembersOpen = false"
		/>
		<ChatNewConversationDialog
			v-if="newGroupWith"
			:preselected-ids="newGroupWith"
			@close="newGroupWith = null"
			@created="onGroupCreated"
		/>

		<ChatTaskDialog
			v-if="taskDialog && activeDetail"
			:key="taskDialog.source?.id ?? 'new'"
			:conversation-id="conversationId"
			:members="activeDetail.members"
			:my-id="myId"
			:is-direct="!isGroup"
			:source="taskDialog.source"
			@close="taskDialog = null"
			@created="onTaskCreated"
		/>
	</div>
</template>
