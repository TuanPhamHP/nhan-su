/**
 * ============================================================
 * Test suite: Nhắn tin, lưới ảnh trong tin và album ảnh của cả cuộc (chủ dự án yêu cầu 25/12/2026)
 * ============================================================
 *
 * Vì sao cần:
 * - Lưới ảnh chọn dạng theo số ảnh; sai chỗ đếm thì tin 10 ảnh hiện "+5" thay cho "+6", hay tin 3 ảnh thành lưới 2×2 có ô trống.
 * - Album gộp ảnh của tin vừa bấm với các trang máy chủ trả (mới trước). Gộp sai thì một ảnh hiện hai lần, hay phím → đi
 *   ngược thời gian.
 * - Nhóm ngày ở cột ảnh nhỏ tính theo lịch Việt Nam.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { describe, expect, it } from 'vitest';
import { chatImageGrid, formatAlbumDay, mergeGalleryItems } from '~/utils/chat.utils';

describe('chatImageGrid: dạng lưới theo số ảnh', () => {
	it('1, 2, 3, 4 ảnh', () => {
		expect(chatImageGrid(1)).toEqual({ layout: 'single', shown: 1, more: 0 });
		expect(chatImageGrid(2)).toEqual({ layout: 'two', shown: 2, more: 0 });
		expect(chatImageGrid(3)).toEqual({ layout: 'three', shown: 3, more: 0 });
		expect(chatImageGrid(4)).toEqual({ layout: 'four', shown: 4, more: 0 });
	});

	it('từ 5 ảnh vẫn 2×2, ô thứ tư "+n" với n = tổng − 4: 6 ảnh "+2", 10 ảnh "+6"', () => {
		expect(chatImageGrid(5)).toEqual({ layout: 'four', shown: 4, more: 1 });
		expect(chatImageGrid(6)).toEqual({ layout: 'four', shown: 4, more: 2 });
		expect(chatImageGrid(10)).toEqual({ layout: 'four', shown: 4, more: 6 });
	});

	it('[EDGE] không có ảnh', () => {
		expect(chatImageGrid(0)).toEqual({ layout: 'single', shown: 0, more: 0 });
	});
});

describe('formatAlbumDay: nhóm ngày ở cột ảnh nhỏ', () => {
	const NOW = new Date('2026-12-25T03:00:00.000Z');

	it('"Hôm nay", "Hôm qua", "22/12", năm khác ghi đủ năm', () => {
		expect(formatAlbumDay('2026-12-25T01:00:00.000Z', NOW)).toBe('Hôm nay');
		expect(formatAlbumDay('2026-12-24T08:00:00.000Z', NOW)).toBe('Hôm qua');
		expect(formatAlbumDay('2026-12-22T08:00:00.000Z', NOW)).toBe('22/12');
		expect(formatAlbumDay('2025-12-22T08:00:00.000Z', NOW)).toBe('22/12/2025');
	});

	it('[EDGE] tính theo lịch Việt Nam: 23:30 ngày 23/12 giờ Việt Nam là 23/12, 00:30 ngày 24/12 là Hôm qua', () => {
		expect(formatAlbumDay('2026-12-23T16:30:00.000Z', NOW)).toBe('23/12');
		expect(formatAlbumDay('2026-12-23T17:30:00.000Z', NOW)).toBe('Hôm qua');
	});
});

describe('mergeGalleryItems: gộp ảnh vào album', () => {
	const item = (id: number, seq: number, thumb: string | null = null) => ({ id, seq, thumbnailUrl: thumb });

	it('bỏ trùng theo id, xếp từ cũ tới mới theo tin rồi theo ảnh trong tin', () => {
		const seed = [item(12, 5), item(11, 5)];
		const page = [item(20, 9), item(12, 5, 'ky'), item(11, 5), item(3, 2)];
		expect(mergeGalleryItems(seed, page).map(i => i.id)).toEqual([3, 11, 12, 20]);
	});

	it('bản mới hơn của cùng ảnh thay bản cũ (link ảnh nhỏ vừa ký)', () => {
		const merged = mergeGalleryItems([item(12, 5)], [item(12, 5, 'https://cdn/x?sig=1')]);
		expect(merged).toEqual([{ id: 12, seq: 5, thumbnailUrl: 'https://cdn/x?sig=1' }]);
	});

	it('[EDGE] trang rỗng giữ nguyên danh sách', () => {
		expect(mergeGalleryItems([item(1, 1)], [])).toEqual([item(1, 1)]);
	});
});
