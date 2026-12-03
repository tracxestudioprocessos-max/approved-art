const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const TOGGLE_TITLE = '📌 Feedbacks Visuais (Aproved Art)';
const PIN_REGEX = /^#(\d+)\s+\[([^\]]+)\]\s+([\s\S]*?)\s+\((\d+(?:\.\d+)?)%,\s*(\d+(?:\.\d+)?)%\)$/;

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

function extractImageFromProperties(page) {
  const props = page.properties || {};
  const preferredNames = ['Arte', 'Imagem', 'Email', 'E-mail', 'Preview', 'Arquivo'];
  const entries = Object.entries(props).sort(([a], [b]) => {
    const ia = preferredNames.findIndex((n) => n.toLowerCase() === a.toLowerCase());
    const ib = preferredNames.findIndex((n) => n.toLowerCase() === b.toLowerCase());
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  for (const [, prop] of entries) {
    if (prop?.type === 'files' && Array.isArray(prop.files) && prop.files.length > 0) {
      const file = prop.files[0];
      const url = file.type === 'external' ? file.external?.url : file.file?.url;
      if (url) return url;
    }
    if (prop?.type === 'url' && prop.url) {
      return prop.url;
    }
  }
  return null;
}

function extractImageFromBlocks(blocks) {
  for (const block of blocks) {
    if (block.type === 'image') {
      return block.image?.type === 'external'
        ? block.image.external?.url
        : block.image?.file?.url || null;
    }
  }
  return null;
}

function parsePinBlock(block) {
  if (block.type !== 'to_do') return null;
  const text = getPlainText(block.to_do?.rich_text);
  const match = text.match(PIN_REGEX);
  if (!match) return null;

  return {
    id: block.id,
    number: Number(match[1]),
    type: match[2].trim(),
    comment: match[3].trim(),
    x: Number(match[4]),
    y: Number(match[5]),
    resolved: Boolean(block.to_do?.checked),
  };
}

function buildPinRichText({ number, type, comment, x, y }) {
  const typeColorMap = {
    'Alterar Texto': 'blue',
    'Trocar Imagem': 'purple',
    'Ajustar Cor/Layout': 'orange',
    Remover: 'red',
    Outro: 'default',
  };

  return [
    {
      type: 'text',
      text: { content: `#${number} ` },
      annotations: { bold: true },
    },
    {
      type: 'text',
      text: { content: `[${type}] ` },
      annotations: { bold: true, color: typeColorMap[type] || 'default' },
    },
    {
      type: 'text',
      text: { content: `${comment.trim()} ` },
    },
    {
      type: 'text',
      text: { content: `(${Number(x).toFixed(2)}%, ${Number(y).toFixed(2)}%)` },
      annotations: { code: true, color: 'gray' },
    },
  ];
}

async function findFeedbackToggle(pageBlocks) {
  return pageBlocks.find(
    (b) => b.type === 'toggle' && getPlainText(b.toggle?.rich_text).startsWith('📌 Feedbacks Visuais')
  );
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

      const page = await assertPageAllowed(pageId, token);
      const topBlocks = await fetchAllChildren(pageId, token);
      const toggle = await findFeedbackToggle(topBlocks);

      let pins = [];
      if (toggle) {
        const pinBlocks = await fetchAllChildren(toggle.id, token);
        pins = pinBlocks.map(parsePinBlock).filter(Boolean).sort((a, b) => a.number - b.number);
      }

      const autoImageUrl = extractImageFromProperties(page) || extractImageFromBlocks(topBlocks);

      return res.status(200).json({
        pageTitle: extractPageTitle(page),
        imageUrl: autoImageUrl,
        pins,
      });
    }

    if (req.method === 'POST') {
      const { pageId: rawPageId, x, y, type, comment } = req.body || {};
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

      const existingBlocks = await fetchAllChildren(toggle.id, token);
      const existingPins = existingBlocks.map(parsePinBlock).filter(Boolean);
      const nextNumber = existingPins.reduce((max, p) => Math.max(max, p.number), 0) + 1;

      const pinPayload = {
        number: nextNumber,
        type: (type || 'Outro').trim(),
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
        },
      });
    }

    if (req.method === 'PATCH') {
      const { blockId: rawBlockId, resolved } = req.body || {};
      const blockId = normalizeId(rawBlockId);
      if (!blockId) {
        return res.status(400).json({ error: 'blockId inválido.' });
      }

      await notionFetch(`/blocks/${blockId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          to_do: {
            checked: Boolean(resolved),
          },
        }),
      });

      return res.status(200).json({ ok: true, id: rawBlockId, resolved: Boolean(resolved) });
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
