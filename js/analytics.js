import { db, getMonthTransactions } from "./database.js";
import { chartColors } from "./constants.js";
import { getVariableCategories } from "./categories.js";
import {
  currentMonth,
  formatNumber,
  previousMonth,
  renderMonthComparison,
  today,
  escapeHtml
} from "./utils.js";

let categoryChart;
let monthlyChart;

async function renderAnalysisComment(month, transactions, monthlyAverage) {
  const comment = document.getElementById("analysisComment");
  const isCurrentMonth = month === currentMonth();
  const dayLimit = isCurrentMonth ? Number(today().slice(8, 10)) : 31;
  const variableRows = transactions.filter(row =>
    row.type === "variable" && Number(row.date.slice(8, 10)) <= dayLimit
  );
  const total = variableRows.reduce((sum, row) => sum + Number(row.amount), 0);

  if (!variableRows.length || total === 0) {
    comment.textContent = "支出の記録がまだ少ないため、比較はこれからです。記録がたまると、自分に合った節約ポイントが見つかります。";
    return;
  }

  let referenceTotal;
  let referenceLabel;
  if (isCurrentMonth) {
    const previousRows = await getMonthTransactions(previousMonth(month));
    if (!previousRows.length) {
      comment.textContent = "支出の記録がまだ少ないため、比較はこれからです。記録がたまると、自分に合った節約ポイントが見つかります。";
      return;
    }
    const [year, monthNumber] = month.split("-").map(Number);
    const previousMonthDayLimit = Math.min(dayLimit, new Date(year, monthNumber - 1, 0).getDate());
    referenceTotal = previousRows
      .filter(row => row.type === "variable" && Number(row.date.slice(8, 10)) <= previousMonthDayLimit)
      .reduce((sum, row) => sum + Number(row.amount), 0);
    referenceLabel = "前月の同じ日まで";
  } else {
    referenceTotal = monthlyAverage;
    referenceLabel = "表示中12か月の平均";
  }

  const variableCategories = getVariableCategories();
  const categoryTotals = Object.fromEntries(variableCategories.map(category => [category, 0]));
  variableRows.forEach(row => {
    const category = Object.prototype.hasOwnProperty.call(categoryTotals, row.category)
      ? row.category
      : "その他";
    categoryTotals[category] += Number(row.amount);
  });
  const [topCategory] = Object.entries(categoryTotals).sort((a, b) =>
    b[1] - a[1] || variableCategories.indexOf(a[0]) - variableCategories.indexOf(b[0])
  )[0];
  const difference = total - referenceTotal;
  const threshold = Math.max(100, referenceTotal * 0.05);
  const periodLabel = isCurrentMonth ? "今月" : `${Number(month.slice(5, 7))}月`;

  if (difference < -threshold) {
    comment.textContent = `${periodLabel}の変動費は${referenceLabel}より${formatNumber(Math.round(Math.abs(difference)))}円少なめです。いいペースです。無理のない範囲で続けましょう。`;
  } else if (difference > threshold) {
    comment.textContent = `${periodLabel}の変動費は${referenceLabel}より${formatNumber(Math.round(difference))}円多めです。使いすぎと決めつけず、「${topCategory}」の内訳を見てみるのもよさそうです。`;
  } else {
    comment.textContent = `${periodLabel}の変動費は${referenceLabel}とほぼ同じです。「${topCategory}」が最も多いカテゴリーです。必要な支出なら気にしすぎず、見直せそうなところがあれば少しだけ工夫してみましょう。`;
  }
}

export async function renderVariable(month) {
  const variableCategories = getVariableCategories();
  const rows = await db.transactions
    .where("date").between(`${month}-01`, `${month}-32`)
    .filter(row => row.type === "variable")
    .toArray();
  const totals = Object.fromEntries(variableCategories.map(category => [category, [0, 0, 0, 0, 0]]));
  rows.forEach(row => {
    const category = totals[row.category] ? row.category : "その他";
    const day = Number(row.date.slice(8, 10));
    const week = Math.min(4, Math.floor((day - 1) / 7));
    totals[category][week] += Number(row.amount);
  });
  const weeklyMaxima = Array.from({ length: 5 }, (_, week) =>
    Math.max(...variableCategories.map(category => totals[category][week]))
  );
  const weeklyTotals = Array.from({ length: 5 }, (_, week) =>
    variableCategories.reduce((sum, category) => sum + totals[category][week], 0)
  );
  const monthlyTotal = weeklyTotals.reduce((sum, amount) => sum + amount, 0);
  let html = '<table><thead><tr><th>カテゴリ</th><th>1週</th><th>2週</th><th>3週</th><th>4週</th><th>5週</th><th>計</th></tr></thead><tbody>';
  variableCategories.forEach(category => {
    const sum = totals[category].reduce((a, b) => a + b, 0);
    html += `<tr><td>${escapeHtml(category)}</td>${totals[category].map((value, week) => {
      const isMax = value > 0 && value === weeklyMaxima[week];
      return `<td${isMax ? ' class="weekly-max" title="この週の最高額"' : ""}>${formatNumber(value)}</td>`;
    }).join("")}<td><strong>${formatNumber(sum)}</strong></td></tr>`;
  });
  html += `<tr><th scope="row">合計</th>${weeklyTotals.map(amount => `<td><strong>${formatNumber(amount)}</strong></td>`).join("")}<td><strong>${formatNumber(monthlyTotal)}</strong></td></tr></tbody></table>`;
  document.getElementById("weeklyTable").innerHTML = html;
}

