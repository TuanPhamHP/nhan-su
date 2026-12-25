<script setup lang="ts">
	import ChatComposer from '~/components/modules/chat/ChatComposer.vue';
	import ChatLinkPreviewStrip from '~/components/modules/chat/ChatLinkPreviewStrip.vue';
	import ChatStickerPicker from '~/components/modules/chat/ChatStickerPicker.vue';
	import { useChatLinkPreview } from '~/composables/useChatLinkPreview';
	import { useChatService } from '~/services';
	import { useChatStickerStore } from '~/stores/chat-stickers';
	import type { ChatAttachment, ChatLinkPreview, ChatMentionCandidate, ChatMessageView, ChatSticker } from '~/types/chat.types';
	import {
		CHAT_MENTION_MAX,
		activeMentionQuery,
		countMentions,
		decodeMentions,
		encodeMentions,
		insertMention,
		type ChatMentionRef,
	} from '~/utils/chat-mention.utils';
	import {
		CHAT_BODY_MAX,
		CHAT_FILE_ACCEPT,
		CHAT_IMAGE_ACCEPT,
		CHAT_IMAGE_MAX_BYTES,
		chatImageNeedsShrink,
		chatUploadErrorText,
		checkChatFile,
		checkChatPick,
		formatChatFileSize,
		isChatImageFile,
		planChatAttachments,
		replyQuote,
	} from '~/utils/chat.utils';
	import { fileIconName } from '~/utils/file-icon';
	import { preparePhoto } from '~/utils/image-compress';

	/**
	 * Ô soạn của màn Nhắn tin (lô 1B), dựng trên ô soạn dùng chung `ChatComposer`:
	 *
	 * - **Thanh công cụ** (mục 23, chỗ chốt 50): một hàng riêng trên cùng của ô soạn, gồm "Gửi ảnh" (hộp chọn chỉ cho chọn ảnh,
	 *   chọn nhiều), "Đính kèm file" (mọi loại đang cho phép) và "Giao việc" (lô 1C, khi công ty có module Công việc; form do
	 *   khung cuộc mở). Đang sửa tin thì thanh này ẩn. Vừa trong cửa sổ chat nổi 360 px.
	 * - **Bố cục như Zalo** (chủ dự án yêu cầu 25/12/2026): thanh công cụ, phần giữa (sửa tin, trả lời, file chờ gửi, lỗi, xem
	 *   trước link) và dải nhập chữ phẳng sát hai mép khung (`ChatComposer` `flat`), mỗi phần ngăn nhau một đường kẻ mảnh.
	 * - **Đính kèm**: hai nút trên, kéo thả vào khung cuộc (khung gọi `addFiles`), dán ảnh. File tải lên ngay khi chọn, ảnh
	 *   hiện xem trước tại máy kèm vòng quay; bấm Gửi mới gửi tin kèm `attachmentIds`. File lỗi (ảnh quá 5 MB, file quá 20 MB,
	 *   loại không gửi được, máy chủ từ chối) hiện câu lỗi dưới ô và không được gửi.
	 * - **Giới hạn từ 25/12/2026** (`20-chat.md` mục 25): mỗi tin tối đa 15 tệp, trong đó file không phải ảnh tối đa 10
	 *   (`planChatAttachments`). Ảnh JPG, PNG quá 5 MB được thu nhỏ (`preparePhoto`, cạnh dài 2048 px, JPEG) ngay trong hàng tải
	 *   lần lượt, nên thứ tự ảnh trong tin vẫn đúng thứ tự chọn; tên file đổi theo bản đã thu nhỏ (`.jpg`). GIF, WebP quá 5 MB
	 *   báo lỗi ngay ở dòng file đó. Dùng chung cho màn Nhắn tin và cửa sổ chat nổi.
	 * - **Nhắc tên** (nhóm): gõ `@` hiện gợi ý từ `GET /mentionable`, chọn thì ô hiện `@Tên`, gửi đi thành `@[Tên](id)`.
	 * - **Trả lời**: thanh trích phía trên ô, bấm X để bỏ.
	 * - **Sửa tin**: ô chuyển sang chế độ sửa, Enter lưu, Esc hay X thì thôi.
	 * - **Xem trước link** (bridge mục 2.13): có link `http(s)` trong chữ đang gõ thì sau nửa giây hiện khung giữa thanh công cụ
	 *   và ô nhập (`useChatLinkPreview`). Bấm x thì tin gửi đi kèm `linkPreview: false`. Đang sửa tin thì không có khung.
	 * - **Sticker** (25/12/2026, bridge mục 2.14): nút mặt cười đầu thanh công cụ mở bảng chọn (`ChatStickerPicker`) phía trên ô
	 *   soạn. Công ty chưa có bộ nào thì ẩn nút. Bấm một sticker là báo `sticker` cho khung cuộc gửi ngay (kèm tin đang trả lời),
	 *   không đụng chữ đang soạn, và đưa sticker lên đầu "Gần đây"; bảng chọn vẫn mở để gửi tiếp. Bấm ra ngoài hay Esc thì đóng.
	 */
	const props = defineProps<{
		conversationId: number;
		isGroup: boolean;
		disabled?: boolean;
		replyTo: ChatMessageView | null;
		editing: ChatMessageView | null;
		/** Lô 1C: hiện nút Giao việc (công ty có module Công việc). */
		canAssign?: boolean;
	}>();

	const emit = defineEmits<{
		send: [
			payload: {
				body: string;
				attachments: ChatAttachment[];
				mentionIds: number[];
				/** `false` khi đã bấm x ở khung xem trước link của đúng link đầu tiên trong tin. */
				linkPreview?: false;
				/** Khung xem trước đang hiện, để tin tạm hiện khung ngay. */
				preview?: ChatLinkPreview | null;
			},
		];
		/** Lô 1C: bấm nút Giao việc, khung cuộc mở form. */
		assign: [];
		/** Bấm một sticker ở bảng chọn: khung cuộc gửi ngay. */
		sticker: [sticker: ChatSticker];
		'save-edit': [payload: { body: string }];
		'cancel-reply': [];
		'cancel-edit': [];
		typing: [];
		focus: [];
	}>();

	interface PendingFile {
		key: string;
		name: string;
		size: number;
		isImage: boolean;
		/** Ảnh xem trước tại máy (`blob:`), thu hồi khi bỏ file. */
		preview: string | null;
		state: 'uploading' | 'done' | 'error';
		/** Ảnh JPG, PNG quá 5 MB: thu nhỏ trước khi tải lên. Bật trong lúc đang thu nhỏ. */
		shrinking?: boolean;
		error?: string;
		attachment?: ChatAttachment;
	}

	const composer = ref<InstanceType<typeof ChatComposer> | null>(null);
	/** Hộp chọn của nút "Gửi ảnh" (chỉ ảnh) và "Đính kèm file" (mọi loại được gửi). */
	const imagePicker = ref<{ openPicker: () => void } | null>(null);
	const filePicker = ref<{ openPicker: () => void } | null>(null);
	const draft = ref('');
	const mentions = ref<ChatMentionRef[]>([]);
	const files = ref<PendingFile[]>([]);
	const notice = ref<string | null>(null);
	/** Chữ đang soạn trước khi vào chế độ sửa, trả lại khi thôi sửa. */
	let savedDraft: { text: string; mentions: ChatMentionRef[] } | null = null;

	const {
		preview: linkPreview,
		dismiss: dismissLinkPreview,
		flagFor: linkPreviewFlag,
		reset: resetLinkPreview,
	} = useChatLinkPreview({
		text: () => draft.value,
		enabled: () => !props.editing && !props.disabled,
		fetcher: url => useChatService().linkPreview(url),
	});

	/** Phần giữa thanh công cụ và dải nhập chữ có gì để hiện không (sửa tin, trả lời, file, lỗi, xem trước link). */
	const hasMiddle = computed(
		() => !!props.editing || !!replyInfo.value || files.value.length > 0 || !!notice.value || !!linkPreview.value,
	);
	let fileSeq = 0;

	const uploading = computed(() => files.value.some(f => f.state === 'uploading'));
	const ready = computed(() => files.value.filter(f => f.state === 'done' && f.attachment));
	const canSend = computed(() => {
		if (props.disabled || uploading.value) return false;
		const text = draft.value.trim();
		if (text.length > CHAT_BODY_MAX) return false;
		if (props.editing) return text.length > 0;
		return text.length > 0 || ready.value.length > 0;
	});
	// Ngắn để vừa một dòng ở cửa sổ chat nổi 360 px; gõ @ là ô gợi ý tự hiện.
	const placeholder = computed(() => (props.editing ? 'Sửa tin nhắn…' : 'Nhập tin nhắn…'));
	const replyInfo = computed(() => {
		const r = props.replyTo;
		if (!r) return null;
		const q = replyQuote({ id: r.id, seq: r.seq, senderName: r.sender?.fullName ?? null, preview: r.preview, unavailable: false });
		return { name: q.name, text: q.text };
	});

	// ─── File ───────────────────────────────────────────────────────────────

	function revoke(f: PendingFile): void {
		if (f.preview) URL.revokeObjectURL(f.preview);
	}

	/** Bỏ mọi file đang chờ (đổi cuộc): ảnh xem trước của file chưa gửi thì thu hồi. */
	function clearFiles(keepPreviews = false): void {
		if (!keepPreviews) for (const f of files.value) revoke(f);
		files.value = [];
	}

	function patchFile(key: string, patch: Partial<PendingFile>): void {
		files.value = files.value.map(f => (f.key === key ? { ...f, ...patch } : f));
	}

	/**
	 * Tải lần lượt từng file (không song song): máy chủ đánh số file theo thứ tự nhận, nên tải lần lượt thì ảnh trong tin
	 * đứng đúng thứ tự người dùng chọn. Mỗi file một request để file hỏng chỉ báo lỗi riêng nó. Ảnh cần thu nhỏ cũng thu nhỏ
	 * trong hàng này, nên ảnh lớn không bị ảnh nhỏ chọn sau vượt lên trước.
	 */
	let uploadQueue: Promise<void> = Promise.resolve();

	function upload(entry: PendingFile, file: File, conversationId: number): Promise<void> {
		uploadQueue = uploadQueue.then(() => uploadOne(entry, file, conversationId));
		return uploadQueue;
	}

	/** File vẫn còn chờ ở đúng cuộc này (chưa bị bỏ, chưa đổi cuộc). */
	function stillPending(key: string, conversationId: number): boolean {
		return conversationId === props.conversationId && files.value.some(f => f.key === key);
	}

	/**
	 * Ảnh JPG, PNG quá 5 MB: thu nhỏ (cạnh dài 2048 px, JPEG 0,8), đổi tên dòng chờ theo bản mới. Trả file để tải lên, hoặc
	 * `null` khi đã báo lỗi ở dòng đó.
	 */
	async function shrink(entry: PendingFile, file: File, conversationId: number): Promise<File | null> {
		patchFile(entry.key, { shrinking: true });
		const result = await preparePhoto(file, CHAT_IMAGE_MAX_BYTES, { compressOver: CHAT_IMAGE_MAX_BYTES });
		if (!stillPending(entry.key, conversationId)) return null;
		if (!result.file) {
			patchFile(entry.key, { shrinking: false, state: 'error', error: `"${entry.name}": ${result.error ?? 'chưa thu nhỏ được ảnh này.'}` });
			return null;
		}
		patchFile(entry.key, { shrinking: false, name: result.file.name, size: result.file.size });
		return result.file;
	}

	async function uploadOne(entry: PendingFile, file: File, conversationId: number): Promise<void> {
		if (!stillPending(entry.key, conversationId)) return;
		let name = entry.name;
		try {
			let send = file;
			if (chatImageNeedsShrink({ name: entry.name, size: file.size, type: file.type })) {
				const smaller = await shrink(entry, file, conversationId);
				if (!smaller) return;
				send = smaller;
				name = smaller.name;
				const late = checkChatFile({ name: send.name, size: send.size, type: send.type });
				if (late) {
					patchFile(entry.key, { state: 'error', error: late });
					return;
				}
			}
			const [saved] = await useChatService().uploadAttachments(conversationId, [send]);
			if (!stillPending(entry.key, conversationId)) return;
			if (!saved) throw new Error(`Chưa tải lên được "${name}".`);
			// Giữ ảnh xem trước tại máy cho tin tạm: link ký của máy chủ tới cùng tin thật.
			patchFile(entry.key, {
				state: 'done',
				attachment: { ...saved, thumbnailUrl: entry.preview ?? saved.thumbnailUrl },
			});
		} catch (err) {
			if (conversationId !== props.conversationId) return;
			patchFile(entry.key, { shrinking: false, state: 'error', error: chatUploadErrorText(err, name) });
		}
	}

	/**
	 * Nhận file từ nút "Gửi ảnh", "Đính kèm file", kéo thả hay dán: chọn tệp vào hàng chờ theo giới hạn số tệp, kiểm sớm, rồi
	 * tải lên lần lượt. `imagesOnly` (nút "Gửi ảnh") thì file không phải ảnh bị báo lỗi, không tải lên.
	 */
	function addFiles(list: File[] | FileList | null | undefined, opts: { imagesOnly?: boolean } = {}): void {
		const incoming = Array.from(list ?? []);
		if (!incoming.length || props.disabled || props.editing) return;
		const named = incoming.map(file => ({ file, name: file.name || 'anh-dan.png' }));
		const kinds = named.map(({ file, name }) => ({ isImage: isChatImageFile({ name, type: file.type }) }));
		// Tệp lỗi không được gửi nên không tính vào giới hạn.
		const plan = planChatAttachments(
			files.value.filter(f => f.state !== 'error').map(f => ({ isImage: f.isImage })),
			kinds,
		);
		notice.value = plan.notice;
		named.forEach(({ file, name }, i) => {
			if (!plan.accept[i]) return;
			const isImage = kinds[i]?.isImage ?? false;
			const entry: PendingFile = {
				key: `f${(fileSeq += 1)}`,
				name,
				size: file.size,
				isImage,
				preview: isImage ? URL.createObjectURL(file) : null,
				state: 'uploading',
			};
			const early = checkChatPick({ name, size: file.size, type: file.type }, opts);
			files.value = [...files.value, early ? { ...entry, state: 'error', error: early } : entry];
			if (!early) void upload(entry, file, props.conversationId);
		});
		composer.value?.focus();
	}

	function removeFile(key: string): void {
		const f = files.value.find(x => x.key === key);
		if (f) revoke(f);
		files.value = files.value.filter(x => x.key !== key);
	}

	function pickedList(value: File | File[] | null): File[] {
		return Array.isArray(value) ? value : value ? [value] : [];
	}

	function onPickedImages(value: File | File[] | null): void {
		addFiles(pickedList(value), { imagesOnly: true });
	}

	function onPickedFiles(value: File | File[] | null): void {
		addFiles(pickedList(value));
	}

	function onPaste(e: ClipboardEvent): void {
		const pasted = Array.from(e.clipboardData?.files ?? []);
		if (!pasted.length) return;
		e.preventDefault();
		// Ảnh chụp màn hình dán vào thường tên "image.png": đặt tên rõ hơn để người nhận biết.
		const named = pasted.map((f, i) =>
			f.name && f.name !== 'image.png'
				? f
				: new File([f], `anh-chup-${Date.now()}${pasted.length > 1 ? `-${i + 1}` : ''}.png`, { type: f.type || 'image/png' }),
		);
		addFiles(named);
	}

	// ─── Sticker (25/12/2026) ───────────────────────────────────────────────

	const stickers = useChatStickerStore();
	const { packs: stickerPacks, recents: stickerRecents, loading: stickersLoading, error: stickersError } = storeToRefs(stickers);
	const stickerOpen = ref(false);
	const stickerButton = ref<HTMLElement | null>(null);
	const stickerPanel = ref<HTMLElement | null>(null);
	/** Công ty chưa có bộ sticker nào (hay chưa tải được) thì không có nút. */
	const hasStickers = computed(() => stickerPacks.value.length > 0);

	function closeSticker(): void {
		stickerOpen.value = false;
	}

	function toggleSticker(): void {
		if (stickerOpen.value) {
			closeSticker();
			return;
		}
		closeSuggest();
		stickerOpen.value = true;
		// Tải lại khi lần trước đã quá 5 phút (người vận hành vừa đổi ở control plane); lỗi thì bảng chọn hiện nút Thử lại.
		void stickers.load().catch(() => undefined);
	}

	function retryStickers(): void {
		void stickers.load({ force: true }).catch(() => undefined);
	}

	function pickSticker(s: ChatSticker): void {
		if (props.disabled || props.editing) return;
		stickers.recordRecent(s.id);
		emit('sticker', s);
	}

	/** Bấm ra ngoài bảng chọn (và ngoài nút mở) thì đóng. */
	function onOutsidePointer(e: PointerEvent): void {
		const target = e.target as Node | null;
		if (!target || stickerPanel.value?.contains(target) || stickerButton.value?.contains(target)) return;
		closeSticker();
	}

	watch(stickerOpen, open => {
		if (open) document.addEventListener('pointerdown', onOutsidePointer, true);
		else document.removeEventListener('pointerdown', onOutsidePointer, true);
	});

	// Esc đóng bảng chọn trước (pha capture), không đóng thanh trả lời hay thôi sửa tin cùng lúc.
	useEscapeLayer(() => stickerOpen.value, closeSticker);

	onMounted(() => {
		void stickers.load().catch(() => undefined);
	});

	// ─── Nhắc tên ───────────────────────────────────────────────────────────

	const suggest = reactive({
		open: false,
		start: 0,
		caret: 0,
		query: '',
		items: [] as ChatMentionCandidate[],
		index: 0,
		loading: false,
	});
	let suggestTimer: ReturnType<typeof setTimeout> | null = null;
	let suggestRequest = 0;

	function closeSuggest(): void {
		suggest.open = false;
		suggest.items = [];
		if (suggestTimer) clearTimeout(suggestTimer);
		suggestTimer = null;
	}

	function onCaret(position: number): void {
		if (!props.isGroup) return;
		const hit = activeMentionQuery(draft.value, position);
		if (!hit) {
			closeSuggest();
			return;
		}
		suggest.start = hit.start;
		suggest.caret = position;
		if (suggest.open && hit.query === suggest.query) return;
		suggest.query = hit.query;
		suggest.open = true;
		// Gợi ý nhắc tên và bảng chọn sticker cùng mở lên trên ô soạn: chỉ để một cái.
		closeSticker();
		suggest.index = 0;
		if (suggestTimer) clearTimeout(suggestTimer);
		suggestTimer = setTimeout(() => void loadSuggest(hit.query), 150);
	}

	async function loadSuggest(q: string): Promise<void> {
		const request = ++suggestRequest;
		suggest.loading = true;
		try {
			const list = await useChatService().mentionable(props.conversationId, q);
			if (request !== suggestRequest || !suggest.open) return;
			suggest.items = list;
			suggest.index = 0;
		} catch {
			if (request === suggestRequest) suggest.items = [];
		} finally {
			if (request === suggestRequest) suggest.loading = false;
		}
	}

	function choose(person: ChatMentionCandidate): void {
		const next = insertMention(draft.value, suggest.start, suggest.caret, { id: person.id, name: person.fullName });
		draft.value = next.text;
		if (!mentions.value.some(m => m.id === person.id)) mentions.value = [...mentions.value, { id: person.id, name: person.fullName }];
		closeSuggest();
		composer.value?.setCaret(next.caret);
	}

	function onKeydown(e: KeyboardEvent): void {
		// Esc đã được lớp nổi phía trên dùng (bảng chọn sticker, `useEscapeLayer`) thì thôi.
		if (e.key === 'Escape' && e.defaultPrevented) return;
		if (suggest.open && suggest.items.length) {
			if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				const n = suggest.items.length;
				suggest.index = (suggest.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
				return;
			}
			if ((e.key === 'Enter' && !e.shiftKey && !e.isComposing) || e.key === 'Tab') {
				e.preventDefault();
				const chosen = suggest.items[suggest.index];
				if (chosen) choose(chosen);
				return;
			}
		}
		if (e.key === 'Escape') {
			if (suggest.open) {
				e.preventDefault();
				closeSuggest();
			} else if (props.editing) {
				e.preventDefault();
				emit('cancel-edit');
			} else if (props.replyTo) {
				e.preventDefault();
				emit('cancel-reply');
			}
		}
	}

	// ─── Gửi, sửa ───────────────────────────────────────────────────────────

	function onDraft(value: string): void {
		draft.value = value;
		notice.value = null;
		if (value.trim() && !props.editing) emit('typing');
	}

	function submit(): void {
		if (!canSend.value) return;
		const body = encodeMentions(draft.value.trim(), mentions.value);
		if (countMentions(body) > CHAT_MENTION_MAX) {
			notice.value = `Mỗi tin nhắc tên tối đa ${CHAT_MENTION_MAX} người.`;
			return;
		}
		const mentionIds = [...new Set(mentions.value.filter(m => body.includes(`](${m.id})`)).map(m => m.id))];
		if (props.editing) {
			emit('save-edit', { body });
			return;
		}
		const attachments = ready.value.map(f => f.attachment as ChatAttachment);
		// Đã bấm x ở khung xem trước của đúng link đầu tiên trong tin: gửi `linkPreview: false`, tin tạm cũng không có khung.
		const off = linkPreviewFlag(body) === false;
		emit('send', {
			body,
			attachments,
			mentionIds,
			...(off ? { linkPreview: false as const } : {}),
			preview: off ? null : linkPreview.value,
		});
		draft.value = '';
		mentions.value = [];
		resetLinkPreview();
		// Ảnh xem trước của file đã gửi giờ thuộc tin tạm (store thu hồi khi rời cuộc); file lỗi thì bỏ luôn.
		for (const f of files.value) if (f.state !== 'done') revoke(f);
		clearFiles(true);
		notice.value = null;
		closeSuggest();
	}

	watch(
		() => props.editing,
		(m, prev) => {
			closeSuggest();
			closeSticker();
			if (m) {
				if (!prev) savedDraft = { text: draft.value, mentions: mentions.value };
				const decoded = decodeMentions(m.body ?? '');
				draft.value = decoded.text;
				mentions.value = decoded.mentions;
				composer.value?.setCaret(decoded.text.length);
			} else if (prev) {
				draft.value = savedDraft?.text ?? '';
				mentions.value = savedDraft?.mentions ?? [];
				savedDraft = null;
			}
		},
	);

	watch(
		() => props.replyTo,
		r => {
			if (r) composer.value?.focus();
		},
	);

	// Đổi cuộc: ô soạn trắng lại (khung cuộc dùng chung một ô soạn cho mọi cuộc).
	watch(
		() => props.conversationId,
		() => {
			draft.value = '';
			mentions.value = [];
			clearFiles();
			notice.value = null;
			savedDraft = null;
			closeSuggest();
			closeSticker();
			resetLinkPreview();
		},
	);

	onBeforeUnmount(() => {
		clearFiles();
		closeSuggest();
		document.removeEventListener('pointerdown', onOutsidePointer, true);
	});

	/** Đưa con trỏ vào ô soạn (vừa bấm Trả lời, vừa mở cuộc). */
	function focus(): void {
		composer.value?.focus();
	}

	defineExpose({ addFiles, focus });
