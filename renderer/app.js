(() => {
  'use strict';

  const STORAGE_FALLBACK_KEY = 'suivi_habitudes_data_v1';

  const MONTHS_FR = [
    'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
  ];

  const MONTHS_SHORT_FR = [
    'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin',
    'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'
  ];

  // getDay() : 0 = Dimanche, 1 = Lundi ... 6 = Samedi
  const WEEKDAYS_INITIAL_FR = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

  const now = new Date();
  let selectedYear = now.getFullYear();
  let selectedMonth = now.getMonth(); // 0..11

  let state = {
    version: 1,
    habits: [],
    records: {}
  };

  let habitsChart = null;
  let toastTimer = null;

  // Références DOM
  const els = {
    saveStatusText: document.getElementById('saveStatusText'),
    exportBtn: document.getElementById('exportBtn'),
    importBtn: document.getElementById('importBtn'),
    fallbackImportInput: document.getElementById('fallbackImportInput'),
    prevMonthBtn: document.getElementById('prevMonthBtn'),
    nextMonthBtn: document.getElementById('nextMonthBtn'),
    monthSelect: document.getElementById('monthSelect'),
    yearSelect: document.getElementById('yearSelect'),
    todayBtn: document.getElementById('todayBtn'),
    addHabitForm: document.getElementById('addHabitForm'),
    habitNameInput: document.getElementById('habitNameInput'),
    statTotal: document.getElementById('statTotal'),
    statTotalSub: document.getElementById('statTotalSub'),
    statRate: document.getElementById('statRate'),
    statRateSub: document.getElementById('statRateSub'),
    statAverage: document.getElementById('statAverage'),
    statAverageSub: document.getElementById('statAverageSub'),
    statBestDays: document.getElementById('statBestDays'),
    statBestDaysSub: document.getElementById('statBestDaysSub'),
    statStreaks: document.getElementById('statStreaks'),
    chartPeriodBadge: document.getElementById('chartPeriodBadge'),
    habitsChartCanvas: document.getElementById('habitsChart'),
    emptyState: document.getElementById('emptyState'),
    gridContainer: document.getElementById('gridContainer'),
    habitTableHead: document.getElementById('habitTableHead'),
    habitTableBody: document.getElementById('habitTableBody'),
    habitTableFoot: document.getElementById('habitTableFoot'),
    habitCountBadge: document.getElementById('habitCountBadge'),
    habitBreakdownList: document.getElementById('habitBreakdownList'),
    storagePathInfo: document.getElementById('storagePathInfo'),
    confirmModal: document.getElementById('confirmModal'),
    modalTitle: document.getElementById('modalTitle'),
    modalMessage: document.getElementById('modalMessage'),
    modalCancelBtn: document.getElementById('modalCancelBtn'),
    modalConfirmBtn: document.getElementById('modalConfirmBtn'),
    toast: document.getElementById('toast')
  };

  // Utilitaires de dates & formats
  function getDaysInMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0).getDate();
  }

  function formatDateKey(year, monthIndex, day) {
    const mm = String(monthIndex + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    return `${year}-${mm}-${dd}`;
  }

  function formatNumberFr(value, maxFractionDigits = 1) {
    return new Intl.NumberFormat('fr-FR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxFractionDigits
    }).format(value);
  }

  function pluralize(count, singular, plural) {
    return count > 1 ? plural : singular;
  }

  function createHabitId() {
    return `hab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function sanitizeState(raw) {
    if (!raw || typeof raw !== 'object') {
      return { version: 1, habits: [], records: {} };
    }
    const habits = Array.isArray(raw.habits)
      ? raw.habits
          .filter((h) => h && typeof h.id === 'string' && typeof h.name === 'string' && h.name.trim())
          .map((h) => ({
            id: h.id.trim(),
            name: h.name.trim(),
            createdAt: typeof h.createdAt === 'string' ? h.createdAt : new Date().toISOString()
          }))
      : [];

    const validIds = new Set(habits.map((h) => h.id));
    const records = {};

    if (raw.records && typeof raw.records === 'object' && !Array.isArray(raw.records)) {
      const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
      for (const [dateKey, list] of Object.entries(raw.records)) {
        if (!dateRegex.test(dateKey) || !Array.isArray(list)) continue;
        const cleanList = Array.from(new Set(list.filter((id) => typeof id === 'string' && validIds.has(id))));
        if (cleanList.length > 0) {
          records[dateKey] = cleanList;
        }
      }
    }

    return { version: 1, habits, records };
  }

  // Notifications & modale de confirmation
  function showToast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 3000);
  }

  function showConfirmModal({ title, message, confirmLabel = 'Supprimer' }) {
    return new Promise((resolve) => {
      els.modalTitle.textContent = title;
      els.modalMessage.textContent = message;
      els.modalConfirmBtn.textContent = confirmLabel;
      els.confirmModal.hidden = false;
      els.modalCancelBtn.focus();

      const cleanup = (result) => {
        els.confirmModal.hidden = true;
        els.modalCancelBtn.removeEventListener('click', onCancel);
        els.modalConfirmBtn.removeEventListener('click', onConfirm);
        els.confirmModal.removeEventListener('click', onBackdrop);
        document.removeEventListener('keydown', onKeyDown);
        resolve(result);
      };

      const onCancel = () => cleanup(false);
      const onConfirm = () => cleanup(true);
      const onBackdrop = (e) => {
        if (e.target === els.confirmModal) cleanup(false);
      };
      const onKeyDown = (e) => {
        if (e.key === 'Escape') cleanup(false);
      };

      els.modalCancelBtn.addEventListener('click', onCancel);
      els.modalConfirmBtn.addEventListener('click', onConfirm);
      els.confirmModal.addEventListener('click', onBackdrop);
      document.addEventListener('keydown', onKeyDown);
    });
  }

  // Persistance locale (Electron JSON natif + fallback localStorage)
  async function loadPersistedData() {
    if (window.desktopAPI && typeof window.desktopAPI.loadData === 'function') {
      try {
        const loaded = await window.desktopAPI.loadData();
        state = sanitizeState(loaded);
        try {
          localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify(state));
        } catch (_) {}
        return;
      } catch (err) {
        console.error('Erreur chargement desktopAPI :', err);
      }
    }

    try {
      const stored = localStorage.getItem(STORAGE_FALLBACK_KEY);
      if (stored) {
        state = sanitizeState(JSON.parse(stored));
      }
    } catch (err) {
      console.error('Erreur chargement localStorage :', err);
      state = { version: 1, habits: [], records: {} };
    }
  }

  async function savePersistedData() {
    els.saveStatusText.textContent = 'Enregistrement...';
    try {
      localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify(state));
    } catch (_) {}

    if (window.desktopAPI && typeof window.desktopAPI.saveData === 'function') {
      const res = await window.desktopAPI.saveData(state);
      if (res && res.ok) {
        const t = new Date();
        const hh = String(t.getHours()).padStart(2, '0');
        const mm = String(t.getMinutes()).padStart(2, '0');
        els.saveStatusText.textContent = `Enregistré à ${hh}:${mm}`;
      } else {
        els.saveStatusText.textContent = 'Erreur de sauvegarde';
        showToast('Impossible de sauvegarder sur le disque.');
      }
    } else {
      const t = new Date();
      const hh = String(t.getHours()).padStart(2, '0');
      const mm = String(t.getMinutes()).padStart(2, '0');
      els.saveStatusText.textContent = `Enregistré à ${hh}:${mm}`;
    }
  }

  // Sélecteurs de mois et d'année
  function initPeriodSelectors() {
    els.monthSelect.innerHTML = '';
    MONTHS_FR.forEach((label, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = label;
      els.monthSelect.appendChild(opt);
    });

    populateYearSelect(selectedYear);
    syncPeriodSelectors();
  }

  function populateYearSelect(centerYear) {
    const startYear = Math.min(now.getFullYear() - 5, centerYear - 2);
    const endYear = Math.max(now.getFullYear() + 5, centerYear + 2);
    els.yearSelect.innerHTML = '';
    for (let y = startYear; y <= endYear; y++) {
      const opt = document.createElement('option');
      opt.value = String(y);
      opt.textContent = String(y);
      els.yearSelect.appendChild(opt);
    }
  }

  function syncPeriodSelectors() {
    if (![...els.yearSelect.options].some((o) => Number(o.value) === selectedYear)) {
      populateYearSelect(selectedYear);
    }
    els.monthSelect.value = String(selectedMonth);
    els.yearSelect.value = String(selectedYear);
  }

  function changeMonth(delta) {
    const d = new Date(selectedYear, selectedMonth + delta, 1);
    selectedYear = d.getFullYear();
    selectedMonth = d.getMonth();
    syncPeriodSelectors();
    renderAll();
  }

  // Opérations sur les habitudes
  async function addHabit(nameRaw) {
    const name = nameRaw.trim();
    if (!name) return;

    const duplicate = state.habits.some((h) => h.name.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      showToast('Cette habitude existe déjà.');
      return;
    }

    state.habits.push({
      id: createHabitId(),
      name,
      createdAt: new Date().toISOString()
    });

    els.habitNameInput.value = '';
    await savePersistedData();
    renderAll();
    showToast(`Habitude « ${name} » ajoutée.`);
  }

  async function deleteHabit(habitId) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) return;

    const confirmed = await showConfirmModal({
      title: 'Supprimer cette habitude ?',
      message: `L'habitude « ${habit.name} » ainsi que ses cases cochées seront supprimées et toutes les statistiques seront recalculées.`,
      confirmLabel: 'Supprimer'
    });

    if (!confirmed) return;

    state.habits = state.habits.filter((h) => h.id !== habitId);

    for (const dateKey of Object.keys(state.records)) {
      const filtered = state.records[dateKey].filter((id) => id !== habitId);
      if (filtered.length > 0) {
        state.records[dateKey] = filtered;
      } else {
        delete state.records[dateKey];
      }
    }

    await savePersistedData();
    renderAll();
    showToast(`Habitude « ${habit.name} » supprimée.`);
  }

  async function toggleHabitOnDate(habitId, dateKey, isChecked) {
    const existing = Array.isArray(state.records[dateKey]) ? state.records[dateKey] : [];
    const set = new Set(existing);

    if (isChecked) {
      set.add(habitId);
    } else {
      set.delete(habitId);
    }

    if (set.size > 0) {
      state.records[dateKey] = Array.from(set);
    } else {
      delete state.records[dateKey];
    }

    await savePersistedData();
    updateDynamicViews();
  }

  // Calcul complet des statistiques mensuelles (sans division par zéro ni NaN)
  function computeMonthlyMetrics(year, monthIndex) {
    const daysInMonth = getDaysInMonth(year, monthIndex);
    const habitCount = state.habits.length;
    const validHabitIds = new Set(state.habits.map((h) => h.id));

    const dailyCounts = new Array(daysInMonth).fill(0);
    const perHabitCompleted = {};
    const perHabitBestStreak = {};
    const perHabitCurrentRun = {};

    for (const habit of state.habits) {
      perHabitCompleted[habit.id] = 0;
      perHabitBestStreak[habit.id] = 0;
      perHabitCurrentRun[habit.id] = 0;
    }

    let totalCompleted = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const key = formatDateKey(year, monthIndex, day);
      const completedList = (state.records[key] || []).filter((id) => validHabitIds.has(id));
      const completedSet = new Set(completedList);

      dailyCounts[day - 1] = completedSet.size;
      totalCompleted += completedSet.size;

      for (const habit of state.habits) {
        if (completedSet.has(habit.id)) {
          perHabitCompleted[habit.id] += 1;
          perHabitCurrentRun[habit.id] += 1;
          if (perHabitCurrentRun[habit.id] > perHabitBestStreak[habit.id]) {
            perHabitBestStreak[habit.id] = perHabitCurrentRun[habit.id];
          }
        } else {
          perHabitCurrentRun[habit.id] = 0;
        }
      }
    }

    const totalPossible = habitCount * daysInMonth;
    const completionRate = totalPossible > 0 ? (totalCompleted / totalPossible) * 100 : 0;
    const dailyAverage = daysInMonth > 0 ? totalCompleted / daysInMonth : 0;

    // Meilleur(s) jour(s)
    const maxDayCount = dailyCounts.length > 0 ? Math.max(...dailyCounts) : 0;
    const bestDays = [];
    if (maxDayCount > 0) {
      dailyCounts.forEach((count, idx) => {
        if (count === maxDayCount) bestDays.push(idx + 1);
      });
    }

    // Meilleure série du mois (jours consécutifs avec >= 1 habitude)
    let bestStreak = 0;
    let running = 0;
    for (let i = 0; i < daysInMonth; i++) {
      if (dailyCounts[i] > 0) {
        running += 1;
        if (running > bestStreak) bestStreak = running;
      } else {
        running = 0;
      }
    }

    // Série actuelle (sur le mois sélectionné)
    const todayDate = new Date();
    const isCurrentMonth = year === todayDate.getFullYear() && monthIndex === todayDate.getMonth();
    const isFutureMonth =
      year > todayDate.getFullYear() ||
      (year === todayDate.getFullYear() && monthIndex > todayDate.getMonth());

    let currentStreak = 0;
    if (!isFutureMonth && habitCount > 0) {
      let endIdx = isCurrentMonth ? todayDate.getDate() - 1 : daysInMonth - 1;
      // Si aujourd'hui n'est pas encore coché, on vérifie si la série continue jusqu'à hier
      if (isCurrentMonth && endIdx > 0 && dailyCounts[endIdx] === 0 && dailyCounts[endIdx - 1] > 0) {
        endIdx -= 1;
      }
      for (let i = endIdx; i >= 0; i--) {
        if (dailyCounts[i] > 0) {
          currentStreak += 1;
        } else {
          break;
        }
      }
    }

    const perHabitStats = state.habits.map((habit) => {
      const completed = perHabitCompleted[habit.id] || 0;
      const rate = daysInMonth > 0 ? (completed / daysInMonth) * 100 : 0;
      return {
        id: habit.id,
        name: habit.name,
        completed,
        total: daysInMonth,
        rate,
        bestStreak: perHabitBestStreak[habit.id] || 0
      };
    });

    return {
      daysInMonth,
      habitCount,
      dailyCounts,
      totalCompleted,
      totalPossible,
      completionRate,
      dailyAverage,
      maxDayCount,
      bestDays,
      currentStreak,
      bestStreak,
      perHabitStats
    };
  }

  // Rendu de la grille mensuelle
  function renderGrid(metrics) {
    const hasHabits = state.habits.length > 0;
    els.emptyState.hidden = hasHabits;
    els.gridContainer.hidden = !hasHabits;

    if (!hasHabits) {
      els.habitTableHead.innerHTML = '';
      els.habitTableBody.innerHTML = '';
      els.habitTableFoot.innerHTML = '';
      return;
    }

    const today = new Date();
    const isCurrentMonth = selectedYear === today.getFullYear() && selectedMonth === today.getMonth();
    const todayDay = today.getDate();

    // En-tête du tableau
    const headRow = document.createElement('tr');
    const thHabit = document.createElement('th');
    thHabit.className = 'col-habit';
    thHabit.textContent = 'Habitude';
    headRow.appendChild(thHabit);

    const dayMeta = [];
    for (let day = 1; day <= metrics.daysInMonth; day++) {
      const d = new Date(selectedYear, selectedMonth, day);
      const dow = d.getDay();
      const isWeekend = dow === 0 || dow === 6;
      const isToday = isCurrentMonth && day === todayDay;
      dayMeta.push({ day, dow, isWeekend, isToday, dateKey: formatDateKey(selectedYear, selectedMonth, day) });

      const th = document.createElement('th');
      if (isToday) th.classList.add('is-today');
      else if (isWeekend) th.classList.add('is-weekend');

      const headerInner = document.createElement('div');
      headerInner.className = 'day-header';

      const spanWd = document.createElement('span');
      spanWd.className = 'day-weekday';
      spanWd.textContent = WEEKDAYS_INITIAL_FR[dow];

      const spanNum = document.createElement('span');
      spanNum.className = 'day-num';
      spanNum.textContent = String(day);

      headerInner.appendChild(spanWd);
      headerInner.appendChild(spanNum);
      th.appendChild(headerInner);
      headRow.appendChild(th);
    }

    const thSum = document.createElement('th');
    thSum.className = 'col-summary';
    thSum.textContent = 'Taux';
    headRow.appendChild(thSum);

    els.habitTableHead.innerHTML = '';
    els.habitTableHead.appendChild(headRow);

    // Corps du tableau (1 ligne par habitude)
    const bodyFrag = document.createDocumentFragment();
    for (const habitStat of metrics.perHabitStats) {
      const tr = document.createElement('tr');
      tr.dataset.habitId = habitStat.id;

      const tdName = document.createElement('td');
      tdName.className = 'col-habit';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'habit-name-cell';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'habit-name-text';
      nameSpan.textContent = habitStat.name;
      nameSpan.title = habitStat.name;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-habit-btn';
      delBtn.title = `Supprimer « ${habitStat.name} »`;
      delBtn.setAttribute('aria-label', `Supprimer l'habitude ${habitStat.name}`);
      delBtn.innerHTML = '&times;';
      delBtn.addEventListener('click', () => deleteHabit(habitStat.id));

      nameWrap.appendChild(nameSpan);
      nameWrap.appendChild(delBtn);
      tdName.appendChild(nameWrap);
      tr.appendChild(tdName);

      for (const dm of dayMeta) {
        const td = document.createElement('td');
        td.className = 'check-cell';
        if (dm.isToday) td.classList.add('is-today');
        else if (dm.isWeekend) td.classList.add('is-weekend');

        const isChecked = Array.isArray(state.records[dm.dateKey]) && state.records[dm.dateKey].includes(habitStat.id);
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'habit-checkbox';
        checkbox.checked = isChecked;
        checkbox.setAttribute(
          'aria-label',
          `${habitStat.name} — ${dm.day} ${MONTHS_FR[selectedMonth]} ${selectedYear}`
        );

        checkbox.addEventListener('change', (e) => {
          toggleHabitOnDate(habitStat.id, dm.dateKey, e.target.checked);
        });

        td.appendChild(checkbox);
        tr.appendChild(td);
      }

      const tdRate = document.createElement('td');
      tdRate.className = 'col-summary';
      tdRate.dataset.rowSummary = habitStat.id;
      tdRate.textContent = `${Math.round(habitStat.rate)} %`;
      tr.appendChild(tdRate);

      bodyFrag.appendChild(tr);
    }

    els.habitTableBody.innerHTML = '';
    els.habitTableBody.appendChild(bodyFrag);

    // Pied du tableau : total par jour
    const footRow = document.createElement('tr');
    const tdFootLabel = document.createElement('td');
    tdFootLabel.className = 'col-habit';
    tdFootLabel.textContent = 'Total du jour';
    footRow.appendChild(tdFootLabel);

    for (let i = 0; i < metrics.daysInMonth; i++) {
      const td = document.createElement('td');
      td.dataset.dayTotal = String(i);
      if (dayMeta[i].isToday) td.classList.add('is-today');
      else if (dayMeta[i].isWeekend) td.classList.add('is-weekend');
      td.textContent = String(metrics.dailyCounts[i]);
      footRow.appendChild(td);
    }

    const tdFootSummary = document.createElement('td');
    tdFootSummary.className = 'col-summary';
    tdFootSummary.dataset.monthSummary = 'true';
    tdFootSummary.textContent = `${Math.round(metrics.completionRate)} %`;
    footRow.appendChild(tdFootSummary);

    els.habitTableFoot.innerHTML = '';
    els.habitTableFoot.appendChild(footRow);
  }

  // Mise à jour rapide des totaux dans la grille existante (sans perdre le focus clavier)
  function updateGridTotals(metrics) {
    for (const hs of metrics.perHabitStats) {
      const cell = els.habitTableBody.querySelector(`[data-row-summary="${CSS.escape(hs.id)}"]`);
      if (cell) {
        cell.textContent = `${Math.round(hs.rate)} %`;
      }
    }

    for (let i = 0; i < metrics.daysInMonth; i++) {
      const cell = els.habitTableFoot.querySelector(`[data-day-total="${i}"]`);
      if (cell) {
        cell.textContent = String(metrics.dailyCounts[i]);
      }
    }

    const monthCell = els.habitTableFoot.querySelector('[data-month-summary="true"]');
    if (monthCell) {
      monthCell.textContent = `${Math.round(metrics.completionRate)} %`;
    }
  }

  // Rendu des cartes de statistiques mensuelles
  function renderStats(metrics) {
    const periodLabel = `${MONTHS_FR[selectedMonth]} ${selectedYear}`;
    els.chartPeriodBadge.textContent = periodLabel;
    els.habitCountBadge.textContent = `${metrics.habitCount} ${pluralize(metrics.habitCount, 'habitude', 'habitudes')}`;

    els.statTotal.textContent = String(metrics.totalCompleted);
    els.statTotalSub.textContent = `sur ${metrics.totalPossible} ${pluralize(metrics.totalPossible, 'case possible', 'cases possibles')}`;

    els.statRate.textContent = `${formatNumberFr(metrics.completionRate, 1)} %`;
    els.statRateSub.textContent = metrics.habitCount > 0
      ? `en ${MONTHS_FR[selectedMonth].toLowerCase()} ${selectedYear}`
      : 'ajoutez une habitude';

    els.statAverage.textContent = formatNumberFr(metrics.dailyAverage, 1);
    els.statAverageSub.textContent = `habitudes / jour (sur ${metrics.daysInMonth} j)`;

    if (metrics.bestDays.length === 0) {
      els.statBestDays.textContent = '—';
      els.statBestDaysSub.textContent = metrics.habitCount === 0 ? 'Aucune habitude' : '0 habitude cochée';
    } else {
      const monthShort = MONTHS_SHORT_FR[selectedMonth];
      const maxShown = 4;
      const shownDays = metrics.bestDays.slice(0, maxShown).join(', ');
      const extraCount = metrics.bestDays.length - maxShown;
      els.statBestDays.textContent = extraCount > 0
        ? `${shownDays} (+${extraCount}) ${monthShort}`
        : `${shownDays} ${monthShort}`;
      els.statBestDaysSub.textContent = `${metrics.maxDayCount} ${pluralize(metrics.maxDayCount, 'habitude accomplie', 'habitudes accomplies')}`;
    }

    els.statStreaks.textContent = `${metrics.currentStreak} j / ${metrics.bestStreak} j`;
  }

  // Rendu de la progression par habitude
  function renderBreakdown(metrics) {
    els.habitBreakdownList.innerHTML = '';

    if (metrics.perHabitStats.length === 0) {
      const p = document.createElement('p');
      p.className = 'breakdown-empty';
      p.textContent = 'Vos statistiques détaillées par habitude apparaîtront ici dès que vous en aurez ajouté.';
      els.habitBreakdownList.appendChild(p);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const hs of metrics.perHabitStats) {
      const item = document.createElement('div');
      item.className = 'breakdown-item';

      const top = document.createElement('div');
      top.className = 'breakdown-top';

      const name = document.createElement('span');
      name.className = 'breakdown-name';
      name.textContent = hs.name;
      name.title = hs.name;

      const pct = document.createElement('span');
      pct.className = 'breakdown-pct';
      pct.textContent = `${formatNumberFr(hs.rate, 1)} %`;

      top.appendChild(name);
      top.appendChild(pct);

      const track = document.createElement('div');
      track.className = 'progress-track';

      const fill = document.createElement('div');
      fill.className = 'progress-fill';
      fill.style.width = `${Math.min(100, Math.max(0, hs.rate))}%`;
      track.appendChild(fill);

      const meta = document.createElement('div');
      meta.className = 'breakdown-meta';

      const leftMeta = document.createElement('span');
      leftMeta.textContent = `${hs.completed} / ${hs.total} jours`;

      const rightMeta = document.createElement('span');
      rightMeta.textContent = `Meilleure série : ${hs.bestStreak} j`;

      meta.appendChild(leftMeta);
      meta.appendChild(rightMeta);

      item.appendChild(top);
      item.appendChild(track);
      item.appendChild(meta);
      frag.appendChild(item);
    }

    els.habitBreakdownList.appendChild(frag);
  }

  // Rendu / mise à jour de la courbe Chart.js
  function renderChart(metrics) {
    if (typeof window.Chart === 'undefined') {
      return;
    }

    const labels = Array.from({ length: metrics.daysInMonth }, (_, i) => String(i + 1));
    const maxY = Math.max(metrics.habitCount, 1);
    const ctx = els.habitsChartCanvas.getContext('2d');

    const gradient = ctx.createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
    gradient.addColorStop(1, 'rgba(224, 242, 254, 0.03)');

    if (!habitsChart) {
      habitsChart = new window.Chart(ctx, {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: 'Habitudes accomplies',
              data: metrics.dailyCounts,
              borderColor: '#0ea5e9',
              backgroundColor: gradient,
              borderWidth: 3,
              fill: true,
              tension: 0.36,
              pointRadius: 4,
              pointHoverRadius: 6,
              pointBackgroundColor: '#ffffff',
              pointBorderColor: '#0ea5e9',
              pointBorderWidth: 2.2
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: {
            mode: 'index',
            intersect: false
          },
          plugins: {
            legend: {
              display: false
            },
            tooltip: {
              backgroundColor: '#16324f',
              titleColor: '#e0f2fe',
              bodyColor: '#ffffff',
              padding: 12,
              cornerRadius: 10,
              displayColors: false,
              callbacks: {
                title(items) {
                  if (!items.length) return '';
                  const dayNum = items[0].label;
                  return `${dayNum} ${MONTHS_FR[selectedMonth].toLowerCase()} ${selectedYear}`;
                },
                label(item) {
                  const val = item.parsed.y || 0;
                  const totalHabits = state.habits.length;
                  const pct = totalHabits > 0 ? Math.round((val / totalHabits) * 100) : 0;
                  const word = pluralize(val, 'habitude accomplie', 'habitudes accomplies');
                  return totalHabits > 0
                    ? `${val} / ${totalHabits} ${word} (${pct} %)`
                    : 'Aucune habitude configurée';
                }
              }
            }
          },
          scales: {
            x: {
              grid: {
                display: false
              },
              ticks: {
                color: '#64748b',
                font: { size: 12 }
              },
              title: {
                display: true,
                text: 'Jours du mois',
                color: '#7690a8',
                font: { size: 12, weight: '600' }
              }
            },
            y: {
              beginAtZero: true,
              suggestedMax: maxY,
              max: maxY,
              grid: {
                color: '#e6f3fc'
              },
              ticks: {
                stepSize: 1,
                precision: 0,
                color: '#64748b',
                font: { size: 12 }
              },
              title: {
                display: true,
                text: 'Habitudes cochées',
                color: '#7690a8',
                font: { size: 12, weight: '600' }
              }
            }
          }
        }
      });
    } else {
      habitsChart.data.labels = labels;
      habitsChart.data.datasets[0].data = metrics.dailyCounts;
      habitsChart.data.datasets[0].backgroundColor = gradient;
      habitsChart.options.scales.y.suggestedMax = maxY;
      habitsChart.options.scales.y.max = maxY;
      habitsChart.update();
    }
  }

  function updateDynamicViews() {
    const metrics = computeMonthlyMetrics(selectedYear, selectedMonth);
    renderStats(metrics);
    renderChart(metrics);
    renderBreakdown(metrics);
    updateGridTotals(metrics);
  }

  function renderAll() {
    const metrics = computeMonthlyMetrics(selectedYear, selectedMonth);
    renderStats(metrics);
    renderChart(metrics);
    renderGrid(metrics);
    renderBreakdown(metrics);
  }

  // Export & Import JSON
  async function handleExport() {
    if (window.desktopAPI && typeof window.desktopAPI.exportJson === 'function') {
      const res = await window.desktopAPI.exportJson(state);
      if (res && res.ok) {
        showToast('Sauvegarde JSON exportée avec succès.');
      } else if (res && !res.canceled) {
        showToast(res.error || "Erreur lors de l'exportation.");
      }
      return;
    }

    // Fallback navigateur
    const today = new Date();
    const filename = `sauvegarde-habitudes-${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}.json`;
    const blob = new Blob([JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Sauvegarde JSON téléchargée.');
  }

  async function handleImport() {
    if (state.habits.length > 0) {
      const ok = await showConfirmModal({
        title: 'Importer une sauvegarde JSON ?',
        message: "L'importation remplacera vos habitudes et votre historique actuels par ceux du fichier sélectionné.",
        confirmLabel: 'Choisir un fichier'
      });
      if (!ok) return;
    }

    if (window.desktopAPI && typeof window.desktopAPI.importJson === 'function') {
      const res = await window.desktopAPI.importJson();
      if (res && res.ok && res.data) {
        state = sanitizeState(res.data);
        try {
          localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify(state));
        } catch (_) {}
        renderAll();
        showToast('Sauvegarde importée avec succès.');
      } else if (res && !res.canceled) {
        showToast(res.error || "Échec de l'importation JSON.");
      }
      return;
    }

    // Fallback navigateur
    els.fallbackImportInput.value = '';
    els.fallbackImportInput.click();
  }

  async function handleFallbackImportFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.habits)) {
        showToast("Le fichier sélectionné n'est pas une sauvegarde valide.");
        return;
      }
      state = sanitizeState(parsed);
      await savePersistedData();
      renderAll();
      showToast('Sauvegarde importée avec succès.');
    } catch (_) {
      showToast('Impossible de lire ce fichier JSON.');
    }
  }

  // Initialisation
  async function init() {
    initPeriodSelectors();
    await loadPersistedData();

    if (window.desktopAPI && typeof window.desktopAPI.getStoragePath === 'function') {
      try {
        const p = await window.desktopAPI.getStoragePath();
        if (p) {
          els.storagePathInfo.textContent = `Fichier de sauvegarde locale : ${p}`;
        }
      } catch (_) {}
    }

    // Écouteurs d'événements
    els.prevMonthBtn.addEventListener('click', () => changeMonth(-1));
    els.nextMonthBtn.addEventListener('click', () => changeMonth(1));

    els.monthSelect.addEventListener('change', (e) => {
      selectedMonth = Number(e.target.value);
      renderAll();
    });

    els.yearSelect.addEventListener('change', (e) => {
      selectedYear = Number(e.target.value);
      renderAll();
    });

    els.todayBtn.addEventListener('click', () => {
      const t = new Date();
      selectedYear = t.getFullYear();
      selectedMonth = t.getMonth();
      syncPeriodSelectors();
      renderAll();
    });

    els.addHabitForm.addEventListener('submit', (e) => {
      e.preventDefault();
      addHabit(els.habitNameInput.value);
    });

    els.exportBtn.addEventListener('click', handleExport);
    els.importBtn.addEventListener('click', handleImport);
    els.fallbackImportInput.addEventListener('change', handleFallbackImportFile);

    renderAll();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
