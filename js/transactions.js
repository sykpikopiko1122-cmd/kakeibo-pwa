import { db, getMonthTransactions } from "./database.js";
import { getVariableCategories, updateCategoryOptions } from "./categories.js";
import { formatNumber, today, escapeHtml } from "./utils.js";

let registrationMessageTimer;

export async function renderTransactions(month) {
  const sortOrder = document.getElementById("transactionSortOrder").value;
  const [sortField, sortDirection] = sortOrder.split("-");
  const rows = (await getMonthTransactions(month)).sort((a, b) => {
    const comparison = sortField === "amount"
      ? Number(a.amount) - Number(b.amount)
      : a.date.localeCompare(b.date);
    return sortDirection === "asc" ? comparison : -comparison;
  });
  const element = document.getElementById("transactionList");
  if (!rows.length) {
    element.innerHTML = '<div class="empty">この月の取引はありません</div>';
    return;
  }
  element.innerHTML = rows.map(row => `
    <div class="list-item">
      <div>
        <div class="date">${row.date}</div>
        <div class="category">${row.type === "income"
          ? (row.category ? `収入（${escapeHtml(row.category)}）` : "収入")
          : escapeHtml(row.category)}</div>
      </div>
      <div>
        <div class="content">${escapeHtml(row.content || "（内容なし）")}</div>
        <div class="row-actions">
          <button type="button" class="secondary" data-transaction-action="edit" data-id="${row.id}">編集</button>
          <button type="button" class="danger" data-transaction-action="delete" data-id="${row.id}">削除</button>
        </div>
      </div>
      <div class="amount">${row.type === "income" ? "+" : "-"}${formatNumber(row.amount)}円</div>
    </div>
  `).join("");
}

export function resetTransactionForm() {
  document.getElementById("transactionId").value = "";
  document.getElementById("formTitle").textContent = "取引を登録";
  document.getElementById("cancelEdit").hidden = true;
  document.getElementById("date").value = today();
  document.getElementById("type").value = "variable";
  const categories = getVariableCategories();
  updateCategoryOptions("variable", categories.includes("食費") ? "食費" : categories[0]);
  document.getElementById("amount").value = "";
  document.getElementById("content").value = "";
}

async function editTransaction(id) {
  const row = await db.transactions.get(id);
  if (!row) return;
  document.getElementById("transactionId").value = row.id;
  document.getElementById("formTitle").textContent = "取引を編集";
  document.getElementById("cancelEdit").hidden = false;
  document.getElementById("date").value = row.date;
  document.getElementById("type").value = row.type;
  updateCategoryOptions(row.type, row.category || (row.type === "income" ? "給与" : "その他"));
  document.getElementById("amount").value = row.amount;
  document.getElementById("content").value = row.content || "";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function deleteTransaction(id, renderAll) {
  if (!window.confirm("この取引を削除しますか？")) return;
  await db.transactions.delete(id);
  await renderAll();
}

export function initializeTransactions({ renderAll }) {
  const monthPicker = document.getElementById("monthPicker");
  document.getElementById("transactionForm").addEventListener("submit", async event => {
    event.preventDefault();
    const id = document.getElementById("transactionId").value;
    const type = document.getElementById("type").value;
    const record = {
      date: document.getElementById("date").value,
      type,
      category: document.getElementById("category").value,
      amount: Number(document.getElementById("amount").value),
      content: document.getElementById("content").value.trim()
    };
    if (id) await db.transactions.update(Number(id), record);
    else await db.transactions.add(record);
    resetTransactionForm();
    monthPicker.value = record.date.slice(0, 7);
    await renderAll();
    if (!id) {
      const status = document.getElementById("transactionStatus");
      window.clearTimeout(registrationMessageTimer);
      status.textContent = "登録が完了しました。";
      status.hidden = false;
      registrationMessageTimer = window.setTimeout(() => {
        status.hidden = true;
        status.textContent = "";
      }, 2000);
    }
  });

  document.getElementById("type").addEventListener("change", event => {
    updateCategoryOptions(event.target.value);
  });
  document.getElementById("cancelEdit").addEventListener("click", resetTransactionForm);
  document.getElementById("transactionSortOrder").addEventListener("change", () => {
    renderTransactions(monthPicker.value);
  });
  document.getElementById("transactionList").addEventListener("click", async event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("button[data-transaction-action]");
    if (!button) return;
    const id = Number(button.dataset.id);
    if (button.dataset.transactionAction === "edit") {
      await editTransaction(id);
    } else if (button.dataset.transactionAction === "delete") {
      await deleteTransaction(id, renderAll);
    }
  });
}
