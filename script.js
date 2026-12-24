// Short helper to get an element by id
const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'transactions';

// Read saved data; fall back to an empty list if it is missing or broken
const load = () => {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
};

let transactions = load();
let editingId = null;
let exchange = null; // { code, rate } after a successful fetch

const save = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
  } catch {
    $('error').textContent = 'Could not save. Browser storage is blocked or full.';
  }
};

const money = (value, currency = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(value);

const total = (type) =>
  transactions.filter((t) => t.type === type).reduce((sum, t) => sum + t.amount, 0);

// Create an element with safe text (textContent prevents HTML injection)
const make = (tag, text = '', className = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
};

const renderSummary = () => {
  const income = total('Income');
  const expense = total('Expense');
  const balance = income - expense;
  $('income').textContent = money(income);
  $('expense').textContent = money(expense);
  $('balance').textContent = money(balance);
  $('converted').textContent = exchange
    ? `About ${money(balance * exchange.rate, exchange.code)}`
    : '';
};

const renderList = () => {
  const filter = $('filter').value;
  const shown = transactions
    .filter((t) => filter === 'All' || t.type === filter)
    .sort((a, b) => b.date.localeCompare(a.date));

  $('empty').textContent = shown.length
    ? ''
    : transactions.length
      ? `No ${filter.toLowerCase()} entries yet.`
      : 'No transactions yet. Add your first one using the form.';

  $('list').replaceChildren(...shown.map(({ id, description, amount, type, category, date }) => {
    const item = make('li', '', type.toLowerCase());
    const sign = type === 'Income' ? '+' : '−';
    const edit = make('button', 'Edit');
    const remove = make('button', 'Delete');
    edit.addEventListener('click', () => startEdit(id));
    remove.addEventListener('click', () => deleteTransaction(id));
    item.append(
      make('span', `${description} (${category}, ${date})`, 'info'),
      make('strong', `${sign}${money(amount)}`),
      edit,
      remove
    );
    return item;
  }));
};

// Simple CSS bar chart of expenses per category
const renderChart = () => {
  const totals = transactions
    .filter((t) => t.type === 'Expense')
    .reduce((acc, { category, amount }) => ({ ...acc, [category]: (acc[category] || 0) + amount }), {});
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const max = entries[0]?.[1];

  const rows = entries.flatMap(([category, sum]) => {
    const bar = make('div', '', 'bar');
    bar.style.width = `${(sum / max) * 100}%`;
    return [make('span', `${category}: ${money(sum)}`), bar];
  });
  $('chart').replaceChildren(...(rows.length ? rows : [make('p', 'No expenses to chart yet.')]));
};

const render = () => {
  renderSummary();
  renderList();
  renderChart();
};

// Today's date in local time, as YYYY-MM-DD
const today = () => new Date().toLocaleDateString('en-CA');

const resetForm = () => {
  editingId = null;
  $('form').reset();
  $('date').value = today();
  $('error').textContent = '';
  $('form-title').textContent = 'Add a transaction';
  $('submit-btn').textContent = 'Add transaction';
  $('cancel-btn').hidden = true;
};

// Returns an error message, or an empty string if the data is valid
const validate = ({ description, amount, category, date }) => {
  if (!description) return 'Enter a description.';
  if (!Number.isFinite(amount) || amount <= 0) return 'Enter an amount greater than 0.';
  if (!category) return 'Choose a category.';
  if (!date) return 'Choose a date.';
  return '';
};

const startEdit = (id) => {
  const found = transactions.find((t) => t.id === id);
  ['description', 'amount', 'type', 'category', 'date'].forEach((key) => {
    $(key).value = found[key];
  });
  editingId = id;
  $('error').textContent = '';
  $('form-title').textContent = 'Edit transaction';
  $('submit-btn').textContent = 'Save changes';
  $('cancel-btn').hidden = false;
  $('description').focus();
};

const deleteTransaction = (id) => {
  transactions = transactions.filter((t) => t.id !== id);
  if (editingId === id) resetForm();
  save();
  render();
};

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  const entry = {
    description: $('description').value.trim(),
    amount: Number($('amount').value),
    type: $('type').value,
    category: $('category').value,
    date: $('date').value,
  };
  const message = validate(entry);
  if (message) {
    $('error').textContent = message;
    return;
  }
  transactions = editingId
    ? transactions.map((t) => (t.id === editingId ? { ...entry, id: editingId } : t))
    : [...transactions, { ...entry, id: Date.now().toString() }];
  resetForm();
  save();
  render();
});

$('cancel-btn').addEventListener('click', resetForm);
$('filter').addEventListener('change', renderList);

const exportCsv = () => {
  if (!transactions.length) {
    $('empty').textContent = 'Add a transaction before exporting.';
    return;
  }
  // Quote every value; prefix formula characters so spreadsheets treat them as text
  const quote = (value) => `"${String(value).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const keys = ['date', 'description', 'category', 'type', 'amount'];
  const lines = [keys, ...transactions.map((t) => keys.map((k) => t[k]))];
  const csv = lines.map((row) => row.map(quote).join(',')).join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv' }));
  link.download = 'transactions.csv';
  link.click();
  URL.revokeObjectURL(link.href);
};
$('export-btn').addEventListener('click', exportCsv);

const fetchRate = async () => {
  const code = $('currency').value;
  $('rate-status').textContent = 'Fetching rate…';
  try {
    const response = await fetch('https://open.er-api.com/v6/latest/INR');
    if (!response.ok) throw new Error('Request failed');
    const { rates } = await response.json();
    if (!rates?.[code]) throw new Error('Rate missing');
    exchange = { code, rate: rates[code] };
    $('rate-status').textContent = `1 INR = ${exchange.rate} ${code}`;
  } catch {
    exchange = null;
    $('rate-status').textContent = 'Could not get the rate. Check your connection and try again.';
  }
  renderSummary();
};
$('rate-btn').addEventListener('click', fetchRate);

const setTheme = (dark) => {
  document.documentElement.classList.toggle('dark', dark);
  $('theme-btn').textContent = dark ? 'Light mode' : 'Dark mode';
};
$('theme-btn').addEventListener('click', () => {
  const dark = !document.documentElement.classList.contains('dark');
  setTheme(dark);
  try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* not essential */ }
});
try { setTheme(localStorage.getItem('theme') === 'dark'); } catch { setTheme(false); }

resetForm();
render();
