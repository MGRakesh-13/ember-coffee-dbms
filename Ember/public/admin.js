'use strict';

const $ = selector => document.querySelector(selector);
const icons = {
  coffee: '<path d="M3 8h14v5a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zm14 1h2a2 2 0 0 1 0 4h-2M2 22h17M7 2v3m4-3v3m4-3v3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  receipt: '<path d="M5 3l2 2 2-2 3 2 3-2 2 2 2-2v18l-2-2-2 2-3-2-3 2-2-2-2 2zm4 6h6m-6 4h6"/>',
  box: '<path d="m12 3 9 4.5v9L12 21l-9-4.5v-9zm-9 4.5 9 4.5 9-4.5M12 12v9M7.5 5.25l9 4.5"/>',
  register: '<path d="M4 11h16l2 5v4H2v-4zm-2 5h20M6 11V5h9v6m2 7h2"/>',
  store: '<path d="m3 9 2-5h14l2 5M3 9h18v3a2 2 0 0 1-4 0 2 2 0 0 1-5 0 2 2 0 0 1-5 0 2 2 0 0 1-4 0zm2 5v6h14v-6m-9 6v-4h4v4"/>',
  out: '<path d="M13 5h6v6m0-6-8 8m-2-8H5v14h14v-4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  refresh: '<path d="M20 10a8 8 0 1 0-2 8m2-13v5h-5"/>',
  wallet: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M21 10h-7a2 2 0 0 0 0 4h7m-6-2h.01"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-14a3 3 0 0 1 0 6m4 8v-2a4 4 0 0 0-2-3.5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>'
};

for (const element of document.querySelectorAll('[data-icon]')) {
  element.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[element.dataset.icon] + '</svg>';
}

const productImages = ['cappuccino', 'latte', 'espresso', 'americano', 'flatwhite', 'mocha', 'icedlatte', 'coldbrew', 'icedmocha', 'croissant', 'cookie', 'muffin'];
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const formatMoney = amount => money.format(amount);
const formatNumber = amount => amount.toLocaleString('en-IN');
const dateShort = new Intl.DateTimeFormat('en-IN', { month: 'short', day: 'numeric' });
const dateTime = new Intl.DateTimeFormat('en-IN', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dateLong = new Intl.DateTimeFormat('en-IN', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
function formatOrderDate(value) {
  const date = new Date(String(value).replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? '—' : dateTime.format(date);
}
const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[char]);
const image = key => '<img class="thumbnail" loading="lazy" alt="" src="/assets/' + (productImages.includes(key) ? key : 'cappuccino') + '.webp">';
const empty = message => '<p class="empty">' + html(message) + '</p>';
const stock = quantity => {
  const style = quantity === 0 ? 'sold' : quantity <= 5 ? 'low' : '';
  const label = quantity === 0 ? 'Sold out' : quantity + ' in stock';
  return '<span class="tag ' + style + '">' + label + '</span>';
};
const statusTag = status => '<span class="tag ' + html(status.toLowerCase()) + '">' + html(status) + '</span>';

const state = { orders: [], products: [], categories: [] };
const pages = { overview: 'Shop overview', orders: 'Orders', inventory: 'Inventory', employees: 'Employees' };
const dialog = $('#editor');
const dialogBody = $('#dialog-body');
$('#today').textContent = dateLong.format();

async function request(path, method = 'GET', body, background = false) {
  const headers = new Headers();
  if (body) headers.set('Content-Type', 'application/json');
  if (background) headers.set('X-Ember-Background', '1');
  const response = await fetch('/api/' + path, { method, headers, cache: 'no-store', body: body && JSON.stringify(body) });
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) redirectStaffLogin();
    throw new Error(result.error || 'Request failed. Please try again.');
  }
  return result;
}

function redirectStaffLogin() {
  document.body.hidden = true;
  location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.hash));
}

