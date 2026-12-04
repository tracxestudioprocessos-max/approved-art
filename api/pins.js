const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const TOGGLE_TITLE = '📌 Feedbacks Visuais (Aproved Art)';

const PIN_REGEX =
  /^#(\d+)\s+\[([^\]]+)\]\s+(?:\[@([^\]]+)\]\s+)?(?:\{([^}]+)\}\s+)?([\s\S]*?)\s+\((\d+(?:\.\d+)?)%,\s*(\d+(?:\.\d+)?)%\)$/;
const REPLY_REGEX = /^↳\s+(?:\[@([^\]]+)\]\s+)?([\s\S]+)$/;
const APPROVAL_CALLOUT_PREFIX = '✅ Arte aprovada';

function normalizeId(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/-/g, '').trim();
  return /^[a-f0-9]{32}$/i.test(cleaned) ? cleaned.toLowerCase() : null;
}

function getPlainText(richText = []) {
  return richText.map((item) => item.plain_text || '').join('');
}

async function notionFetch(path, token, options = {}) {
  const res = await fetch(`${NOTION_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Notion API error (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function fetchAllChildren(blockId, token) {
  const results = [];
  let cursor;
  do {
    const qs = cursor ? `?page_size=100&start_cursor=${encodeURIComponent(cursor)}` : '?page_size=100';
    const data = await notionFetch(`/blocks/${blockId}/children${qs}`, token);
    results.push(...(data.results || []));
    cursor = data.has_more ? data.next_cursor : null;
  } while (cursor);
  return results;
}

function extractPageTitle(page) {
  const props = page.properties || {};
  for (const prop of Object.values(props)) {
    if (prop?.type === 'title') {
      return getPlainText(prop.title) || 'Sem título';
    }
  }
  return 'Revisão de Arte';
}

function cleanArtName(rawName, fallback) {
  if (!rawName) return fallback;
  const withoutExt = rawName.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').trim();
  return (withoutExt || fallback).replace(/[{}]/g, '').slice(0, 40);
}

function extractArts(page, topBlocks) {
  const arts = [];
  const seenKeys = new Set();

  function addArt(name, url) {
    if (!url) return;
    const baseName = cleanArtName(name, `Arte ${arts.length + 1}`);
    let uniqueName = baseName;
    let suffix = 2;
    while (seenKeys.has(uniqueName.toLowerCase())) {
      uniqueName = `${baseName} (${suffix++})`;
    }
    seenKeys.add(uniqueName.toLowerCase());
    arts.push({ key: uniqueName, name: uniqueName, url });
  }

  const props = page.properties || {};
  const preferredNames = ['Artes', 'Arte', 'Imagens', 'Imagem', 'Email', 'E-mail', 'Preview', 'Arquivos', 'Arquivo'];
  const entries = Object.entries(props).sort(([a], [b]) => {
    const ia = preferredNames.findIndex((n) => n.toLowerCase() === a.toLowerCase());
    const ib = preferredNames.findIndex((n) => n.toLowerCase() === b.toLowerCase());
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  for (const [, prop] of entries) {
    if (prop?.type === 'files' && Array.isArray(prop.files)) {
      for (const file of prop.files) {
        const url = file.type === 'external' ? file.external?.url : file.file?.url;
        addArt(file.name, url);
      }
    } else if (prop?.type === 'url' && prop.url) {
      addArt('Arte Principal', prop.url);
    }
  }

  for (const block of topBlocks) {
    if (block.type === 'image') {
      const url = block.image?.type === 'external' ? block.image.external?.url : block.image?.file?.url;
      const caption = getPlainText(block.image?.caption);
      addArt(caption || `Arte ${arts.length + 1}`, url);
    }
  }

  return arts;
}

function findStatusProperty(page) {
  const props = page.properties || {};
  const preferred = ['Status', 'Estado', 'Etapa', 'Fase', 'Aprovação', 'Aprovacao'];
  const entries = Object.entries(props).sort(([a], [b]) => {
    const ia = preferred.findIndex((n) => n.toLowerCase() === a.toLowerCase());
    const ib = preferred.findIndex((n) => n.toLowerCase() === b.toLowerCase());
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  for (const [name, prop] of entries) {
    if (prop?.type === 'status') {
      return { name, type: 'status', currentValue: prop.status?.name || null };
    }
  }
  for (const [name, prop] of entries) {
    if (prop?.type === 'select' && preferred.some((p) => p.toLowerCase() === name.toLowerCase())) {
      return { name, type: 'select', currentValue: prop.select?.name || null };
    }
  }
  return null;
}

async function resolveApprovalMeta(page, token, topBlocks) {
  const statusProp = findStatusProperty(page);
  const approvalBlock = topBlocks.find(
    (b) => b.type === 'callout' && getPlainText(b.callout?.rich_text).startsWith(APPROVAL_CALLOUT_PREFIX)
  );

  let approvedOption = null;
  if (statusProp && page.parent?.database_id) {
    try {
      const db = await notionFetch(`/databases/${page.parent.database_id}`, token);
      const schemaProp = db.properties?.[statusProp.name];
      const options =
        statusProp.type === 'status' ? schemaProp?.status?.options : schemaProp?.select?.options;

      if (Array.isArray(options)) {
        const envTarget = process.env.NOTION_APPROVED_STATUS?.trim().toLowerCase();
        const match =
          (envTarget && options.find((o) => o.name.toLowerCase() === envTarget)) ||
          options.find((o) => /aprovad|approved/i.test(o.name)) ||
          options.find((o) => /conclu|done|finaliz/i.test(o.name));
        if (match) approvedOption = match.name;
      }
    } catch {
      // Ignora erro caso o database schema não esteja acessível
    }
  }

  const isStatusApproved = Boolean(
    statusProp?.currentValue && /aprovad|approved/i.test(statusProp.currentValue)
  );

  return {
    propertyName: statusProp?.name || null,
    propertyType: statusProp?.type || null,
    currentStatus: statusProp?.currentValue || null,
    approvedOption,
    isApproved: isStatusApproved || Boolean(approvalBlock),
    approvalNote: approvalBlock ? getPlainText(approvalBlock.callout?.rich_text) : null,
  };
}

function parsePinBlock(block, defaultArtKey) {
  if (block.type !== 'to_do') return null;
  const text = getPlainText(block.to_do?.rich_text);
  const match = text.match(PIN_REGEX);
  if (!match) return null;

  return {
    id: block.id,
    number: Number(match[1]),
    type: match[2].trim(),
    author: match[3] ? match[3].trim() : null,
    artKey: match[4] ? match[4].trim() : defaultArtKey,
    comment: match[5].trim(),
    x: Number(match[6]),
    y: Number(match[7]),
    resolved: Boolean(block.to_do?.checked),
    hasChildren: Boolean(block.has_children),
    replies: [],
  };
}

function parseReplyBlock(block) {
  if (block.type !== 'paragraph') return null;
  const text = getPlainText(block.paragraph?.rich_text).trim();
  if (!text) return null;

  const match = text.match(REPLY_REGEX);
  if (match) {
    return {
      id: block.id,
      author: match[1] ? match[1].trim() : null,
      text: match[2].trim(),
      createdAt: block.created_time,
    };
  }

  return {
    id: block.id,
    author: null,
    text,
    createdAt: block.created_time,
  };
}

function sanitizeTag(str, forbiddenRegex) {
  return String(str || '').replace(forbiddenRegex, '').trim();
}

function buildPinRichText({ number, type, author, artKey, comment, x, y }) {
  const typeColorMap = {
    'Alterar Texto': 'blue',
    'Trocar Imagem': 'purple',
    'Ajustar Cor/Layout': 'orange',
    Remover: 'red',
    Outro: 'default',
  };

  const parts = [
    {
      type: 'text',
      text: { content: `#${number} ` },
      annotations: { bold: true },
    },
    {
      type: 'text',
      text: { content: `[${sanitizeTag(type, /[\[\]]/g) || 'Outro'}] ` },
      annotations: { bold: true, color: typeColorMap[type] || 'default' },
    },
  ];

  const cleanAuthor = sanitizeTag(author, /[\[\]]/g);
  if (cleanAuthor) {
    parts.push({
      type: 'text',
      text: { content: `[@${cleanAuthor}] ` },
      annotations: { italic: true, color: 'gray' },
    });
  }

  const cleanArt = sanitizeTag(artKey, /[{}]/g);
  if (cleanArt) {
    parts.push({
      type: 'text',
      text: { content: `{${cleanArt}} ` },
      annotations: { color: 'gray' },
    });
  }

  parts.push(
    {
      type: 'text',
      text: { content: `${comment.trim()} ` },
    },
    {
      type: 'text',
      text: { content: `(${Number(x).toFixed(2)}%, ${Number(y).toFixed(2)}%)` },
      annotations: { code: true, color: 'gray' },
    }
  );

  return parts;
}

