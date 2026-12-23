import { api } from '../api.js';
import {
  toast, esc, statusBadge, priorityBadge, directionBadge, skeletonRows, emptyState, fmtDate,
  iconInbox, iconSend, iconCheck, iconAlert,
  donutChart, statRow, asidePanel, asideSkeleton, rowDot, openAssignDialog
} from '../ui.js';

/** Registre — les filtres sont réinitialisés à chaque navigation (Problème 1 du reviewer). */
export function renderMails(root, ctx) {
  // Lire les filtres depuis l'URL à chaque rendu : pas de variable module persistante.
  const params = new URLSearchParams(location.search);
  const filters = {
    q:         params.get('q')         || '',
    direction: params.get('direction') || '',
    status:    params.get('status')    || '',
    priority:  params.get('priority')  || ''
  };

  root.innerHTML = `
  <div class="mail-card">
    <div class="toolbar">
      <h3>${ctx.permissions.isChef ? 'Registre global des courriers' : 'Mes saisies — suivi'}</h3>
      <a class="btn accent small" href="/saisie">＋ Nouvelle saisie</a>
    </div>
    <div class="filters">
      <select class="chip" id="f-direction">
        <option value="">Type : tous</option>
        <option value="IN"  ${filters.direction === 'IN'  ? 'selected' : ''}>Entrant</option>
        <option value="OUT" ${filters.direction === 'OUT' ? 'selected' : ''}>Sortant</option>
      </select>
      <select class="chip" id="f-status">
        <option value="">Statut : tous</option>
        ${[['RECU','Reçu'],['ASSIGNE','Assigné'],['VALIDE','Validé'],['REJETE','Rejeté'],['ARCHIVE','Archivé']]
          .map(([v, l]) => `<option value="${v}" ${filters.status === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
      <select class="chip" id="f-priority">
        <option value="">Priorité : toutes</option>
        <option value="BASSE"   ${filters.priority === 'BASSE'   ? 'selected' : ''}>Basse</option>
        <option value="NORMALE" ${filters.priority === 'NORMALE' ? 'selected' : ''}>Normale</option>
        <option value="URGENTE" ${filters.priority === 'URGENTE' ? 'selected' : ''}>Urgente</option>
      </select>
      <button class="btn ghost small" id="f-reset">Réinitialiser</button>
    </div>
    <div id="mails">${skeletonRows(6)}</div>
  </div>`;

  asidePanel(asideSkeleton());

  // Pré-remplir la barre de recherche globale depuis les filtres URL.
  const globalSearch = document.getElementById('global-search');
  if (globalSearch) {
    globalSearch.value = filters.q;
    let debounce = null;
    globalSearch.addEventListener('input', () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => { filters.q = globalSearch.value.trim(); load(); }, 300);
    });
  }

  const load = async () => {
    try {
      const { mails } = await api.mails(filters);
      const el = document.getElementById('mails');
      if (el) el.innerHTML = mails.length ? tableHtml(mails, ctx) : emptyState('Aucun courrier ne correspond à ces critères.');
      document.querySelectorAll('[data-quick]').forEach(btn =>
        btn.addEventListener('click', () => quick(btn, ctx)));
      renderAside(mails);
    } catch (err) { toast(err.message, 'error'); }
  };

  root.querySelector('#f-reset').addEventListener('click', () => {
    filters.q = ''; filters.direction = ''; filters.status = ''; filters.priority = '';
    root.querySelector('#f-direction').value = '';
    root.querySelector('#f-status').value = '';
    root.querySelector('#f-priority').value = '';
    if (globalSearch) globalSearch.value = '';
    history.replaceState({}, '', '/courriers');
    load();
  });

  root.querySelectorAll('#f-direction, #f-status, #f-priority').forEach(sel => {
    sel.addEventListener('change', () => {
      filters.direction = root.querySelector('#f-direction').value;
      filters.status    = root.querySelector('#f-status').value;
      filters.priority  = root.querySelector('#f-priority').value;
      load();
    });
  });

  load();
}

function renderAside(mails) {
  const total = mails.length;
  const valArchive = mails.filter(m => ['VALIDE', 'ARCHIVE'].includes(m.status)).length;
  const recus      = mails.filter(m => m.status === 'RECU').length;
  const assignes   = mails.filter(m => m.status === 'ASSIGNE').length;
  const rejetes    = mails.filter(m => m.status === 'REJETE').length;
  const entrants   = mails.filter(m => m.direction === 'IN').length;
  const sortants   = mails.filter(m => m.direction === 'OUT').length;
  const urgents    = mails.filter(m => m.priority === 'URGENTE' && m.status !== 'ARCHIVE').length;
  const pct = total ? Math.round((valArchive / total) * 100) : 0;

  asidePanel(`
    <div class="panel-block">
      <h4 class="panel-title">Taux de traitement</h4>
      ${donutChart([
        { value: valArchive, color: '#2DCE98', label: 'Validés / archivés' },
        { value: recus,      color: '#FFA800', label: 'Reçus' },
        { value: assignes,   color: '#4E8DF5', label: 'Assignés' },
        { value: rejetes,    color: '#F06449', label: 'Rejetés' }
      ], pct)}
    </div>
    <div class="panel-block">
      <h4 class="panel-title">Synthèse</h4>
      ${statRow('Entrants', entrants, iconInbox(), 'blue')}
      ${statRow('Sortants', sortants, iconSend(),  'mint')}
      ${statRow('Validés',  valArchive, iconCheck(), 'mint')}
      ${statRow('Urgents',  urgents,  iconAlert(), 'coral')}
    </div>
    <div class="promo-card">
      <span class="promo-emoji">✍️</span>
      <h4>Saisie rapide</h4>
      <p>Enregistrez un courrier entrant ou sortant en moins d'une minute.</p>
      <a class="btn accent small" href="/saisie">Saisir un courrier</a>
    </div>`);
}

function tableHtml(mails, ctx) {
  return `<table class="mail-table">
    <thead><tr><th></th><th>Référence &amp; objet</th><th>Flux</th><th>Statut</th><th>Priorité</th><th>PJ</th><th>Correspondant / Assigné</th><th>Date</th><th></th></tr></thead>
    <tbody>${mails.map(m => row(m, ctx)).join('')}</tbody></table>`;
}

function row(m, ctx) {
  const chef = ctx.permissions.isChef;
  const quick = [];
  if (chef && m.status === 'RECU') {
    quick.push(`<button class="btn small accent" data-quick="VALIDER"  data-id="${m.id}">Valider</button>`);
    quick.push(`<button class="btn small ghost"  data-quick="ASSIGNER" data-id="${m.id}">Assigner</button>`);
  }
  if (chef && m.status === 'ASSIGNE') {
    quick.push(`<button class="btn small ghost"  data-quick="VALIDER"  data-id="${m.id}">Valider</button>`);
    quick.push(`<button class="btn small ghost"  data-quick="ARCHIVER" data-id="${m.id}">Archiver</button>`);
  }
  if (chef && m.status === 'VALIDE') {
    quick.push(`<button class="btn small ghost"  data-quick="ARCHIVER" data-id="${m.id}">Archiver</button>`);
  }
  if (!chef && m.status === 'REJETE') {
    quick.push(`<a class="btn small ghost" href="/saisie/${m.id}">Corriger</a>`);
  }
  return `<tr>
    <td class="c-dot">${rowDot(m)}</td>
    <td><a class="ref-link" href="/courriers/${m.id}">${esc(m.reference)}</a>
        <span class="row-subject">${esc(m.subject)}</span></td>
    <td>${directionBadge(m.direction)}</td>
    <td>${statusBadge(m.status)}</td>
    <td>${priorityBadge(m.priority)}</td>
    <td>${m.has_attachment ? `<a href="/api/mails/${m.id}/attachment" target="_blank" title="${esc(m.attachment_name || '')}">📎</a>` : '—'}</td>
    <td class="small">${esc(m.correspondent)}<br><span class="muted">${esc(m.assigned_to || '—')}</span></td>
    <td class="small muted">${esc(String(m.received_date || '').slice(0, 10))}</td>
    <td class="c-actions">${quick.join('')}<a class="more" href="/courriers/${m.id}">⋯</a></td>
  </tr>`;
}

async function quick(btn, ctx) {
  const action = btn.dataset.quick;
  let body = { action };
  if (action === 'ASSIGNER') {
    const { users } = await api.users();
    const picked = await openAssignDialog(users.filter(u => u.is_active));
    if (!picked) return;
    body = { action, assignedToId: picked.assignedToId, comment: picked.comment };
  }
  try {
    await api.act(btn.dataset.id, body);
    toast('Action enregistrée.');
    ctx.refresh();
  } catch (err) { toast(err.message, 'error'); }
}
