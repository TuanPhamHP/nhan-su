<script setup lang="ts">
	import { useChatService } from '~/services';
	import type { ChatAttachment } from '~/types/chat.types';
	import { formatChatFileSize } from '~/utils/chat.utils';

	/**
	 * Xem ảnh gốc của một tin (lô 1B, F-08): ảnh to giữa màn hình, nút Tải về, chuyển qua lại giữa các ảnh của cùng tin. Link
	 * ảnh gốc xin từng ảnh khi mở tới (`GET /attachments/:id/url`), không xin trước cả loạt: máy chủ chỉ cho 4 lượt tải cùng
	 * lúc mỗi người.
	 */
	const props = defineProps<{
		images: ChatAttachment[];
		startId: number;
	}>();

	const emit = defineEmits<{ close: [] }>();

	const toast = useToast();
	const index = ref(Math.max(0, props.images.findIndex(a => a.id === props.startId)));
	const urls = reactive<Record<number, string>>({});
	const loading = ref(false);
	const error = ref<string | null>(null);

	const current = computed(() => props.images[index.value] ?? null);
	const currentUrl = computed(() => (current.value ? (urls[current.value.id] ?? null) : null));

	async function load(): Promise<void> {
		const a = current.value;
		if (!a || urls[a.id]) return;
		loading.value = true;
		error.value = null;
		try {
			const { url } = await useChatService().attachmentUrl(a.id);
			urls[a.id] = url;
		} catch (err) {
			error.value = err instanceof Error ? err.message : 'Chưa mở được ảnh.';
		} finally {
			loading.value = false;
		}
	}

	watch(index, () => void load(), { immediate: true });

	function prev(): void {
		if (index.value > 0) index.value -= 1;
	}
	function next(): void {
		if (index.value < props.images.length - 1) index.value += 1;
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

	function onKey(e: KeyboardEvent): void {
		if (e.key === 'Escape') {
			e.preventDefault();
			emit('close');
		} else if (e.key === 'ArrowLeft') prev();
		else if (e.key === 'ArrowRight') next();
	}

	onMounted(() => {
		window.addEventListener('keydown', onKey, true);
		document.body.style.overflow = 'hidden';
	});
	onBeforeUnmount(() => {
		window.removeEventListener('keydown', onKey, true);
		document.body.style.overflow = '';
	});
</script>

<template>
	<Teleport to="body">
		<div
			class="fixed inset-0 z-[90] flex flex-col bg-black/95 text-white"
			role="dialog"
			aria-modal="true"
			aria-label="Xem ảnh"
			data-chat-image-viewer
			@click.self="emit('close')"
		>
			<div class="flex items-center gap-3 px-4 py-3">
				<div class="min-w-0 flex-1">
					<p class="truncate text-sm font-medium">{{ current?.fileName }}</p>
					<p class="text-xs text-white/60">
						<template v-if="current">{{ formatChatFileSize(current.size) }}</template>
						<template v-if="images.length > 1"> · {{ index + 1 }}/{{ images.length }}</template>
					</p>
				</div>
				<a
					v-if="currentUrl"
					:href="currentUrl"
					target="_blank"
					rel="noopener noreferrer"
					:download="current?.fileName"
					class="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium hover:bg-white/20"
					data-chat-image-download
				>
					<Icon name="heroicons:arrow-down-tray" class="h-4 w-4" />
					Tải về
				</a>
				<button
					v-else
					type="button"
					class="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium opacity-60"
					@click="download"
				>
					<Icon name="heroicons:arrow-down-tray" class="h-4 w-4" />
					Tải về
				</button>
				<button
					type="button"
					class="rounded-full bg-white/10 p-2 hover:bg-white/20"
					aria-label="Đóng"
					title="Đóng (Esc)"
					@click="emit('close')"
				>
					<Icon name="heroicons:x-mark" class="h-5 w-5" />
				</button>
			</div>

			<div class="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4" @click.self="emit('close')">
				<div v-if="loading" class="absolute inset-0 flex items-center justify-center">
					<span class="h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-white" />
				</div>
				<p v-else-if="error" class="px-6 text-center text-sm text-white/80">{{ error }}</p>
				<img
					v-if="currentUrl"
					:src="currentUrl"
					:alt="current?.fileName"
					class="max-h-full max-w-full object-contain"
					draggable="false"
					data-chat-image-original
				/>
				<button
					v-if="images.length > 1 && index > 0"
					type="button"
					class="absolute top-1/2 left-3 -translate-y-1/2 rounded-full bg-white/10 p-2 hover:bg-white/20"
					aria-label="Ảnh trước"
					@click="prev"
				>
					<Icon name="heroicons:chevron-left" class="h-6 w-6" />
				</button>
				<button
					v-if="images.length > 1 && index < images.length - 1"
					type="button"
					class="absolute top-1/2 right-3 -translate-y-1/2 rounded-full bg-white/10 p-2 hover:bg-white/20"
					aria-label="Ảnh sau"
					@click="next"
				>
					<Icon name="heroicons:chevron-right" class="h-6 w-6" />
				</button>
			</div>
		</div>
	</Teleport>
</template>