function showPage() {
  const hash = location.hash.slice(1);
  const page = Object.hasOwn(pages, hash) ? hash : 'overview';
  for (const name of Object.keys(pages)) {
    $('#' + name).hidden = name !== page;
    const link = document.querySelector('[data-page="' + name + '"]');
    if (name === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('#page-title').textContent = pages[page];
  if (Object.hasOwn(pages, hash)) requestAnimationFrame(() => window.scrollTo(0, 0));
}

function alertIn(element, message = '') {
  element.textContent = message;
  element.hidden = !message;
}

let toastTimer;
function notify(message) {
  clearTimeout(toastTimer);
  alertIn($('#toast'), message);
  toastTimer = setTimeout(() => alertIn($('#toast')), 3300);
}

let loadVersion = 0;
let dashboardSnapshot;
let updating = false;
async function reload(background = false) {
  const refresh = $('#refresh');
  if (background && (refresh.disabled || updating)) return false;
  const version = ++loadVersion;
  refresh.disabled = true;
  if (!background) {
    $('#status').textContent = 'Loading shop data';
    alertIn($('#load-error'));
  }
  try {
    const read = pathname => request(pathname, 'GET', undefined, background);
    const [dashboard, orderData, menu] = await Promise.all([read('dashboard'), read('orders'), read('menu')]);
    if (version !== loadVersion) return false;
    const dashboardChanged = JSON.stringify(dashboard) !== dashboardSnapshot;
    const ordersChanged = JSON.stringify(orderData.orders) !== JSON.stringify(state.orders);
    const menuChanged = JSON.stringify(menu.products) !== JSON.stringify(state.products);
    if (!background || dashboardChanged) {
      dashboardSnapshot = JSON.stringify(dashboard);
      renderDashboard(dashboard);
    }
    if (!background || ordersChanged) {
      state.orders = orderData.orders;
      renderOrders();
    }
    state.categories = menu.categories;
    if (!background || menuChanged) {
      state.products = menu.products;
      renderInventory();
    }
    if (!background) $('#status').textContent = 'Shop data loaded';
  } catch (error) {
    if (!background && version === loadVersion) {
      alertIn($('#load-error'), 'Shop data could not be refreshed. ' + error.message);
      $('#status').textContent = '';
    }
    return false;
  } finally {
    if (version === loadVersion) refresh.disabled = false;
  }
}

function renderDashboard(dashboard) {
  $('#sales-total').textContent = formatMoney(dashboard.sales);
  $('#order-count').textContent = formatNumber(dashboard.orders);
  $('#customer-count').textContent = formatNumber(dashboard.customers);
  renderChart(dashboard.days);
  $('#bestsellers').innerHTML = dashboard.top.map(product => '<li class="product-tile">' + image(product.image) + '<div><b>' + html(product.name) + '</b><small>Units sold</small></div><strong>' + formatNumber(product.quantity) + '</strong></li>').join('') || '<li class="empty">No completed sales in this period.</li>';
  $('#low-stock').innerHTML = dashboard.low.map(product => '<li><b>' + html(product.name) + '</b>' + stock(product.stock) + '</li>').join('') || '<li>All menu items have sufficient stock.</li>';
}

function renderChart(days) {
  const chart = $('#chart');
  if (!days.length) {
    chart.innerHTML = empty('No dates to display.');
    return;
  }
  const width = 600;
  const height = 200;
  const peak = Math.max(100, ...days.map(day => day.sales));
  const magnitude = 10 ** Math.floor(Math.log10(peak / 4));
  const step = Math.ceil(peak / 4 / magnitude) * magnitude;
  const points = days.map((day, index) => ({
    x: (index / (days.length - 1 || 1)) * width,
    y: height - (day.sales / (4 * step)) * height,
    label: dateShort.format(new Date(day.date + 'T12:00:00')),
    sales: day.sales
  }));

  let line = 'M ' + points[0].x + ' ' + points[0].y;
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1];
    const next = points[index];
    const mid = (previous.x + next.x) / 2;
    line += ' C ' + mid + ' ' + previous.y + ' ' + mid + ' ' + next.y + ' ' + next.x + ' ' + next.y;
  }
  const area = line + ' L ' + points.at(-1).x + ' ' + height + ' L 0 ' + height + ' Z';
  const ticks = Array.from({ length: 5 }, (_, index) => 4 - index);
  const compactMoney = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 });
  chart.innerHTML = '<div class="chart-body"><div class="chart-axis" aria-hidden="true">' + ticks.map(tick => '<span>' + compactMoney.format(tick * step) + '</span>').join('') + '</div><div class="chart-plot"><svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="sales-fill" x2="0" y2="1"><stop stop-color="#c27d59" stop-opacity=".39"/><stop offset="1" stop-color="#f7e3d7" stop-opacity=".21"/></linearGradient></defs>' +
    ticks.map(tick => '<path d="M0 ' + ((4 - tick) * 50) + ' H600" stroke="#ead9cf" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>').join('') +
    '<path class="chart-area" d="' + area + '" fill="url(#sales-fill)"/><path class="chart-line" pathLength="1" d="' + line + '" stroke="#ab5334" stroke-width="2.4" fill="none" vector-effect="non-scaling-stroke"/></svg>' +
    points.map((point, index) => '<button type="button" class="chart-point" data-point="' + index + '" aria-label="' + html(point.label + ', ' + formatMoney(point.sales)) + '" aria-pressed="false" style="left:' + (100 * point.x / width) + '%;top:' + (100 * point.y / height) + '%"></button>').join('') +
    '<span class="chart-tooltip" aria-hidden="true" hidden></span></div><div class="chart-days" aria-hidden="true">' + points.map(point => '<span>' + html(point.label) + '</span>').join('') + '</div></div>';

  const plot = chart.querySelector('.chart-plot');
  const tooltip = chart.querySelector('.chart-tooltip');
  let selected;
  function showPoint(button) {
    tooltip.hidden = !button;
    if (!button) return;
    const point = points[button.dataset.point];
    tooltip.textContent = point.label + ' · ' + formatMoney(point.sales);
    const desiredX = point.x / width * plot.clientWidth;
    const padding = tooltip.offsetWidth / 2;
    tooltip.style.left = Math.min(plot.clientWidth - padding, Math.max(padding, desiredX)) + 'px';
    tooltip.style.top = Math.max(41, point.y / height * plot.clientHeight) + 'px';
  }
  for (const button of chart.querySelectorAll('.chart-point')) {
    button.addEventListener('pointerenter', () => showPoint(button));
    button.addEventListener('pointerleave', () => showPoint(selected));
    button.addEventListener('focus', () => showPoint(button));
    button.addEventListener('blur', () => showPoint(selected));
    button.addEventListener('click', () => {
      selected?.setAttribute('aria-pressed', 'false');
      selected = selected === button ? undefined : button;
      selected?.setAttribute('aria-pressed', 'true');
      showPoint(selected);
    });
  }
}

