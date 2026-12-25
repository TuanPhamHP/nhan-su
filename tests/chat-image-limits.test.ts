/**
 * ============================================================
 * Test suite: Nhắn tin, ảnh tối đa 5 MB và mỗi tin tối đa 15 tệp (`20-chat.md` mục 25, 25/12/2026)
 * ============================================================
 *
 * Vì sao cần:
 * - Máy chủ chặn ảnh quá 5 MB (413) và tin quá 15 tệp hay quá 10 file không phải ảnh (400). Web phải chặn trước ở ô soạn
 *   với cùng mức, kẻo người dùng chọn xong mới thấy lỗi khi tải lên.
 * - Ảnh JPG, PNG quá 5 MB web tự thu nhỏ: sai điều kiện thì ảnh 3 MB bị nén mất chất lượng, hay GIF động bị nén thành ảnh
 *   tĩnh. `preparePhoto` dùng chung với ảnh báo sự cố tài sản, nên mặc định 2 MB của nó phải giữ nguyên.
 * - Sai thứ tự đếm thì file thứ 11 lọt qua, hay ảnh phía sau file thứ 11 bị chặn oan.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	CHAT_ATTACHMENTS_PER_MESSAGE,
	CHAT_IMAGE_MAX_BYTES,
	CHAT_NON_IMAGE_FILES_PER_MESSAGE,
	chatImageNeedsShrink,
	chatUploadErrorText,
	checkChatFile,
	checkChatPick,
	isChatImageFile,
	isChatShrinkableImage,
	planChatAttachments,
} from '~/utils/chat.utils';
import { COMPRESS_OVER_BYTES, preparePhoto } from '~/utils/image-compress';

const MB = 1024 * 1024;
const img = { isImage: true };
const doc = { isImage: false };
const many = <T>(n: number, x: T): T[] => Array.from({ length: n }, () => x);

describe('Hằng số giới hạn khớp bridge mục 2.8', () => {
	it('ảnh 5 MB, 15 tệp mỗi tin, 10 file không phải ảnh', () => {
		expect(CHAT_IMAGE_MAX_BYTES).toBe(5_242_880);
		expect(CHAT_ATTACHMENTS_PER_MESSAGE).toBe(15);
		expect(CHAT_NON_IMAGE_FILES_PER_MESSAGE).toBe(10);
	});
});

describe('isChatImageFile, isChatShrinkableImage, chatImageNeedsShrink', () => {
	it('ảnh nhận theo đuôi hay MIME; chỉ JPG, PNG thu nhỏ được', () => {
		expect(isChatImageFile({ name: 'a.GIF' })).toBe(true);
		expect(isChatImageFile({ name: 'anh-dan', type: 'image/png' })).toBe(true);
		expect(isChatImageFile({ name: 'bao-gia.pdf', type: 'application/pdf' })).toBe(false);
		expect(isChatShrinkableImage({ name: 'a.jpeg' })).toBe(true);
		expect(isChatShrinkableImage({ name: 'a.png', type: 'image/png' })).toBe(true);
		expect(isChatShrinkableImage({ name: 'dong.gif', type: 'image/gif' })).toBe(false);
		expect(isChatShrinkableImage({ name: 'a.webp', type: 'image/webp' })).toBe(false);
	});

	it('chỉ thu nhỏ JPG, PNG quá 5 MB; [EDGE] đúng 5 MB giữ nguyên như máy chủ nhận', () => {
		expect(chatImageNeedsShrink({ name: 'to.jpg', size: 8 * MB, type: 'image/jpeg' })).toBe(true);
		expect(chatImageNeedsShrink({ name: 'vua.jpg', size: 3 * MB, type: 'image/jpeg' })).toBe(false);
		expect(chatImageNeedsShrink({ name: 'dung.png', size: CHAT_IMAGE_MAX_BYTES, type: 'image/png' })).toBe(false);
		expect(chatImageNeedsShrink({ name: 'dong.gif', size: 6 * MB, type: 'image/gif' })).toBe(false);
	});
});

describe('checkChatFile, checkChatPick: ảnh 5 MB, file 20 MB', () => {
	it('ảnh trong mức nhận; file 15 MB nhận; file quá 20 MB chặn', () => {
		expect(checkChatFile({ name: 'vua.jpg', size: CHAT_IMAGE_MAX_BYTES, type: 'image/jpeg' })).toBeNull();
		expect(checkChatFile({ name: 'hop-dong.pdf', size: 15 * MB })).toBeNull();
		expect(checkChatFile({ name: 'lon.pdf', size: 21 * MB })).toContain('vượt mức 20 MB mỗi file');
	});

	it('GIF 6 MB bị chặn ngay lúc chọn, nêu tên và mức 5 MB, chỉ rõ web chỉ thu nhỏ được JPG, PNG', () => {
		const msg = checkChatPick({ name: 'dong.gif', size: 6 * MB, type: 'image/gif' }, { imagesOnly: true });
		expect(msg).toContain('"dong.gif"');
		expect(msg).toContain('vượt mức 5 MB mỗi ảnh');
		expect(msg).toContain('JPG, PNG');
	});

	it('JPG 8 MB lúc chọn chưa báo (sẽ thu nhỏ); bản đã thu nhỏ mà vẫn quá 5 MB thì checkChatFile chặn', () => {
		expect(checkChatPick({ name: 'to.jpg', size: 8 * MB, type: 'image/jpeg' }, { imagesOnly: true })).toBeNull();
		expect(checkChatPick({ name: 'man-hinh.png', size: 9 * MB, type: 'image/png' })).toBeNull();
		expect(checkChatFile({ name: 'to.jpg', size: 6 * MB, type: 'image/jpeg' })).toContain('vẫn quá nặng');
	});

	it('[EDGE] ảnh chọn bằng nút Đính kèm file cũng theo mức 5 MB; file không phải ảnh ở nút Gửi ảnh vẫn bị báo', () => {
		expect(checkChatPick({ name: 'dong.webp', size: 6 * MB, type: 'image/webp' })).toContain('vượt mức 5 MB');
		expect(checkChatPick({ name: 'bao-gia.pdf', size: 10, type: 'application/pdf' }, { imagesOnly: true })).toContain(
			'không phải ảnh',
		);
	});
});

describe('planChatAttachments: tối đa 15 tệp, trong đó tối đa 10 file', () => {
	it('chọn 16 ảnh một lần: nhận 15 đầu, câu báo nêu mức', () => {
		const plan = planChatAttachments([], many(16, img));
		expect(plan.accept.filter(Boolean)).toHaveLength(15);
		expect(plan.accept[15]).toBe(false);
		expect(plan.notice).toContain('Mỗi tin gửi tối đa 15 ảnh và file, trong đó tối đa 10 file');
		expect(plan.notice).toContain('1 tệp chưa được thêm');
	});

	it('đã có 10 PDF: PDF thứ 11 bị chặn, 5 ảnh vẫn vào (tổng 15)', () => {
		const existing = many(10, doc);
		const pdf = planChatAttachments(existing, [doc]);
		expect(pdf.accept).toEqual([false]);
		expect(pdf.notice).toContain('1 file chưa được thêm');
		const images = planChatAttachments(existing, many(5, img));
		expect(images.accept).toEqual(many(5, true));
		expect(images.notice).toBeNull();
	});

	it('giữ đúng thứ tự trong một lần chọn: file thứ 11 bị bỏ, ảnh phía sau vẫn vào', () => {
		const plan = planChatAttachments(many(9, doc), [doc, doc, img, doc, img]);
		expect(plan.accept).toEqual([true, false, true, false, true]);
	});

	it('[EDGE] đã đủ 15 thì mọi tệp chọn thêm đều bị bỏ; chưa chạm mức thì không có câu báo', () => {
		expect(planChatAttachments(many(15, img), [img]).accept).toEqual([false]);
		expect(planChatAttachments(many(3, doc), many(4, img)).notice).toBeNull();
	});
});

describe('chatUploadErrorText: câu lỗi khi máy chủ từ chối', () => {
	function apiError(code: string, message: string, details?: Record<string, unknown>) {
		return Object.assign(new Error(message), { status: code === 'FILE_TOO_LARGE' ? 413 : 400, data: { error: { code, message, details } } });
	}

	it('413 FILE_TOO_LARGE dựng theo details.maxBytes và nêu tên file', () => {
		expect(chatUploadErrorText(apiError('FILE_TOO_LARGE', 'x', { maxBytes: 5_242_880 }), 'to.gif')).toBe(
			'"to.gif" vượt mức 5 MB mỗi ảnh. Bạn chọn ảnh nhỏ hơn rồi thử lại.',
		);
		expect(chatUploadErrorText(apiError('FILE_TOO_LARGE', 'x', { maxBytes: 20_971_520 }), 'lon.zip')).toBe(
			'"lon.zip" vượt mức 20 MB mỗi file. Bạn chọn file nhỏ hơn rồi thử lại.',
		);
	});

	it('lỗi khác giữ câu máy chủ; [EDGE] không có câu thì câu dự phòng nêu tên file', () => {
		const msg = 'Mỗi tin gửi tối đa 15 ảnh và file, trong đó tối đa 10 file';
		expect(chatUploadErrorText(apiError('CHAT_ATTACHMENT_INVALID', msg), 'a.pdf')).toBe(msg);
		expect(chatUploadErrorText(null, 'a.pdf')).toBe('Chưa tải lên được "a.pdf".');
	});
});

describe('preparePhoto: mức bắt đầu thu nhỏ', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	/** `createImageBitmap` giả: đếm số lần giải mã ảnh, ném lỗi để `preparePhoto` rơi về nhánh giữ nguyên. */
	function stubDecoder() {
		const decode = vi.fn(() => Promise.reject(new Error('không giải mã trong test')));
		vi.stubGlobal('createImageBitmap', decode);
		return decode;
	}

	const jpeg3mb = () => new File([new Uint8Array(3 * MB)], 'vua.jpg', { type: 'image/jpeg' });

	it('mặc định vẫn thu nhỏ ảnh trên 2 MB (ảnh báo sự cố tài sản không đổi)', async () => {
		expect(COMPRESS_OVER_BYTES).toBe(2 * MB);
		const decode = stubDecoder();
		await preparePhoto(jpeg3mb(), 5 * MB);
		expect(decode).toHaveBeenCalledTimes(1);
	});

	it('Nhắn tin truyền compressOver 5 MB: ảnh 3 MB giữ nguyên, không giải mã', async () => {
		const decode = stubDecoder();
		const file = jpeg3mb();
		const result = await preparePhoto(file, CHAT_IMAGE_MAX_BYTES, { compressOver: CHAT_IMAGE_MAX_BYTES });
		expect(decode).not.toHaveBeenCalled();
		expect(result.file).toBe(file);
		expect(result.compressed).toBe(false);
	});

	it('[EDGE] ảnh 6 MB với compressOver 5 MB: có thử thu nhỏ; không thu nhỏ được thì báo lỗi vượt mức', async () => {
		const decode = stubDecoder();
		const big = new File([new Uint8Array(6 * MB)], 'to.png', { type: 'image/png' });
		const result = await preparePhoto(big, CHAT_IMAGE_MAX_BYTES, { compressOver: CHAT_IMAGE_MAX_BYTES });
		expect(decode).toHaveBeenCalledTimes(1);
		expect(result.file).toBeNull();
		expect(result.error).toContain('vượt mức 5,0 MB');
	});
});
