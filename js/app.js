import { db } from "./database.js";
import {
  getVariableCategories,
  initializeCategoryManager,
  loadVariableCategories,
  updateCategoryOptions
} from "./categories.js";
import { initializeBackupMenu } from "./backup.js";
import { initializeFixedCosts, renderFixed } from "./fixed-costs.js";
import { initializeTransactions, renderTransactions, resetTransactionForm } from "./transactions.js";
import { renderCharts, renderSummary, renderVariable } from "./analytics.js";
import { currentMonth, shiftMonth, today } from "./utils.js";

const monthPicker = document.getElementById("monthPicker");
const dateInput = document.getElementById("date");
const backupMenu = document.getElementById("backupMenu");
const backupMenuToggle = document.getElementById("backupMenuToggle");

async function renderAll() {
  const month = monthPicker.value;
  await renderTransactions(month);
  await renderVariable(month);
  await renderFixed(month);
  await renderSummary(month);
  await renderCharts(month);
}

function setBackupMenuOpen(isOpen) {
  backupMenu.hidden = !isOpen;
  backupMenuToggle.setAttribute("aria-expanded", String(isOpen));
}

initializeTransactions({ renderAll });
initializeFixedCosts({
  getMonth: () => monthPicker.value,
  renderSummary: () => renderSummary(monthPicker.value)
});
initializeCategoryManager({ renderAll, setBackupMenuOpen });
initializeBackupMenu({ renderAll, resetForm: resetTransactionForm });

document.getElementById("previousMonthButton").addEventListener("click", () => {
  monthPicker.value = shiftMonth(monthPicker.value || currentMonth(), -1);
  renderAll();
});
document.getElementById("nextMonthButton").addEventListener("click", () => {
  monthPicker.value = shiftMonth(monthPicker.value || currentMonth(), 1);
  renderAll();
});
monthPicker.addEventListener("change", renderAll);

document.querySelectorAll("nav button").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("nav button").forEach(item => item.classList.remove("active"));
    document.querySelectorAll(".view").forEach(view => view.classList.remove("active"));
    button.classList.add("active");
    document.getElementById(`view-${button.dataset.view}`).classList.add("active");
  });
});

document.getElementById("showUsage").addEventListener("click", () => {
  setBackupMenuOpen(false);
  document.getElementById("usageDialog").showModal();
});
document.getElementById("closeUsageDialog").addEventListener("click", () => {
  document.getElementById("usageDialog").close();
});

backupMenuToggle.addEventListener("click", () => {
  setBackupMenuOpen(backupMenu.hidden);
});
document.addEventListener("click", event => {
  if (event.target instanceof Element && event.target.closest("a[download]")) return;
  if (!backupMenu.hidden && !backupMenu.contains(event.target) && !backupMenuToggle.contains(event.target)) {
    setBackupMenuOpen(false);
  }
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !backupMenu.hidden) {
    setBackupMenuOpen(false);
    backupMenuToggle.focus();
  }
});

monthPicker.value = currentMonth();
dateInput.value = today();
db.open().then(async () => {
  await loadVariableCategories();
  const variableCategories = getVariableCategories();
  updateCategoryOptions("variable", variableCategories.includes("食費") ? "食費" : variableCategories[0]);
  await renderAll();
}).catch(error => {
  window.alert(`データベースを開けませんでした: ${error.message}`);
});

if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(error => {
      console.error("Service worker registration failed", error);
    });
  });
}