function table(headings, rows, emptyMessage) {
  if (!rows.length) return empty(emptyMessage);
  return '<table><thead><tr>' + headings.map(heading => '<th scope="col">' + html(heading) + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
}

function renderOrders() {
  const query = $('#order-search').value.trim().toLowerCase();
  const status = $('#order-status').value;
  const matching = state.orders.filter(order => (!status || status === order.status) && (!query || [order.id, '#' + order.id, order.customer, order.phone].some(value => String(value ?? '').toLowerCase().includes(query))));
  const headings = ['Order', 'Customer', 'Date & time', 'Service', 'Total', 'Status', 'Action'];
  const row = order => '<tr><td><b>#' + order.id + '</b></td><td>' + html(order.customer || 'Walk-in') + '</td><td>' + html(formatOrderDate(order.created_at)) + '</td><td>' + html(order.table_no ? 'Table ' + order.table_no : 'Takeaway') + '</td><td><b>' + formatMoney(order.total) + '</b></td><td>' + statusTag(order.status) + '</td><td><button class="button secondary small" type="button" data-order="' + order.id + '" aria-label="View order ' + order.id + '">View</button></td></tr>';
  $('#recent-orders').innerHTML = table(headings, state.orders.slice(0, 5).map(row), 'No orders yet.');
  $('#all-orders').innerHTML = table(headings, matching.map(row), 'No orders match your search.');
}

function renderInventory() {
  const query = $('#product-search').value.trim().toLowerCase();
  const matching = state.products.filter(product => [product.name, product.category, product.description].some(value => String(value ?? '').toLowerCase().includes(query)));
  $('#product-table').innerHTML = table(['Product', 'Category', 'Price', 'Stock', 'Action'], matching.map(product => (
    '<tr><td><div class="with-photo">' + image(product.image) + '<b>' + html(product.name) + '</b></div></td><td>' + html(product.category) + '</td><td>' + formatMoney(product.price) + '</td><td>' + stock(product.stock) + '</td><td><button class="button secondary small" type="button" data-product="' + product.id + '" aria-label="Edit ' + html(product.name) + '">Edit</button></td></tr>'
  )), 'No products match your search.');
}

function showDialog(title, body) {
  $('#dialog-title').textContent = title;
  dialogBody.innerHTML = body;
  alertIn($('#dialog-error'));
  if (!dialog.open) dialog.showModal();
}

function showProduct(product) {
  if (!state.categories.length) {
    notify('Menu categories are unavailable. Refresh shop data and try again.');
    return;
  }
  showDialog(product ? 'Edit product' : 'Add product', '<form id="product-form">' +
    '<label class="form-field">Name<input name="name" required maxlength="80" value="' + html(product?.name) + '"></label>' +
    '<label class="form-field">Description<textarea name="description" required rows="2" maxlength="240">' + html(product?.description) + '</textarea></label>' +
    '<div class="form-grid"><label class="form-field">Category<select name="category_id">' +
    state.categories.map(category => '<option value="' + category.id + '"' + (product?.category_id === category.id ? ' selected' : '') + '>' + html(category.name) + '</option>').join('') + '</select></label>' +
    '<label class="form-field">Photo<select name="image">' + productImages.map(key => '<option value="' + key + '"' + (product?.image === key ? ' selected' : '') + '>' + key + '</option>').join('') + '</select></label></div>' +
    '<div class="form-grid"><label class="form-field">Price (₹)<input name="price" type="number" required min="1" step="1" value="' + html(product?.price) + '"></label>' +
    '<label class="form-field">Units in stock<input name="stock" type="number" required min="0" step="1" value="' + html(product?.stock ?? 0) + '"></label></div>' +
    '<div class="actions">' + (product ? '<button class="button danger" type="button" id="delete-product">Delete</button>' : '') +
    '<button class="button primary" type="submit">Save product</button></div></form>');
  $('#product-form').addEventListener('submit', event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    for (const key of ['category_id', 'price', 'stock']) fields[key] = Number(fields[key]);
    if (product) fields.expected_stock = product.stock;
    mutate(() => request(product ? 'products/' + product.id : 'products', product ? 'PUT' : 'POST', fields), 'Product saved.', !product);
  });
  $('#delete-product')?.addEventListener('click', () => confirmAction(
    'Delete product', 'Delete ' + product.name + ' from the menu? Products already used in orders are protected.',
    'Delete product', () => showProduct(product),
    () => request('products/' + product.id, 'DELETE'), 'Product deleted.'
  ));
}

