const params = new URLSearchParams(window.location.search);
const pageId = params.get('pageId')?.trim() || '';
const imgUrlParam = params.get('imgUrl')?.trim() || '';

const AUTHOR_STORAGE_KEY = 'aproved_art_author';

const state = {
  arts: [],
  activeArtKey: null,
  pins: [],
  filter: 'all',
  activePinId: null,
  editingPinId: null,
  replyingPinId: null,
  draftCoords: null,
  isSaving: false,
  zoom: 1,
  pinsHidden: false,
  author: localStorage.getItem(AUTHOR_STORAGE_KEY) || '',
  approval: { isApproved: false, approvalNote: null, currentStatus: null },
};

const els = {
  pageTitle: document.getElementById('page-title'),
  artTabs: document.getElementById('art-tabs'),
  artScopeBadge: document.getElementById('art-scope-badge'),
  authorBtn: document.getElementById('author-btn'),
  authorLabel: document.getElementById('author-label'),
  zoomOutBtn: document.getElementById('zoom-out-btn'),
  zoomResetBtn: document.getElementById('zoom-reset-btn'),
  zoomInBtn: document.getElementById('zoom-in-btn'),
  togglePinsBtn: document.getElementById('toggle-pins-btn'),
  copyLinkBtn: document.getElementById('copy-link-btn'),
  fullscreenBtn: document.getElementById('fullscreen-btn'),
  refreshBtn: document.getElementById('refresh-btn'),
  approveBtn: document.getElementById('approve-btn'),
  approvalBanner: document.getElementById('approval-banner'),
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
  pinAuthorInput: document.getElementById('pin-author-input'),
  pinType: document.getElementById('pin-type'),
  pinComment: document.getElementById('pin-comment'),
  submitPinBtn: document.getElementById('submit-pin-btn'),
  cancelPopover: document.getElementById('cancel-popover'),
  cancelPopoverBtn: document.getElementById('cancel-popover-btn'),
  feedbackList: document.getElementById('feedback-list'),
  countAll: document.getElementById('count-all'),
  countOpen: document.getElementById('count-open'),
  countResolved: document.getElementById('count-resolved'),
  modalBackdrop: document.getElementById('modal-backdrop'),
  modalTitle: document.getElementById('modal-title'),
  modalDesc: document.getElementById('modal-desc'),
  modalInputWrap: document.getElementById('modal-input-wrap'),
  modalInput: document.getElementById('modal-input'),
  modalClose: document.getElementById('modal-close'),
  modalCancel: document.getElementById('modal-cancel'),
  modalConfirm: document.getElementById('modal-confirm'),
  toast: document.getElementById('toast'),
};

let toastTimer;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2600);
}

function showError(msg) {
  els.errorBanner.textContent = msg;
  els.errorBanner.classList.remove('hidden');
}

function clearError() {
  els.errorBanner.classList.add('hidden');
  els.errorBanner.textContent = '';
}

function setAuthor(name) {
  const clean = name.trim().slice(0, 32);
  state.author = clean;
  if (clean) {
    localStorage.setItem(AUTHOR_STORAGE_KEY, clean);
  } else {
    localStorage.removeItem(AUTHOR_STORAGE_KEY);
  }
  els.authorLabel.textContent = clean || 'Seu nome';
  els.pinAuthorInput.value = clean;
}

function applyZoom() {
  const baseWidth = 680;
  els.artWrapper.style.width = `${Math.round(baseWidth * state.zoom)}px`;
  els.zoomResetBtn.textContent = `${Math.round(state.zoom * 100)}%`;
}

function getScopedPins() {
  if (!state.activeArtKey) return state.pins;
  return state.pins.filter((p) => (p.artKey || state.arts[0]?.key) === state.activeArtKey);
}

function getFilteredPins() {
  const scoped = getScopedPins();
  if (state.filter === 'open') return scoped.filter((p) => !p.resolved);
  if (state.filter === 'resolved') return scoped.filter((p) => p.resolved);
  return scoped;
}

function updateCounts() {
  const scoped = getScopedPins();
  const openCount = scoped.filter((p) => !p.resolved).length;
  const resolvedCount = scoped.length - openCount;
  els.countAll.textContent = scoped.length;
  els.countOpen.textContent = openCount;
  els.countResolved.textContent = resolvedCount;
}

