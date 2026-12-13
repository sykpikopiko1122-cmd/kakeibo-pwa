import { db } from "./database.js";
import { defaultVariableCategories, incomeCategories } from "./constants.js";
import { escapeHtml } from "./utils.js";

let variableCategories = [...defaultVariableCategories];

export function getVariableCategories() {
  return variableCategories;
}

export function setVariableCategories(categories) {
  variableCategories = validateVariableCategories(categories);
}

export function validateVariableCategories(categories) {
  if (!Array.isArray(categories) || !categories.length) {
    throw new Error("変動費カテゴリーの一覧が不正です");
  }
  const normalized = categories.map(category => {
    if (typeof category !== "string") throw new Error("カテゴリー名が不正です");
    const name = category.trim();
    if (!name || name.length > 30) throw new Error("カテゴリー名は1〜30文字で入力してください");
    return name;
  });
  if (new Set(normalized).size !== normalized.length) {
    throw new Error("同じカテゴリー名を複数登録できません");
  }
  if (!normalized.includes("その他")) {
    throw new Error("「その他」カテゴリーは削除できません");
  }
  return normalized;
}

export async function loadVariableCategories() {
  const setting = await db.settings.get("variableCategories");
  if (!setting) {
    await db.settings.put({ key: "variableCategories", values: variableCategories });
    return;
  }
  setVariableCategories(setting.values);
}

export function updateCategoryOptions(type, selectedCategory) {
  const categories = type === "income" ? incomeCategories : variableCategories;
  const categorySelect = document.getElementById("category");
  const options = [...categories];
  const isDeletedCategory = type !== "income" && selectedCategory && !categories.includes(selectedCategory);
  if (isDeletedCategory) options.push(selectedCategory);
  categorySelect.replaceChildren(...options.map(category => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = isDeletedCategory && category === selectedCategory
      ? `${category}（削除済み）`
      : category;
    return option;
  }));
  categorySelect.value = categories.includes(selectedCategory) ? selectedCategory : categories[0];
  if (isDeletedCategory) categorySelect.value = selectedCategory;
}

function renderCategoryManager() {
  document.getElementById("categoryList").innerHTML = variableCategories.map(category => {
    const isOther = category === "その他";
    return `
      <div class="category-row" data-category="${escapeHtml(category)}">
        <label>カテゴリー名
          <input type="text" data-category-name maxlength="30" value="${escapeHtml(category)}"${isOther ? " disabled" : ""}>
        </label>
        <div class="category-row-actions">
          <button type="button" class="secondary" data-category-action="rename"${isOther ? " disabled" : ""}>変更</button>
          <button type="button" class="danger" data-category-action="delete"${isOther ? " disabled" : ""}>削除</button>
        </div>
      </div>
    `;
  }).join("");
}

function setCategoryStatus(message, isError = false) {
  const status = document.getElementById("categoryStatus");
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function categoryNameError(name, currentCategory = "") {
  if (!name) return "カテゴリー名を入力してください";
  if (name.length > 30) return "カテゴリー名は30文字以内で入力してください";
  if (name !== currentCategory && variableCategories.includes(name)) {
    return "同じカテゴリー名は登録できません";
  }
  return "";
}

async function addVariableCategory(name, renderAll) {
  const trimmedName = name.trim();
  const error = categoryNameError(trimmedName);
  if (error) {
    setCategoryStatus(error, true);
    return false;
  }
  const nextCategories = [...variableCategories, trimmedName];
  await db.transaction("rw", db.settings, async () => {
    await db.settings.put({ key: "variableCategories", values: nextCategories });
  });
  setVariableCategories(nextCategories);
  renderCategoryManager();
  updateCategoryOptions(document.getElementById("type").value, document.getElementById("category").value);
  await renderAll();
  setCategoryStatus(`「${trimmedName}」を追加しました`);
  return true;
}

async function renameVariableCategory(oldName, name, renderAll) {
  if (oldName === "その他") return;
  const trimmedName = name.trim();
  const error = categoryNameError(trimmedName, oldName);
  if (error) {
    setCategoryStatus(error, true);
    return;
  }
  if (trimmedName === oldName) {
    setCategoryStatus("変更はありません");
    return;
  }
  const nextCategories = variableCategories.map(category => category === oldName ? trimmedName : category);
  await db.transaction("rw", db.transactions, db.settings, async () => {
    await db.transactions.where("category").equals(oldName)
      .filter(row => row.type === "variable")
      .modify({ category: trimmedName });
    await db.settings.put({ key: "variableCategories", values: nextCategories });
  });
  setVariableCategories(nextCategories);
  const categorySelect = document.getElementById("category");
  const selectedCategory = categorySelect.value === oldName ? trimmedName : categorySelect.value;
  if (document.getElementById("type").value === "variable") {
    updateCategoryOptions("variable", selectedCategory);
  }
  renderCategoryManager();
  await renderAll();
  setCategoryStatus(`「${oldName}」を「${trimmedName}」に変更しました。過去の取引にも反映しました`);
}

async function deleteVariableCategory(name, renderAll) {
  if (name === "その他") return;
  const usedCount = await db.transactions.where("category").equals(name)
    .filter(row => row.type === "variable")
    .count();
  const historyNote = usedCount
    ? `\n過去の取引 ${usedCount}件は残り、各集計では「その他」に含まれます。`
    : "";
  if (!window.confirm(`カテゴリー「${name}」を削除しますか？${historyNote}`)) return;

  const nextCategories = variableCategories.filter(category => category !== name);
  await db.transaction("rw", db.settings, async () => {
    await db.settings.put({ key: "variableCategories", values: nextCategories });
  });
  setVariableCategories(nextCategories);
  const categorySelect = document.getElementById("category");
  let selectedCategory = categorySelect.value;
  if (selectedCategory === name && !document.getElementById("transactionId").value) {
    selectedCategory = "その他";
  }
  if (document.getElementById("type").value === "variable") {
    updateCategoryOptions("variable", selectedCategory);
  }
  renderCategoryManager();
  await renderAll();
  setCategoryStatus(`「${name}」を削除しました${usedCount ? `。過去の取引 ${usedCount}件は保持されています` : ""}`);
}

export function initializeCategoryManager({ renderAll, setBackupMenuOpen }) {
  document.getElementById("manageCategories").addEventListener("click", () => {
    setBackupMenuOpen(false);
    renderCategoryManager();
    setCategoryStatus("");
    document.getElementById("categoryDialog").showModal();
  });
  document.getElementById("closeCategoryDialog").addEventListener("click", () => {
    document.getElementById("categoryDialog").close();
  });
  document.getElementById("addCategoryForm").addEventListener("submit", async event => {
    event.preventDefault();
    const input = document.getElementById("newCategoryName");
    if (await addVariableCategory(input.value, renderAll)) input.value = "";
  });
  document.getElementById("categoryList").addEventListener("click", async event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("button[data-category-action]");
    if (!button) return;
    const row = button.closest(".category-row");
    if (!row) return;
    const category = row.dataset.category;
    if (button.dataset.categoryAction === "rename") {
      await renameVariableCategory(category, row.querySelector("[data-category-name]").value, renderAll);
    } else if (button.dataset.categoryAction === "delete") {
      await deleteVariableCategory(category, renderAll);
    }
  });
}