export async function renderSummary(month) {
  const previous = previousMonth(month);
  const [transactions, previousTransactions, fixedRows, previousFixedRows] = await Promise.all([
    getMonthTransactions(month),
    getMonthTransactions(previous),
    db.fixedCosts.where("month").equals(month).toArray(),
    db.fixedCosts.where("month").equals(previous).toArray()
  ]);
  const income = transactions.filter(row => row.type === "income").reduce((sum, row) => sum + Number(row.amount), 0);
  const variable = transactions.filter(row => row.type === "variable").reduce((sum, row) => sum + Number(row.amount), 0);
  const fixed = fixedRows.reduce((sum, row) => sum + Number(row.amount), 0);
  const balance = income - fixed - variable;
  const previousIncome = previousTransactions.filter(row => row.type === "income").reduce((sum, row) => sum + Number(row.amount), 0);
  const previousVariable = previousTransactions.filter(row => row.type === "variable").reduce((sum, row) => sum + Number(row.amount), 0);
  const previousFixed = previousFixedRows.reduce((sum, row) => sum + Number(row.amount), 0);
  const previousBalance = previousIncome - previousFixed - previousVariable;
  document.getElementById("summary").innerHTML = `
    <div class="metric">
      <span>収入</span><strong>${formatNumber(income)}円</strong>
      ${renderMonthComparison(income, previousIncome)}
    </div>
    <div class="metric">
      <span>固定費</span><strong>${formatNumber(fixed)}円</strong>
      ${renderMonthComparison(fixed, previousFixed)}
    </div>
    <div class="metric">
      <span>変動費</span><strong>${formatNumber(variable)}円</strong>
      ${renderMonthComparison(variable, previousVariable)}
    </div>
    <div class="metric balance">
      <span>残高</span><strong>${formatNumber(balance)}円</strong>
      ${renderMonthComparison(balance, previousBalance)}
    </div>
  `;
}

export async function renderCharts(month) {
  const variableCategories = getVariableCategories();
  const transactions = await getMonthTransactions(month);
  const categoryTotals = Object.fromEntries(variableCategories.map(category => [category, 0]));
  transactions.filter(row => row.type === "variable").forEach(row => {
    const category = categoryTotals[row.category] !== undefined ? row.category : "その他";
    categoryTotals[category] += Number(row.amount);
  });
  const categoryEntries = Object.entries(categoryTotals)
    .filter(([, amount]) => amount > 0)
    .sort(([categoryA, amountA], [categoryB, amountB]) =>
      amountB - amountA || variableCategories.indexOf(categoryA) - variableCategories.indexOf(categoryB)
    );
  const categoryLabels = categoryEntries.map(([category]) => category);
  const categoryValues = categoryEntries.map(([, amount]) => amount);
  const categoryColors = categoryEntries.map(([category]) =>
    chartColors[variableCategories.indexOf(category) % chartColors.length]
  );
  if (categoryChart) categoryChart.destroy();
  categoryChart = new window.Chart(document.getElementById("categoryChart"), {
    type: "doughnut",
    data: { labels: categoryLabels, datasets: [{ data: categoryValues, backgroundColor: categoryColors }] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom" },
        tooltip: {
          callbacks: {
            label: context => {
              const total = context.dataset.data.reduce((sum, value) => sum + Number(value || 0), 0);
              const amount = Number(context.parsed || 0);
              const percentage = total ? (amount / total * 100).toFixed(1) : "0.0";
              return `${context.label}: ${formatNumber(amount)}円 (${percentage}%)`;
            }
          }
        }
      }
    }
  });

  const months = [];
  const monthlyCategoryTotals = [];
  for (let index = 11; index >= 0; index -= 1) {
    const date = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 - index, 1);
    const yearMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const rows = await getMonthTransactions(yearMonth);
    const totals = Object.fromEntries(variableCategories.map(category => [category, 0]));
    rows.filter(row => row.type === "variable").forEach(row => {
      const category = totals[row.category] !== undefined ? row.category : "その他";
      totals[category] += Number(row.amount);
    });
    months.push(yearMonth);
    monthlyCategoryTotals.push(totals);
  }
  const monthlyTotals = monthlyCategoryTotals.map(totals =>
    Object.values(totals).reduce((sum, amount) => sum + amount, 0)
  );
  const monthlyAverage = monthlyTotals.reduce((sum, amount) => sum + amount, 0) / monthlyTotals.length;
  const datasets = variableCategories.map((category, index) => ({
    label: category,
    data: monthlyCategoryTotals.map(totals => totals[category]),
    backgroundColor: chartColors[index % chartColors.length],
    stack: "variable-expenses"
  }));
  datasets.push({
    type: "line",
    label: "平均",
    data: months.map(() => monthlyAverage),
    borderColor: "#d98c8c",
    borderWidth: 2,
    borderDash: [6, 4],
    pointRadius: 0,
    pointHoverRadius: 4,
    fill: false
  });
  if (monthlyChart) monthlyChart.destroy();
  monthlyChart = new window.Chart(document.getElementById("monthlyChart"), {
    type: "bar",
    data: { labels: months, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } },
      plugins: {
        legend: { position: "bottom" },
        tooltip: {
          callbacks: {
            footer: items => {
              const monthIndex = items[0].dataIndex;
              return `合計: ${formatNumber(monthlyTotals[monthIndex])}円`;
            }
          }
        }
      }
    }
  });
  await renderAnalysisComment(month, transactions, monthlyAverage);
}
