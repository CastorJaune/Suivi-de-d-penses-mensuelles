(() => {
  'use strict';

  const STORAGE_KEY = 'mon-budget-data-v1';
  const categories = [
    { id: 'logement', name: 'Logement', icon: '⌂' },
    { id: 'charges', name: 'Charges', icon: '⌁' },
    { id: 'assurances', name: 'Assurances', icon: '◇' },
    { id: 'transport', name: 'Transport / Automobile', icon: '↗' },
    { id: 'alimentation', name: 'Alimentation', icon: '♧' },
    { id: 'abonnements', name: 'Abonnements / Streaming', icon: '▷' },
    { id: 'telephonie', name: 'Téléphonie', icon: '⌕' },
    { id: 'loisirs', name: 'Loisirs / Sorties', icon: '✳' },
    { id: 'shopping', name: 'Shopping', icon: '◇' },
    { id: 'sante', name: 'Santé', icon: '+' },
    { id: 'voyages', name: 'Voyages', icon: '✈' },
    { id: 'impots', name: 'Impôts / Administratif', icon: '▤' },
    { id: 'autres', name: 'Autres', icon: '•' }
  ];
  const frequencyLabels = { monthly: 'mensuelle', quarterly: 'trimestrielle', semiannual: 'semestrielle', annual: 'annuelle' };
  const frequencyDivisors = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };
  const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
  const dateFormatter = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const state = readState();
  let toastTimer;
  let imageDbPromise;
  let expenseImageDraft = [];
  let draftObjectUrls = [];
  let viewerObjectUrls = [];

  const $ = (selector) => document.querySelector(selector);
  const currentMonth = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  };
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const categoryFor = (id) => categories.find((category) => category.id === id) || categories[categories.length - 1];
  const amount = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
  const monthlyTotal = (expense) => amount(expense.amount) / (frequencyDivisors[expense.frequency] || 1);
  const monthlyShare = (expense) => {
    const total = monthlyTotal(expense);
    if (!expense.shared) return { personal: total, shared: 0, mine: total };
    let share = amount(expense.amount) / 2;
    if (expense.shareMode === 'percent' && expense.mySharePercent !== null && expense.mySharePercent !== undefined && expense.mySharePercent !== '') {
      share = amount(expense.amount) * Math.min(Math.max(0, amount(expense.mySharePercent)), 100) / 100;
    } else if (expense.myShare !== null && expense.myShare !== undefined && expense.myShare !== '') {
      share = Math.min(Math.max(0, amount(expense.myShare)), amount(expense.amount));
    }
    return { personal: 0, shared: total * share / (amount(expense.amount) || 1), mine: total * share / (amount(expense.amount) || 1) };
  };

  function imageDatabase() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB indisponible'));
    if (imageDbPromise) return imageDbPromise;
    imageDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('mon-budget-images', 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains('images')) database.createObjectStore('images', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Ouverture du stockage des images impossible'));
    });
    return imageDbPromise;
  }

  async function getStoredImage(id) {
    const database = await imageDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction('images', 'readonly').objectStore('images').get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Lecture de l’image impossible'));
    });
  }

  async function putStoredImage(image, expenseId) {
    const database = await imageDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('images', 'readwrite');
      transaction.objectStore('images').put({ id: image.id, expenseId, fileName: image.fileName, mimeType: image.mimeType, blob: image.blob });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Enregistrement de l’image impossible'));
      transaction.onabort = () => reject(transaction.error || new Error('Enregistrement de l’image annulé'));
    });
  }

  async function deleteStoredImage(id) {
    const database = await imageDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('images', 'readwrite');
      transaction.objectStore('images').delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Suppression de l’image impossible'));
    });
  }

  const actualShareAmount = (expense) => {
    if (!expense.shared) return amount(expense.amount);
    if (expense.shareMode === 'percent' && expense.mySharePercent !== null && expense.mySharePercent !== undefined && expense.mySharePercent !== '') {
      return amount(expense.amount) * Math.min(Math.max(0, amount(expense.mySharePercent)), 100) / 100;
    }
    if (expense.myShare !== null && expense.myShare !== undefined && expense.myShare !== '') {
      return Math.min(Math.max(0, amount(expense.myShare)), amount(expense.amount));
    }
    return amount(expense.amount) / 2;
  };

  function readState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        expenses: Array.isArray(saved.expenses) ? saved.expenses : [],
        incomes: Array.isArray(saved.incomes) ? saved.incomes : []
      };
    } catch (error) {
      return { expenses: [], incomes: [] };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      showToast('Enregistrement impossible sur cet appareil.');
      return false;
    }
  }

  function selectedMonth() {
    return $('#dashboard-month').value || currentMonth();
  }

  function render() {
    renderDashboard();
    renderExpenses();
    renderIncomes();
    renderCalendar();
    renderAnalysis();
  }

  function renderDashboard() {
    const month = selectedMonth();
    const incomes = state.incomes.filter((income) => income.month === month);
    const incomeTotal = incomes.reduce((sum, income) => sum + amount(income.amount), 0);
    let personal = 0;
    let shared = 0;
    const byCategory = new Map();
    state.expenses.forEach((expense) => {
      const parts = monthlyShare(expense);
      personal += parts.personal;
      shared += parts.shared;
      const category = categoryFor(expense.category);
      byCategory.set(category.id, (byCategory.get(category.id) || 0) + parts.mine);
    });
    const expensesTotal = personal + shared;
    const remaining = incomeTotal - expensesTotal;
    $('#income-total').textContent = money.format(incomeTotal);
    $('#income-count').textContent = `${incomes.length} ${incomes.length === 1 ? 'source saisie' : 'sources saisies'}`;
    $('#expense-total').textContent = money.format(expensesTotal);
    $('#expense-count').textContent = `${state.expenses.length} ${state.expenses.length === 1 ? 'dépense récurrente' : 'dépenses récurrentes'}`;
    $('#remaining-value').textContent = money.format(remaining);
    $('#remaining-value').classList.toggle('negative', remaining < 0);
    $('#savings-rate').textContent = incomeTotal > 0
      ? `Capacité d’épargne potentielle : ${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(remaining / incomeTotal * 100)} % des revenus`
      : 'Saisissez vos revenus pour calculer votre capacité d’épargne';
    $('#personal-total').textContent = money.format(personal);
    $('#shared-total').textContent = money.format(shared);
    $('#dashboard-income-list').innerHTML = incomes.length
      ? incomes.map((income) => `<div class="compact-row"><span class="compact-left"><span class="category-emoji">↑</span><span class="compact-name">${escapeHtml(income.name)}</span></span><strong>${money.format(amount(income.amount))}</strong></div>`).join('')
      : '<div class="empty-inline">Aucun revenu saisi pour ce mois.</div>';
    const items = [...byCategory.entries()].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
    const max = items.length ? items[0][1] : 1;
    $('#category-breakdown').innerHTML = items.length
      ? items.map(([id, value]) => {
        const category = categoryFor(id);
        return `<div class="category-row"><span class="category-emoji">${category.icon}</span><div class="category-info"><div class="category-info-top"><span>${escapeHtml(category.name)}</span><strong>${money.format(value)}</strong></div><div class="category-track"><span style="width:${Math.max(3, value / max * 100)}%"></span></div></div><span></span></div>`;
      }).join('')
      : '<div class="empty-inline">Ajoutez une dépense pour voir la répartition.</div>';
  }

  function dueLabel(dateValue) {
    if (!dateValue) return 'Échéance non renseignée';
    const date = new Date(`${dateValue}T12:00:00`);
    if (Number.isNaN(date.getTime())) return 'Échéance non renseignée';
    return `Prochaine échéance : ${dateFormatter.format(date)}`;
  }

  function renderExpenses() {
    const items = [...state.expenses].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    const total = items.reduce((sum, expense) => sum + monthlyShare(expense).mine, 0);
    $('#expense-list-count').textContent = `${items.length} ${items.length === 1 ? 'dépense' : 'dépenses'}`;
    $('#expense-list-monthly').textContent = `${money.format(total)} / mois`;
    $('#expense-list').innerHTML = items.length ? items.map((expense) => {
      const category = categoryFor(expense.category);
      const monthly = monthlyShare(expense);
      const divisor = frequencyDivisors[expense.frequency] || 1;
      const mine = actualShareAmount(expense);
      const imageCount = Array.isArray(expense.imageIds) ? expense.imageIds.length : 0;
      const shareLabel = expense.shared
        ? `${expense.shareMode === 'percent' && expense.mySharePercent !== null && expense.mySharePercent !== undefined && expense.mySharePercent !== '' ? `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(amount(expense.mySharePercent))} %` : (expense.myShare === null || expense.myShare === undefined || expense.myShare === '' ? '50/50' : 'Part personnalisée')} · vous ${money.format(mine)} · conjoint ${money.format(amount(expense.amount) - mine)}`
        : 'Personnelle';
      return `<article class="data-row"><div class="data-main"><span class="category-emoji">${category.icon}</span><div class="data-main-text"><p class="data-title">${escapeHtml(expense.name)}</p><p class="data-subtitle">${escapeHtml(category.name)} · ${frequencyLabels[expense.frequency] || 'mensuelle'} · ${shareLabel}<br>${dueLabel(expense.dueDate)}${expense.note ? ` · ${escapeHtml(expense.note)}` : ''}</p></div></div><div class="data-amount"><strong>${money.format(amount(expense.amount))}</strong><small>${money.format(amount(expense.amount) / divisor)} / mois total · ${money.format(monthly.mine)} pour vous</small></div><div class="row-actions">${imageCount ? `<button class="icon-button image-list-button" data-view-images="${escapeHtml(expense.id)}" aria-label="Voir ${imageCount} image${imageCount === 1 ? '' : 's'} pour ${escapeHtml(expense.name)}">▧<small>${imageCount}</small></button>` : ''}<button class="icon-button" data-edit-expense="${escapeHtml(expense.id)}" aria-label="Modifier ${escapeHtml(expense.name)}">✎</button><button class="icon-button" data-delete-expense="${escapeHtml(expense.id)}" aria-label="Supprimer ${escapeHtml(expense.name)}">×</button></div></article>`;
    }).join('') : emptyState('↘', 'Aucune dépense pour le moment', 'Ajoutez vos dépenses récurrentes pour construire votre budget.');
  }

  function renderIncomes() {
    const month = $('#income-month').value || currentMonth();
    const items = state.incomes.filter((income) => income.month === month).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    const total = items.reduce((sum, income) => sum + amount(income.amount), 0);
    $('#income-list-count').textContent = `${items.length} ${items.length === 1 ? 'source' : 'sources'}`;
    $('#income-list-total').textContent = money.format(total);
    $('#income-list').innerHTML = items.length ? items.map((income) => `<article class="data-row"><div class="data-main"><span class="category-emoji income-icon">↑</span><div class="data-main-text"><p class="data-title">${escapeHtml(income.name)}</p><p class="data-subtitle">Revenu saisi pour ${monthLabel(month)}${income.note ? ` · ${escapeHtml(income.note)}` : ''}</p></div></div><div class="data-amount"><strong>${money.format(amount(income.amount))}</strong><small>ce mois</small></div><div class="row-actions"><button class="icon-button" data-edit-income="${escapeHtml(income.id)}" aria-label="Modifier ${escapeHtml(income.name)}">✎</button><button class="icon-button" data-delete-income="${escapeHtml(income.id)}" aria-label="Supprimer ${escapeHtml(income.name)}">×</button></div></article>`).join('') : emptyState('↗', 'Aucun revenu saisi pour ce mois', 'Saisissez votre salaire et les autres revenus reçus ce mois-ci.');
  }

  function monthLabel(month) {
    const date = new Date(`${month}-01T12:00:00`);
    return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(date);
  }

  function analysisMonths(count = 6) {
    const now = new Date();
    const months = [];
    for (let offset = count - 1; offset >= 0; offset -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth() - offset, 1, 12);
      months.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
    }
    return months;
  }

  function renderAnalysis() {
    const palette = ['#367653', '#719c70', '#a8bd87', '#d2ad67', '#d9885e', '#b96b5d', '#a47a9d', '#798fb0', '#5d9c9b', '#92a7a1', '#c2a8d1', '#bb8d63', '#9da37c'];
    const categoryTotals = new Map();
    let personal = 0;
    let shared = 0;
    state.expenses.forEach((expense) => {
      const parts = monthlyShare(expense);
      personal += parts.personal;
      shared += parts.shared;
      categoryTotals.set(expense.category, (categoryTotals.get(expense.category) || 0) + parts.mine);
    });
    const expensesTotal = personal + shared;
    $('#analysis-expense-total').textContent = money.format(expensesTotal);
    const categoriesUsed = [...categoryTotals.entries()].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
    if (categoriesUsed.length) {
      let start = 0;
      const segments = categoriesUsed.map(([id, value], index) => {
        const end = start + value / expensesTotal * 100;
        const segment = `${palette[index % palette.length]} ${start.toFixed(2)}% ${end.toFixed(2)}%`;
        start = end;
        return segment;
      });
      $('#analysis-donut').style.background = `conic-gradient(${segments.join(', ')})`;
      $('#analysis-category-legend').innerHTML = categoriesUsed.map(([id, value], index) => {
        const category = categoryFor(id);
        const percent = value / expensesTotal * 100;
        return `<div class="analysis-legend-row"><span class="analysis-legend-color" style="background:${palette[index % palette.length]}"></span><span class="analysis-legend-name">${escapeHtml(category.name)}</span><strong>${money.format(value)}</strong><small>${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(percent)} %</small></div>`;
      }).join('');
    } else {
      $('#analysis-donut').style.background = 'conic-gradient(#e9ede8 0 100%)';
      $('#analysis-category-legend').innerHTML = '<div class="empty-inline">Ajoutez des dépenses pour voir la répartition.</div>';
    }

    const monthlyExpenses = expensesTotal;
    const months = analysisMonths();
    const monthlyData = months.map((month) => ({
      month,
      income: state.incomes.filter((income) => income.month === month).reduce((sum, income) => sum + amount(income.amount), 0),
      expenses: monthlyExpenses
    })).map((entry) => ({ ...entry, remaining: entry.income - entry.expenses }));
    const maxFlow = Math.max(1, ...monthlyData.flatMap((entry) => [entry.income, entry.expenses]));
    $('#monthly-flow-chart').innerHTML = monthlyData.map((entry) => {
      const incomeHeight = entry.income ? Math.max(3, entry.income / maxFlow * 100) : 0;
      const expenseHeight = entry.expenses ? Math.max(3, entry.expenses / maxFlow * 100) : 0;
      const shortMonth = new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(new Date(`${entry.month}-01T12:00:00`)).replace('.', '');
      return `<div class="flow-month"><div class="flow-bars"><span class="flow-bar income-bar" style="height:${incomeHeight}%" title="Revenus : ${money.format(entry.income)}"></span><span class="flow-bar expense-bar" style="height:${expenseHeight}%" title="Dépenses : ${money.format(entry.expenses)}"></span></div><small>${shortMonth}</small></div>`;
    }).join('');

    const values = monthlyData.map((entry) => entry.remaining);
    const minimum = Math.min(0, ...values);
    const maximum = Math.max(0, ...values);
    const range = maximum - minimum || 1;
    const points = values.map((value, index) => {
      const x = 26 + index * 108;
      const y = 144 - (value - minimum) / range * 118;
      return { x, y, value };
    });
    const zeroY = 144 - (0 - minimum) / range * 118;
    const pointString = points.map((point) => `${point.x},${point.y}`).join(' ');
    const savingsLabels = monthlyData.map((entry) => {
      const shortMonth = new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(new Date(`${entry.month}-01T12:00:00`)).replace('.', '');
      return `<div><small>${shortMonth}</small><strong>${money.format(entry.remaining)}</strong></div>`;
    }).join('');
    $('#savings-chart').innerHTML = `<svg class="savings-line" viewBox="0 0 600 165" role="img" aria-label="Évolution mensuelle du reste disponible potentiel"><line class="chart-zero-line" x1="14" x2="586" y1="${zeroY}" y2="${zeroY}" /><polyline class="chart-line" points="${pointString}" />${points.map((point, index) => `<circle class="chart-point${point.value < 0 ? ' below-zero' : ''}" cx="${point.x}" cy="${point.y}" r="4"><title>${money.format(point.value)}</title></circle>`).join('')}</svg><div class="savings-labels">${savingsLabels}</div>`;

    const combined = personal + shared;
    const personalPercent = combined ? personal / combined * 100 : 0;
    const sharedPercent = combined ? shared / combined * 100 : 0;
    $('#personal-shared-analysis').innerHTML = combined
      ? `<div class="comparison-total">${money.format(combined)} <span>par mois</span></div><div class="comparison-track"><span class="comparison-personal" style="width:${personalPercent}%"></span><span class="comparison-shared" style="width:${sharedPercent}%"></span></div><div class="comparison-legend"><div><span class="legend-dot personal-dot"></span><span>Personnelles</span><strong>${money.format(personal)}</strong><small>${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(personalPercent)} %</small></div><div><span class="legend-dot shared-dot"></span><span>Votre part des dépenses communes</span><strong>${money.format(shared)}</strong><small>${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(sharedPercent)} %</small></div></div>`
      : '<div class="empty-inline">Ajoutez des dépenses pour comparer votre budget personnel et votre part commune.</div>';
  }

  function calendarOccurrences(month) {
    const [year, monthNumber] = month.split('-').map(Number);
    const targetMonthIndex = year * 12 + monthNumber - 1;
    return state.expenses.flatMap((expense) => {
      if (!expense.dueDate) return [];
      const anchor = new Date(`${expense.dueDate}T12:00:00`);
      if (Number.isNaN(anchor.getTime())) return [];
      const anchorMonthIndex = anchor.getFullYear() * 12 + anchor.getMonth();
      const interval = frequencyDivisors[expense.frequency] || 1;
      const monthDifference = targetMonthIndex - anchorMonthIndex;
      if (monthDifference < 0 || monthDifference % interval !== 0) return [];
      const lastDay = new Date(year, monthNumber, 0).getDate();
      const day = Math.min(anchor.getDate(), lastDay);
      const date = new Date(year, monthNumber - 1, day, 12);
      return [{ expense, date, day, userAmount: actualShareAmount(expense) }];
    }).sort((a, b) => a.day - b.day || a.expense.name.localeCompare(b.expense.name, 'fr'));
  }

  function renderCalendar() {
    const month = $('#calendar-month').value;
    if (!month) return;
    const [year, monthNumber] = month.split('-').map(Number);
    const firstDay = new Date(year, monthNumber - 1, 1, 12);
    const daysInMonth = new Date(year, monthNumber, 0).getDate();
    const leadingBlanks = (firstDay.getDay() + 6) % 7;
    const events = calendarOccurrences(month);
    const eventsByDay = new Map();
    events.forEach((event) => eventsByDay.set(event.day, [...(eventsByDay.get(event.day) || []), event]));
    const cells = [];
    for (let blank = 0; blank < leadingBlanks; blank += 1) cells.push('<span class="calendar-empty" aria-hidden="true"></span>');
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dayEvents = eventsByDay.get(day) || [];
      const label = dayEvents.length
        ? `${day} ${monthLabel(month)} : ${dayEvents.map((event) => `${event.expense.name}, ${money.format(event.userAmount)} pour vous`).join('; ')}`
        : `${day} ${monthLabel(month)}`;
      cells.push(`<div class="calendar-day${dayEvents.length ? ' has-events' : ''}" aria-label="${escapeHtml(label)}"><span class="calendar-day-number">${day}</span>${dayEvents.length ? `<span class="calendar-event-count">${dayEvents.length}</span>` : ''}</div>`);
    }
    $('#calendar-grid').innerHTML = cells.join('');
    $('#agenda-month-title').textContent = monthLabel(month);
    const totalForUser = events.reduce((sum, event) => sum + event.userAmount, 0);
    $('#agenda-total').textContent = money.format(totalForUser);
    $('#calendar-agenda').innerHTML = events.length ? events.map(({ expense, date, userAmount }) => {
      const category = categoryFor(expense.category);
      const sharedDetail = expense.shared ? `Votre part ${money.format(userAmount)} · conjoint ${money.format(amount(expense.amount) - userAmount)}` : 'Dépense personnelle';
      return `<article class="data-row"><div class="data-main"><span class="calendar-date-badge"><strong>${date.getDate()}</strong><small>${new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(date).replace('.', '')}</small></span><span class="category-emoji">${category.icon}</span><div class="data-main-text"><p class="data-title">${escapeHtml(expense.name)}</p><p class="data-subtitle">${escapeHtml(category.name)} · ${sharedDetail}</p></div></div><div class="data-amount"><strong>${money.format(amount(expense.amount))}</strong><small>${expense.shared ? `${money.format(userAmount)} à votre charge` : 'à votre charge'}</small></div></article>`;
    }).join('') : emptyState('▦', 'Aucune échéance ce mois-ci', 'Les dépenses sans date d’échéance ne sont pas affichées dans le calendrier.');
  }

  function emptyState(icon, title, detail) {
    return `<div class="empty-state"><span aria-hidden="true">${icon}</span><strong>${title}</strong><p>${detail}</p></div>`;
  }

  async function openExpense(expense = null) {
    const form = $('#expense-form');
    form.reset();
    expenseImageDraft = [];
    renderExpenseImagePreviews();
    $('#expense-error').textContent = '';
    $('#expense-dialog-title').textContent = expense ? 'Modifier la dépense' : 'Ajouter une dépense';
    $('#expense-id').value = expense?.id || '';
    $('#expense-name').value = expense?.name || '';
    $('#expense-amount').value = expense?.amount ?? '';
    $('#expense-frequency').value = expense?.frequency || 'monthly';
    $('#expense-category').value = expense?.category || 'autres';
    $('#expense-due-date').value = expense?.dueDate || '';
    $('#expense-note').value = expense?.note || '';
    $('#expense-shared').checked = Boolean(expense?.shared);
    $('#expense-share-mode').value = expense?.shareMode || 'amount';
    $('#expense-share-value').value = expense?.shareMode === 'percent' ? (expense?.mySharePercent ?? '') : (expense?.myShare ?? '');
    updateShareFields();
    if (expense && Array.isArray(expense.imageIds)) {
      try {
        const storedImages = await Promise.all(expense.imageIds.map((id) => getStoredImage(id)));
        expenseImageDraft = storedImages.filter(Boolean).map((image) => ({ ...image, isNew: false, removed: false }));
      } catch (error) {
        showToast('Lecture des images impossible.');
      }
    }
    renderExpenseImagePreviews();
    $('#expense-dialog').showModal();
  }

  function renderExpenseImagePreviews() {
    draftObjectUrls.forEach((url) => URL.revokeObjectURL(url));
    draftObjectUrls = [];
    const activeImages = expenseImageDraft.filter((image) => !image.removed);
    $('#expense-image-previews').innerHTML = activeImages.map((image) => {
      const url = URL.createObjectURL(image.blob);
      draftObjectUrls.push(url);
      return `<figure class="expense-image-preview"><img src="${url}" alt="Aperçu de ${escapeHtml(image.fileName || 'image jointe')}" /><figcaption><span>${escapeHtml(image.fileName || 'Image jointe')}</span><button type="button" class="icon-button" data-remove-expense-image="${escapeHtml(image.id)}" aria-label="Retirer cette image">×</button></figcaption></figure>`;
    }).join('');
  }

  function clearExpenseImageDraft() {
    draftObjectUrls.forEach((url) => URL.revokeObjectURL(url));
    draftObjectUrls = [];
    expenseImageDraft = [];
    const preview = $('#expense-image-previews');
    if (preview) preview.innerHTML = '';
  }

  async function viewExpenseImages(expense) {
    const ids = Array.isArray(expense.imageIds) ? expense.imageIds : [];
    if (!ids.length) return;
    viewerObjectUrls.forEach((url) => URL.revokeObjectURL(url));
    viewerObjectUrls = [];
    try {
      const images = (await Promise.all(ids.map((id) => getStoredImage(id)))).filter(Boolean);
      $('#image-view-title').textContent = expense.name;
      $('#image-view-content').innerHTML = images.map((image) => {
        const url = URL.createObjectURL(image.blob);
        viewerObjectUrls.push(url);
        return `<figure class="expense-image-full"><img src="${url}" alt="${escapeHtml(image.fileName || `Image de ${expense.name}`)}" /><figcaption>${escapeHtml(image.fileName || 'Image jointe')}</figcaption></figure>`;
      }).join('') || '<p class="empty-inline">Les images associées sont introuvables sur cet appareil.</p>';
      $('#image-view-dialog').showModal();
    } catch (error) {
      showToast('Ouverture des images impossible.');
    }
  }

  function updateShareFields() {
    const shared = $('#expense-shared').checked;
    const mode = $('#expense-share-mode').value;
    $('#share-details').hidden = !shared;
    $('#share-value-field').hidden = !shared;
    const input = $('#expense-share-value');
    $('#share-value-field').firstChild.textContent = mode === 'percent' ? 'Votre part (%)' : 'Votre part (€)';
    input.max = mode === 'percent' ? '100' : ($('#expense-amount').value || '');
    input.setAttribute('aria-label', mode === 'percent' ? 'Votre part en pourcentage' : 'Votre part en euros');
    input.step = mode === 'percent' ? '0.01' : '0.01';
  }

  function openIncome(income = null) {
    $('#income-form').reset();
    $('#income-error').textContent = '';
    $('#income-dialog-title').textContent = income ? 'Modifier le revenu' : 'Ajouter un revenu';
    $('#income-id').value = income?.id || '';
    $('#income-name').value = income?.name || '';
    $('#income-amount').value = income?.amount ?? '';
    $('#income-note').value = income?.note || '';
    $('#income-dialog').showModal();
  }

  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2300);
  }

  function navigate(page) {
    document.querySelectorAll('.page').forEach((section) => section.classList.toggle('active', section.id === `${page}-page`));
    document.querySelectorAll('.nav-item').forEach((button) => {
      const active = button.dataset.page === page;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function init() {
    const month = currentMonth();
    $('#dashboard-month').value = month;
    $('#income-month').value = month;
    $('#calendar-month').value = month;
    $('#expense-category').innerHTML = categories.map((category) => `<option value="${category.id}">${category.icon} ${category.name}</option>`).join('');
    render();

    document.querySelectorAll('[data-page]').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.page)));
    $('#dashboard-month').addEventListener('change', renderDashboard);
    $('#income-month').addEventListener('change', renderIncomes);
    $('#calendar-month').addEventListener('change', renderCalendar);
    $('#calendar-previous').addEventListener('click', () => moveCalendarMonth(-1));
    $('#calendar-next').addEventListener('click', () => moveCalendarMonth(1));
    $('#add-expense-button').addEventListener('click', () => openExpense());
    $('#add-income-button').addEventListener('click', () => openIncome());
    $('#expense-shared').addEventListener('change', updateShareFields);
    $('#expense-share-mode').addEventListener('change', () => {
      $('#expense-share-value').value = '';
      updateShareFields();
    });
    $('#expense-amount').addEventListener('input', updateShareFields);
    $('#expense-images').addEventListener('change', (event) => {
      const files = Array.from(event.target.files || []);
      const images = files.filter((file) => file.type.startsWith('image/'));
      if (images.length !== files.length) showToast('Seuls les fichiers image sont acceptés.');
      images.forEach((file) => expenseImageDraft.push({ id: crypto.randomUUID(), fileName: file.name, mimeType: file.type, blob: file, isNew: true, removed: false }));
      event.target.value = '';
      renderExpenseImagePreviews();
    });
    $('#expense-image-previews').addEventListener('click', (event) => {
      const remove = event.target.closest('[data-remove-expense-image]');
      if (!remove) return;
      const image = expenseImageDraft.find((item) => item.id === remove.dataset.removeExpenseImage);
      if (image) image.removed = true;
      renderExpenseImagePreviews();
    });
    $('#expense-dialog').addEventListener('close', clearExpenseImageDraft);
    $('#image-view-dialog').addEventListener('close', () => {
      viewerObjectUrls.forEach((url) => URL.revokeObjectURL(url));
      viewerObjectUrls = [];
      $('#image-view-content').innerHTML = '';
    });
    document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => $(`#${button.dataset.close}`).close()));

    $('#expense-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const expenseAmount = Number($('#expense-amount').value);
      const shareMode = $('#expense-share-mode').value;
      const rawShare = $('#expense-share-value').value.trim();
      const shareValue = rawShare === '' ? null : Number(rawShare);
      if (!$('#expense-name').value.trim() || !Number.isFinite(expenseAmount) || expenseAmount <= 0) {
        $('#expense-error').textContent = 'Saisissez un nom et un montant supérieur à 0 €.';
        return;
      }
      if ($('#expense-shared').checked && shareValue !== null && (!Number.isFinite(shareValue) || shareValue < 0 || shareValue > (shareMode === 'percent' ? 100 : expenseAmount))) {
        $('#expense-error').textContent = shareMode === 'percent' ? 'Votre part doit être comprise entre 0 % et 100 %.' : 'Votre part doit être comprise entre 0 € et le montant total.';
        return;
      }
      const id = $('#expense-id').value || crypto.randomUUID();
      const previous = state.expenses.find((item) => item.id === id);
      const retainedImages = expenseImageDraft.filter((image) => !image.removed);
      const newImages = retainedImages.filter((image) => image.isNew);
      const removedImageIds = expenseImageDraft.filter((image) => image.removed && !image.isNew).map((image) => image.id);
      try {
        await Promise.all(newImages.map((image) => putStoredImage(image, id)));
      } catch (error) {
        await Promise.all(newImages.map((image) => deleteStoredImage(image.id).catch(() => {})));
        $('#expense-error').textContent = 'Enregistrement des images impossible. Réessaie avec moins d’images ou des fichiers plus petits.';
        return;
      }
      const expense = {
        id, name: $('#expense-name').value.trim(), amount: expenseAmount,
        frequency: $('#expense-frequency').value, category: $('#expense-category').value,
        dueDate: $('#expense-due-date').value, note: $('#expense-note').value.trim(),
        shared: $('#expense-shared').checked,
        shareMode,
        myShare: $('#expense-shared').checked && shareMode === 'amount' ? shareValue : null,
        mySharePercent: $('#expense-shared').checked && shareMode === 'percent' ? shareValue : null,
        imageIds: retainedImages.map((image) => image.id)
      };
      const index = state.expenses.findIndex((item) => item.id === id);
      if (index >= 0) state.expenses[index] = expense;
      else state.expenses.push(expense);
      if (saveState()) {
        await Promise.all(removedImageIds.map((imageId) => deleteStoredImage(imageId).catch(() => showToast('Une image supprimée n’a pas pu être effacée du stockage.'))));
        $('#expense-dialog').close();
        render();
        showToast(index >= 0 ? 'Dépense modifiée' : 'Dépense ajoutée');
      } else {
        if (previous) state.expenses[state.expenses.findIndex((item) => item.id === id)] = previous;
        else state.expenses = state.expenses.filter((item) => item.id !== id);
        await Promise.all(newImages.map((image) => deleteStoredImage(image.id).catch(() => {})));
      }
    });

    $('#income-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const incomeAmount = Number($('#income-amount').value);
      if (!$('#income-name').value.trim() || !Number.isFinite(incomeAmount) || incomeAmount <= 0) {
        $('#income-error').textContent = 'Saisissez un nom et un montant supérieur à 0 €.';
        return;
      }
      const id = $('#income-id').value || crypto.randomUUID();
      const income = { id, name: $('#income-name').value.trim(), amount: incomeAmount, month: $('#income-month').value || currentMonth(), note: $('#income-note').value.trim() };
      const index = state.incomes.findIndex((item) => item.id === id);
      if (index >= 0) state.incomes[index] = income;
      else state.incomes.push(income);
      if (saveState()) {
        $('#income-dialog').close();
        render();
        showToast(index >= 0 ? 'Revenu modifié' : 'Revenu ajouté');
      }
    });

    $('#expense-list').addEventListener('click', (event) => {
      const view = event.target.closest('[data-view-images]');
      const edit = event.target.closest('[data-edit-expense]');
      const remove = event.target.closest('[data-delete-expense]');
      if (view) {
        const item = state.expenses.find((expense) => expense.id === view.dataset.viewImages);
        if (item) viewExpenseImages(item);
      }
      if (edit) openExpense(state.expenses.find((item) => item.id === edit.dataset.editExpense));
      if (remove) {
        const item = state.expenses.find((expense) => expense.id === remove.dataset.deleteExpense);
        if (item && window.confirm(`Supprimer « ${item.name} » ?`)) {
          state.expenses = state.expenses.filter((expense) => expense.id !== item.id);
          if (saveState()) {
            Promise.all((item.imageIds || []).map((imageId) => deleteStoredImage(imageId).catch(() => {})));
            render();
            showToast('Dépense supprimée');
          }
        }
      }
    });
    $('#income-list').addEventListener('click', (event) => {
      const edit = event.target.closest('[data-edit-income]');
      const remove = event.target.closest('[data-delete-income]');
      if (edit) openIncome(state.incomes.find((item) => item.id === edit.dataset.editIncome));
      if (remove) {
        const item = state.incomes.find((income) => income.id === remove.dataset.deleteIncome);
        if (item && window.confirm(`Supprimer « ${item.name} » pour ${monthLabel(item.month)} ?`)) {
          state.incomes = state.incomes.filter((income) => income.id !== item.id);
          if (saveState()) { render(); showToast('Revenu supprimé'); }
        }
      }
    });

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
    }
  }

  function moveCalendarMonth(offset) {
    const [year, month] = ($('#calendar-month').value || currentMonth()).split('-').map(Number);
    const next = new Date(year, month - 1 + offset, 1, 12);
    $('#calendar-month').value = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    renderCalendar();
  }

  init();
})();