function renderArtTabs() {
  if (state.arts.length <= 1) {
    els.artTabs.classList.add('hidden');
    els.artScopeBadge.classList.add('hidden');
    return;
  }

  els.artTabs.innerHTML = '';
  els.artTabs.classList.remove('hidden');

  for (const art of state.arts) {
    const openCount = state.pins.filter((p) => p.artKey === art.key && !p.resolved).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `art-tab ${art.key === state.activeArtKey ? 'active' : ''}`;
    btn.textContent = art.name;

    if (openCount > 0) {
      const countSpan = document.createElement('span');
      countSpan.className = 'art-tab-count';
      countSpan.textContent = openCount;
      btn.appendChild(countSpan);
    }

    btn.addEventListener('click', () => {
      state.activeArtKey = art.key;
      state.activePinId = null;
      closePopover();
      els.artImage.src = art.url;
      renderArtTabs();
      renderPins();
      renderSidebar();
    });

    els.artTabs.appendChild(btn);
  }

  const currentArt = state.arts.find((a) => a.key === state.activeArtKey);
  if (currentArt) {
    els.artScopeBadge.textContent = currentArt.name;
    els.artScopeBadge.classList.remove('hidden');
  }
}

function renderApprovalState() {
  if (!pageId) {
    els.approveBtn.classList.add('hidden');
    els.approvalBanner.classList.add('hidden');
    return;
  }

  els.approveBtn.classList.remove('hidden');
  if (state.approval.isApproved) {
    els.approveBtn.textContent = '✓ Arte Aprovada';
    els.approveBtn.classList.add('is-approved');
    els.approveBtn.disabled = true;

    if (state.approval.approvalNote) {
      els.approvalBanner.textContent = state.approval.approvalNote;
      els.approvalBanner.classList.remove('hidden');
    } else {
      els.approvalBanner.textContent = `✅ Status no Notion: ${state.approval.currentStatus || 'Aprovado'}`;
      els.approvalBanner.classList.remove('hidden');
    }
  } else {
    els.approveBtn.textContent = '✓ Aprovar Arte';
    els.approveBtn.classList.remove('is-approved');
    els.approveBtn.disabled = false;
    els.approvalBanner.classList.add('hidden');
  }
}

function attachPinDrag(btn, pin) {
  let startX = 0;
  let startY = 0;
  let dragging = false;
  let moved = false;
  let nextXPct = pin.x;
  let nextYPct = pin.y;

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragging = true;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    btn.setPointerCapture(e.pointerId);
  });

  btn.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
    if (dist < 4 && !moved) return;

    moved = true;
    btn.classList.add('dragging');
    const rect = els.artImage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    nextXPct = Math.min(100, Math.max(0, Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(2))));
    nextYPct = Math.min(100, Math.max(0, Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(2))));
    btn.style.left = `${nextXPct}%`;
    btn.style.top = `${nextYPct}%`;
  });

  btn.addEventListener('pointerup', async (e) => {
    if (!dragging) return;
    dragging = false;
    btn.classList.remove('dragging');
    if (btn.hasPointerCapture(e.pointerId)) {
      btn.releasePointerCapture(e.pointerId);
    }

    if (!moved) {
      focusPin(pin.id, { scrollCanvas: false, scrollSidebar: true });
      return;
    }

    const prevX = pin.x;
    const prevY = pin.y;
    pin.x = nextXPct;
    pin.y = nextYPct;

    try {
      const res = await fetch('/api/pins', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blockId: pin.id,
          x: nextXPct,
          y: nextYPct,
          artKey: pin.artKey,
        }),
      });
      if (!res.ok) throw new Error('Falha ao mover pino.');
      showToast(`Pino #${pin.number} reposicionado`);
    } catch (err) {
      pin.x = prevX;
      pin.y = prevY;
      renderPins();
      showError(err.message);
    }
  });
}

