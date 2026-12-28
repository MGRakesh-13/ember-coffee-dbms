'use strict';

(() => {
  const find = selector => document.querySelector(selector);
  const dialog = find('#payroll-dialog');
  const raiseForm = find('#raise-form');
  const raiseValue = find('#raise-value');
  const raiseType = find('#raise-type');
  const errorPanel = find('#payroll-feedback');
  const raiseError = find('#raise-error');
  const employeeDialog = find('#employee-dialog');
  const employeeForm = find('#employee-form');
  const employeeError = find('#employee-error');
  const addEmployee = find('#new-employee');
  const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });
  const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });
  const stamp = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  let state;
  let editing;
  let employee;
  let pendingRaise;
  let requestId = 0;
  let busy = false;

  const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const salary = paise => inr.format(paise / 100);
  const showingEmployees = () => location.hash === '#employees';

  function feedback(element, message = '') {
    element.textContent = message;
    element.hidden = !message;
  }

  function dateText(value, time = false) {
    const parsed = new Date(time ? String(value).replace(' ', 'T') : value + 'T12:00:00');
    return Number.isNaN(parsed.getTime()) ? '—' : (time ? stamp : date).format(parsed);
  }

  async function call(path = '', body, background = false, method = 'POST') {
    const options = body ? { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {};
    if (background) options.headers = { 'X-Ember-Background': '1' };
    const response = await fetch('/api/payroll' + path, { ...options, cache: 'no-store' });
    const json = await response.json();
    if (!response.ok) {
      const error = new Error(json.error || 'Unable to update payroll.');
      error.status = response.status;
      throw error;
    }
    return json;
  }

  function rows(headings, body, placeholder) {
    if (!body.length) return '<p class="empty">' + safe(placeholder) + '</p>';
    return '<table><thead><tr>' + headings.map(heading => '<th scope="col">' + safe(heading) + '</th>').join('') +
      '</tr></thead><tbody>' + body.join('') + '</tbody></table>';
  }

  function render() {
    if (!state) return;
    const unlocked = state.unlocked;
    addEmployee.disabled = !unlocked;
    find('#employee-count').textContent = unlocked ? state.summary.active_count : '—';
    find('#monthly-payroll').textContent = unlocked ? salary(state.summary.monthly_paise) : '—';
    const employeeHeadings = ['Employee', 'Role', 'Start date'];
    if (unlocked) employeeHeadings.push('Monthly salary', 'Actions');
    find('#employee-table').innerHTML = rows(employeeHeadings, state.employees.map(person => (
      '<tr><td><b>' + safe(person.name) + '</b></td><td>' + safe(person.role) + '</td><td>' + safe(dateText(person.joined_on)) + '</td>' +
      (unlocked && Number.isSafeInteger(person.salary_paise) ? '<td class="pay-amount"><b>' + salary(person.salary_paise) + '</b></td><td><div class="roster-actions">' +
        '<button type="button" class="button secondary small" aria-label="Edit ' + safe(person.name) + '" data-edit="' + person.id + '">Edit</button>' +
        '<button type="button" class="button secondary small" aria-label="Raise salary for ' + safe(person.name) + '" data-raise="' + person.id + '">Raise salary</button>' +
        '<button type="button" class="button danger small" aria-label="Remove ' + safe(person.name) + '" data-remove="' + person.id + '">Remove</button></div></td>' :
        unlocked ? '<td>Unavailable</td><td>—</td>' : '') + '</tr>'
    )), 'There are no employees in the roster.');
    const former = unlocked ? state.former || [] : [];
    find('#former-employees').hidden = !former.length;
    find('#former-count').textContent = former.length;
    find('#former-table').innerHTML = former.length ? rows(['Employee', 'Role', 'Removed', 'Action'], former.map(person =>
      '<tr><td><b>' + safe(person.name) + '</b></td><td>' + safe(person.role) + '</td><td>' +
      safe(dateText(person.archived_at, true)) + '</td><td><button type="button" class="button secondary small" data-restore="' +
      person.id + '" aria-label="Restore ' + safe(person.name) + '">Restore</button></td></tr>'
    )) : '';
    find('#payroll-history').hidden = !unlocked;
    find('#payroll-history-table').innerHTML = unlocked ? rows(['Employee', 'Previous monthly salary', 'New monthly salary', 'Changed'], state.history.map(change => (
      '<tr><td><b>' + safe(change.name) + '</b></td><td class="pay-amount">' + salary(change.old_paise) +
      '</td><td class="pay-amount"><b>' + salary(change.new_paise) + '</b></td><td>' + safe(dateText(change.changed_at, true)) + '</td></tr>'
    )), 'No salary changes recorded.') : '';
  }

  function clearRaise() {
    if (dialog.open) dialog.close();
    employee = null;
    pendingRaise = null;
    find('#raise-employee').textContent = '';
    find('#raise-preview').textContent = '';
    feedback(raiseError);
  }

  function discardPay() {
    requestId += 1;
    clearRaise();
    employeeDialog.close();
    employeeForm.reset();
    if (state) {
      const employees = state.employees.map(({ id, name, role, joined_on }) => ({ id, name, role, joined_on }));
      state = { configured: state.configured, unlocked: false, employees, history: [] };
      render();
    }
  }

  function requireLogin() {
    discardPay();
    location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.hash));
  }

  async function load({ quiet = false, background = false } = {}) {
    const generation = ++requestId;
    try {
      const data = await call('', undefined, background);
      if (generation !== requestId) return false;
      if (!data.unlocked) {
        requireLogin();
        return;
      }
      if (JSON.stringify(state) !== JSON.stringify(data)) {
        state = data;
        render();
      }
      if (!quiet) feedback(errorPanel);
    } catch (error) {
      if (generation !== requestId) return false;
      if ([401, 403].includes(error.status)) {
        requireLogin();
        return;
      }
      if (!background) feedback(errorPanel, 'Payroll could not be refreshed. ' + error.message);
      return false;
    }
  }

  function openEmployeeForm(person = null) {
    if (busy || !state?.unlocked) return;
    editing = person;
    employeeForm.reset();
    feedback(employeeError);
    find('#employee-title').textContent = person ? 'Edit employee' : 'Add employee';
    employeeForm.querySelector('[type=submit]').textContent = person ? 'Save changes' : 'Add employee';
    find('#starting-pay').hidden = Boolean(person);
    employeeForm.elements.salary.disabled = Boolean(person);
    find('#current-pay').hidden = find('#pay-note').hidden = !person;
    find('#current-pay strong').textContent = person ? salary(person.salary_paise) : '';
    const roles = new Set(state.employees.map(person => person.role));
    find('#employee-roles').replaceChildren(...Array.from(roles, role => new Option(role, role)));
    if (person) {
      for (const field of ['name', 'role', 'joined_on']) employeeForm.elements.namedItem(field).value = person[field];
    } else {
      const today = new Date();
      employeeForm.elements.joined_on.value = new Date(today.getTime() - today.getTimezoneOffset() * 60000)
        .toISOString().slice(0, 10);
    }
    employeeDialog.showModal();
  }
  addEmployee.addEventListener('click', () => openEmployeeForm());
  for (const selector of ['#close-employee', '#cancel-employee']) {
    find(selector).addEventListener('click', () => employeeDialog.close());
  }
  employeeDialog.addEventListener('cancel', event => {
    if (busy) event.preventDefault();
  });
  employeeForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !state?.unlocked) return;
    const fields = employeeForm.elements;
    const name = fields.namedItem('name').value.trim();
    const role = fields.role.value.trim();
    if (!name || !role) {
      feedback(employeeError, 'Enter both a full name and a role.');
      return;
    }
    const data = { name, role, joined_on: fields.joined_on.value };
    if (editing) data.expected = editing;
    else data.salary_paise = Math.round(fields.salary.valueAsNumber * 100);
    feedback(employeeError);
    busy = true;
    const controls = employeeDialog.querySelectorAll('button, input');
    controls.forEach(control => { control.disabled = true; });
    try {
      const { id } = editing ? await call('/' + editing.id, data, false, 'PUT') : await call('', data);
      employeeDialog.close();
      employeeForm.reset();
      await load();
      notify(editing ? 'Employee details updated.' : name + ' added to the roster.');
      find('[data-raise="' + id + '"]')?.closest('tr').scrollIntoView({ block: 'nearest' });
    } catch (error) {
      if ([401, 403].includes(error.status)) requireLogin();
      else {
        if (error.status === 409) await load();
        feedback(employeeError, error.message);
      }
    } finally {
      controls.forEach(control => { control.disabled = false; });
      fields.salary.disabled = Boolean(editing);
      busy = false;
    }
  });

  find('#logout').addEventListener('click', async event => {
    if (busy) return;
    const button = event.currentTarget;
    busy = true;
    button.disabled = true;
    try {
      await call('/lock', {});
      discardPay();
      sessionStorage.removeItem('ember.counter.v1');
      location.replace('/');
    } catch (error) {
      if ([401, 403].includes(error.status)) requireLogin();
      else feedback(find('#load-error'), 'Could not log out. ' + error.message);
    } finally {
      button.disabled = false;
      busy = false;
    }
  });

  function raiseDetails() {
    const value = raiseValue.valueAsNumber;
    const type = raiseType.value;
    if (!employee || !raiseForm.checkValidity() || !Number.isFinite(value)) return null;
    const [whole, fraction = ''] = String(value).split('.');
    const hundredths = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    const old = employee.salary_paise;
    const increment = type === 'amount' ? hundredths : (BigInt(old) * hundredths + 5000n) / 10000n;
    return { type, value, expected_paise: old, next: Number(BigInt(old) + increment) };
  }

  function preview() {
    if (!employee) return;
    const draft = pendingRaise || raiseDetails();
    find('#raise-value-label').textContent = raiseType.value === 'amount' ? 'Increase (₹)' : 'Increase (%)';
    find('#raise-preview').innerHTML = '<div><span>Current monthly salary</span><strong>' + salary(employee.salary_paise) +
      '</strong></div><div><span>New monthly salary</span><strong>' + (draft ? salary(draft.next) : '—') + '</strong></div>';
  }

  function reviewMode(reviewing) {
    raiseValue.disabled = reviewing;
    raiseType.disabled = reviewing;
    find('#raise-preset').disabled = reviewing;
    find('#raise-back').hidden = !reviewing;
    find('#confirm-raise').hidden = !reviewing;
    find('#review-raise').hidden = reviewing;
    if (!reviewing) pendingRaise = null;
    preview();
  }

  function confirmMembership(person, restore) {
    const title = restore ? 'Restore employee?' : 'Remove employee?';
    const description = restore
      ? 'Return ' + person.name + ' to the active roster as ' + person.role + ' with their previous salary?'
      : 'Remove ' + person.name + ' (' + person.role + ') from the active roster? Salary history will be kept. You can restore this record under Former employees.';
    const operation = async () => {
      try {
        const path = '/' + person.id + (restore ? '/restore' : '');
        await call(path, { expected: person }, false, restore ? 'POST' : 'DELETE');
        await load();
      } catch (error) {
        if ([401, 403].includes(error.status)) requireLogin();
        if (error.status === 409) await load();
        throw error;
      }
    };
    confirmAction(title, description, restore ? 'Restore employee' : 'Remove employee',
      () => find('#editor').close(), operation, restore ? 'Employee restored.' : 'Employee removed from the roster.', !restore);
  }

  find('#former-table').addEventListener('click', event => {
    const action = event.target.closest('[data-restore]');
    if (!action || busy || !state?.unlocked) return;
    const person = state.former.find(row => String(row.id) === action.dataset.restore);
    if (person) confirmMembership(person, true);
  });
  find('#employee-table').addEventListener('click', event => {
    if (busy || !state?.unlocked) return;
    const button = event.target.closest('[data-edit],[data-remove]');
    if (button) {
      const person = state.employees.find(row => String(row.id) === (button.dataset.edit || button.dataset.remove));
      if (!person) return;
      if (button.dataset.edit) openEmployeeForm(person);
      else confirmMembership(person, false);
      return;
    }
    const action = event.target.closest('[data-raise]');
    if (!action) return;
    employee = state.employees.find(person => String(person.id) === action.dataset.raise);
    if (!employee) return;
    find('#raise-employee').textContent = employee.name + ' · ' + employee.role;
    raiseForm.reset();
    raiseValue.value = '10';
    feedback(raiseError);
    reviewMode(false);
    dialog.showModal();
  });

  find('#raise-preset').addEventListener('click', () => {
    raiseType.value = 'percent';
    raiseValue.value = '10';
    preview();
  });

  raiseForm.addEventListener('input', preview);
  raiseForm.addEventListener('submit', event => {
    event.preventDefault();
    const draft = raiseDetails();
    if (!draft || draft.next <= draft.expected_paise) {
      feedback(raiseError, 'Enter an increase that adds at least one paisa to the monthly salary.');
      return;
    }
    if (draft.next > 1_000_000_000) {
      feedback(raiseError, 'The new salary exceeds the allowed limit of ' + salary(1_000_000_000) + '.');
      return;
    }
    feedback(raiseError);
    pendingRaise = draft;
    reviewMode(true);
    find('#confirm-raise').focus();
  });

  find('#raise-back').addEventListener('click', () => {
    reviewMode(false);
    raiseValue.focus();
  });

  find('#confirm-raise').addEventListener('click', async () => {
    if (busy || !employee || !pendingRaise || !state?.unlocked) return;
    const { type, value, expected_paise } = pendingRaise;
    busy = true;
    find('#confirm-raise').disabled = true;
    find('#raise-back').disabled = true;
    find('#close-raise').disabled = true;
    feedback(raiseError);
    try {
      await call('/' + employee.id + '/raise', { type, value, expected_paise });
      clearRaise();
      await load();
      find('#status').textContent = 'Monthly salary updated.';
    } catch (error) {
      if ([401, 403].includes(error.status)) requireLogin();
      else if (error.status === 409) {
        clearRaise();
        await load();
        feedback(errorPanel, error.message);
      } else feedback(raiseError, error.message);
    } finally {
      find('#confirm-raise').disabled = false;
      find('#raise-back').disabled = false;
      find('#close-raise').disabled = false;
      busy = false;
    }
  });

  find('#close-raise').addEventListener('click', clearRaise);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!busy) clearRaise();
  });
  window.addEventListener('hashchange', () => {
    if (showingEmployees() && !busy) load();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) load({ quiet: true });
  });
  window.addEventListener('pagehide', () => {
    if (state?.unlocked) discardPay();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !busy) load({ quiet: true, background: true });
  });
  find('#refresh').addEventListener('click', () => {
    if (showingEmployees() && !busy) load();
  });
  load();
  window.watchShop?.(() => {
    if (!showingEmployees()) return;
    if (busy) return false;
    return load({ quiet: true, background: true });
  });
})();
