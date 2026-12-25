<script setup lang="ts">
	import type { ChatAttachment } from '~/types/chat.types';
	import { fileIconName } from '~/utils/file-icon';
	import { chatImageGrid, formatChatFileSize, thumbnailBox } from '~/utils/chat.utils';

	/**
	 * Ảnh, file của một tin (bridge mục 2.5, 2.8): file là dòng tên, dung lượng. Bấm ảnh mở album, bấm file thì tải: nơi dùng lo
	 * việc xin link file gốc (`open`). Khung chat không bao giờ gọi ảnh gốc để hiện ở đây (máy chủ chỉ cho 4 lượt tải cùng lúc
	 * mỗi người).
	 *
	 * Ảnh (chủ dự án yêu cầu 25/12/2026, như Zalo, `chatImageGrid`): 1 ảnh giữ đúng tỉ lệ `width`×`height` (khung giữ chỗ trước
	 * khi ảnh tải xong nên không nhảy); nhiều ảnh thành lưới ô vuông rộng tối đa 320px, cách nhau 2px, bo góc như bong bóng:
	 * 2 ảnh hai ô ngang, 3 ảnh một ô lớn bên trái hai ô nhỏ bên phải, từ 4 ảnh lưới 2×2 và ô thứ tư phủ "+n". Bấm ô "+n" thì
	 * mở album ở ảnh thứ năm. File không phải ảnh nằm dưới lưới.
	 */
	const props = defineProps<{
		attachments: ChatAttachment[];
		mine: boolean;
		/** Tin đang gửi: ảnh mờ, có vòng quay. */
		sending?: boolean;
		/**
		 * Giờ đầy đủ ("15:39 Hôm nay") của tin không hiện giờ (mục 27, chỗ chốt 83). `title` của ảnh, file che `title` của khối
		 * tin, nên giờ được nối sau tên ảnh, file để rê chuột vào ảnh, file vẫn thấy giờ.
		 */
		timeTitle?: string | null;
	}>();

	const emit = defineEmits<{ open: [attachment: ChatAttachment] }>();

	/** Chữ khi rê chuột: tên ảnh, file, kèm giờ khi tin không hiện giờ. */
	function tip(text: string): string {
		return props.timeTitle ? `${text} · ${props.timeTitle}` : text;
	}

	const images = computed(() => props.attachments.filter(a => a.kind === 'IMAGE'));
	const files = computed(() => props.attachments.filter(a => a.kind === 'FILE'));
	const grid = computed(() => chatImageGrid(images.value.length));
	const cells = computed(() => images.value.slice(0, grid.value.shown));

	/** Một ảnh: khung đúng tỉ lệ, cạnh dài tối đa 240px. */
	function box(a: ChatAttachment) {
		const b = thumbnailBox(a.width, a.height, { max: 240, min: 96 });
		return { width: `${b.width}px`, height: `${b.height}px` };
	}

	/** Ô cuối của lưới khi còn ảnh ẩn: bấm là mở album ở ảnh thứ năm. */
	function openCell(index: number): void {
		const more = grid.value.more > 0 && index === grid.value.shown - 1;
		const target = more ? images.value[4] : images.value[index];
		if (target) emit('open', target);
	}
</script>

<template>
	<!--
		`w-full min-w-0`: rộng bằng khối tin (đã bị chặn bởi chỗ còn lại của dòng), nên `max-w-full` của lưới và ảnh có mốc rõ để
		co lại trong cửa sổ chat nổi 360px, thay vì giữ 320px rồi tràn ra ngoài.
	-->
	<div :class="['flex w-full min-w-0 flex-col gap-1.5', mine ? 'items-end' : 'items-start']">
		<!-- Một ảnh: đúng tỉ lệ. -->
		<div v-if="grid.layout === 'single' && images[0]" :class="['flex max-w-full', mine ? 'justify-end' : 'justify-start']" data-chat-images>
			<button
				type="button"
				class="relative block max-w-full overflow-hidden rounded-xl bg-gray-200 ring-1 ring-black/5 transition hover:brightness-95 dark:bg-gray-700"
				:style="box(images[0])"
				:title="tip(images[0].fileName)"
				:aria-label="`Xem ảnh ${images[0].fileName}`"
				:data-chat-image="images[0].id"
				@click="emit('open', images[0])"
			>
				<img
					v-if="images[0].thumbnailUrl"
					:src="images[0].thumbnailUrl"
					:alt="images[0].fileName"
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

		<!-- Nhiều ảnh: lưới ô vuông. -->
		<div
			v-else-if="images.length"
			:class="[
				'grid w-80 max-w-full gap-0.5 overflow-hidden rounded-2xl ring-1 ring-black/5',
				grid.layout === 'two' ? 'aspect-[2/1] grid-cols-2' : 'aspect-square grid-cols-2 grid-rows-2',
			]"
			:data-chat-images="grid.layout"
			:data-chat-images-count="images.length"
		>
			<button
				v-for="(a, i) in cells"
				:key="a.id"
				type="button"
				:class="[
					'relative block min-h-0 min-w-0 overflow-hidden bg-gray-200 transition hover:brightness-95 dark:bg-gray-700',
					grid.layout === 'three' && i === 0 ? 'row-span-2' : '',
				]"
				:title="tip(a.fileName)"
				:aria-label="grid.more > 0 && i === grid.shown - 1 ? `Xem thêm ${grid.more} ảnh` : `Xem ảnh ${a.fileName}`"
				:data-chat-image="a.id"
				@click="openCell(i)"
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
				<span
					v-if="grid.more > 0 && i === grid.shown - 1"
					class="absolute inset-0 flex items-center justify-center bg-black/55 text-2xl font-semibold text-white"
					data-chat-images-more
				>
					+{{ grid.more }}
				</span>
				<span v-else-if="sending" class="absolute inset-0 flex items-center justify-center">
					<Icon name="heroicons:arrow-path" class="h-5 w-5 animate-spin text-white drop-shadow" />
				</span>
			</button>
		</div>

		<button
			v-for="a in files"
			:key="a.id"
			type="button"
			class="flex w-64 max-w-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2 text-left shadow-sm transition hover:border-[var(--color-accent)] dark:border-gray-700 dark:bg-gray-800"
			:title="tip(`Tải ${a.fileName}`)"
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