function renderPins() {
  els.pinsLayer.innerHTML = '';
  els.pinsLayer.classList.toggle('pins-hidden', state.pinsHidden);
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

    attachPinDrag(btn, pin);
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

    // Cabeçalho
    const top = document.createElement('div');
    top.className = 'card-top';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'card-title';

    const numBadge = document.createElement('span');
    numBadge.className = 'badge-num';
    numBadge.textContent = pin.number;

    const typeBadge = document.createElement('span');
    typeBadge.className = 'badge-type';
    typeBadge.textContent = pin.type;

    titleWrap.append(numBadge, typeBadge);

    if (pin.author) {
      const authorBadge = document.createElement('span');
      authorBadge.className = 'badge-author';
      authorBadge.textContent = `• ${pin.author}`;
      titleWrap.appendChild(authorBadge);
    }
    top.appendChild(titleWrap);
    card.appendChild(top);

    // Comentário ou Modo Edição
    if (state.editingPinId === pin.id) {
      const editBox = document.createElement('div');
      editBox.className = 'edit-box';

      const textarea = document.createElement('textarea');
      textarea.className = 'edit-textarea';
      textarea.rows = 3;
      textarea.value = pin.comment;

      const editActions = document.createElement('div');
      editActions.className = 'edit-actions';

      const cancelEditBtn = document.createElement('button');
      cancelEditBtn.type = 'button';
      cancelEditBtn.className = 'btn-ghost';
      cancelEditBtn.textContent = 'Cancelar';
      cancelEditBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.editingPinId = null;
        renderSidebar();
      });

      const saveEditBtn = document.createElement('button');
      saveEditBtn.type = 'button';
      saveEditBtn.className = 'btn-primary';
      saveEditBtn.textContent = 'Salvar';
      saveEditBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const nextComment = textarea.value.trim();
        if (!nextComment) return;
        await updatePinComment(pin, nextComment);
      });

      editBox.addEventListener('click', (e) => e.stopPropagation());
      editActions.append(cancelEditBtn, saveEditBtn);
      editBox.append(textarea, editActions);
      card.appendChild(editBox);
    } else {
      const commentP = document.createElement('p');
      commentP.className = 'card-comment';
      commentP.textContent = pin.comment;
      card.appendChild(commentP);
    }

    // Respostas existentes
    if (pin.replies?.length > 0) {
      const repliesBox = document.createElement('div');
      repliesBox.className = 'replies-box';
      for (const reply of pin.replies) {
        const item = document.createElement('div');
        item.className = 'reply-item';
        if (reply.author) {
          const authorSpan = document.createElement('span');
          authorSpan.className = 'reply-author';
          authorSpan.textContent = `${reply.author}:`;
          item.appendChild(authorSpan);
        }
        item.appendChild(document.createTextNode(reply.text));
        repliesBox.appendChild(item);
      }
      card.appendChild(repliesBox);
    }

    // Campo de nova resposta inline
    if (state.replyingPinId === pin.id) {
      const replyForm = document.createElement('form');
      replyForm.className = 'reply-form';
      replyForm.addEventListener('click', (e) => e.stopPropagation());

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'reply-input';
      input.placeholder = 'Escrever resposta...';
      input.required = true;

      const sendBtn = document.createElement('button');
      sendBtn.type = 'submit';
      sendBtn.className = 'btn-primary';
      sendBtn.textContent = 'Enviar';

      replyForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        sendBtn.disabled = true;
        await submitReply(pin, text);
      });

      replyForm.append(input, sendBtn);
      card.appendChild(replyForm);
      setTimeout(() => input.focus(), 0);
    }

    // Ações do card
    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const resolveBtn = document.createElement('button');
    resolveBtn.type = 'button';
    resolveBtn.className = `btn-resolve ${pin.resolved ? 'is-resolved' : ''}`;
    resolveBtn.textContent = pin.resolved ? '✓ Resolvido' : 'Resolver';
    resolveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleResolve(pin);
    });

    const rightActions = document.createElement('div');
    rightActions.className = 'card-actions-right';

    const replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.className = 'btn-text';
    replyBtn.textContent = 'Responder';
    replyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.replyingPinId = state.replyingPinId === pin.id ? null : pin.id;
      renderSidebar();
    });

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn-text';
    editBtn.textContent = 'Editar';
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.editingPinId = state.editingPinId === pin.id ? null : pin.id;
      renderSidebar();
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn-text btn-delete';
    deleteBtn.textContent = 'Excluir';
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deletePin(pin);
    });

    rightActions.append(replyBtn, editBtn, deleteBtn);
    actions.append(resolveBtn, rightActions);
    card.appendChild(actions);

    card.addEventListener('click', () => {
      focusPin(pin.id, { scrollCanvas: true, scrollSidebar: false });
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
  els.pinAuthorInput.value = state.author;

  const popWidth = 300;
  const popHeight = 320;
  const left = Math.min(window.innerWidth - popWidth - 16, Math.max(16, clientX + 12));
  const top = Math.min(window.innerHeight - popHeight - 16, Math.max(16, clientY - 20));

  els.pinPopover.style.left = `${left}px`;
  els.pinPopover.style.top = `${top}px`;
  els.pinPopover.classList.remove('hidden');
  els.pinComment.focus();
}

let modalConfirmHandler = null;
function openModal({ title, desc, showInput = false, inputValue = '', confirmText = 'Confirmar', onConfirm }) {
  els.modalTitle.textContent = title;
  els.modalDesc.textContent = desc;
  els.modalConfirm.textContent = confirmText;
  els.modalConfirm.disabled = false;
  els.modalInputWrap.classList.toggle('hidden', !showInput);
  els.modalInput.value = inputValue;
  modalConfirmHandler = onConfirm;
  els.modalBackdrop.classList.remove('hidden');
  if (showInput) setTimeout(() => els.modalInput.focus(), 0);
}

function closeModal() {
  els.modalBackdrop.classList.add('hidden');
  modalConfirmHandler = null;
}

async function loadReview() {
  if (!pageId) {
    els.pageTitle.textContent = 'Aproved Art';
    els.emptyConfig.classList.remove('hidden');
    els.artWrapper.classList.add('hidden');
    renderApprovalState();
    return;
  }

  els.emptyConfig.classList.add('hidden');
  clearError();

  try {
    const res = await fetch(`/api/pins?pageId=${encodeURIComponent(pageId)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao carregar dados do Notion.');

    els.pageTitle.textContent = data.pageTitle || 'Revisão de Arte';

    const notionArts = Array.isArray(data.arts) ? data.arts : [];
    if (imgUrlParam && !notionArts.some((a) => a.url === imgUrlParam)) {
      state.arts = [{ key: 'Principal', name: 'Arte Principal', url: imgUrlParam }, ...notionArts];
    } else {
      state.arts = notionArts;
    }

    if (state.arts.length === 0) {
      showError(
        'Nenhuma imagem encontrada. Passe ?imgUrl=... na URL ou anexe uma ou mais imagens na página do Notion.'
      );
      els.artWrapper.classList.add('hidden');
    } else {
      if (!state.activeArtKey || !state.arts.some((a) => a.key === state.activeArtKey)) {
        state.activeArtKey = state.arts[0].key;
      }
      const activeArt = state.arts.find((a) => a.key === state.activeArtKey);
      els.artImage.src = activeArt.url;
      els.artWrapper.classList.remove('hidden');
    }

    state.pins = data.pins || [];
    state.approval = data.approval || { isApproved: false };

    renderArtTabs();
    renderApprovalState();
    renderPins();
    renderSidebar();
  } catch (err) {
    showError(err.message);
  }
}

async function toggleResolve(pin) {
  const nextState = !pin.resolved;
  pin.resolved = nextState;
  renderArtTabs();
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
    showToast(nextState ? `Pino #${pin.number} resolvido` : `Pino #${pin.number} reaberto`);
  } catch (err) {
    pin.resolved = !nextState;
    renderArtTabs();
    renderPins();
    renderSidebar();
    showError(err.message);
  }
}

async function updatePinComment(pin, nextComment) {
  try {
    const res = await fetch('/api/pins', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blockId: pin.id,
        comment: nextComment,
        artKey: pin.artKey,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Falha ao editar comentário.');
    }
    pin.comment = nextComment;
    state.editingPinId = null;
    renderPins();
    renderSidebar();
    showToast(`Pino #${pin.number} atualizado`);
  } catch (err) {
    showError(err.message);
  }
}

async function submitReply(pin, text) {
  try {
    const res = await fetch('/api/pins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'reply',
        blockId: pin.id,
        author: state.author || null,
        text,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao enviar resposta.');

    pin.replies = [...(pin.replies || []), data.reply];
    state.replyingPinId = null;
    renderSidebar();
    showToast('Resposta salva no Notion');
  } catch (err) {
    showError(err.message);
  }
}

async function deletePin(pin) {
  openModal({
    title: `Excluir ajuste #${pin.number}?`,
    desc: 'Este pino será removido da arte e arquivado na página do Notion.',
    confirmText: 'Excluir',
    onConfirm: async () => {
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
        closeModal();
        renderArtTabs();
        renderPins();
        renderSidebar();
        showToast(`Pino #${pin.number} excluído`);
      } catch (err) {
        closeModal();
        showError(err.message);
      }
    },
  });
}

// Eventos
setAuthor(state.author);
applyZoom();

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

  const typedAuthor = els.pinAuthorInput.value.trim();
  if (typedAuthor !== state.author) {
    setAuthor(typedAuthor);
  }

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
        author: state.author || null,
        artKey: state.activeArtKey || 'Principal',
        comment,
      }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao salvar pino no Notion.');

    state.pins.push(data.pin);
    state.activePinId = data.pin.id;
    closePopover();
    renderArtTabs();
    renderPins();
    renderSidebar();
    showToast(`Ajuste #${data.pin.number} salvo no Notion`);
  } catch (err) {
    showError(err.message);
  } finally {
    state.isSaving = false;
    els.submitPinBtn.disabled = false;
    els.submitPinBtn.textContent = 'Salvar pino';
  }
});

