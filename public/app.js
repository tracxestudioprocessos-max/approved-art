const params = new URLSearchParams(window.location.search);
let pageId = params.get('pageId')?.trim() || '';
let imgUrlParam = params.get('imgUrl')?.trim() || '';

const state = {
  pins: [],
  filter: 'all',
  activePinId: null,
  draftCoords: null,
  isSaving: false,
};

const els = {
  pageTitle: document.getElementById('page-title'),
  emptyConfig: document.getElementById('empty-config'),
  manualForm: document.getElementById('manual-form'),
  manualPageId: document.getElementById('manual-page-id'),
  manualImgUrl: document.getElementById('manual-img-url'),
  errorBanner: document.getElementById('error-banner'),
  artWrapper: document.getElementById('art-wrapper'),
  imageStage: document.getElementById('image-stage'),
  artImage: document.getElementById('art-image'),
  pinsLayer: document.getElementById('pins-layer'),
  draftPin: document.getElementById('draft-pin'),
  pinPopover: document.getElementById('pin-popover'),
  pinForm: document.getElementById('pin-form'),
  pinType: document.getElementById('pin-type'),
  pinComment: document.getElementById('pin-comment'),
  submitPinBtn: document.getElementById('submit-pin-btn'),
  cancelPopover: document.getElementById('cancel-popover'),
  cancelPopoverBtn: document.getElementById('cancel-popover-btn'),
  feedbackList: document.getElementById('feedback-list'),
  refreshBtn: document.getElementById('refresh-btn'),
  countAll: document.getElementById('count-all'),
  countOpen: document.getElementById('count-open'),
  countResolved: document.getElementById('count-resolved'),
};

function showError(msg) {
  els.errorBanner.textContent = msg;
  els.errorBanner.classList.remove('hidden');
}

function clearError() {
  els.errorBanner.classList.add('hidden');
  els.errorBanner.textContent = '';
}

function getFilteredPins() {
  if (state.filter === 'open') return state.pins.filter((p) => !p.resolved);
  if (state.filter === 'resolved') return state.pins.filter((p) => p.resolved);
  return state.pins;
}

function updateCounts() {
  const openCount = state.pins.filter((p) => !p.resolved).length;
  const resolvedCount = state.pins.length - openCount;
  els.countAll.textContent = state.pins.length;
  els.countOpen.textContent = openCount;
  els.countResolved.textContent = resolvedCount;
}

function renderPins() {
  els.pinsLayer.innerHTML = '';
  const visiblePins = getFilteredPins();

  for (const pin of visiblePins) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pin';
    if (pin.resolved) btn.classList.add('resolved');
    if (pin.id === state.activePinId) btn.classList.add('active');

    btn.style.left = `${pin.x}%`;
    btn.style.top = `${pin.y}%`;
    btn.dataset.pinId = pin.id;
    btn.title = `#${pin.number} [${pin.type}] ${pin.comment}`;

    const label = document.createElement('span');
    label.textContent = pin.number;
    btn.appendChild(label);

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      focusPin(pin.id, { scrollCanvas: false, scrollSidebar: true });
    });

    els.pinsLayer.appendChild(btn);
  }
}

function renderSidebar() {
  updateCounts();
  const visiblePins = getFilteredPins();

  if (visiblePins.length === 0) {
    els.feedbackList.innerHTML =
      '<div class="empty-list">Nenhum ajuste neste filtro.<br />Clique na arte para adicionar.</div>';
    return;
  }

  els.feedbackList.innerHTML = '';
  for (const pin of visiblePins) {
    const card = document.createElement('div');
    card.className = 'feedback-card';
    if (pin.resolved) card.classList.add('resolved');
    if (pin.id === state.activePinId) card.classList.add('active');
    card.dataset.pinId = pin.id;

    card.innerHTML = `
      <div class="card-top">
        <div class="card-title">
          <span class="badge-num">${pin.number}</span>
          <span class="badge-type"></span>
        </div>
      </div>
      <p class="card-comment"></p>
      <div class="card-actions">
        <button type="button" class="btn-resolve ${pin.resolved ? 'is-resolved' : ''}">
          ${pin.resolved ? '✓ Resolvido' : 'Marcar resolvido'}
        </button>
        <button type="button" class="btn-delete">Excluir</button>
      </div>
    `;

    card.querySelector('.badge-type').textContent = pin.type;
    card.querySelector('.card-comment').textContent = pin.comment;

    card.addEventListener('click', () => {
      focusPin(pin.id, { scrollCanvas: true, scrollSidebar: false });
    });

    card.querySelector('.btn-resolve').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleResolve(pin);
    });

    card.querySelector('.btn-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      deletePin(pin);
    });

    els.feedbackList.appendChild(card);
  }
}

