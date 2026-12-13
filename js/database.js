import { defaultVariableCategories } from "./constants.js";

export const db = new window.Dexie("householdBook");

db.version(1).stores({
  transactions: "++id,date,type,category,amount,content",
  fixedCosts: "++id,month,item,amount"
});
db.version(2).stores({
  transactions: "++id,date,type,category,amount,content,&sourceKey",
  fixedCosts: "++id,month,item,amount,&sourceKey"
});
db.version(3).stores({
  transactions: "++id,date,type,category,amount,content,&sourceKey",
  fixedCosts: "++id,month,item,amount,&sourceKey",
  settings: "key"
});

export function getMonthTransactions(month) {
  return db.transactions.where("date").between(`${month}-01`, `${month}-32`).toArray();
}