els.authorBtn.addEventListener('click', () => {
  openModal({
    title: 'Identificação do revisor',
    desc: 'Seu nome aparecerá nos novos comentários e na aprovação (sem necessidade de login).',
    showInput: true,
    inputValue: state.author,
    confirmText: 'Salvar nome',
    onConfirm: () => {
      setAuthor(els.modalInput.value);
      closeModal();
      showToast(state.author ? `Identificado como ${state.author}` : 'Nome removido');
    },
  });
});

els.approveBtn.addEventListener('click', () => {
  if (state.approval.isApproved) return;
  const openCount = state.pins.filter((p) => !p.resolved).length;
  const warning =
    openCount > 0
      ? `Atenção: ainda há ${openCount} ajuste(s) em aberto. Deseja aprovar a arte mesmo assim?`
      : 'Confirmar a aprovação final desta arte? O status será atualizado no Notion.';

  openModal({
    title: 'Aprovar arte final',
    desc: warning,
    showInput: !state.author,
    inputValue: state.author,
    confirmText: '✓ Confirmar Aprovação',
    onConfirm: async () => {
      const reviewer = (els.modalInput.value || state.author || '').trim();
      if (reviewer) setAuthor(reviewer);

      els.modalConfirm.disabled = true;
      els.modalConfirm.textContent = 'Aprovando...';
      try {
        const res = await fetch('/api/pins', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'approve',
            pageId,
            author: state.author || 'Cliente',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao aprovar arte.');

        state.approval = {
          ...state.approval,
          isApproved: true,
          approvalNote: data.approvalNote,
          currentStatus: data.approvedOption || 'Aprovado',
        };
        closeModal();
        renderApprovalState();
        showToast('Arte aprovada com sucesso!');
      } catch (err) {
        closeModal();
        showError(err.message);
      }
    },
  });
});

els.zoomInBtn.addEventListener('click', () => {
  state.zoom = Math.min(1.75, Number((state.zoom + 0.15).toFixed(2)));
  applyZoom();
});

els.zoomOutBtn.addEventListener('click', () => {
  state.zoom = Math.max(0.5, Number((state.zoom - 0.15).toFixed(2)));
  applyZoom();
});

els.zoomResetBtn.addEventListener('click', () => {
  state.zoom = 1;
  applyZoom();
});

els.togglePinsBtn.addEventListener('click', () => {
  state.pinsHidden = !state.pinsHidden;
  els.togglePinsBtn.classList.toggle('active-toggle', state.pinsHidden);
  renderPins();
  showToast(state.pinsHidden ? 'Pinos ocultos' : 'Pinos visíveis');
});

els.copyLinkBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    showToast('Link de revisão copiado!');
  } catch {
    showToast('Copie o link pela barra do navegador');
  }
});

els.fullscreenBtn.addEventListener('click', () => {
  if (window.self !== window.top) {
    window.open(window.location.href, '_blank', 'noopener');
    return;
  }
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.();
  } else {
    document.exitFullscreen?.();
  }
});

els.cancelPopover.addEventListener('click', closePopover);
els.cancelPopoverBtn.addEventListener('click', closePopover);
els.refreshBtn.addEventListener('click', loadReview);

els.modalClose.addEventListener('click', closeModal);
els.modalCancel.addEventListener('click', closeModal);
els.modalConfirm.addEventListener('click', () => modalConfirmHandler?.());
els.modalBackdrop.addEventListener('click', (e) => {
  if (e.target === els.modalBackdrop) closeModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closePopover();
    closeModal();
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !els.pinPopover.classList.contains('hidden')) {
    els.pinForm.requestSubmit();
  }
});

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