function buildReplyRichText(author, text) {
  const parts = [{ type: 'text', text: { content: '↳ ' }, annotations: { color: 'gray' } }];
  const cleanAuthor = sanitizeTag(author, /[\[\]]/g);
  if (cleanAuthor) {
    parts.push({
      type: 'text',
      text: { content: `[@${cleanAuthor}] ` },
      annotations: { bold: true, color: 'gray' },
    });
  }
  parts.push({ type: 'text', text: { content: text.trim() } });
  return parts;
}

async function findFeedbackToggle(pageBlocks) {
  return pageBlocks.find(
    (b) => b.type === 'toggle' && getPlainText(b.toggle?.rich_text).startsWith('📌 Feedbacks Visuais')
  );
}

async function ensureFeedbackToggle(pageId, topBlocks, token) {
  let toggle = await findFeedbackToggle(topBlocks);
  if (!toggle) {
    const created = await notionFetch(`/blocks/${pageId}/children`, token, {
      method: 'PATCH',
      body: JSON.stringify({
        children: [
          {
            object: 'block',
            type: 'toggle',
            toggle: {
              rich_text: [{ type: 'text', text: { content: TOGGLE_TITLE } }],
            },
          },
        ],
      }),
    });
    toggle = created.results[0];
  }
  return toggle;
}