function showOrder(order) {
  showDialog('Order #' + order.id, '<div class="order-summary">' + statusTag(order.status) +
    '<p>' + html(order.customer || 'Walk-in') + ' · ' + html(order.table_no ? 'Table ' + order.table_no : 'Takeaway') + ' · ' + html(formatOrderDate(order.created_at)) + '</p>' +
    (order.phone ? '<p>Phone ' + html(order.phone) + '</p>' : '') + '</div><ul class="order-lines">' +
    order.items.map(item => '<li><span>' + html(item.name) + ' × ' + item.quantity + '</span><b>' + formatMoney(item.quantity * item.price) + '</b></li>').join('') +
    '</ul><div class="order-total"><span>Total</span><span>' + formatMoney(order.total) + '</span></div>' +
    (order.status === 'Pending' ? '<form id="complete-order"><label class="form-field">Payment method<select name="method"><option>Cash</option><option>Card</option><option>UPI</option></select></label><p class="order-summary">This records a simulated payment.</p><div class="actions"><button type="button" class="button danger" id="cancel-order">Cancel order</button><button class="button primary" type="submit">Complete order</button></div></form>' :
      (order.status === 'Completed' ? '<p class="order-summary">Paid via ' + html(order.method) + '</p>' : '<p class="order-summary">Cancelled. Item quantities were returned to stock.</p>')));
  $('#complete-order')?.addEventListener('submit', event => {
    event.preventDefault();
    const method = new FormData(event.currentTarget).get('method');
    confirmAction('Complete order #' + order.id, 'Record ' + formatMoney(order.total) + ' as paid by ' + method + '?',
      'Confirm payment', () => showOrder(order), () => request('orders/' + order.id, 'PATCH', { method }), 'Order completed.', false);
  });
  $('#cancel-order')?.addEventListener('click', () => confirmAction(
    'Cancel order #' + order.id, 'Cancel this order and return its items to stock?',
    'Confirm cancellation', () => showOrder(order),
    () => request('orders/' + order.id, 'PATCH', { status: 'Cancelled' }), 'Order cancelled.'
  ));
}

