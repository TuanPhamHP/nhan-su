<script setup lang="ts">
	import ChatComposer from '~/components/modules/chat/ChatComposer.vue';
	import { useChatService } from '~/services';
	import type { ChatAttachment, ChatMentionCandidate, ChatMessageView } from '~/types/chat.types';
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
		CHAT_FILES_PER_MESSAGE,
		checkChatFile,
		formatChatFileSize,
		replyQuote,
	} from '~/utils/chat.utils';
	import { fileIconName } from '~/utils/file-icon';

	/**
	 * Ô soạn của màn Nhắn tin (lô 1B), dựng trên ô soạn dùng chung `ChatComposer`:
	 *
	 * - **Đính kèm**: nút kẹp giấy (chọn nhiều), kéo thả vào khung cuộc (khung gọi `addFiles`), dán ảnh. File tải lên ngay khi
	 *   chọn, ảnh hiện xem trước tại máy kèm vòng quay; bấm Gửi mới gửi tin kèm `attachmentIds`. File lỗi (quá 20 MB, loại
	 *   không gửi được, máy chủ từ chối) hiện câu lỗi dưới ô và không được gửi.
	 * - **Nhắc tên** (nhóm): gõ `@` hiện gợi ý từ `GET /mentionable`, chọn thì ô hiện `@Tên`, gửi đi thành `@[Tên](id)`.
	 * - **Trả lời**: thanh trích phía trên ô, bấm X để bỏ.
	 * - **Sửa tin**: ô chuyển sang chế độ sửa, Enter lưu, Esc hay X thì thôi.
	 * - **Giao việc** (lô 1C): nút cạnh kẹp giấy khi công ty có module Công việc; form do khung cuộc mở.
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
		send: [payload: { body: string; attachments: ChatAttachment[]; mentionIds: number[] }];
		/** Lô 1C: bấm nút Giao việc, khung cuộc mở form. */
		assign: [];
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
		error?: string;
		attachment?: ChatAttachment;
	}

	const composer = ref<InstanceType<typeof ChatComposer> | null>(null);
	const picker = ref<{ openPicker: () => void } | null>(null);
	const draft = ref('');
	const mentions = ref<ChatMentionRef[]>([]);
	const files = ref<PendingFile[]>([]);
	const notice = ref<string | null>(null);
	/** Chữ đang soạn trước khi vào chế độ sửa, trả lại khi thôi sửa. */
	let savedDraft: { text: string; mentions: ChatMentionRef[] } | null = null;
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
	// Ngắn để vừa một dòng ở màn 390 px (có nút đính kèm); gõ @ là ô gợi ý tự hiện.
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
	 * đứng đúng thứ tự người dùng chọn. Mỗi file một request để file hỏng chỉ báo lỗi riêng nó.
	 */
	let uploadQueue: Promise<void> = Promise.resolve();

	function upload(entry: PendingFile, file: File, conversationId: number): Promise<void> {
		uploadQueue = uploadQueue.then(() => uploadOne(entry, file, conversationId));
		return uploadQueue;
	}

	async function uploadOne(entry: PendingFile, file: File, conversationId: number): Promise<void> {
		if (conversationId !== props.conversationId || !files.value.some(f => f.key === entry.key)) return;
		try {
			const [saved] = await useChatService().uploadAttachments(conversationId, [file]);
			if (conversationId !== props.conversationId || !files.value.some(f => f.key === entry.key)) return;
			if (!saved) throw new Error(`Chưa tải lên được "${entry.name}".`);
			// Giữ ảnh xem trước tại máy cho tin tạm: link ký của máy chủ tới cùng tin thật.
			patchFile(entry.key, {
				state: 'done',
				attachment: { ...saved, thumbnailUrl: entry.preview ?? saved.thumbnailUrl },
			});
		} catch (err) {
			if (conversationId !== props.conversationId) return;
			patchFile(entry.key, {
				state: 'error',
				error: err instanceof Error ? err.message : `Chưa tải lên được "${entry.name}".`,
			});
		}
	}

	/** Nhận file từ nút đính kèm, kéo thả hay dán: kiểm sớm, rồi tải lên ngay từng file. */
	function addFiles(list: File[] | FileList | null | undefined): void {
		const incoming = Array.from(list ?? []);
		if (!incoming.length || props.disabled || props.editing) return;
		notice.value = null;
		const room = CHAT_FILES_PER_MESSAGE - files.value.filter(f => f.state !== 'error').length;
		if (incoming.length > room) {
			notice.value = `Mỗi tin gửi tối đa ${CHAT_FILES_PER_MESSAGE} file. Bạn gửi bớt rồi chọn tiếp.`;
		}
		for (const file of incoming.slice(0, Math.max(0, room))) {
			const isImage = file.type.startsWith('image/');
			const entry: PendingFile = {
				key: `f${(fileSeq += 1)}`,
				name: file.name || 'anh-dan.png',
				size: file.size,
				isImage,
				preview: isImage ? URL.createObjectURL(file) : null,
				state: 'uploading',
			};
			const early = checkChatFile({ name: entry.name, size: file.size });
			files.value = [...files.value, early ? { ...entry, state: 'error', error: early } : entry];
			if (!early) void upload(entry, file, props.conversationId);
		}
		composer.value?.focus();
	}

	function removeFile(key: string): void {
		const f = files.value.find(x => x.key === key);
		if (f) revoke(f);
		files.value = files.value.filter(x => x.key !== key);
	}

	function onPicked(value: File | File[] | null): void {
		addFiles(Array.isArray(value) ? value : value ? [value] : []);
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
		emit('send', { body, attachments, mentionIds });
		draft.value = '';
		mentions.value = [];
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
		},
	);

	onBeforeUnmount(() => {
		clearFiles();
		closeSuggest();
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

				<div
					v-if="editing"
					class="mb-2 flex items-center gap-2 rounded-xl border-l-4 border-amber-400 bg-amber-50 px-3 py-1.5 text-xs dark:bg-amber-500/10"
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
					class="mb-2 flex items-center gap-2 rounded-xl border-l-4 border-[var(--color-accent)] bg-gray-100 px-3 py-1.5 text-xs dark:bg-gray-700/60"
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

				<ul v-if="files.length && !editing" class="mb-2 flex flex-wrap gap-2" data-chat-pending-files>
					<li
						v-for="f in files"
						:key="f.key"
						:class="[
							'relative flex items-center overflow-hidden rounded-xl border bg-white dark:bg-gray-900',
							f.state === 'error' ? 'border-red-300 dark:border-red-700' : 'border-gray-200 dark:border-gray-700',
							f.isImage && f.preview ? 'h-16 w-16' : 'h-16 w-48 max-w-full gap-2 px-2',
						]"
						:data-state="f.state"
						:title="f.error ?? f.name"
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
						<span v-if="f.state === 'uploading'" class="absolute inset-0 flex items-center justify-center bg-white/60 dark:bg-gray-900/60">
							<Icon name="heroicons:arrow-path" class="h-5 w-5 animate-spin text-gray-600 dark:text-gray-200" />
							<span class="sr-only">Đang tải lên</span>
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
				<ul v-if="!editing && (files.some(f => f.state === 'error') || notice)" class="mb-2 space-y-0.5 text-xs text-red-600 dark:text-red-400" data-chat-file-errors>
					<li v-for="f in files.filter(x => x.state === 'error')" :key="`e-${f.key}`">{{ f.error }}</li>
					<li v-if="notice">{{ notice }}</li>
				</ul>
				<p v-else-if="editing && notice" class="mb-2 text-xs text-red-600 dark:text-red-400">{{ notice }}</p>
			</div>
		</template>

		<template #leading>
			<button
				v-if="!editing"
				type="button"
				class="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-gray-500 transition hover:bg-gray-200 hover:text-gray-800 disabled:opacity-50 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
				title="Đính kèm ảnh, file"
				aria-label="Đính kèm ảnh, file"
				:disabled="disabled"
				data-chat-attach
				@click="picker?.openPicker()"
			>
				<Icon name="heroicons:paper-clip" class="h-5 w-5" />
			</button>
			<button
				v-if="canAssign && !editing"
				type="button"
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-gray-500 transition hover:bg-gray-200 hover:text-gray-800 disabled:opacity-50 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
				title="Giao việc"
				aria-label="Giao việc"
				:disabled="disabled"
				data-chat-assign
				@click="emit('assign')"
			>
				<Icon name="heroicons:clipboard-document-check" class="h-5 w-5" />
			</button>
			<UiFileDropzone
				ref="picker"
				:model-value="[]"
				:zone="false"
				multiple
				:validate="false"
				:accept="CHAT_FILE_ACCEPT"
				@update:model-value="onPicked"
			/>
		</template>
	</ChatComposer>
</template>
