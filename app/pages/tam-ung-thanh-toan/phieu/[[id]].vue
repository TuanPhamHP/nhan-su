<script setup lang="ts">
	import ExpenseRequestForm from '~/components/modules/expense/ExpenseRequestForm.vue';
	import { parseExpenseId } from '~/utils/expense.utils';

	/**
	 * Lập phiếu (`/tam-ung-thanh-toan/phieu`) và sửa phiếu (`/tam-ung-thanh-toan/phieu/{id}`) tạm ứng, đề nghị thanh
	 * toán (UI-02, V-13 lô B). Nằm dưới `/tam-ung-thanh-toan` để `MODULE_ROUTES` chặn khi công ty chưa được cấp module.
	 *
	 * `key` cố định: lưu nháp lần đầu thì đường dẫn đổi sang phiếu vừa tạo mà biểu mẫu không bị dựng lại, nên người dùng
	 * không mất chỗ đang cuộn hay ô đang gõ.
	 */
	definePageMeta({ title: 'Lập phiếu tạm ứng, thanh toán', key: 'expense-request-form' });

	const route = useRoute();
	const requestId = computed(() => parseExpenseId(route.params.id));
</script>

<template>
	<ExpenseRequestForm :request-id="requestId" />
</template>
