import { api } from '../api.js';
import {
  toast, esc, statusBadge, priorityBadge, skeletonRows, emptyState, fmtDate,
  iconFolder, iconInbox, iconSend, iconCheck, iconAlert, iconArchive,
  avatarStack, donutChart, statRow, asidePanel, asideSkeleton, rowDot, openAssignDialog
} from '../ui.js';

export function renderDashboard(root, ctx) {
  root.innerHTML = `
  <section class="view-block">
    <div class="section-head"><h3>Dossiers récents</h3><a class="see-all" href="/courriers">Tout voir</a></div>
    <div class="folders-grid" id="folders">${skeletonRows(3)}</div>
  </section>
  <section class="view-block">
    <div class="section-head"><h3>Courriers reçus — en attente d\u2019action</h3><a class="see-all" href="/courriers?status=RECU">Registre complet</a></div>
    <div class="mail-card" id="pending">${skeletonRows(6)}</div>
  </section>
  <section class="view-block">
    <div class="section-head"><h3>Assignés / En cours</h3></div>
    <div class="mini-grid" id="shared">${skeletonRows(3)}</div>
  </section>`;

  asidePanel(asideSkeleton());

  (async () => {
    try {
      const [{ stats }, { mails: allMails }, { users }] = await Promise.all([
        api.stats(), api.mails({}), api.users()
      ]);
      const team = users.filter(u => u.is_active);

      // Cartes dossiers
      const folders = [
        { title: 'Courriers Entrants',      href: '/courriers?direction=IN',    value: stats.entrants,  meta: `Reçus aujourd\u2019hui : ${stats.recusAujourdhui}` },
        { title: 'En attente d\u2019action',     href: '/courriers?status=RECU',     value: stats.enAttente, meta: 'À contrôler et valider par le Chef de Service' },
        { title: 'Courriers Sortants',      href: '/courriers?direction=OUT',   value: stats.sortants,  meta: `Assignés en cours : ${stats.enCours}` }
      ];
      root.querySelector('#folders').innerHTML = folders.map(f => `
        <a class="folder-card" href="${f.href}">
          <span class="kebab" aria-hidden="true">⋮</span>
          <span class="f-icon">${iconFolder()}</span>
          <span class="f-count">${Number(f.value)}</span>
          <h4>${esc(f.title)}</h4>
          <span class="f-meta">${esc(f.meta)}</span>
          ${avatarStack(team.map(u => u.full_name))}
        </a>`).join('');

      // Tableau : courriers RECU (10 max)
      const pending = allMails.filter(m => m.status === 'RECU').slice(0, 10);
      root.querySelector('#pending').innerHTML = pending.length
        ? `<table class="mail-table"><thead><tr><th></th><th>Référence &amp; objet</th><th>Statut</th><th>Priorité</th><th>Correspondant</th><th>Date</th><th></th></tr></thead>
           <tbody>${pending.map(rowHtml).join('')}</tbody></table>`
        : emptyState('Aucun courrier en attente : le registre est à jour. ✅');

      // Mini-cartes assignées
      const shared = allMails.filter(m => m.status === 'ASSIGNE').slice(0, 3);
      root.querySelector('#shared').innerHTML = shared.length
        ? shared.map(m => `
          <a class="mini-card" href="/courriers/${m.id}">
            ${rowDot(m)}
            <span class="mc-body"><strong>${esc(m.reference)}</strong>
              <span class="mc-sub">${esc(m.assigned_to || 'Service Courrier')}</span></span>
            ${statusBadge(m.status)}
          </a>`).join('')
        : emptyState('Aucun courrier assigné en cours.');

      // Panneau droit : donut partition réelle par statut + légende + répartition
      const total = allMails.length;
      const valArchive = allMails.filter(m => ['VALIDE', 'ARCHIVE'].includes(m.status)).length;
      const recus     = allMails.filter(m => m.status === 'RECU').length;
      const assignes  = allMails.filter(m => m.status === 'ASSIGNE').length;
      const rejetes   = allMails.filter(m => m.status === 'REJETE').length;
      const entrants  = allMails.filter(m => m.direction === 'IN').length;
      const sortants  = allMails.filter(m => m.direction === 'OUT').length;
      const urgents   = allMails.filter(m => m.priority === 'URGENTE' && m.status !== 'ARCHIVE').length;
      const pct = total ? Math.round((valArchive / total) * 100) : 0;

      asidePanel(`
        <div class="panel-block">
          <h4 class="panel-title">Taux de traitement</h4>
          ${donutChart([
            { value: valArchive, color: '#2DCE98', label: 'Validés / archivés' },
            { value: recus,     color: '#FFA800', label: 'Reçus' },
            { value: assignes,  color: '#4E8DF5', label: 'Assignés' },
            { value: rejetes,   color: '#F06449', label: 'Rejetés' }
          ], pct)}
        </div>
        <div class="panel-block">
          <h4 class="panel-title">Répartition</h4>
          ${statRow('Entrants',  entrants,  iconInbox(), 'blue')}
          ${statRow('Sortants',  sortants,  iconSend(),  'mint')}
          ${statRow('Validés',   valArchive,iconCheck(),  'mint')}
          ${statRow('Urgents',   urgents,   iconAlert(), 'coral')}
        </div>
        <div class="promo-card">
          <span class="promo-emoji">⚡</span>
          <h4>Validation rapide</h4>
          <p>Contrôlez et validez les courriers reçus en un clic depuis la file d\u2019attente.</p>
          <a class="btn accent small" href="/courriers?status=RECU">Ouvrir la file</a>
        </div>`);

      root.querySelectorAll('[data-action]').forEach(btn =>
        btn.addEventListener('click', () => quickAction(btn, ctx, team)));
    } catch (err) { toast(err.message, 'error'); }
  })();
}

function rowHtml(m) {
  return `<tr>
    <td class="c-dot">${rowDot(m)}</td>
    <td><a class="ref-link" href="/courriers/${m.id}">${esc(m.reference)}</a>
        <span class="row-subject">${esc(m.subject)}</span>
        <span class="row-sub">${esc(m.correspondent)}</span></td>
    <td>${statusBadge(m.status)}</td>
    <td>${priorityBadge(m.priority)}</td>
    <td>${esc(m.correspondent)}</td>
    <td class="small muted">${esc(String(m.received_date || m.created_at || '').slice(0, 10))}</td>
    <td class="c-actions">
      <button class="btn small accent" data-action="VALIDER"  data-id="${m.id}">Valider</button>
      <button class="btn small ghost"  data-action="ASSIGNER" data-id="${m.id}">Assigner</button>
      ${m.has_attachment ? `<a class="btn small ghost" href="/api/mails/${m.id}/attachment" target="_blank">📎</a>` : ''}
      <a class="more" href="/courriers/${m.id}" aria-label="Détail">⋯</a>
    </td>
  </tr>`;
}

async function quickAction(btn, ctx, team) {
  const id = btn.dataset.id;
  const action = btn.dataset.action;
  let body = { action };
  if (action === 'ASSIGNER') {
    const picked = await openAssignDialog(team);
    if (!picked) return;
    body = { action, assignedToId: picked.assignedToId, comment: picked.comment };
  } else {
    body.comment = 'Validation rapide depuis le tableau de bord.';
  }
  try {
    await api.act(id, body);
    toast(`Action ${action.toLowerCase()} appliquée avec succès.`);
    ctx.refresh();
  } catch (err) { toast(err.message, 'error'); }
}