function focusPin(pinId, { scrollCanvas = false, scrollSidebar = false } = {}) {
  state.activePinId = pinId;
  renderPins();
  renderSidebar();

  const pinEl = els.pinsLayer.querySelector(`[data-pin-id="${pinId}"]`);
  if (pinEl && scrollCanvas) {
    pinEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    pinEl.classList.add('pulse');
    setTimeout(() => pinEl.classList.remove('pulse'), 1800);
  }

  const cardEl = els.feedbackList.querySelector(`[data-pin-id="${pinId}"]`);
  if (cardEl && scrollSidebar) {
    cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function closePopover() {
  state.draftCoords = null;
  els.pinPopover.classList.add('hidden');
  els.draftPin.classList.add('hidden');
  els.pinComment.value = '';
}

function openPopover(clientX, clientY, xPct, yPct) {
  state.draftCoords = { x: xPct, y: yPct };
  els.draftPin.style.left = `${xPct}%`;
  els.draftPin.style.top = `${yPct}%`;
  els.draftPin.classList.remove('hidden');

  const popWidth = 290;
  const popHeight = 250;
  const left = Math.min(window.innerWidth - popWidth - 16, Math.max(16, clientX + 12));
  const top = Math.min(window.innerHeight - popHeight - 16, Math.max(16, clientY - 20));

  els.pinPopover.style.left = `${left}px`;
  els.pinPopover.style.top = `${top}px`;
  els.pinPopover.classList.remove('hidden');
  els.pinComment.focus();
}

async function loadReview() {
  if (!pageId) {
    els.pageTitle.textContent = 'Aproved Art';
    els.emptyConfig.classList.remove('hidden');
    els.artWrapper.classList.add('hidden');
    return;
  }

  els.emptyConfig.classList.add('hidden');
  clearError();

  try {
    const res = await fetch(`/api/pins?pageId=${encodeURIComponent(pageId)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao carregar dados do Notion.');

    els.pageTitle.textContent = data.pageTitle || 'Revisão de Arte';
    const finalImgUrl = imgUrlParam || data.imageUrl;

    if (!finalImgUrl) {
      showError(
        'Nenhuma imagem encontrada. Passe ?imgUrl=... na URL ou anexe uma imagem na página do Notion.'
      );
      els.artWrapper.classList.add('hidden');
    } else {
      els.artImage.src = finalImgUrl;
      els.artWrapper.classList.remove('hidden');
    }

    state.pins = data.pins || [];
    renderPins();
    renderSidebar();
  } catch (err) {
    showError(err.message);
  }
}

async function toggleResolve(pin) {
  const nextState = !pin.resolved;
  pin.resolved = nextState;
  renderPins();
  renderSidebar();

  try {
    const res = await fetch('/api/pins', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blockId: pin.id, resolved: nextState }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Falha ao atualizar status.');
    }
  } catch (err) {
    pin.resolved = !nextState;
    renderPins();
    renderSidebar();
    showError(err.message);
  }
}

async function deletePin(pin) {
  if (!confirm(`Excluir o ajuste #${pin.number}?`)) return;

  try {
    const res = await fetch(`/api/pins?blockId=${encodeURIComponent(pin.id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Falha ao excluir pino.');
    }
    state.pins = state.pins.filter((p) => p.id !== pin.id);
    if (state.activePinId === pin.id) state.activePinId = null;
    renderPins();
    renderSidebar();
  } catch (err) {
    showError(err.message);
  }
}

// Eventos
els.imageStage.addEventListener('click', (e) => {
  if (e.target.closest('.pin')) return;
  const rect = els.artImage.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const xPct = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(2));
  const yPct = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(2));
  openPopover(e.clientX, e.clientY, xPct, yPct);
});

els.pinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.draftCoords || state.isSaving) return;

  const comment = els.pinComment.value.trim();
  if (!comment) return;

  state.isSaving = true;
  els.submitPinBtn.disabled = true;
  els.submitPinBtn.textContent = 'Salvando...';
  clearError();

  try {
    const res = await fetch('/api/pins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pageId,
        x: state.draftCoords.x,
        y: state.draftCoords.y,
        type: els.pinType.value,
        comment,
      }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao salvar pino no Notion.');

    state.pins.push(data.pin);
    state.activePinId = data.pin.id;
    closePopover();
    renderPins();
    renderSidebar();
  } catch (err) {
    showError(err.message);
  } finally {
    state.isSaving = false;
    els.submitPinBtn.disabled = false;
    els.submitPinBtn.textContent = 'Salvar pino';
  }
});

els.cancelPopover.addEventListener('click', closePopover);
els.cancelPopoverBtn.addEventListener('click', closePopover);
els.refreshBtn.addEventListener('click', loadReview);

document.querySelectorAll('.filter-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.filter = btn.dataset.filter;
    renderPins();
    renderSidebar();
  });
});

els.manualForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const nextPageId = els.manualPageId.value.trim();
  const nextImg = els.manualImgUrl.value.trim();
  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set('pageId', nextPageId);
  if (nextImg) nextUrl.searchParams.set('imgUrl', nextImg);
  window.location.href = nextUrl.toString();
});

loadReview();