async function assertPageAllowed(pageId, token) {
  const page = await notionFetch(`/pages/${pageId}`, token);
  const allowedDbId = normalizeId(process.env.NOTION_DATABASE_ID);
  if (allowedDbId) {
    const parentDbId = normalizeId(page.parent?.database_id);
    if (parentDbId !== allowedDbId) {
      const err = new Error('Esta página não pertence ao Database autorizado.');
      err.status = 403;
      throw err;
    }
  }
  return page;
}

export default async function handler(req, res) {
  const token = process.env.NOTION_TOKEN;
  if (!token) {
    return res.status(500).json({ error: 'NOTION_TOKEN não configurado nas variáveis de ambiente.' });
  }

  try {
    if (req.method === 'GET') {
      const pageId = normalizeId(req.query.pageId);
      if (!pageId) {
        return res.status(400).json({ error: 'Parâmetro pageId inválido ou ausente.' });
      }

      const [page, topBlocks] = await Promise.all([
        assertPageAllowed(pageId, token),
        fetchAllChildren(pageId, token),
      ]);

      const arts = extractArts(page, topBlocks);
      const defaultArtKey = arts[0]?.key || 'Principal';
      const toggle = await findFeedbackToggle(topBlocks);

      let pins = [];
      if (toggle) {
        const pinBlocks = await fetchAllChildren(toggle.id, token);
        pins = pinBlocks
          .map((b) => parsePinBlock(b, defaultArtKey))
          .filter(Boolean)
          .sort((a, b) => a.number - b.number);

        await Promise.all(
          pins
            .filter((p) => p.hasChildren)
            .map(async (p) => {
              const children = await fetchAllChildren(p.id, token);
              p.replies = children.map(parseReplyBlock).filter(Boolean);
            })
        );
      }

      const approval = await resolveApprovalMeta(page, token, topBlocks);

      return res.status(200).json({
        pageTitle: extractPageTitle(page),
        arts,
        imageUrl: arts[0]?.url || null,
        pins,
        approval,
      });
    }

    if (req.method === 'POST') {
      const body = req.body || {};

      // Ação 1: Adicionar resposta em um pino existente
      if (body.action === 'reply') {
        const blockId = normalizeId(body.blockId);
        const text = body.text?.trim();
        if (!blockId || !text) {
          return res.status(400).json({ error: 'blockId e texto da resposta são obrigatórios.' });
        }

        const appended = await notionFetch(`/blocks/${blockId}/children`, token, {
          method: 'PATCH',
          body: JSON.stringify({
            children: [
              {
                object: 'block',
                type: 'paragraph',
                paragraph: {
                  rich_text: buildReplyRichText(body.author, text),
                },
              },
            ],
          }),
        });

        const created = appended.results[0];
        return res.status(201).json({
          reply: {
            id: created.id,
            author: sanitizeTag(body.author, /[\[\]]/g) || null,
            text,
            createdAt: created.created_time,
          },
        });
      }

      // Ação 2: Aprovar arte (atualiza Status no Database + registra callout na página)
      if (body.action === 'approve') {
        const pageId = normalizeId(body.pageId);
        if (!pageId) {
          return res.status(400).json({ error: 'pageId inválido.' });
        }

        const [page, topBlocks] = await Promise.all([
          assertPageAllowed(pageId, token),
          fetchAllChildren(pageId, token),
        ]);

        const approvalMeta = await resolveApprovalMeta(page, token, topBlocks);
        let updatedProperty = false;

        if (approvalMeta.propertyName && approvalMeta.approvedOption) {
          const propPayload =
            approvalMeta.propertyType === 'status'
              ? { status: { name: approvalMeta.approvedOption } }
              : { select: { name: approvalMeta.approvedOption } };

          await notionFetch(`/pages/${pageId}`, token, {
            method: 'PATCH',
            body: JSON.stringify({
              properties: {
                [approvalMeta.propertyName]: propPayload,
              },
            }),
          });
          updatedProperty = true;
        }

        const cleanAuthor = sanitizeTag(body.author, /[\[\]]/g) || 'Cliente';
        const dateStr = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
        const approvalText = `${APPROVAL_CALLOUT_PREFIX} por ${cleanAuthor} em ${dateStr}`;

        await notionFetch(`/blocks/${pageId}/children`, token, {
          method: 'PATCH',
          body: JSON.stringify({
            children: [
              {
                object: 'block',
                type: 'callout',
                callout: {
                  icon: { type: 'emoji', emoji: '✅' },
                  color: 'green_background',
                  rich_text: [{ type: 'text', text: { content: approvalText } }],
                },
              },
            ],
          }),
        });

        return res.status(200).json({
          ok: true,
          updatedProperty,
          approvedOption: approvalMeta.approvedOption,
          approvalNote: approvalText,
        });
      }

      // Ação padrão: Criar novo pino
      const { pageId: rawPageId, x, y, type, comment, author, artKey } = body;
      const pageId = normalizeId(rawPageId);
      if (!pageId) {
        return res.status(400).json({ error: 'pageId inválido.' });
      }
      if (typeof x !== 'number' || typeof y !== 'number' || x < 0 || x > 100 || y < 0 || y > 100) {
        return res.status(400).json({ error: 'Coordenadas X/Y inválidas.' });
      }
      if (!comment || typeof comment !== 'string' || !comment.trim()) {
        return res.status(400).json({ error: 'O comentário é obrigatório.' });
      }

      await assertPageAllowed(pageId, token);
      const topBlocks = await fetchAllChildren(pageId, token);
      const toggle = await ensureFeedbackToggle(pageId, topBlocks, token);

      const existingBlocks = await fetchAllChildren(toggle.id, token);
      const existingPins = existingBlocks.map((b) => parsePinBlock(b, 'Principal')).filter(Boolean);
      const nextNumber = existingPins.reduce((max, p) => Math.max(max, p.number), 0) + 1;

      const pinPayload = {
        number: nextNumber,
        type: sanitizeTag(type || 'Outro', /[\[\]]/g) || 'Outro',
        author: sanitizeTag(author, /[\[\]]/g) || null,
        artKey: sanitizeTag(artKey || 'Principal', /[{}]/g) || 'Principal',
        comment: comment.trim(),
        x,
        y,
      };

      const appended = await notionFetch(`/blocks/${toggle.id}/children`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          children: [
            {
              object: 'block',
              type: 'to_do',
              to_do: {
                rich_text: buildPinRichText(pinPayload),
                checked: false,
              },
            },
          ],
        }),
      });

      const createdBlock = appended.results[0];
      return res.status(201).json({
        pin: {
          id: createdBlock.id,
          ...pinPayload,
          resolved: false,
          replies: [],
        },
      });
    }

    if (req.method === 'PATCH') {
      const { blockId: rawBlockId, resolved, comment, type, x, y, author, artKey } = req.body || {};
      const blockId = normalizeId(rawBlockId);
      if (!blockId) {
        return res.status(400).json({ error: 'blockId inválido.' });
      }

      const toDoUpdate = {};

      if (typeof resolved === 'boolean') {
        toDoUpdate.checked = resolved;
      }

      // Se editou texto/tipo/posição, reescreve o rich_text preservando o número original
      const wantsContentUpdate =
        typeof comment === 'string' || typeof type === 'string' || (typeof x === 'number' && typeof y === 'number');

      if (wantsContentUpdate) {
        const currentBlock = await notionFetch(`/blocks/${blockId}`, token);
        const parsed = parsePinBlock(currentBlock, artKey || 'Principal');
        if (!parsed) {
          return res.status(400).json({ error: 'Bloco de pino não encontrado ou formato inválido.' });
        }

        const updatedPin = {
          number: parsed.number,
          type: typeof type === 'string' ? type : parsed.type,
          author: author !== undefined ? author : parsed.author,
          artKey: typeof artKey === 'string' ? artKey : parsed.artKey,
          comment: typeof comment === 'string' && comment.trim() ? comment.trim() : parsed.comment,
          x: typeof x === 'number' ? x : parsed.x,
          y: typeof y === 'number' ? y : parsed.y,
        };

        toDoUpdate.rich_text = buildPinRichText(updatedPin);
      }

      if (Object.keys(toDoUpdate).length === 0) {
        return res.status(400).json({ error: 'Nenhuma alteração informada.' });
      }

      await notionFetch(`/blocks/${blockId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ to_do: toDoUpdate }),
      });

      return res.status(200).json({ ok: true, id: rawBlockId });
    }

    if (req.method === 'DELETE') {
      const blockId = normalizeId(req.query.blockId || req.body?.blockId);
      if (!blockId) {
        return res.status(400).json({ error: 'blockId inválido.' });
      }

      await notionFetch(`/blocks/${blockId}`, token, {
        method: 'DELETE',
      });

      return res.status(200).json({ ok: true });
    }

    res.setHeader('Allow', ['GET', 'POST', 'PATCH', 'DELETE']);
    return res.status(405).json({ error: `Método ${req.method} não permitido.` });
  } catch (err) {
    console.error('Notion proxy error:', err);
    return res.status(err.status || 500).json({
      error: err.message || 'Erro interno ao comunicar com o Notion.',
    });
  }
}