function confirmAction(title, description, action, goBack, operation, success, danger = true) {
  showDialog(title, '<p>' + html(description) + '</p><div class="actions"><button type="button" class="button secondary" id="dialog-back">Go back</button><button type="button" class="button ' + (danger ? 'danger' : 'primary') + '" id="dialog-confirm">' + html(action) + '</button></div>');
  $('#dialog-back').addEventListener('click', goBack);
  $('#dialog-confirm').addEventListener('click', () => mutate(operation, success));
  $('#dialog-back').focus();
}

async function mutate(operation, success, creatingProduct = false) {
  if (updating) return;
  updating = true;
  const buttons = [...dialog.querySelectorAll('button')];
  buttons.forEach(button => { button.disabled = true; });
  alertIn($('#dialog-error'));
  try {
    const saved = await operation();
    // Notify other tabs only after the server has committed the change.
    try { localStorage.setItem('ember.menu.changed', String(Date.now())); } catch {}
    if (creatingProduct) $('#product-search').value = '';
    dialog.close();
    await reload();
    if (creatingProduct) {
      const edit = document.querySelector('[data-product="' + saved.id + '"]');
      edit?.focus({ preventScroll: true });
      edit?.scrollIntoView({ block: 'nearest' });
    }
    notify(success);
  } catch (error) {
    alertIn($('#dialog-error'), error.message);
  } finally {
    updating = false;
    buttons.forEach(button => { button.disabled = false; });
  }
}

document.addEventListener('click', event => {
  const sectionLink = event.target.closest('.sidebar a[data-page]');
  if (sectionLink && sectionLink.hash === location.hash &&
      !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    window.scrollTo(0, 0);
  }
  const orderButton = event.target.closest('[data-order]');
  const productButton = event.target.closest('[data-product]');
  if (orderButton) showOrder(state.orders.find(order => order.id === Number(orderButton.dataset.order)));
  if (productButton) showProduct(state.products.find(product => product.id === Number(productButton.dataset.product)));
  if (event.target.closest('[data-close]')) dialog.close();
});

dialog.addEventListener('cancel', event => {
  if (dialog.querySelector('[data-close]').disabled) event.preventDefault();
});

window.addEventListener('hashchange', showPage);
window.addEventListener('storage', event => {
  if (event.key === 'ember.menu.changed') reload(true);
});
$('#refresh').addEventListener('click', () => reload());
$('#new-product').addEventListener('click', () => showProduct());
$('#order-search').addEventListener('input', renderOrders);
$('#order-status').addEventListener('change', renderOrders);
$('#product-search').addEventListener('input', renderInventory);
showPage();
reload();
window.watchShop?.(() => reload(true), data => {
  if (data.pending === null) redirectStaffLogin();
});
