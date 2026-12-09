<script setup lang="ts">
	import type { AgentTable } from '~/types/agent.types';
	import { AGENT_TABLE_CARD_MIN_COLUMNS, isSafeInternalPath } from '~/utils/agent-markdown';

	/**
	 * Bảng chi tiết do server dựng, đính kèm câu trả lời của trợ lý.
	 *
	 * Vẽ ĐÚNG những gì server gửi. Không đếm lại, không cộng, không làm tròn, không sắp
	 * xếp lại dòng, không thêm dòng tổng, không đổi `'—'` thành chữ khác. Mọi ô đã là
	 * chuỗi hoàn chỉnh do tool dựng từ dữ liệu thật; FE tự chế biến thêm là con số trên
	 * bảng khác con số trong câu trả lời, mà người xem không có cách nào biết bên nào đúng.
	 */
	const props = defineProps<{
		table: AgentTable;
		/**
		 * Ô mà CẢ giá trị là đường dẫn nội bộ an toàn (cột "Mở phiếu" của phiếu chờ chấm) thành link.
		 * Cú bấm do AgentMessageBubble bắt và đi bằng router. Tắt ở màn ADMIN xem lại hội thoại.
		 */
		links?: boolean;
		/**
		 * Khung chat hẹp (AgentMessageBubble tự đo): bảng từ ba cột hiện thành thẻ, mỗi dòng một thẻ, ô
		 * đầu làm tên thẻ, các ô sau thành hàng "nhãn cột, giá trị". Vẫn đủ dòng, đúng thứ tự, đúng chữ.
		 */
		cards?: boolean;
	}>();

	const asCards = computed(() => !!props.cards && props.table.columns.length >= AGENT_TABLE_CARD_MIN_COLUMNS);

	/**
	 * Dạng thẻ gọn: bảng bảy cột thành bảy hàng mỗi thẻ thì mười việc đã dài hết khung chat. Ba cách rút gọn,
	 * đều chỉ đổi chỗ đặt chữ, không bỏ ô nào và không đổi chữ nào:
	 * - Cột đầu lặp lại ở các dòng liền nhau (VD "Tuần này") thành tiêu đề nhóm, ghi một lần.
	 * - Cột có cùng một giá trị ở MỌI dòng (VD Người làm, Dự án) ghi một lần dưới tên bảng.
	 * - Mỗi dòng: giá trị cột còn lại đầu tiên làm tên, các cột sau xếp nối nhau "nhãn giá trị" trên một hai hàng.
	 */
	const groupCol = computed(() => {
		const first = props.table.columns[0];
		const rows = props.table.rows;
		if (!first || rows.length < 2) return null;
		return rows.some((r, i) => i > 0 && cell(r, first.key) === cell(rows[i - 1]!, first.key)) ? first : null;
	});
	const sharedCols = computed(() => {
		const rows = props.table.rows;
		if (rows.length < 2) return [];
		return props.table.columns.filter(c => {
			if (c.key === groupCol.value?.key) return false;
			const v = cell(rows[0]!, c.key);
			return v !== '' && rows.every(r => cell(r, c.key) === v);
		});
	});
	const varyingCols = computed(() => {
		const skip = new Set([groupCol.value?.key, ...sharedCols.value.map(c => c.key)]);
		const cols = props.table.columns.filter(c => !skip.has(c.key));
		// Mọi cột đều giống nhau giữa các dòng (hiếm): vẫn giữ cột đầu làm tên để không thẻ nào trống.
		return cols.length ? cols : props.table.columns.slice(0, 1);
	});
	const titleCol = computed(() => varyingCols.value[0]);
	const detailCols = computed(() => varyingCols.value.slice(1));
	/** Giá trị chung của một cột trong `sharedCols` (mọi dòng như nhau, lấy dòng đầu). */
	function sharedValue(key: string): string {
		const first = props.table.rows[0];
		return first ? cell(first, key) : '';
	}
	/** Dòng này mở nhóm mới (giá trị cột nhóm khác dòng trên). */
	function startsGroup(r: number): boolean {
		const g = groupCol.value;
		if (!g) return false;
		return r === 0 || cell(props.table.rows[r]!, g.key) !== cell(props.table.rows[r - 1]!, g.key);
	}

	/** Chữ trong ô vẫn y nguyên server gửi; chỉ thêm thẻ `<a>` bọc quanh. */
	function linkOf(value: string): string | null {
		return props.links && isSafeInternalPath(value) ? value : null;
	}

	/**
	 * Thiếu khoá thì để TRỐNG, không in `undefined` và cũng không tự điền `'—'`.
	 *
	 * Theo contract thì mọi `columns[].key` đều có trong mỗi `rows[]`, nên nhánh này chỉ
	 * chạy khi server gửi sai. Tự điền `'—'` sẽ che mất lỗi đó — ô trống thật và ô thiếu
	 * dữ liệu phải phân biệt được khi đi dò.
	 */
	function cell(row: Record<string, string>, key: string): string {
		return row[key] ?? '';
	}

	const isNumberCol = (align?: 'text' | 'number'): boolean => align === 'number';
</script>

