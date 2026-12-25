/**
 * ============================================================
 * Test suite: Giao việc từ tin nhắn, nguồn Nhắn tin của việc (chủ dự án yêu cầu 25/12/2026)
 * ============================================================
 *
 * Vì sao cần:
 * - "Giao việc từ tin này" điền chữ của tin vào mô tả: token nhắc tên phải thành "@Tên", link giữ nguyên, cắt đúng 2000 ký tự
 *   như máy chủ (quá thì máy chủ trả 400), không cắt đôi emoji.
 * - Ô Nguồn ở chi tiết việc: chọn đúng chữ "Được giao / Tự giao từ Nhắn tin", chỉ có link "Xem tin nhắn gốc" khi người xem ở
 *   cuộc đó, và link phải mang `seq` của thẻ việc.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { describe, expect, it } from 'vitest';
import { CHAT_TASK_DESCRIPTION_MAX, taskChatOriginInfo, taskDescriptionFromMessage } from '~/utils/chat-task.utils';

describe('taskDescriptionFromMessage: mô tả điền sẵn từ tin', () => {
	it('token nhắc tên thành @Tên, giữ link và xuống dòng', () => {
		expect(taskDescriptionFromMessage('@[Nguyễn Hữu Bình](3) xem giúp\nhttps://github.com/nestjs/nest nhé ')).toBe(
			'@Nguyễn Hữu Bình xem giúp\nhttps://github.com/nestjs/nest nhé',
		);
	});

	it('cắt còn 2000 ký tự như máy chủ', () => {
		const out = taskDescriptionFromMessage('a'.repeat(2500));
		expect(out.length).toBe(CHAT_TASK_DESCRIPTION_MAX);
	});

	it('[EDGE] không cắt đôi emoji, tổng độ dài không quá 2000', () => {
		const out = taskDescriptionFromMessage('😀'.repeat(1500));
		expect(out.length).toBeLessThanOrEqual(CHAT_TASK_DESCRIPTION_MAX);
		expect(out.length % 2).toBe(0);
		expect(out.endsWith('😀')).toBe(true);
	});

	it('[EDGE] tin không có chữ', () => {
		expect(taskDescriptionFromMessage(null)).toBe('');
		expect(taskDescriptionFromMessage('   ')).toBe('');
	});
});

describe('taskChatOriginInfo: ô Nguồn của việc giao từ Nhắn tin', () => {
	it('việc tạo ở module Công việc (null hay máy chủ cũ chưa có trường) thì không đổi ô Nguồn', () => {
		expect(taskChatOriginInfo({ source: 'ASSIGNED', chatOrigin: null })).toBeNull();
		expect(taskChatOriginInfo({ source: 'ASSIGNED' })).toBeNull();
	});

	it('nhóm: "Được giao từ Nhắn tin", "Nhóm {tên}", link tới đúng thẻ việc', () => {
		expect(
			taskChatOriginInfo({ source: 'ASSIGNED', chatOrigin: { conversationId: 4, messageSeq: 17, conversationType: 'GROUP', conversationTitle: 'Thử link P4' } }),
		).toEqual({ label: 'Được giao từ Nhắn tin', where: 'Nhóm Thử link P4', href: '/nhan-tin/4?seq=17' });
	});

	it('trò chuyện riêng, tự giao: "Tự giao từ Nhắn tin", "Trò chuyện riêng"', () => {
		expect(
			taskChatOriginInfo({ source: 'SELF', chatOrigin: { conversationId: 2, messageSeq: 30, conversationType: 'DIRECT', conversationTitle: null } }),
		).toEqual({ label: 'Tự giao từ Nhắn tin', where: 'Trò chuyện riêng', href: '/nhan-tin/2?seq=30' });
	});

	it('người xem không ở cuộc đó, hay không thấy tin: chỉ có chữ nguồn, không có link', () => {
		expect(
			taskChatOriginInfo({ source: 'ASSIGNED', chatOrigin: { conversationId: null, messageSeq: null, conversationType: null, conversationTitle: null } }),
		).toEqual({ label: 'Được giao từ Nhắn tin', where: null, href: null });
	});
});
