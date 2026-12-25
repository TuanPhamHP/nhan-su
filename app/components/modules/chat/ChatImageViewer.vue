<script setup lang="ts">
	import { useChatService } from '~/services';
	import { useChatStore } from '~/stores/chat';
	import type { ChatGalleryItem } from '~/types/chat.types';
	import { formatAlbumDay, formatChatTimeMark, mergeGalleryItems } from '~/utils/chat.utils';

	/**
	 * Album ảnh của cả cuộc (chủ dự án yêu cầu 25/12/2026, như Zalo), mở khi bấm một ảnh trong tin hay ở mục Ảnh của khung
	 * thông tin. Nâng cấp từ trình xem ảnh của một tin (lô 1B, F-08).
	 *
	 * - Ảnh lớn ở giữa trên nền tối phủ màn hình. Thanh trên: tên cuộc, nút đóng. Thanh dưới: ảnh, tên người gửi, giờ gửi
	 *   ("11:09 Hôm nay"), tải về, xoay, phóng to, thu nhỏ.
	 * - Cột ảnh nhỏ bên phải chia theo ngày, ảnh đang xem có viền; màn hẹp thì thành hàng ngang dưới ảnh, vuốt ngang để chuyển.
	 *   Nút lên, xuống; phím ← ↑ ảnh trước (cũ hơn), → ↓ ảnh sau (mới hơn); Esc đóng.
	 * - Ảnh lấy từ `GET /conversations/:id/attachments?kind=IMAGE` (bridge mục 2.8): máy chủ đã bỏ ảnh của tin thu hồi, xoá và
	 *   ảnh trước lúc mình được xem (`historyFromSeq`). Trang đầu là ảnh mới nhất; tới gần ảnh cũ nhất đang có thì tải thêm trang
	 *   cũ hơn. `seed` (ảnh của tin vừa bấm) hiện ngay trong lúc chờ. Tin vừa thu hồi, xoá trong lúc album đang mở thì ảnh của
	 *   tin đó cũng biến khỏi album.
	 * - Ảnh lớn xin link gốc từng ảnh khi mở tới (`GET /attachments/:id/url`), không xin trước cả loạt: máy chủ chỉ cho 4 lượt
	 *   tải cùng lúc mỗi người. Ảnh nhỏ dùng `thumbnailUrl` đã ký.
	 */
	const props = defineProps<{
		conversationId: number;
		/** Tên cuộc ở thanh trên. */
		title: string;
		startId: number;
		/** Ảnh của tin vừa bấm (hay của mục Ảnh), hiện ngay trong lúc tải album. */
		seed: ChatGalleryItem[];
		/** Ảnh đại diện theo tên người gửi (dòng album chỉ có `senderName`). */
		avatarOf?: (senderName: string | null) => string | null;
	}>();

	const emit = defineEmits<{ close: [] }>();

	const toast = useToast();
	const chat = useChatStore();
	const { messages } = storeToRefs(chat);

	/** Tải thêm trang cũ hơn khi ảnh đang xem cách ảnh cũ nhất đang có ít hơn chừng này. */
	const PRELOAD_EDGE = 3;
	/** Tìm ảnh vừa bấm trong album: tải tối đa chừng này trang, không thấy thì dùng `seed`. */
	const MAX_SEEK_PAGES = 10;

	const items = ref<ChatGalleryItem[]>(mergeGalleryItems([], props.seed));
	const currentId = ref(props.startId);
	const cursor = ref<string | null>(null);
	const hasMore = ref(true);
	const loadingPage = ref(false);
	const urls = reactive<Record<number, string>>({});
	const loading = ref(false);
	const error = ref<string | null>(null);
	const rotation = ref(0);
	const zoom = ref(1);

	/** Ảnh của tin vừa thu hồi, xoá trong lúc album đang mở. */
	const goneMessageIds = computed(() => new Set(messages.value.filter(m => m.recalled || m.erased).map(m => m.id)));
	const list = computed(() => items.value.filter(i => !goneMessageIds.value.has(i.messageId)));
	const index = computed(() => Math.max(0, list.value.findIndex(i => i.id === currentId.value)));
	const current = computed(() => list.value[index.value] ?? null);
	const currentUrl = computed(() => (current.value ? (urls[current.value.id] ?? null) : null));

	const groups = computed(() => {
		const out: { label: string; items: ChatGalleryItem[] }[] = [];
		for (const item of list.value) {
			const label = formatAlbumDay(item.createdAt);
			const last = out[out.length - 1];
			if (last && last.label === label) last.items.push(item);
			else out.push({ label, items: [item] });
		}
		return out;
	});

	/** Id nhỏ nhất máy chủ đã trả (trang đi từ mới tới cũ theo id): ảnh có id lớn hơn số này đã có đủ, không hở. */
	let oldestLoaded: number | null = null;
	/** Lượt tải đang chạy: nơi gọi khác chờ chung, không gọi chồng. */
	let inflight: Promise<void> | null = null;

	function loadPage(): Promise<void> {
		if (inflight) return inflight;
		if (!hasMore.value) return Promise.resolve();
		loadingPage.value = true;
		inflight = (async () => {
			try {
				const page = await useChatService().listAttachments(props.conversationId, 'IMAGE', cursor.value);
				items.value = mergeGalleryItems(items.value, page.data);
				for (const x of page.data) oldestLoaded = oldestLoaded === null ? x.id : Math.min(oldestLoaded, x.id);
				cursor.value = page.nextCursor;
				hasMore.value = !!page.nextCursor;
			} catch {
				// Không tải được thêm thì album vẫn dùng ảnh đang có; lần sau tới gần đầu danh sách thì thử lại.
			} finally {
				loadingPage.value = false;
				inflight = null;
			}
		})();
		return inflight;
	}

	// Mở album: tải từ ảnh mới nhất lùi dần tới ảnh vừa bấm, để giữa hai chỗ không bị hở (tối đa `MAX_SEEK_PAGES` trang;
	// quá thì vẫn có ảnh của tin vừa bấm nhờ `seed`).
	onMounted(async () => {
		for (let i = 0; i < MAX_SEEK_PAGES && hasMore.value && (oldestLoaded === null || oldestLoaded > props.startId); i += 1) {
			await loadPage();
		}
	});

	async function loadOriginal(): Promise<void> {
		const a = current.value;
		if (!a || urls[a.id]) return;
		loading.value = true;
		error.value = null;
		try {
			const { url } = await useChatService().attachmentUrl(a.id);
			urls[a.id] = url;
		} catch (err) {
			if (current.value?.id === a.id) error.value = err instanceof Error ? err.message : 'Chưa mở được ảnh.';
		} finally {
			if (current.value?.id === a.id) loading.value = false;
		}
	}

	const thumbs = ref<HTMLElement | null>(null);
	watch(
		() => current.value?.id,
		async id => {
			rotation.value = 0;
			zoom.value = 1;
			error.value = null;
			loading.value = false;
			if (id == null) return;
			void loadOriginal();
			if (index.value < PRELOAD_EDGE) void loadPage();
			await nextTick();
			thumbs.value?.querySelector<HTMLElement>(`[data-album-thumb="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		},
		{ immediate: true },
	);

	// Ảnh đang xem bị bỏ khỏi album (tin vừa thu hồi): chuyển sang ảnh kề bên, hết ảnh thì đóng.
	watch(list, l => {
		if (l.some(i => i.id === currentId.value)) return;
		const next = l.find(i => i.id > currentId.value) ?? l[l.length - 1];
		if (next) currentId.value = next.id;
		else emit('close');
	});

	function go(step: number): void {
		const target = list.value[index.value + step];
		if (target) currentId.value = target.id;
	}

	function download(): void {
		const url = currentUrl.value;
		if (!url) {
			toast.error('Ảnh chưa tải xong, bạn chờ một chút rồi bấm lại.');
			return;
		}
		// Link khác tên miền nên trình duyệt bỏ qua thuộc tính `download`: mở tab mới, người dùng lưu ảnh từ đó.
		window.open(url, '_blank', 'noopener,noreferrer');
	}

	function zoomBy(delta: number): void {
		zoom.value = Math.min(4, Math.max(1, Math.round((zoom.value + delta) * 2) / 2));
	}

	function onKey(e: KeyboardEvent): void {
		if (e.key === 'Escape') {
			e.preventDefault();
			emit('close');
		} else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
			e.preventDefault();
			go(-1);
		} else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
			e.preventDefault();
			go(1);
		}
	}

	// Vuốt ngang trên ảnh (màn cảm ứng): sang trái là ảnh sau, sang phải là ảnh trước.
	let touchX: number | null = null;
	function onTouchStart(e: TouchEvent): void {
		touchX = e.touches[0]?.clientX ?? null;
	}
	function onTouchEnd(e: TouchEvent): void {
		const end = e.changedTouches[0]?.clientX;
		if (touchX == null || end == null) return;
		const dx = end - touchX;
		touchX = null;
		if (Math.abs(dx) > 50 && zoom.value === 1) go(dx < 0 ? 1 : -1);
	}

	const senderAvatar = computed(() => props.avatarOf?.(current.value?.senderName ?? null) ?? null);

	onMounted(() => {
		window.addEventListener('keydown', onKey, true);
		document.body.style.overflow = 'hidden';
	});
	onBeforeUnmount(() => {
		window.removeEventListener('keydown', onKey, true);
		document.body.style.overflow = '';
	});

	const TOOL =
		'flex h-9 w-9 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15 hover:text-white disabled:opacity-40';
</script>

<template>
	<Teleport to="body">
		<div class="fixed inset-0 z-[90] flex flex-col bg-black/95 text-white" role="dialog" aria-modal="true" :aria-label="`Ảnh của ${title}`" data-chat-image-viewer>
			<!-- Thanh trên: tên cuộc, nút đóng. -->
			<div class="flex items-center gap-3 border-b border-white/10 px-4 py-2.5">
				<p class="min-w-0 flex-1 truncate text-sm font-semibold" data-album-title>{{ title }}</p>
				<p v-if="list.length > 1" class="shrink-0 text-xs text-white/60">{{ index + 1 }}/{{ list.length }}{{ hasMore ? '+' : '' }}</p>
				<button type="button" :class="TOOL" aria-label="Đóng" title="Đóng (Esc)" data-album-close @click="emit('close')">
					<Icon name="heroicons:x-mark" class="h-5 w-5" />
				</button>
			</div>

			<div class="flex min-h-0 flex-1 flex-col md:flex-row">
				<!-- Ảnh lớn. -->
				<div
					class="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden p-3"
					@click.self="emit('close')"
					@touchstart.passive="onTouchStart"
					@touchend="onTouchEnd"
				>
					<div v-if="loading" class="absolute inset-0 flex items-center justify-center">
						<span class="h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-white" />
					</div>
					<p v-else-if="error" class="px-6 text-center text-sm text-white/80">{{ error }}</p>
					<img
						v-if="currentUrl"
						:key="current?.id"
						:src="currentUrl"
						:alt="current?.fileName"
						class="max-h-full max-w-full object-contain transition-transform duration-200"
						:style="{ transform: `rotate(${rotation}deg) scale(${zoom})` }"
						draggable="false"
						data-chat-image-original
					/>
					<!-- Màn hẹp: nút trước, sau nằm trên ảnh (màn rộng dùng nút lên, xuống ở cột ảnh nhỏ). -->
					<button
						v-if="index > 0"
						type="button"
						class="absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-white/10 p-2 hover:bg-white/20 md:hidden"
						aria-label="Ảnh trước"
						@click="go(-1)"
					>
						<Icon name="heroicons:chevron-left" class="h-6 w-6" />
					</button>
					<button
						v-if="index < list.length - 1"
						type="button"
						class="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-white/10 p-2 hover:bg-white/20 md:hidden"
						aria-label="Ảnh sau"
						@click="go(1)"
					>
						<Icon name="heroicons:chevron-right" class="h-6 w-6" />
					</button>
				</div>

				<!-- Cột ảnh nhỏ (màn hẹp: hàng ngang dưới ảnh), chia theo ngày. -->
				<aside
					class="flex shrink-0 flex-col border-white/10 md:w-44 md:border-l"
					aria-label="Ảnh trong cuộc"
					data-album-strip
				>
					<button
						type="button"
						class="hidden items-center justify-center py-1.5 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-30 md:flex"
						:disabled="index <= 0"
						aria-label="Ảnh trước"
						title="Ảnh trước (↑)"
						data-album-up
						@click="go(-1)"
					>
						<Icon name="heroicons:chevron-up" class="h-5 w-5" />
					</button>
					<div
						ref="thumbs"
						class="flex min-h-0 flex-1 gap-3 overflow-x-auto overflow-y-hidden px-3 py-2 md:flex-col md:overflow-x-hidden md:overflow-y-auto"
					>
						<p v-if="loadingPage && hasMore" class="shrink-0 self-center text-center text-[11px] text-white/50">Đang tải ảnh cũ…</p>
						<section v-for="g in groups" :key="g.label + g.items[0]?.id" class="flex shrink-0 flex-col gap-1.5" :data-album-day="g.label">
							<p class="text-[11px] font-medium text-white/60">{{ g.label }}</p>
							<div class="flex gap-1.5 md:grid md:grid-cols-2">
								<button
									v-for="item in g.items"
									:key="item.id"
									type="button"
									:class="[
										'relative h-16 w-16 shrink-0 overflow-hidden rounded-md bg-white/10 md:h-auto md:w-auto md:aspect-square',
										item.id === current?.id ? 'ring-2 ring-white ring-offset-2 ring-offset-black' : 'opacity-70 hover:opacity-100',
									]"
									:aria-label="`Xem ảnh ${item.fileName}`"
									:aria-current="item.id === current?.id ? 'true' : undefined"
									:data-album-thumb="item.id"
									@click="currentId = item.id"
								>
									<img v-if="item.thumbnailUrl" :src="item.thumbnailUrl" :alt="item.fileName" loading="lazy" class="h-full w-full object-cover" draggable="false" />
									<Icon v-else name="heroicons:photo" class="m-auto h-5 w-5 text-white/50" />
								</button>
							</div>
						</section>
					</div>
					<button
						type="button"
						class="hidden items-center justify-center py-1.5 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-30 md:flex"
						:disabled="index >= list.length - 1"
						aria-label="Ảnh sau"
						title="Ảnh sau (↓)"
						data-album-down
						@click="go(1)"
					>
						<Icon name="heroicons:chevron-down" class="h-5 w-5" />
					</button>
				</aside>
			</div>

			<!-- Thanh dưới: người gửi, giờ gửi, các nút. -->
			<div class="flex items-center gap-3 border-t border-white/10 px-4 py-2">
				<CommonAppAvatar :src="senderAvatar" :name="current?.senderName ?? ''" size="sm" />
				<div class="min-w-0 flex-1">
					<p class="truncate text-sm font-medium" data-album-sender>{{ current?.senderName ?? '' }}</p>
					<p class="truncate text-xs text-white/60" data-album-time>{{ current ? formatChatTimeMark(current.createdAt) : '' }}</p>
				</div>
				<div class="flex shrink-0 items-center gap-1">
					<button type="button" :class="TOOL" title="Tải về" aria-label="Tải về" data-album-download @click="download">
						<Icon name="heroicons:arrow-down-tray" class="h-5 w-5" />
					</button>
					<button type="button" :class="TOOL" title="Xoay" aria-label="Xoay ảnh" data-album-rotate @click="rotation = (rotation + 90) % 360">
						<Icon name="heroicons:arrow-path" class="h-5 w-5" />
					</button>
					<button type="button" :class="TOOL" title="Phóng to" aria-label="Phóng to" :disabled="zoom >= 4" data-album-zoom-in @click="zoomBy(0.5)">
						<Icon name="heroicons:magnifying-glass-plus" class="h-5 w-5" />
					</button>
					<button type="button" :class="TOOL" title="Thu nhỏ" aria-label="Thu nhỏ" :disabled="zoom <= 1" data-album-zoom-out @click="zoomBy(-0.5)">
						<Icon name="heroicons:magnifying-glass-minus" class="h-5 w-5" />
					</button>
				</div>
			</div>
		</div>
	</Teleport>
</template>
