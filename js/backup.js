import { db } from "./database.js";
import { defaultVariableCategories } from "./constants.js";
import {
  getVariableCategories,
  setVariableCategories,
  validateVariableCategories
} from "./categories.js";
import { today } from "./utils.js";

let pendingBackupImport;

function normalizeBackupRecord(record, table, rowNumber) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new Error(`${table}の${rowNumber}件目がレコード形式ではありません`);
  }

  const id = record.id === undefined || record.id === null || record.id === ""
    ? undefined
    : Number(record.id);
  if (id !== undefined && (!Number.isSafeInteger(id) || id < 1)) {
    throw new Error(`${table}の${rowNumber}件目のIDが不正です`);
  }

  if (record.sourceKey !== undefined && record.sourceKey !== null && typeof record.sourceKey !== "string") {
    throw new Error(`${table}の${rowNumber}件目の取り込み元キーが不正です`);
  }
  const sourceKey = record.sourceKey || undefined;
  if (record.amount === undefined || record.amount === null || record.amount === "") {
    throw new Error(`${table}の${rowNumber}件目の金額が不正です`);
  }
  const amount = Number(record.amount);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(`${table}の${rowNumber}件目の金額が不正です`);
  }

  const common = {
    ...(id === undefined ? {} : { id }),
    amount,
    ...(sourceKey ? { sourceKey } : {})
  };

  if (table === "transactions") {
    const date = record.date;
    if (typeof date !== "string") throw new Error(`取引の${rowNumber}件目の日付が不正です`);
    const dateMatch = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!dateMatch) throw new Error(`取引の${rowNumber}件目の日付が不正です`);
    const dateValue = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(dateValue.getTime()) || dateValue.toISOString().slice(0, 10) !== date) {
      throw new Error(`取引の${rowNumber}件目の日付が不正です`);
    }
    if (record.type !== "variable" && record.type !== "income") {
      throw new Error(`取引の${rowNumber}件目の区分が不正です`);
    }
    if (record.category !== undefined && record.category !== null && typeof record.category !== "string") {
      throw new Error(`取引の${rowNumber}件目のカテゴリーが不正です`);
    }
    const category = record.category || "";
    if (record.type === "variable" && !category) {
      throw new Error(`取引の${rowNumber}件目にカテゴリーがありません`);
    }
    if (record.content !== undefined && record.content !== null && typeof record.content !== "string") {
      throw new Error(`取引の${rowNumber}件目の内容が不正です`);
    }
    return {
      ...common,
      date,
      type: record.type,
      category,
      content: record.content || ""
    };
  }

  const month = String(record.month || "");
  const monthMatch = month.match(/^(\d{4})-(\d{2})$/);
  if (!monthMatch || Number(monthMatch[2]) < 1 || Number(monthMatch[2]) > 12) {
    throw new Error(`固定費の${rowNumber}件目の年月が不正です`);
  }
  if (typeof record.item !== "string") throw new Error(`固定費の${rowNumber}件目の項目名が不正です`);
  const item = record.item.trim();
  if (!item) throw new Error(`固定費の${rowNumber}件目に項目名がありません`);
  return { ...common, month, item };
}

function validateBackupRecords(transactions, fixedCosts, categories = defaultVariableCategories) {
  if (!Array.isArray(transactions) || !Array.isArray(fixedCosts)) {
    throw new Error("取引と固定費の一覧が見つかりません");
  }
  const normalizedTransactions = transactions.map((row, index) =>
    normalizeBackupRecord(row, "transactions", index + 1)
  );
  const normalizedFixedCosts = fixedCosts.map((row, index) =>
    normalizeBackupRecord(row, "fixedCosts", index + 1)
  );

  [[normalizedTransactions, "transactions"], [normalizedFixedCosts, "fixedCosts"]].forEach(([records, table]) => {
    const ids = new Set();
    const sourceKeys = new Set();
    records.forEach(record => {
      if (record.id !== undefined) {
        if (ids.has(record.id)) throw new Error(`${table}に重複したIDがあります`);
        ids.add(record.id);
      }
      if (record.sourceKey) {
        if (sourceKeys.has(record.sourceKey)) throw new Error(`${table}に重複した取り込み元キーがあります`);
        sourceKeys.add(record.sourceKey);
      }
    });
  });

  return {
    transactions: normalizedTransactions,
    fixedCosts: normalizedFixedCosts,
    variableCategories: validateVariableCategories(categories)
  };
}

