<script setup lang="ts">
	import { useForm } from 'vee-validate';
	import ChatAddMembersDialog from '~/components/modules/chat/ChatAddMembersDialog.vue';
	import ChatConfirmDialog from '~/components/modules/chat/ChatConfirmDialog.vue';
	import ChatConversationMenu from '~/components/modules/chat/ChatConversationMenu.vue';
	import type { PickablePerson } from '~/components/modules/general-request/EmployeePicker.vue';
	import { useChatService } from '~/services';
	import { useChatStore } from '~/stores/chat';
	import type {
		ChatAttachmentKind,
		ChatConversationDetail,
		ChatConversationItem,
		ChatGalleryItem,
		ChatMember,
		ChatMessage,
		ChatSettingsBody,
	} from '~/types/chat.types';
	import {
		canPinMessages,
		groupPermissions,
		memberActions,
		roleLabel,
	} from '~/utils/chat-permissions.utils';
	import {
		conversationAvatar,
		conversationTitle,
		formatChatFileSize,
		formatChatListTime,
		isMuted,
		muteStatusLabel,
		stripMentionTokens,
	} from '~/utils/chat.utils';
	import { fileIconName } from '~/utils/file-icon';

	/**
	 * Khung thông tin của cuộc đang mở (UI-01, lô 1B): cột phải ở màn rộng, phủ cả khung cuộc ở màn hẹp.
	 *
	 * Mọi cuộc: Tắt thông báo, Ghim cuộc, Tìm tin nhắn, Tin đã ghim, Ảnh, File. Nhóm thêm: thành viên kèm vai, Thêm thành
	 * viên, menu từng người (cho làm phó, bỏ phó, chuyển trưởng nhóm, mời ra), Đổi tên, Đổi ảnh nhóm, Rời nhóm, Giải tán. Nút
	 * hiện theo vai (`groupPermissions`, `memberActions`); việc không quay lại được thì hỏi lại trước.
	 */
	const props = defineProps<{
		conversation: ChatConversationItem | null;
		detail: ChatConversationDetail | null;
		pins: ChatMessage[];
		myId: number | null;
		/** Đồng nghiệp đang làm trong danh bạ (đã bỏ chính mình), để thêm người. */
		people: PickablePerson[];
		/** Mở thẳng vào ô tìm tin nhắn. */
		startInSearch?: boolean;
	}>();

	const emit = defineEmits<{
		close: [];
		jump: [seq: number];
		'open-gallery': [item: ChatGalleryItem, images: ChatGalleryItem[]];
		left: [];
	}>();

	const store = useChatStore();
	const toast = useToast();

	const type = computed(() => props.detail?.type ?? props.conversation?.type ?? 'DIRECT');
	const isGroup = computed(() => type.value === 'GROUP');
	const myRole = computed(() => props.detail?.myRole ?? props.conversation?.myRole ?? 'MEMBER');
	const readOnly = computed(() => !!props.conversation?.readOnly || !!props.detail?.dissolvedAt);
	const ctx = computed(() => ({ myId: props.myId, type: type.value, myRole: myRole.value, readOnly: readOnly.value }));
	const perms = computed(() => groupPermissions(ctx.value));
	const canPin = computed(() => !readOnly.value && canPinMessages(ctx.value));
	const conversationId = computed(() => props.detail?.id ?? props.conversation?.id ?? 0);

	const title = computed(() => {
		if (props.conversation) return conversationTitle(props.conversation);
		const d = props.detail;
		return d?.title ?? d?.members.find(m => m.employee.id !== props.myId)?.employee.fullName ?? '';
	});
	const avatar = computed(() => (props.conversation ? conversationAvatar(props.conversation) : (props.detail?.avatarUrl ?? null)));
	const members = computed(() => props.detail?.members ?? []);
	const muteText = computed(() => muteStatusLabel(props.conversation?.mutedUntil ?? null));

	// ─── Xem: chính hay tìm ───────────────────────────────────────────────
	const view = ref<'main' | 'search'>(props.startInSearch ? 'search' : 'main');
	watch(
		() => props.startInSearch,
		v => {
			if (v) view.value = 'search';
		},
	);

	// ─── Cài đặt riêng ────────────────────────────────────────────────────
	const muteMenu = ref<DOMRect | null>(null);
	const settingBusy = ref(false);

	async function applySettings(body: ChatSettingsBody): Promise<void> {
		if (!conversationId.value || settingBusy.value) return;
		settingBusy.value = true;
		try {
			await store.updateSettings(conversationId.value, body);
			if ('pinned' in body) toast.success(body.pinned ? 'Đã ghim cuộc trò chuyện lên đầu danh sách.' : 'Đã bỏ ghim cuộc trò chuyện.');
			else toast.success(body.mute ? 'Đã tắt thông báo.' : 'Đã bật lại thông báo.');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Chưa đổi được cài đặt.');
		} finally {
			settingBusy.value = false;
		}
	}

	function onMuteButton(e: MouseEvent): void {
		if (props.conversation && isMuted(props.conversation)) {
			void applySettings({ mute: null });
			return;
		}
		muteMenu.value = (e.currentTarget as HTMLElement).getBoundingClientRect();
	}

	// ─── Đổi tên, đổi ảnh ─────────────────────────────────────────────────
	const renaming = ref(false);
	const {
		handleSubmit: handleRename,
		defineField: defineRenameField,
		errors: renameErrors,
		isSubmitting: renameBusy,
		resetForm: resetRename,
		setFieldError: setRenameError,
	} = useForm<{ title: string }>({
		initialValues: { title: '' },
		validationSchema: {
			title: (v: string) => {
				const t = (v ?? '').trim();
				if (!t) return 'Bạn đặt tên cho nhóm.';
				if (t.length > 100) return 'Tên nhóm tối đa 100 ký tự.';
				return true;
			},
		},
	});
	const [nameDraft] = defineRenameField('title');

	function startRename(): void {
		resetRename({ values: { title: props.detail?.title ?? props.conversation?.title ?? '' } });
		renaming.value = true;
	}

	const saveRename = handleRename(async values => {
		const next = values.title.trim();
		if (next === (props.detail?.title ?? '')) {
			renaming.value = false;
			return;
		}
		try {
			await store.renameGroup(conversationId.value, next);
			renaming.value = false;
		} catch (err) {
			setRenameError('title', err instanceof Error ? err.message : 'Chưa đổi được tên nhóm.');
		}
	});

	const avatarPicker = ref<{ openPicker: () => void } | null>(null);
	const avatarBusy = ref(false);
	const avatarError = ref<string | null>(null);

	async function onAvatarPicked(value: File | File[] | null): Promise<void> {
		const file = Array.isArray(value) ? value[0] : value;
		if (!file) return;
		avatarBusy.value = true;
		avatarError.value = null;
		try {
			await store.setGroupAvatar(conversationId.value, file);
			toast.success('Đã đổi ảnh nhóm.');
		} catch (err) {
			avatarError.value = err instanceof Error ? err.message : 'Chưa đổi được ảnh nhóm.';
		} finally {
			avatarBusy.value = false;
		}
	}

	// ─── Thành viên ───────────────────────────────────────────────────────
	const addOpen = ref(false);
	const memberMenu = ref<number | null>(null);
	const addable = computed(() => {
		const inGroup = new Set(members.value.map(m => m.employee.id));
		return props.people.filter(p => !inGroup.has(p.id));
	});

	function onAddSubmit(payload: { employeeIds: number[]; showHistory?: boolean }, done: (error?: string) => void): void {
		store
			.addMembers(conversationId.value, payload)
			.then(() => {
				done();
				addOpen.value = false;
				toast.success('Đã thêm thành viên vào nhóm.');
			})
			.catch(err => done(err instanceof Error ? err.message : 'Chưa thêm được thành viên.'));
	}

	function actionsFor(m: ChatMember) {
		return memberActions(
			myRole.value,
			{ employeeId: m.employee.id, role: m.role, active: m.employee.status !== 'INACTIVE' },
			ctx.value,
		);
	}

	function hasMemberActions(m: ChatMember): boolean {
		return Object.values(actionsFor(m)).some(Boolean);
	}

	function toggleMemberMenu(id: number): void {
		memberMenu.value = memberMenu.value === id ? null : id;
	}

	function onDocPointer(e: PointerEvent): void {
		if (memberMenu.value == null) return;
		const el = e.target as HTMLElement | null;
		if (!el?.closest?.('[data-chat-member-menu-root]')) memberMenu.value = null;
	}
	onMounted(() => document.addEventListener('pointerdown', onDocPointer, true));
	onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocPointer, true));

	// ─── Hỏi lại ──────────────────────────────────────────────────────────
	interface Confirm {
		title: string;
		message: string;
		label: string;
		danger: boolean;
		run: () => Promise<void>;
	}
	const confirm = ref<Confirm | null>(null);
	const confirmBusy = ref(false);

	async function runConfirm(): Promise<void> {
		const c = confirm.value;
		if (!c) return;
		confirmBusy.value = true;
		try {
			await c.run();
			confirm.value = null;
		} catch (err) {
			confirm.value = null;
			toast.error(err instanceof Error ? err.message : 'Chưa làm được việc này.');
		} finally {
			confirmBusy.value = false;
		}
	}

	async function setRole(m: ChatMember, role: 'DEPUTY' | 'MEMBER'): Promise<void> {
		memberMenu.value = null;
		try {
			await store.setMemberRole(conversationId.value, m.employee.id, role);
			toast.success(role === 'DEPUTY' ? `${m.employee.fullName} đã là phó nhóm.` : `${m.employee.fullName} không còn là phó nhóm.`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Chưa đổi được vai.');
		}
	}

	function askTransfer(m: ChatMember): void {
		memberMenu.value = null;
		confirm.value = {
			title: 'Chuyển quyền trưởng nhóm?',
			message: `${m.employee.fullName} sẽ thành trưởng nhóm, bạn thành thành viên thường.`,
			label: 'Chuyển quyền',
			danger: false,
			run: async () => {
				await store.transferOwner(conversationId.value, m.employee.id);
				toast.success(`${m.employee.fullName} đã là trưởng nhóm.`);
			},
		};
	}

	function askRemove(m: ChatMember): void {
		memberMenu.value = null;
		confirm.value = {
			title: 'Mời ra khỏi nhóm?',
			message: `${m.employee.fullName} sẽ không còn đọc được tin của nhóm này.`,
			label: 'Mời ra khỏi nhóm',
			danger: true,
			run: async () => {
				await store.removeMember(conversationId.value, m.employee.id);
				toast.success(`Đã mời ${m.employee.fullName} ra khỏi nhóm.`);
			},
		};
	}

	function askLeave(): void {
		confirm.value = {
			title: 'Rời nhóm?',
			message: 'Bạn sẽ không còn nhận và đọc được tin của nhóm này.',
			label: 'Rời nhóm',
			danger: true,
			run: async () => {
				await store.leaveGroup(conversationId.value);
				toast.success('Bạn đã rời nhóm.');
				emit('left');
			},
		};
	}

	function askDissolve(): void {
		confirm.value = {
			title: 'Giải tán nhóm?',
			message: 'Nhóm thành chỉ đọc với mọi thành viên: vẫn xem được tin cũ nhưng không ai gửi tin được nữa.',
			label: 'Giải tán nhóm',
			danger: true,
			run: async () => {
				await store.dissolveGroup(conversationId.value);
				toast.success('Đã giải tán nhóm.');
			},
		};
	}

	// ─── Tin ghim ─────────────────────────────────────────────────────────
	async function unpin(m: ChatMessage): Promise<void> {
		try {
			await store.unpinMessage(m.id);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Chưa bỏ ghim được.');
		}
	}

	function pinText(m: ChatMessage): string {
		return stripMentionTokens(m.body ?? m.preview);
	}

	// ─── Ảnh, File ────────────────────────────────────────────────────────
	interface Gallery {
		open: boolean;
		items: ChatGalleryItem[];
		cursor: string | null;
		loaded: boolean;
		loading: boolean;
		error: string | null;
	}
	const GALLERY_KINDS: ChatAttachmentKind[] = ['IMAGE', 'FILE'];
	const gallery = reactive<Record<ChatAttachmentKind, Gallery>>({
		IMAGE: { open: false, items: [], cursor: null, loaded: false, loading: false, error: null },
		FILE: { open: false, items: [], cursor: null, loaded: false, loading: false, error: null },
	});

	async function loadGallery(kind: ChatAttachmentKind, more = false): Promise<void> {
		const g = gallery[kind];
		const id = conversationId.value;
		if (!id || g.loading) return;
		g.loading = true;
		g.error = null;
		try {
			const page = await useChatService().listAttachments(id, kind, more ? g.cursor : null);
			if (id !== conversationId.value) return;
			g.items = more ? [...g.items, ...page.data.filter(x => !g.items.some(y => y.id === x.id))] : page.data;
			g.cursor = page.nextCursor;
			g.loaded = true;
		} catch (err) {
			g.error = err instanceof Error ? err.message : 'Chưa tải được.';
		} finally {
			g.loading = false;
		}
	}

	function toggleGallery(kind: ChatAttachmentKind): void {
		const g = gallery[kind];
		g.open = !g.open;
		if (g.open) void loadGallery(kind);
	}

	async function openFile(item: ChatGalleryItem): Promise<void> {
		const win = window.open('', '_blank');
		// Tab mới không giữ tham chiếu ngược về trang chat (mở trống trước để trình duyệt không chặn cửa sổ bật lên).
		if (win) win.opener = null;
		try {
			const { url } = await useChatService().attachmentUrl(item.id);
			if (win) win.location.href = url;
			else window.location.href = url;
		} catch (err) {
			win?.close();
			toast.error(err instanceof Error ? err.message : 'Chưa mở được file.');
		}
	}

	// Đổi cuộc hay có tin mới thay đổi kho: tải lại phần đang mở.
	watch(conversationId, () => {
		for (const kind of ['IMAGE', 'FILE'] as const) {
			Object.assign(gallery[kind], { open: false, items: [], cursor: null, loaded: false, error: null });
		}
		view.value = props.startInSearch ? 'search' : 'main';
		searchText.value = '';
		results.value = [];
		renaming.value = false;
	});
	watch(
		() => store.messages.length,
		() => {
			for (const kind of ['IMAGE', 'FILE'] as const) if (gallery[kind].open && gallery[kind].loaded) void loadGallery(kind);
		},
	);

	// ─── Tìm trong cuộc ───────────────────────────────────────────────────
	const searchText = ref('');
	const results = ref<ChatMessage[]>([]);
	const searching = ref(false);
	const searchError = ref<string | null>(null);
	const searched = ref(false);
	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let searchRequest = 0;

	watch(searchText, q => {
		if (searchTimer) clearTimeout(searchTimer);
		searchError.value = null;
		if (q.trim().length < 2) {
			results.value = [];
			searched.value = false;
			return;
		}
		searchTimer = setTimeout(() => void runSearch(q.trim()), 300);
	});

	async function runSearch(q: string): Promise<void> {
		const request = ++searchRequest;
		searching.value = true;
		try {
			const list = await useChatService().searchMessages(conversationId.value, q);
			if (request !== searchRequest) return;
			results.value = list;
			searched.value = true;
		} catch (err) {
			if (request === searchRequest) searchError.value = err instanceof Error ? err.message : 'Chưa tìm được.';
		} finally {
			if (request === searchRequest) searching.value = false;
		}
	}

	onBeforeUnmount(() => {
		if (searchTimer) clearTimeout(searchTimer);
	});

	const panelTitle = computed(() => (view.value === 'search' ? 'Tìm tin nhắn' : 'Thông tin'));
</script>

<template>
	<aside
		class="flex h-full min-h-0 w-full flex-col border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
		aria-label="Thông tin cuộc trò chuyện"
		data-chat-info
	>
		<header class="flex items-center gap-2 border-b border-gray-200 px-3 py-2.5 dark:border-gray-700">
			<button
				v-if="view === 'search'"
				type="button"
				class="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
				aria-label="Về thông tin"
				@click="view = 'main'"
			>
				<Icon name="heroicons:arrow-left" class="h-5 w-5" />
			</button>
			<h2 class="flex-1 truncate text-sm font-semibold text-gray-900 dark:text-gray-50">{{ panelTitle }}</h2>
			<button
				type="button"
				class="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
				aria-label="Đóng khung thông tin"
				title="Đóng"
				data-chat-info-close
				@click="emit('close')"
			>
				<Icon name="heroicons:x-mark" class="h-5 w-5" />
			</button>
		</header>

		<!-- ─── Tìm trong cuộc ─────────────────────────────────────────── -->
		<div v-if="view === 'search'" class="flex min-h-0 flex-1 flex-col" data-chat-search>
			<div class="p-3">
				<label class="relative block">
					<span class="sr-only">Tìm tin nhắn trong cuộc</span>
					<Icon name="heroicons:magnifying-glass" class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400" />
					<input
						v-model="searchText"
						type="search"
						autofocus
						placeholder="Gõ từ 2 ký tự để tìm"
						class="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pr-3 pl-9 text-base text-gray-900 placeholder-gray-400 focus:border-transparent focus:bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none sm:text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
						data-chat-search-input
					/>
				</label>
			</div>
			<div class="min-h-0 flex-1 overflow-y-auto px-1 pb-3">
				<p v-if="searching && !results.length" class="flex items-center gap-2 px-3 py-4 text-sm text-gray-400">
					<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />Đang tìm…
				</p>
				<p v-else-if="searchError" class="px-3 py-4 text-sm text-red-600">{{ searchError }}</p>
				<p v-else-if="searched && !results.length" class="px-3 py-4 text-sm text-gray-500">Không có tin nào khớp.</p>
				<p v-else-if="!searched" class="px-3 py-4 text-xs text-gray-500">Tìm không phân biệt dấu, trong 50 tin mới nhất khớp chữ bạn gõ.</p>
				<button
					v-for="m in results"
					:key="m.id"
					type="button"
					class="flex w-full flex-col gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50"
					:data-chat-search-result="m.seq"
					@click="emit('jump', m.seq)"
				>
					<span class="flex items-baseline justify-between gap-2">
						<span class="truncate text-xs font-semibold text-gray-700 dark:text-gray-200">{{ m.sender?.fullName }}</span>
						<span class="shrink-0 text-[11px] text-gray-400">{{ formatChatListTime(m.createdAt) }}</span>
					</span>
					<span class="line-clamp-2 text-sm text-gray-600 dark:text-gray-300">{{ stripMentionTokens(m.body ?? m.preview) }}</span>
				</button>
			</div>
		</div>

		<!-- ─── Thông tin chính ────────────────────────────────────────── -->
		<div v-else class="min-h-0 flex-1 overflow-y-auto">
			<section class="flex flex-col items-center gap-2 px-4 pt-5 pb-4 text-center">
				<div class="relative">
					<div
						v-if="isGroup && !avatar"
						class="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--color-nav-active-bg)] text-[var(--color-nav-active-text)] dark:bg-gray-700 dark:text-gray-200"
					>
						<Icon name="heroicons:user-group" class="h-8 w-8" />
					</div>
					<CommonAppAvatar v-else :src="avatar" :name="title" size="xl" />
					<button
						v-if="perms.changeAvatar"
						type="button"
						class="absolute -right-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 shadow hover:text-gray-900 disabled:opacity-60 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200"
						title="Đổi ảnh nhóm"
						aria-label="Đổi ảnh nhóm"
						:disabled="avatarBusy"
						data-chat-change-avatar
						@click="avatarPicker?.openPicker()"
					>
						<Icon :name="avatarBusy ? 'heroicons:arrow-path' : 'heroicons:camera'" :class="['h-4 w-4', avatarBusy ? 'animate-spin' : '']" />
					</button>
				</div>
				<UiFileDropzone
					v-if="perms.changeAvatar"
					ref="avatarPicker"
					:model-value="null"
					:zone="false"
					accept=".jpg,.jpeg,.png"
					:max-size-mb="2"
					:error="avatarError"
					@update:model-value="onAvatarPicked"
				/>

				<form v-if="renaming" class="w-full space-y-2" data-chat-rename @submit.prevent="saveRename">
					<CommonAppInput v-model="nameDraft" label="Tên nhóm" :error="renameErrors.title" />
					<div class="flex justify-center gap-2">
						<CommonAppButton size="sm" variant="ghost" :disabled="renameBusy" @click="renaming = false">Huỷ</CommonAppButton>
						<CommonAppButton size="sm" type="submit" :loading="renameBusy">Lưu</CommonAppButton>
					</div>
				</form>
				<div v-else class="flex max-w-full items-center gap-1">
					<p class="truncate text-base font-semibold text-gray-900 dark:text-gray-50" data-chat-info-title>{{ title }}</p>
					<button
						v-if="perms.rename"
						type="button"
						class="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700"
						title="Đổi tên nhóm"
						aria-label="Đổi tên nhóm"
						data-chat-rename-start
						@click="startRename"
					>
						<Icon name="heroicons:pencil" class="h-4 w-4" />
					</button>
				</div>
				<p class="text-xs text-gray-500 dark:text-gray-400">
					<template v-if="isGroup">{{ members.length }} thành viên</template>
					<template v-else>Trò chuyện riêng</template>
					<template v-if="detail?.dissolvedAt"> · Nhóm đã giải tán</template>
				</p>
			</section>

			<section class="grid grid-cols-3 gap-2 border-y border-gray-100 px-3 py-3 dark:border-gray-700">
				<button
					type="button"
					class="flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-60 dark:text-gray-200 dark:hover:bg-gray-700/50"
					:disabled="settingBusy || !conversation"
					data-chat-info-mute
					@click="onMuteButton"
				>
					<span class="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700">
						<Icon :name="conversation && isMuted(conversation) ? 'heroicons:bell-slash' : 'heroicons:bell'" class="h-5 w-5" />
					</span>
					{{ conversation && isMuted(conversation) ? 'Bật thông báo' : 'Tắt thông báo' }}
				</button>
				<button
					type="button"
					class="flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-60 dark:text-gray-200 dark:hover:bg-gray-700/50"
					:disabled="settingBusy || !conversation"
					data-chat-info-pin
					@click="applySettings({ pinned: !conversation?.pinnedAt })"
				>
					<span class="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700">
						<Icon :name="conversation?.pinnedAt ? 'mdi:pin-off-outline' : 'mdi:pin-outline'" class="h-5 w-5" />
					</span>
					{{ conversation?.pinnedAt ? 'Bỏ ghim cuộc' : 'Ghim cuộc' }}
				</button>
				<button
					type="button"
					class="flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50"
					data-chat-info-search
					@click="view = 'search'"
				>
					<span class="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700">
						<Icon name="heroicons:magnifying-glass" class="h-5 w-5" />
					</span>
					Tìm tin nhắn
				</button>
			</section>
			<p v-if="muteText" class="px-4 pt-2 text-center text-[11px] text-gray-500 dark:text-gray-400" data-chat-mute-status>{{ muteText }}</p>

			<!-- Thành viên -->
			<section v-if="isGroup" class="border-b border-gray-100 py-2 dark:border-gray-700" data-chat-members>
				<div class="flex items-center justify-between px-4 py-1.5">
					<h3 class="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">Thành viên ({{ members.length }})</h3>
					<button
						v-if="perms.addMembers"
						type="button"
						class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[var(--color-accent)] hover:bg-gray-50 dark:hover:bg-gray-700/50"
						data-chat-add-member
						@click="addOpen = true"
					>
						<Icon name="heroicons:user-plus" class="h-4 w-4" />
						Thêm thành viên
					</button>
				</div>
				<ul>
					<li
						v-for="m in members"
						:key="m.employee.id"
						class="relative flex items-center gap-3 px-4 py-1.5"
						:data-chat-member="m.employee.id"
						:data-role="m.role"
						data-chat-member-menu-root
					>
						<CommonAppAvatar :src="m.employee.avatarUrl" :name="m.employee.fullName" size="sm" />
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm text-gray-800 dark:text-gray-100">
								{{ m.employee.fullName }}<span v-if="m.employee.id === myId" class="text-gray-400"> (bạn)</span>
							</p>
							<p v-if="roleLabel(m.role) || m.employee.status === 'INACTIVE'" class="text-[11px] text-gray-500 dark:text-gray-400">
								{{ [roleLabel(m.role), m.employee.status === 'INACTIVE' ? 'Đã nghỉ việc' : ''].filter(Boolean).join(' · ') }}
							</p>
						</div>
						<button
							v-if="hasMemberActions(m)"
							type="button"
							class="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700"
							:aria-label="`Thao tác với ${m.employee.fullName}`"
							:aria-expanded="memberMenu === m.employee.id"
							data-chat-member-more
							@click="toggleMemberMenu(m.employee.id)"
						>
							<Icon name="heroicons:ellipsis-horizontal" class="h-5 w-5" />
						</button>
						<div
							v-if="memberMenu === m.employee.id"
							role="menu"
							class="absolute top-full right-3 z-20 w-56 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 text-sm shadow-xl dark:border-gray-700 dark:bg-gray-800"
							data-chat-member-menu
						>
							<button
								v-if="actionsFor(m).makeDeputy"
								type="button"
								role="menuitem"
								class="flex w-full items-center gap-3 px-3 py-2 text-left text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50"
								data-chat-member-action="make-deputy"
								@click="setRole(m, 'DEPUTY')"
							>
								<Icon name="heroicons:shield-check" class="h-4 w-4" />Cho làm phó nhóm
							</button>
							<button
								v-if="actionsFor(m).removeDeputy"
								type="button"
								role="menuitem"
								class="flex w-full items-center gap-3 px-3 py-2 text-left text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50"
								data-chat-member-action="remove-deputy"
								@click="setRole(m, 'MEMBER')"
							>
								<Icon name="heroicons:shield-exclamation" class="h-4 w-4" />Bỏ phó nhóm
							</button>
							<button
								v-if="actionsFor(m).transferOwner"
								type="button"
								role="menuitem"
								class="flex w-full items-center gap-3 px-3 py-2 text-left text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50"
								data-chat-member-action="transfer"
								@click="askTransfer(m)"
							>
								<Icon name="heroicons:key" class="h-4 w-4" />Chuyển quyền trưởng nhóm
							</button>
							<button
								v-if="actionsFor(m).remove"
								type="button"
								role="menuitem"
								class="flex w-full items-center gap-3 px-3 py-2 text-left text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20"
								data-chat-member-action="remove"
								@click="askRemove(m)"
							>
								<Icon name="heroicons:user-minus" class="h-4 w-4" />Mời ra khỏi nhóm
							</button>
						</div>
					</li>
				</ul>
			</section>

			<!-- Tin đã ghim -->
			<section class="border-b border-gray-100 py-2 dark:border-gray-700" data-chat-info-pins>
				<h3 class="px-4 py-1.5 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">Tin đã ghim ({{ pins.length }})</h3>
				<p v-if="!pins.length" class="px-4 pb-2 text-xs text-gray-500 dark:text-gray-400">Chưa có tin nào được ghim.</p>
				<div v-for="p in pins" :key="p.id" class="flex items-center gap-2 px-4 py-1.5">
					<button type="button" class="min-w-0 flex-1 text-left" :data-chat-pin-row="p.seq" @click="emit('jump', p.seq)">
						<span class="block truncate text-xs font-semibold text-gray-700 dark:text-gray-200">{{ p.sender?.fullName }}</span>
						<span class="block truncate text-sm text-gray-600 dark:text-gray-300">{{ pinText(p) }}</span>
					</button>
					<button
						v-if="canPin"
						type="button"
						class="shrink-0 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700"
						title="Bỏ ghim"
						aria-label="Bỏ ghim tin này"
						@click="unpin(p)"
					>
						<Icon name="mdi:pin-off-outline" class="h-4 w-4" />
					</button>
				</div>
			</section>

			<!-- Ảnh, File -->
			<section v-for="kind in GALLERY_KINDS" :key="kind" class="border-b border-gray-100 dark:border-gray-700" :data-chat-gallery="kind">
				<button
					type="button"
					class="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-700/40"
					:aria-expanded="gallery[kind].open"
					:data-chat-gallery-toggle="kind"
					@click="toggleGallery(kind)"
				>
					<span class="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">{{ kind === 'IMAGE' ? 'Ảnh' : 'File' }}</span>
					<Icon :name="gallery[kind].open ? 'heroicons:chevron-up' : 'heroicons:chevron-down'" class="h-4 w-4 text-gray-400" />
				</button>
				<div v-if="gallery[kind].open" class="px-3 pb-3">
					<p v-if="gallery[kind].loading && !gallery[kind].items.length" class="px-1 py-2 text-xs text-gray-400">Đang tải…</p>
					<p v-else-if="gallery[kind].error" class="px-1 py-2 text-xs text-red-600">{{ gallery[kind].error }}</p>
					<p v-else-if="gallery[kind].loaded && !gallery[kind].items.length" class="px-1 py-2 text-xs text-gray-500">
						{{ kind === 'IMAGE' ? 'Chưa có ảnh nào.' : 'Chưa có file nào.' }}
					</p>
					<div v-if="kind === 'IMAGE' && gallery.IMAGE.items.length" class="grid grid-cols-3 gap-1">
						<button
							v-for="item in gallery.IMAGE.items"
							:key="item.id"
							type="button"
							class="aspect-square overflow-hidden rounded-lg bg-gray-200 dark:bg-gray-700"
							:title="`${item.fileName} · ${item.senderName ?? ''}`"
							:data-chat-gallery-item="item.id"
							@click="emit('open-gallery', item, gallery.IMAGE.items)"
						>
							<img v-if="item.thumbnailUrl" :src="item.thumbnailUrl" :alt="item.fileName" loading="lazy" class="h-full w-full object-cover" />
							<Icon v-else name="heroicons:photo" class="m-auto h-6 w-6 text-gray-400" />
						</button>
					</div>
					<ul v-if="kind === 'FILE' && gallery.FILE.items.length" class="space-y-1">
						<li v-for="item in gallery.FILE.items" :key="item.id" class="flex items-center gap-2" :data-chat-gallery-item="item.id">
							<button type="button" class="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1.5 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50" @click="openFile(item)">
								<Icon :name="fileIconName(item.fileName, item.mimeType)" class="h-7 w-7 shrink-0 text-[var(--color-accent)]" />
								<span class="min-w-0 flex-1">
									<span class="block truncate text-sm text-gray-800 dark:text-gray-100">{{ item.fileName }}</span>
									<span class="block truncate text-[11px] text-gray-500">
										{{ formatChatFileSize(item.size) }} · {{ item.senderName }} · {{ formatChatListTime(item.createdAt) }}
									</span>
								</span>
							</button>
							<button
								type="button"
								class="shrink-0 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700"
								title="Mở tới tin"
								aria-label="Mở tới tin có file này"
								@click="emit('jump', item.seq)"
							>
								<Icon name="heroicons:chat-bubble-left-ellipsis" class="h-4 w-4" />
							</button>
						</li>
					</ul>
					<button
						v-if="gallery[kind].cursor"
						type="button"
						class="mt-2 w-full rounded-lg py-1.5 text-xs font-semibold text-[var(--color-accent)] hover:bg-gray-50 disabled:opacity-50 dark:hover:bg-gray-700/50"
						:disabled="gallery[kind].loading"
						:data-chat-gallery-more="kind"
						@click="loadGallery(kind, true)"
					>
						{{ gallery[kind].loading ? 'Đang tải…' : 'Xem thêm' }}
					</button>
				</div>
			</section>

			<section v-if="isGroup" class="space-y-1 px-3 py-3">
				<button
					v-if="perms.leave"
					type="button"
					class="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20"
					data-chat-leave
					@click="askLeave"
				>
					<Icon name="heroicons:arrow-right-on-rectangle" class="h-5 w-5" />
					Rời nhóm
				</button>
				<button
					v-if="perms.dissolve"
					type="button"
					class="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20"
					data-chat-dissolve
					@click="askDissolve"
				>
					<Icon name="heroicons:trash" class="h-5 w-5" />
					Giải tán nhóm
				</button>
			</section>
		</div>

		<ChatConversationMenu
			v-if="muteMenu && conversation"
			:conversation="conversation"
			:anchor="muteMenu"
			only="mute"
			@close="muteMenu = null"
			@settings="applySettings"
		/>
		<ChatAddMembersDialog
			v-if="addOpen"
			:people="addable"
			:show-history-option="perms.showHistoryOption"
			:member-count="members.length"
			@close="addOpen = false"
			@submit="onAddSubmit"
		/>
		<ChatConfirmDialog
			v-if="confirm"
			:title="confirm.title"
			:message="confirm.message"
			:confirm-label="confirm.label"
			:danger="confirm.danger"
			:busy="confirmBusy"
			@cancel="confirm = null"
			@confirm="runConfirm"
		/>
	</aside>
</template>
