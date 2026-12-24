<script setup lang="ts">
	import type { ChatAttachment } from '~/types/chat.types';
	import { fileIconName } from '~/utils/file-icon';
	import { formatChatFileSize, thumbnailBox } from '~/utils/chat.utils';

	/**
	 * Ảnh, file của một tin (bridge mục 2.5, 2.8): ảnh thu nhỏ giữ đúng tỉ lệ `width`×`height` (khung giữ chỗ trước khi ảnh
	 * tải xong nên không nhảy), file là dòng tên, dung lượng. Bấm ảnh mở ảnh gốc, bấm file thì tải: nơi dùng lo việc xin link
	 * file gốc (`open`). Khung chat không bao giờ gọi ảnh gốc để hiện ở đây (máy chủ chỉ cho 4 lượt tải cùng lúc mỗi người).
	 */
	const props = defineProps<{
		attachments: ChatAttachment[];
		mine: boolean;
		/** Tin đang gửi: ảnh mờ, có vòng quay. */
		sending?: boolean;
	}>();

	const emit = defineEmits<{ open: [attachment: ChatAttachment] }>();

	const images = computed(() => props.attachments.filter(a => a.kind === 'IMAGE'));
	const files = computed(() => props.attachments.filter(a => a.kind === 'FILE'));
	/** Một ảnh thì hiện to hơn; nhiều ảnh thì xếp lưới ô nhỏ. */
	const maxSide = computed(() => (images.value.length === 1 ? 240 : 120));

	function box(a: ChatAttachment) {
		const b = thumbnailBox(a.width, a.height, { max: maxSide.value, min: images.value.length === 1 ? 96 : 48 });
		return { width: `${b.width}px`, height: `${b.height}px` };
	}
</script>

<template>
	<div :class="['flex flex-col gap-1.5', mine ? 'items-end' : 'items-start']">
		<div
			v-if="images.length"
			:class="['flex max-w-full flex-wrap gap-1', mine ? 'justify-end' : 'justify-start']"
			data-chat-images
		>
			<button
				v-for="a in images"
				:key="a.id"
				type="button"
				class="relative block max-w-full overflow-hidden rounded-xl bg-gray-200 ring-1 ring-black/5 transition hover:brightness-95 dark:bg-gray-700"
				:style="box(a)"
				:title="a.fileName"
				:aria-label="`Xem ảnh ${a.fileName}`"
				:data-chat-image="a.id"
				@click="emit('open', a)"
			>
				<img
					v-if="a.thumbnailUrl"
					:src="a.thumbnailUrl"
					:alt="a.fileName"
					loading="lazy"
					draggable="false"
					:class="['h-full w-full object-cover', sending ? 'opacity-60' : '']"
				/>
				<span v-else class="flex h-full w-full items-center justify-center text-gray-400">
					<Icon name="heroicons:photo" class="h-6 w-6" />
				</span>
				<span v-if="sending" class="absolute inset-0 flex items-center justify-center">
					<Icon name="heroicons:arrow-path" class="h-5 w-5 animate-spin text-white drop-shadow" />
				</span>
			</button>
		</div>

		<button
			v-for="a in files"
			:key="a.id"
			type="button"
			class="flex w-64 max-w-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2 text-left shadow-sm transition hover:border-[var(--color-accent)] dark:border-gray-700 dark:bg-gray-800"
			:title="`Tải ${a.fileName}`"
			:data-chat-file="a.id"
			@click="emit('open', a)"
		>
			<Icon :name="fileIconName(a.fileName, a.mimeType)" class="h-8 w-8 shrink-0 text-[var(--color-accent)]" />
			<span class="min-w-0 flex-1">
				<span class="block truncate text-sm font-medium text-gray-800 dark:text-gray-100">{{ a.fileName }}</span>
				<span class="block text-[11px] text-gray-500 dark:text-gray-400">
					{{ formatChatFileSize(a.size) }}<template v-if="sending"> · Đang gửi…</template>
				</span>
			</span>
			<Icon name="heroicons:arrow-down-tray" class="h-4 w-4 shrink-0 text-gray-400" />
		</button>
	</div>
</template>