</script>

<template>
	<ChatComposer
		ref="composer"
		flat
		:model-value="draft"
		:can-send="canSend"
		:maxlength="CHAT_BODY_MAX"
		:disabled="disabled"
		:placeholder="placeholder"
		:send-title="editing ? 'Lưu tin đã sửa' : 'Gửi tin'"
		@update:model-value="onDraft"
		@send="submit"
		@focus="emit('focus')"
		@keydown="onKeydown"
		@paste="onPaste"
		@caret="onCaret"
	>
		<template #header>
			<div class="relative">
				<!-- Gợi ý nhắc tên: mở LÊN trên ô soạn. -->
				<div
					v-if="suggest.open && (suggest.items.length || suggest.loading || suggest.query)"
					role="listbox"
					aria-label="Gợi ý người để nhắc tên"
					data-chat-mention-suggest
					class="absolute bottom-full left-0 z-30 mb-2 max-h-64 w-72 max-w-full overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-xl dark:border-gray-700 dark:bg-gray-900"
				>
					<p v-if="suggest.loading && !suggest.items.length" class="px-3 py-2 text-xs text-gray-500">Đang tìm…</p>
					<p v-else-if="!suggest.items.length" class="px-3 py-2 text-xs text-gray-500">Không tìm thấy ai trong cuộc</p>
					<button
						v-for="(c, i) in suggest.items"
						:key="c.id"
						type="button"
						role="option"
						:aria-selected="i === suggest.index"
						:class="[
							'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm',
							i === suggest.index ? 'bg-[var(--color-nav-hover-bg)] dark:bg-gray-800' : 'hover:bg-gray-50 dark:hover:bg-gray-800',
						]"
						@mousedown.prevent="choose(c)"
						@mouseenter="suggest.index = i"
					>
						<CommonAppAvatar :src="c.avatarUrl" :name="c.fullName" size="sm" />
						<span class="truncate font-medium text-gray-800 dark:text-gray-100">{{ c.fullName }}</span>
					</button>
				</div>

				<!--
					Bảng chọn sticker: mở LÊN trên ô soạn như gợi ý nhắc tên. Rộng tối đa 22rem, hẹp hơn thì vừa đúng khung (cửa sổ chat
					nổi 360 px, điện thoại), không tràn ra ngoài.
				-->
				<div v-if="stickerOpen && !editing" ref="stickerPanel" class="absolute right-0 bottom-full left-0 z-30 mb-2 flex px-2">
					<ChatStickerPicker
						:packs="stickerPacks"
						:recents="stickerRecents"
						:loading="stickersLoading"
						:error="stickersError"
						@pick="pickSticker"
						@retry="retryStickers"
					/>
				</div>

				<!--
					Ba phần ngăn nhau bằng đường kẻ mảnh như Zalo (chủ dự án yêu cầu 25/12/2026): thanh công cụ trên cùng; rồi phần giữa
					(sửa tin, trả lời, file chờ gửi, lỗi, xem trước link) khi có; rồi dải nhập chữ của `ChatComposer` (`flat`).
				-->
				<div
					v-if="!editing"
					class="flex items-center gap-0.5 overflow-x-auto px-2 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
					role="toolbar"
					aria-label="Sticker, đính kèm và giao việc"
					data-chat-composer-toolbar
				>
					<!-- Sticker: chỉ icon để thanh vẫn vừa cửa sổ chat nổi 360 px cùng ba nút có chữ. -->
					<button
						v-if="hasStickers"
						ref="stickerButton"
						type="button"
						:class="[
							'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-gray-50',
							stickerOpen ? 'bg-gray-100 text-gray-900 dark:bg-gray-700 dark:text-gray-50' : '',
						]"
						title="Sticker"
						aria-label="Sticker"
						:aria-expanded="stickerOpen"
						:disabled="disabled"
						data-chat-sticker-button
						@click="toggleSticker"
					>
						<Icon name="heroicons:face-smile" class="h-5 w-5 shrink-0" />
					</button>
					<button
						type="button"
						class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium whitespace-nowrap text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-gray-50"
						title="Gửi ảnh"
						:disabled="disabled"
						data-chat-attach-image
						@click="imagePicker?.openPicker()"
					>
						<Icon name="heroicons:photo" class="h-5 w-5 shrink-0" />
						Gửi ảnh
					</button>
					<button
						type="button"
						class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium whitespace-nowrap text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-gray-50"
						title="Đính kèm file"
						:disabled="disabled"
						data-chat-attach
						@click="filePicker?.openPicker()"
					>
						<Icon name="heroicons:paper-clip" class="h-5 w-5 shrink-0" />
						Đính kèm file
					</button>
					<button
						v-if="canAssign"
						type="button"
						class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium whitespace-nowrap text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-gray-50"
						title="Giao việc"
						:disabled="disabled"
						data-chat-assign
						@click="emit('assign')"
					>
						<Icon name="heroicons:clipboard-document-check" class="h-5 w-5 shrink-0" />
						Giao việc
					</button>
				</div>

				<div
					v-if="hasMiddle"
					:class="['space-y-2 px-3 py-2', editing ? '' : 'border-t border-gray-200 dark:border-gray-700']"
					data-chat-composer-middle
				>
					<div
						v-if="editing"
						class="flex items-center gap-2 rounded-xl border-l-4 border-amber-400 bg-amber-50 px-3 py-1.5 text-xs dark:bg-amber-500/10"
						data-chat-editing
					>
						<Icon name="heroicons:pencil-square" class="h-4 w-4 shrink-0 text-amber-600" />
						<span class="min-w-0 flex-1">
							<span class="block font-semibold text-amber-800 dark:text-amber-200">Sửa tin nhắn</span>
							<span class="block truncate text-amber-700/80 dark:text-amber-200/70">Enter để lưu, Esc để thôi</span>
						</span>
						<button
							type="button"
							class="rounded-full p-1 text-amber-700 hover:bg-amber-100 dark:text-amber-200 dark:hover:bg-amber-500/20"
							aria-label="Thôi sửa"
							title="Thôi sửa"
							@click="emit('cancel-edit')"
						>
							<Icon name="heroicons:x-mark" class="h-4 w-4" />
						</button>
					</div>
					<div
						v-else-if="replyInfo"
						class="flex items-center gap-2 rounded-xl border-l-4 border-[var(--color-accent)] bg-gray-100 px-3 py-1.5 text-xs dark:bg-gray-700/60"
						data-chat-reply-bar
					>
						<Icon name="heroicons:arrow-uturn-left" class="h-4 w-4 shrink-0 text-gray-500" />
						<span class="min-w-0 flex-1">
							<span class="block truncate font-semibold text-gray-700 dark:text-gray-200">Trả lời {{ replyInfo.name }}</span>
							<span class="block truncate text-gray-500 dark:text-gray-400">{{ replyInfo.text }}</span>
						</span>
						<button
							type="button"
							class="rounded-full p-1 text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-600"
							aria-label="Bỏ trả lời"
							title="Bỏ trả lời"
							@click="emit('cancel-reply')"
						>
							<Icon name="heroicons:x-mark" class="h-4 w-4" />
						</button>
					</div>

					<!--
						Tối đa 15 tệp (25/12/2026): cửa sổ chat nổi 360 px xếp 4 ô một hàng nên 15 ảnh thành 4 hàng, đẩy ô nhập ra khỏi
						khung. Giới hạn cao khoảng hai hàng, còn lại cuộn trong dải này.
					-->
					<ul
						v-if="files.length && !editing"
						class="flex max-h-36 flex-wrap gap-2 overflow-y-auto overscroll-contain"
						data-chat-pending-files
					>
						<li
							v-for="f in files"
							:key="f.key"
							:class="[
								'relative flex items-center overflow-hidden rounded-xl border bg-white dark:bg-gray-900',
								f.state === 'error' ? 'border-red-300 dark:border-red-700' : 'border-gray-200 dark:border-gray-700',
								f.isImage && f.preview ? 'h-16 w-16' : 'h-16 w-48 max-w-full gap-2 px-2',
							]"
							:data-state="f.state"
							:data-file-name="f.name"
							:title="f.error ?? (f.shrinking ? `Đang thu nhỏ ${f.name}` : f.name)"
						>
							<img v-if="f.isImage && f.preview" :src="f.preview" :alt="f.name" class="h-full w-full object-cover" />
							<template v-else>
								<Icon
									:name="f.state === 'error' ? 'heroicons:exclamation-triangle' : fileIconName(f.name)"
									:class="['h-7 w-7 shrink-0', f.state === 'error' ? 'text-red-500' : 'text-[var(--color-accent)]']"
								/>
								<span class="min-w-0 flex-1 pr-4">
									<span class="block truncate text-xs font-medium text-gray-800 dark:text-gray-100">{{ f.name }}</span>
									<span class="block text-[11px] text-gray-500">{{ formatChatFileSize(f.size) }}</span>
								</span>
							</template>
							<span
								v-if="f.state === 'uploading'"
								class="absolute inset-0 flex items-center justify-center bg-white/60 dark:bg-gray-900/60"
								:data-shrinking="f.shrinking ? 'true' : undefined"
							>
								<Icon name="heroicons:arrow-path" class="h-5 w-5 animate-spin text-gray-600 dark:text-gray-200" />
								<span class="sr-only">{{ f.shrinking ? 'Đang thu nhỏ ảnh' : 'Đang tải lên' }}</span>
							</span>
							<span
								v-else-if="f.state === 'error' && f.isImage && f.preview"
								class="absolute inset-0 flex items-center justify-center bg-red-50/70 dark:bg-red-900/40"
							>
								<Icon name="heroicons:exclamation-triangle" class="h-5 w-5 text-red-600" />
							</span>
							<button
								type="button"
								class="absolute top-0.5 right-0.5 rounded-full bg-black/55 p-0.5 text-white hover:bg-black/75"
								:aria-label="`Bỏ file ${f.name}`"
								@click="removeFile(f.key)"
							>
								<Icon name="heroicons:x-mark" class="h-3 w-3" />
							</button>
						</li>
					</ul>
					<ul
						v-if="!editing && (files.some(f => f.state === 'error') || notice)"
						class="space-y-0.5 text-xs text-red-600 dark:text-red-400"
						data-chat-file-errors
					>
						<li v-for="f in files.filter(x => x.state === 'error')" :key="`e-${f.key}`">{{ f.error }}</li>
						<li v-if="notice">{{ notice }}</li>
					</ul>
					<p v-else-if="editing && notice" class="text-xs text-red-600 dark:text-red-400">{{ notice }}</p>

					<!-- Xem trước link: giữa thanh công cụ và ô nhập. -->
					<ChatLinkPreviewStrip v-if="linkPreview && !editing" :preview="linkPreview" @dismiss="dismissLinkPreview" />
				</div>
				<UiFileDropzone
					ref="imagePicker"
					:model-value="[]"
					:zone="false"
					multiple
					:validate="false"
					:accept="CHAT_IMAGE_ACCEPT"
					@update:model-value="onPickedImages"
				/>
				<UiFileDropzone
					ref="filePicker"
					:model-value="[]"
					:zone="false"
					multiple
					:validate="false"
					:accept="CHAT_FILE_ACCEPT"
					@update:model-value="onPickedFiles"
				/>
			</div>
		</template>
	</ChatComposer>
</template>
