/**
 * ============================================================
 * Test suite: nút gợi ý dưới câu trả lời của trợ lý AI
 * ============================================================
 *
 * Vì sao cần: nút gửi một câu chat thay người dùng. Sai một chỗ là thành bấm hai lần ra hai form,
 * tạo trùng phiếu từ nút ở tin cũ, hay chữ trên nút lọt vào HTML. Bài này giữ đúng các luật trong
 * bridge doc (mục `suggestions`).
 *
 * Cấu trúc:
 *   1. mergeReplySuggestions        — gộp nhiều event, bỏ trùng theo `message`
 *   2. useAgentChat                 — nhận event khi stream, nạp lại khi mở hội thoại
 *   3. AgentMessageBubble           — hiện, khoá, phát sự kiện; chữ không qua v-html
 *   4. AgentConversationTranscript  — màn ADMIN chỉ đọc: không có nút
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { getCurrentInstance, onBeforeUnmount, onMounted, onScopeDispose } from 'vue';

Object.assign(globalThis, {
	onScopeDispose,
	onMounted: (fn: () => void) => (getCurrentInstance() ? onMounted(fn) : undefined),
	onBeforeUnmount: (fn: () => void) => (getCurrentInstance() ? onBeforeUnmount(fn) : undefined),
	useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
});

const mockMessages = vi.hoisted(() => vi.fn());
const mockStream = vi.hoisted(() => vi.fn());

vi.mock('~/services/http/auth.fetch', () => ({
	useAuthFetch: () => vi.fn(),
	setOnForceLogout: vi.fn(),
}));

vi.mock('~/services/agent.service', () => ({
	useAgentService: () => ({
		chatStream: mockStream,
		listConversations: vi.fn().mockResolvedValue([]),
		conversationMessages: mockMessages,
		pendingActions: vi.fn().mockResolvedValue([]),
		confirmAction: vi.fn(),
		cancelAction: vi.fn(),
		submitFeedback: vi.fn(),
		archiveConversation: vi.fn(),
		renameConversation: vi.fn(),
	}),
}));

import AgentMessageBubble from '~/components/modules/agent/AgentMessageBubble.vue';
import AgentConversationTranscript from '~/components/modules/agent/AgentConversationTranscript.vue';
import { useAgentChat } from '~/composables/useAgentChat';
import {
	mergeReplySuggestions,
	type AgentChatMessage,
	type AgentConversationMessage,
	type AgentReplySuggestion,
	type AgentStreamEvent,
} from '~/types/agent.types';
import type { AgentConversationTranscript as Transcript } from '~/types/agent-analytics.types';

// ─── Fixtures: đúng hình dạng BE trả ngày 09/12/2026 ─────────────────────────

const S18_IN: AgentReplySuggestion = {
	label: 'Tạo phiếu giải trình ngày 18/11 (quên chấm công vào)',
	message: 'Tạo phiếu giải trình quên chấm công vào ngày 18/11/2026',
};
const S18_EARLY: AgentReplySuggestion = {
	label: 'Tạo phiếu giải trình ngày 18/11 (về sớm)',
	message: 'Tạo phiếu giải trình về sớm ngày 18/11/2026',
};
const S21: AgentReplySuggestion = {
	label: 'Tạo phiếu giải trình ngày 21/11',
	message: 'Tạo phiếu giải trình quên chấm công ra ngày 21/11/2026',
};

async function* events(list: AgentStreamEvent[]): AsyncGenerator<AgentStreamEvent> {
	for (const e of list) yield e;
}

const DONE: AgentStreamEvent = {
	type: 'done',
	result: {
		conversationId: 12,
		messageId: 89,
		answer: 'Bạn có 3 ngày cần giải trình.',
		playbookId: null,
		routerTier: 'RULE',
		toolsCalled: ['violation_getMyMonthlyStatus'],
		usage: { promptTokens: 1, completionTokens: 1, cachedPromptTokens: 0, costUsd: null },
		feedbackPrompt: null,
	},
};

// ═════════════════════════════════════════════════════════════════════════════
// 1. mergeReplySuggestions
// ═════════════════════════════════════════════════════════════════════════════

describe('mergeReplySuggestions', () => {
	it('TC01: gộp hai đợt, bỏ trùng theo message, giữ thứ tự server gửi', () => {
		const out = mergeReplySuggestions([S18_IN, S21], [S21, S18_EARLY]);
		expect(out.map((s) => s.message)).toEqual([S18_IN.message, S21.message, S18_EARLY.message]);
	});

	it('TC02 [EDGE]: phần tử thiếu chữ hay sai kiểu bị bỏ, không vẽ nút rỗng', () => {
		const junk = [{ label: '', message: 'x' }, { label: 'a', message: '  ' }, null, { label: 1 }] as unknown as AgentReplySuggestion[];
		expect(mergeReplySuggestions(undefined, junk)).toEqual([]);
	});
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. useAgentChat
// ═════════════════════════════════════════════════════════════════════════════

describe('useAgentChat — nút gợi ý', () => {
	beforeEach(() => vi.clearAllMocks());

	it('TC03: nhiều event `suggestions` trong một lượt được gộp vào tin trả lời', async () => {
		mockStream.mockReturnValue(
			events([
				{ type: 'status', stage: 'tool', tool: 'violation_getMyMonthlyStatus', conversationId: 12 },
				{ type: 'suggestions', tool: 'violation_getMyMonthlyStatus', suggestions: [S18_IN, S21], conversationId: 12 },
				{ type: 'suggestions', tool: 'attendance_listMyIrregularDays', suggestions: [S21, S18_EARLY], conversationId: 12 },
				{ type: 'delta', text: 'Bạn có 3 ngày cần giải trình.' },
				DONE,
			]),
		);
		const { messages, send } = useAgentChat();
		await send('tháng 11 tôi có những ngày nào cần giải trình');

		const reply = messages.value[1]!;
		expect(reply.role).toBe('assistant');
		expect(reply.suggestions?.map((s) => s.message)).toEqual([S18_IN.message, S21.message, S18_EARLY.message]);
	});

	it('TC04: lượt không có event `suggestions` thì tin trả lời không có khoá đó', async () => {
		mockStream.mockReturnValue(events([{ type: 'delta', text: 'Bạn còn 12 ngày phép.' }, DONE]));
		const { messages, send } = useAgentChat();
		await send('tôi còn mấy ngày phép');
		expect('suggestions' in messages.value[1]!).toBe(false);
	});

	it('TC05: gửi câu có sẵn thì giữ nguyên chữ đang gõ dở trong ô nhập', async () => {
		mockStream.mockReturnValue(events([DONE]));
		const { input, send } = useAgentChat();
		input.value = 'đang gõ dở';
		await send(S18_IN.message);
		expect(mockStream).toHaveBeenCalledWith(S18_IN.message, undefined, expect.anything());
		expect(input.value).toBe('đang gõ dở');
	});

	it('TC06: mở lại hội thoại thì tin trợ lý còn nút; tin cũ không có `suggestions` vẫn nạp bình thường', async () => {
		mockMessages.mockResolvedValue([
			{ id: 1, role: 'user', text: 'tháng 11 cần giải trình ngày nào', createdAt: 'x' },
			{ id: 2, role: 'assistant', text: 'Có 3 ngày.', suggestions: [S18_IN, S21], createdAt: 'x' },
			{ id: 3, role: 'assistant', text: 'Tin cũ.', createdAt: 'x' },
		] satisfies AgentConversationMessage[]);
		const { messages, openConversation } = useAgentChat();
		await openConversation(12);

		expect(messages.value[1]!.suggestions).toEqual([S18_IN, S21]);
		expect('suggestions' in messages.value[2]!).toBe(false);
	});
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. AgentMessageBubble
// ═════════════════════════════════════════════════════════════════════════════

function bubble(props: Record<string, unknown>, message: Partial<AgentChatMessage> = {}) {
	return mount(AgentMessageBubble, {
		props: {
			message: {
				id: 'a-1',
				role: 'assistant',
				text: 'Có 3 ngày.',
				suggestions: [S18_IN, S21],
				...message,
			} as AgentChatMessage,
			...props,
		},
		global: { stubs: { Icon: true } },
	});
}

const suggestButtons = (w: ReturnType<typeof bubble>) =>
	w.findAll('[aria-label="Gợi ý câu hỏi tiếp theo"] button');

describe('AgentMessageBubble — hàng nút gợi ý', () => {
	it('TC07: tin mới nhất có nút; bấm phát `suggest` với message nguyên văn', async () => {
		const w = bubble({ showSuggestions: true });
		const btns = suggestButtons(w);
		expect(btns.map((b) => b.text())).toEqual([S18_IN.label, S21.label]);
		await btns[0]!.trigger('click');
		expect(w.emitted('suggest')).toEqual([[S18_IN.message]]);
	});

	it('TC08: tin không phải mới nhất thì không có nút', () => {
		expect(suggestButtons(bubble({ showSuggestions: false }))).toHaveLength(0);
	});

	it('TC09: đang stream thì nút bị khoá, bấm không phát gì', async () => {
		const w = bubble({ showSuggestions: true, suggestionsDisabled: true });
		const btns = suggestButtons(w);
		expect(btns.every((b) => b.attributes('disabled') !== undefined)).toBe(true);
		await btns[0]!.trigger('click');
		expect(w.emitted('suggest')).toBeUndefined();
	});

	it('TC10: module chỉ xem thì không có nút', () => {
		expect(suggestButtons(bubble({ showSuggestions: true, readOnly: true }))).toHaveLength(0);
	});

	it('TC11 [EDGE]: label có thẻ HTML hiện thành chữ, không thành phần tử', () => {
		const evil = { label: '<img src=x onerror=alert(1)>Ngày 18/11', message: 'm' };
		const w = bubble({ showSuggestions: true }, { suggestions: [evil] });
		const btn = suggestButtons(w)[0]!;
		expect(btn.text()).toBe(evil.label);
		expect(btn.find('img').exists()).toBe(false);
	});

	it('TC12 [EDGE]: tin không có `suggestions` thì không vẽ hàng nút', () => {
		const w = bubble({ showSuggestions: true }, { suggestions: undefined });
		expect(w.find('[aria-label="Gợi ý câu hỏi tiếp theo"]').exists()).toBe(false);
	});
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. AgentConversationTranscript — ADMIN xem lại, chỉ đọc
// ═════════════════════════════════════════════════════════════════════════════

describe('AgentConversationTranscript — không có nút gợi ý', () => {
	it('TC13: tin trợ lý mang `suggestions` vẫn không có nút bấm được', async () => {
		const w = mount(AgentConversationTranscript, {
			props: {
				conversationId: 1,
				fetch: async () =>
					({
						conversation: {
							id: 1,
							employeeId: 7,
							fullName: 'Nguyễn Thị Hạnh',
							employeeCode: 'NV007',
							department: 'Kinh doanh',
							title: 'Giải trình',
							createdAt: 'x',
							lastMessageAt: 'x',
						},
						messages: [
							{ id: 2, role: 'assistant', text: 'Có 3 ngày.', suggestions: [S18_IN, S21], feedback: null, createdAt: '2026-12-09T03:00:00.000Z' },
						],
					}) as unknown as Transcript,
			},
			global: { stubs: { Icon: true, teleport: true, AgentChartBlock: true, AgentTableBlock: true } },
		});
		await flushPromises();
		const labels = w.findAll('button').map((b) => b.text());
		expect(labels.some((t) => t.includes('Tạo phiếu giải trình'))).toBe(false);
		expect(w.text()).toContain('Có 3 ngày.');
	});
});