async function getBackupData() {
  const [transactions, fixedCosts, categorySetting] = await Promise.all([
    db.transactions.toArray(),
    db.fixedCosts.toArray(),
    db.settings.get("variableCategories")
  ]);
  transactions.sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.id || 0) - (b.id || 0));
  fixedCosts.sort((a, b) => a.month.localeCompare(b.month) || a.item.localeCompare(b.item, "ja"));
  return {
    transactions,
    fixedCosts,
    variableCategories: validateVariableCategories(categorySetting ? categorySetting.values : getVariableCategories())
  };
}

function downloadBackup(contents, fileName, mimeType) {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function backupCsvCell(value) {
  const text = value === undefined || value === null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

async function exportBackup(format) {
  const status = document.getElementById("backupStatus");
  status.classList.remove("error");
  try {
    const data = await getBackupData();
    const date = today();
    if (format === "json") {
      const backup = {
        format: "kakeibo-backup",
        version: 1,
        exportedAt: new Date().toISOString(),
        ...data
      };
      downloadBackup(JSON.stringify(backup, null, 2), `kakeibo-backup-${date}.json`, "application/json;charset=utf-8");
    } else {
      const headers = ["recordType", "id", "date", "month", "type", "category", "item", "amount", "content", "sourceKey"];
      const rows = [
        ...data.transactions.map(row => ({ recordType: "transaction", ...row })),
        ...data.fixedCosts.map(row => ({ recordType: "fixedCost", ...row })),
        ...data.variableCategories.map(category => ({ recordType: "category", category }))
      ];
      const csv = [
        headers.map(backupCsvCell).join(","),
        ...rows.map(row => headers.map(header => backupCsvCell(row[header])).join(","))
      ].join("\r\n");
      downloadBackup(`\uFEFF${csv}`, `kakeibo-backup-${date}.csv`, "text/csv;charset=utf-8");
    }
    status.textContent = `${format.toUpperCase()}バックアップを出力しました（取引 ${data.transactions.length}件、固定費 ${data.fixedCosts.length}件、カテゴリー ${data.variableCategories.length}件）。`;
  } catch (error) {
    console.error("Backup export failed", error);
    status.textContent = `エクスポートに失敗しました: ${error.message}`;
    status.classList.add("error");
  }
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let closedQuote = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          closedQuote = true;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (closedQuote && char !== "," && char !== "\r" && char !== "\n") {
      throw new Error("CSVの引用符の後に不正な文字があります");
    }
    if (char === '"' && !closedQuote) {
      if (field) throw new Error("CSVの引用符の位置が不正です");
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
      closedQuote = false;
    } else if (char === "\r" || char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      closedQuote = false;
      if (char === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      field += char;
    }
  }

  if (inQuotes) throw new Error("CSVの引用符が閉じられていません");
  if (field || row.length || closedQuote) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

async function parseBackupFile(file) {
  const extension = file.name.split(".").pop().toLowerCase();
  if (extension === "json") {
    let backup;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      throw new Error("JSONファイルを読み取れません。形式を確認してください");
    }
    if (!backup || backup.format !== "kakeibo-backup" || backup.version !== 1) {
      throw new Error("未対応のJSONバックアップ形式です");
    }
    return validateBackupRecords(backup.transactions, backup.fixedCosts, backup.variableCategories);
  }

  if (extension !== "csv") throw new Error("JSONまたはCSVファイルを選択してください");
  const rows = parseCsvRows((await file.text()).replace(/^\uFEFF/, ""));
  const headers = (rows.shift() || []).map(value => String(value).trim().replace(/^\uFEFF/, ""));
  const requiredHeaders = ["recordType", "id", "date", "month", "type", "category", "item", "amount", "content", "sourceKey"];
  if (requiredHeaders.some(header => !headers.includes(header))) {
    throw new Error("このCSVは家計簿アプリのバックアップ形式ではありません");
  }
  const column = Object.fromEntries(headers.map((header, index) => [header, index]));
  const transactions = [];
  const fixedCosts = [];
  const categories = [];
  let hasCategoryRows = false;
  rows.forEach((row, index) => {
    if (!row.some(value => value !== "" && value !== null && value !== undefined)) return;
    const record = Object.fromEntries(requiredHeaders.map(header => [header, row[column[header]] ?? ""]));
    if (record.recordType === "transaction") {
      transactions.push(record);
    } else if (record.recordType === "fixedCost") {
      fixedCosts.push(record);
    } else if (record.recordType === "category") {
      hasCategoryRows = true;
      categories.push(record.category);
    } else {
      throw new Error(`CSVの${index + 2}行目のレコード種別が不正です`);
    }
  });
  return validateBackupRecords(transactions, fixedCosts, hasCategoryRows ? categories : defaultVariableCategories);
}

function showBackupPreview(data) {
  const preview = document.getElementById("backupPreview");
  const summary = document.getElementById("backupPreviewSummary");
  const button = document.getElementById("confirmBackupImport");
  const incomes = data.transactions.filter(row => row.type === "income").length;
  const expenses = data.transactions.length - incomes;
  summary.textContent = `現在のデータを置き換えます。取引 ${data.transactions.length}件（支出 ${expenses}件・収入 ${incomes}件）、固定費 ${data.fixedCosts.length}件、カテゴリー ${data.variableCategories.length}件を復元します。`;
  preview.hidden = false;
  button.disabled = false;
}

async function restoreBackup({ renderAll, resetForm }) {
  if (!pendingBackupImport) return;
  const button = document.getElementById("confirmBackupImport");
  const status = document.getElementById("backupStatus");
  if (!window.confirm("現在の取引・固定費・カテゴリー設定をすべて削除し、選択したバックアップの内容に置き換えます。この操作を続けますか？")) return;

  button.disabled = true;
  status.classList.remove("error");
  try {
    await db.transaction("rw", db.transactions, db.fixedCosts, db.settings, async () => {
      await db.transactions.clear();
      await db.fixedCosts.clear();
      await db.settings.clear();
      if (pendingBackupImport.transactions.length) {
        await db.transactions.bulkAdd(pendingBackupImport.transactions);
      }
      if (pendingBackupImport.fixedCosts.length) {
        await db.fixedCosts.bulkAdd(pendingBackupImport.fixedCosts);
      }
      await db.settings.put({
        key: "variableCategories",
        values: pendingBackupImport.variableCategories
      });
    });
  } catch (error) {
    console.error("Backup restore failed", error);
    status.textContent = `復元に失敗しました。既存データは変更されていません: ${error.message}`;
    status.classList.add("error");
    button.disabled = false;
    return;
  }

  const counts = {
    transactions: pendingBackupImport.transactions.length,
    fixedCosts: pendingBackupImport.fixedCosts.length,
    variableCategories: pendingBackupImport.variableCategories.length
  };
  setVariableCategories(pendingBackupImport.variableCategories);
  resetForm();
  pendingBackupImport = null;
  document.getElementById("backupPreview").hidden = true;
  document.getElementById("backupFile").value = "";
  status.textContent = `復元しました（取引 ${counts.transactions}件、固定費 ${counts.fixedCosts}件、カテゴリー ${counts.variableCategories}件）。`;
  try {
    await renderAll();
  } catch (error) {
    console.error("Restored data render failed", error);
    status.textContent = `復元は完了しましたが、画面の更新に失敗しました: ${error.message}`;
    status.classList.add("error");
  }
}

export function initializeBackupMenu({ renderAll, resetForm }) {
  document.getElementById("exportJson").addEventListener("click", () => exportBackup("json"));
  document.getElementById("exportCsv").addEventListener("click", () => exportBackup("csv"));
  document.getElementById("selectBackupFile").addEventListener("click", () => {
    document.getElementById("backupFile").click();
  });
  document.getElementById("backupFile").addEventListener("change", async event => {
    const file = event.target.files[0];
    const status = document.getElementById("backupStatus");
    const preview = document.getElementById("backupPreview");
    const confirmButton = document.getElementById("confirmBackupImport");
    pendingBackupImport = null;
    preview.hidden = true;
    confirmButton.disabled = true;
    status.classList.remove("error");
    if (!file) {
      status.textContent = "";
      return;
    }
    status.textContent = "バックアップを検証しています…";
    try {
      pendingBackupImport = await parseBackupFile(file);
      showBackupPreview(pendingBackupImport);
      status.textContent = "内容を確認してから復元を実行してください。";
    } catch (error) {
      console.error("Backup validation failed", error);
      status.textContent = `読み込みに失敗しました: ${error.message}`;
      status.classList.add("error");
    }
  });
  document.getElementById("confirmBackupImport").addEventListener("click", () => {
    restoreBackup({ renderAll, resetForm });
  });
}
