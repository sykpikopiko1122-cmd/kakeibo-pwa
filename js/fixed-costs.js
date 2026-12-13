import { db } from "./database.js";
import { fixedItems } from "./constants.js";
import { escapeHtml, previousMonth } from "./utils.js";

export async function renderFixed(month) {
  let rows = await db.fixedCosts.where("month").equals(month).toArray();
  if (!rows.length) {
    rows = fixedItems.map(item => ({ item, amount: 0 }));
  }
  document.getElementById("fixedRows").innerHTML = rows.map((row, index) => `
    <div class="item-row">
      <label>項目<input type="text" data-fixed-name data-index="${index}" data-fixed-source="${escapeHtml(row.sourceKey || "")}" value="${escapeHtml(row.item)}"></label>
      <label>金額<input type="number" min="0" data-fixed-amount data-index="${index}" value="${row.amount || 0}" inputmode="numeric"></label>
      <button type="button" data-fixed-action="delete" data-id="${row.id || 0}" data-index="${index}" aria-label="削除">×</button>
    </div>
  `).join("");
}

export async function saveFixedCosts(month) {
  const names = [...document.querySelectorAll("[data-fixed-name]")];
  const amounts = [...document.querySelectorAll("[data-fixed-amount]")];
  await db.fixedCosts.where("month").equals(month).delete();
  const records = names.map((name, index) => ({
    month,
    item: name.value.trim(),
    amount: Number(amounts[index].value) || 0,
    ...(name.dataset.fixedSource ? { sourceKey: name.dataset.fixedSource } : {})
  })).filter(row => row.item);
  if (records.length) await db.fixedCosts.bulkAdd(records);
}

async function deleteFixedItem(id, index, month, renderSummary) {
  const fixedRow = document.querySelectorAll(".item-row")[index];
  const itemNameInput = fixedRow && fixedRow.querySelector("[data-fixed-name]");
  const itemName = itemNameInput ? itemNameInput.value.trim() : "";
  if (!window.confirm(`固定費項目「${itemName || "この項目"}」を削除しますか？`)) return;
  if (id) await db.fixedCosts.delete(id);
  if (fixedRow) fixedRow.remove();
  await saveFixedCosts(month);
  await renderFixed(month);
  await renderSummary();
}

export function initializeFixedCosts({ getMonth, renderSummary }) {
  const container = document.getElementById("fixedRows");
  document.getElementById("addFixed").addEventListener("click", () => {
    const index = container.querySelectorAll(".item-row").length;
    container.insertAdjacentHTML("beforeend", `
      <div class="item-row">
        <label>項目<input type="text" data-fixed-name data-index="${index}" value=""></label>
        <label>金額<input type="number" min="0" data-fixed-amount data-index="${index}" value="0" inputmode="numeric"></label>
        <button type="button" data-fixed-action="delete" data-id="0" data-index="${index}" aria-label="削除">×</button>
      </div>
    `);
  });

  document.getElementById("copyFixed").addEventListener("click", async () => {
    const month = getMonth();
    await saveFixedCosts(month);
    const previous = previousMonth(month);
    const source = await db.fixedCosts.where("month").equals(previous).toArray();
    if (!source.length) {
      window.alert("前月の固定費データがありません");
      return;
    }
    await db.fixedCosts.where("month").equals(month).delete();
    await db.fixedCosts.bulkAdd(source.map(row => ({
      month,
      item: row.item,
      amount: row.amount
    })));
    await renderFixed(month);
    await renderSummary();
  });

  container.addEventListener("click", async event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("button[data-fixed-action='delete']");
    if (!button) return;
    await deleteFixedItem(
      Number(button.dataset.id),
      Number(button.dataset.index),
      getMonth(),
      renderSummary
    );
  });

  container.addEventListener("change", async event => {
    if (event.target.matches("[data-fixed-name], [data-fixed-amount]")) {
      await saveFixedCosts(getMonth());
      await renderSummary();
    }
  });
}