<template>
	<!--
		`w-full min-w-0`: cột chat dùng `items-start` nên khung co giãn theo NỘI DUNG. Không
		ép theo bề rộng cột thì bảng 5 cột đẩy cả bong bóng rộng ra ngoài mép màn hình và
		`overflow-x` bên trong không còn gì để cuộn. Cùng một cái bẫy đã sửa ở AgentChartBlock.
	-->
	<figure
		class="mt-3 w-full min-w-0 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800"
	>
		<figcaption class="mb-2">
			<p class="text-xs font-semibold text-gray-800 dark:text-gray-100">{{ table.title }}</p>
			<p v-if="table.source" class="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
				{{ table.source }}
			</p>
		</figcaption>

		<!--
			`agent-table-wrap` là NHÃN cho bộ dò tràn ngang ở tests/e2e/agent-chart-shots.mjs
			(danh sách trắng các phần tử được phép cuộn ngang) — dùng đúng tên class mà bảng
			markdown đang dùng để không phải khai thêm ngoại lệ. Style thật vẫn là Tailwind.

			`max-h-*` + cuộn dọc: bảng một tháng tới ~30 dòng; để nó cao hết cỡ thì câu trả
			lời, nút sao chép và thanh đánh giá bị đẩy đi rất xa. CUỘN, không cắt dòng — cắt
			là người dùng tưởng mình chỉ đi muộn mấy hôm.
		-->
		<!-- Dạng thẻ cho khung hẹp: cùng khung cuộn dọc, không còn gì phải cuộn ngang. -->
		<template v-if="asCards && titleCol">
			<!-- Cột giống nhau ở mọi dòng: ghi một lần. -->
			<p v-if="sharedCols.length" class="mb-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]" data-testid="agent-table-shared">
				<span v-for="col in sharedCols" :key="col.key" class="min-w-0 break-words">
					<span class="text-gray-500 dark:text-gray-400">{{ col.label }}</span>
					<span class="ml-1 font-medium text-gray-700 dark:text-gray-200">{{ sharedValue(col.key) }}</span>
				</span>
			</p>
			<div
				class="agent-table-wrap max-h-[26rem] overflow-auto rounded-lg border border-gray-200 dark:border-gray-700"
				data-testid="agent-table-cards"
			>
				<ul class="text-xs">
					<template v-for="(row, r) in table.rows" :key="r">
						<li
							v-if="groupCol && startsGroup(r)"
							class="sticky top-0 z-10 border-b border-gray-200 bg-gray-50 px-2.5 py-1 text-[11px] font-semibold text-gray-600 dark:border-gray-700 dark:bg-gray-700/80 dark:text-gray-200"
						>
							{{ cell(row, groupCol.key) }}
						</li>
						<li class="border-b border-gray-100 px-2.5 py-1.5 last:border-b-0 dark:border-gray-700/60">
							<p class="font-medium break-words text-gray-800 dark:text-gray-100">
								<a
									v-if="linkOf(cell(row, titleCol.key))"
									:href="cell(row, titleCol.key)"
									data-agent-link=""
									class="text-[var(--color-accent)] underline underline-offset-2 [overflow-wrap:anywhere] hover:decoration-2"
									>{{ cell(row, titleCol.key) }}</a
								>
								<template v-else>{{ cell(row, titleCol.key) }}</template>
							</p>
							<dl v-if="detailCols.length" class="mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px]">
								<div v-for="col in detailCols" :key="col.key" class="flex min-w-0 gap-1">
									<dt class="shrink-0 text-gray-400 dark:text-gray-500">{{ col.label }}</dt>
									<dd :class="['min-w-0 break-words text-gray-700 dark:text-gray-200', isNumberCol(col.align) ? 'tabular-nums' : '']">
										<a
											v-if="linkOf(cell(row, col.key))"
											:href="cell(row, col.key)"
											data-agent-link=""
											class="text-[var(--color-accent)] underline underline-offset-2 [overflow-wrap:anywhere] hover:decoration-2"
											>{{ cell(row, col.key) }}</a
										>
										<template v-else>{{ cell(row, col.key) }}</template>
									</dd>
								</div>
							</dl>
						</li>
					</template>
				</ul>
			</div>
		</template>

		<div
			v-else
			class="agent-table-wrap max-h-[26rem] overflow-auto rounded-lg border border-gray-200 dark:border-gray-700"
		>
			<table class="w-max min-w-full border-collapse text-xs">
				<thead>
					<tr>
						<!--
							`sticky`: cuộn tới dòng thứ 20 mà mất tên cột thì không đọc được cột nào là
							giờ vào, cột nào là giờ ra.
						-->
						<th
							v-for="col in table.columns"
							:key="col.key"
							scope="col"
							:class="[
								'sticky top-0 z-10 whitespace-nowrap border-b border-gray-200 bg-gray-50 px-2.5 py-2 text-[11px] font-semibold tracking-wide text-gray-500 uppercase dark:border-gray-700 dark:bg-gray-700/70 dark:text-gray-300',
								isNumberCol(col.align) ? 'text-right' : 'text-left',
							]"
						>
							{{ col.label }}
						</th>
					</tr>
				</thead>
				<tbody>
					<!--
						`v-for` theo đúng thứ tự server gửi — KHÔNG sort, KHÔNG slice. Khoá theo chỉ
						số vì bảng là ảnh chụp một lần, không có dòng nào được thêm/bớt sau đó.
					-->
					<tr
						v-for="(row, r) in table.rows"
						:key="r"
						class="even:bg-gray-50/60 dark:even:bg-gray-700/25"
					>
						<td
							v-for="col in table.columns"
							:key="col.key"
							:class="[
								'border-b border-gray-100 px-2.5 py-1.5 whitespace-nowrap text-gray-700 dark:border-gray-700/60 dark:text-gray-200',
								isNumberCol(col.align) ? 'text-right tabular-nums' : 'text-left',
							]"
						>
							<a
								v-if="linkOf(cell(row, col.key))"
								:href="cell(row, col.key)"
								data-agent-link=""
								class="text-[var(--color-accent)] underline underline-offset-2 hover:decoration-2"
								>{{ cell(row, col.key) }}</a
							>
							<template v-else>{{ cell(row, col.key) }}</template>
						</td>
					</tr>
				</tbody>
			</table>
		</div>
	</figure>
</template>
