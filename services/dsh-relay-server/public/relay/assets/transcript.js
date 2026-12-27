/**
 * Transcript grouping for the relay session page. Compact mode keeps every
 * assistant reply visible and folds the reasoning, tool calls, and context
 * between replies into one process card. Grouping depends only on persisted
 * messages and whether the last turn is running, so streamed text never
 * changes which replies belong outside a card.
 */

function isObj(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

/** Recognize the pre-0.3.2 relay shape so a stale plugin still renders safely. */
export function legacyContextInfo(message) {
  const blocks = asArray(message.blocks);
  if (blocks.length !== 1 || !isObj(blocks[0]) || blocks[0].type !== 'text') return null;
  const text = String(blocks[0].text ?? '').trim();
  if (!text.startsWith('<system-reminder>') || !text.endsWith('</system-reminder>')) return null;
  let kind = 'system-reminder';
  let label = '系统上下文';
  if (/The following workspace instructions/i.test(text)) {
    kind = 'agent-instructions';
    label = '工作区指令';
  } else if (/The following information describes your current session/i.test(text)) {
    kind = 'runtime-context';
    label = '运行时上下文';
  } else if (/A skill is a reusable set/i.test(text)) {
    kind = 'skill-catalog';
    label = '技能目录';
  } else if (/Time sampled while preparing/i.test(text)) {
    kind = 'time-context';
    label = '时间上下文';
  }
  return { kind, role: 'inject', form: null, label, summary: null, legacy: true };
}

export function isHumanUserMessage(message) {
  return message.role === 'user' && !legacyContextInfo(message);
}

export function isContextLikeMessage(message) {
  return message.role === 'context' || (message.role === 'user' && Boolean(legacyContextInfo(message)));
}

function assistantReplyBlocks(message) {
  return asArray(message.blocks).filter((block) => isObj(block) && block.type !== 'reasoning');
}

export function hasAssistantReply(message) {
  if (!message || message.role !== 'assistant') return false;
  return assistantReplyBlocks(message).some((block) => {
    if (block.type === 'text') return String(block.text ?? '').trim() !== '';
    return block.type === 'image' || block.type === 'file';
  });
}

function replyOnlyMessage(message) {
  const blocks = assistantReplyBlocks(message);
  return blocks.length === asArray(message.blocks).length ? message : { ...message, blocks };
}

function reasoningEntries(message) {
  const entries = [];
  asArray(message.blocks).forEach((block, blockIndex) => {
    if (isObj(block) && block.type === 'reasoning') {
      entries.push({
        kind: 'reasoning',
        id: `${message.id}:reasoning:${blockIndex}`,
        messageId: message.id,
        text: String(block.text ?? ''),
      });
    }
  });
  return entries;
}

function groupProcessContexts(entries) {
  const out = [];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    if (run.length === 1) out.push(run[0]);
    else out.push({ kind: 'context-group', messages: run.map((entry) => entry.message) });
    run = [];
  };
  for (const entry of entries) {
    if (entry.kind === 'message' && isContextLikeMessage(entry.message)) { run.push(entry); continue; }
    flush();
    out.push(entry);
  }
  flush();
  return out;
}

export function buildLinearDisplayItems(messages) {
  const displayItems = [];
  let contextRun = [];
  const flushContextRun = () => {
    if (!contextRun.length) return;
    if (contextRun.length === 1) displayItems.push({ kind: 'message', message: contextRun[0] });
    else displayItems.push({
      kind: 'context-group',
      id: `context-group:${contextRun[0].id}:${contextRun[contextRun.length - 1].id}`,
      time: contextRun[0].time,
      messages: contextRun.slice(),
    });
    contextRun = [];
  };
  for (const message of messages) {
    if (isContextLikeMessage(message)) contextRun.push(message);
    else { flushContextRun(); displayItems.push({ kind: 'message', message }); }
  }
  flushContextRun();
  return displayItems;
}

export function buildCompactDisplayItems(messages, { running = false } = {}) {
  const chunks = [];
  let current = null;
  for (const message of messages) {
    if (!current || isHumanUserMessage(message)) {
      current = { messages: [] };
      chunks.push(current);
    }
    current.messages.push(message);
  }
  const items = [];
  chunks.forEach((chunk, chunkIndex) => {
    const active = Boolean(running) && chunkIndex === chunks.length - 1;
    const chunkId = chunk.messages[0].id;
    const chunkItems = [];
    let entries = [];
    let processIndex = 0;
    const flushProcess = (last) => {
      if (entries.length === 0 && !(active && last)) return;
      chunkItems.push({
        kind: 'process',
        id: processIndex === 0 ? `process:${chunkId}` : `process:${chunkId}:${processIndex}`,
        time: chunk.messages[0].time,
        active: active && last,
        entries: groupProcessContexts(entries),
        entryCount: entries.length,
      });
      processIndex += 1;
      entries = [];
    };
    for (const message of chunk.messages) {
      if (isHumanUserMessage(message)) {
        flushProcess(false);
        chunkItems.push({ kind: 'message', message });
        continue;
      }
      if (message.role === 'system') {
        flushProcess(false);
        chunkItems.push({ kind: 'message', message });
        continue;
      }
      if (message.role === 'assistant' && hasAssistantReply(message)) {
        entries.push(...reasoningEntries(message));
        flushProcess(false);
        chunkItems.push({ kind: 'message', message: replyOnlyMessage(message) });
        continue;
      }
      entries.push({ kind: 'message', message });
    }
    flushProcess(true);
    items.push(...chunkItems);
  });
  return items;
}
