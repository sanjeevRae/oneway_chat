const express = require('express');
const supabaseAdmin = require('../lib/supabase');
const { retrieveContext, trackUsage } = require('../services/rag');
const { buildSystemPrompt, getToolSchemas, runChatTurn, runChatTurnStream } = require('../services/groq');
const { createToolExecutor } = require('../services/tools');
const { widgetTextOrDefault } = require('../services/widgetText');
const { HANDOFF_REPLY, findContact, needsHandoff, mayBeHandoff } = require('../services/contactHandoff');
const config = require('../config');

const router = express.Router();

/*
  Answer cache: support bots answer the same handful of questions over and
  over ("what services…", "opening hours…"). The first ask pays retrieval +
  LLM; repeats within the TTL are served from memory in ~1ms. Keyed by org +
  the org's `version` column, so editing the org implicitly invalidates.
*/
const answerCache = new Map();
const ANSWER_CACHE_TTL_MS = 10 * 60 * 1000;
const ANSWER_CACHE_MAX = 500;

function normalizeQuestion(q) {
  return String(q || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

async function resolveHandoff(orgId) {
  const [knowledge, branding] = await Promise.allSettled([
    supabaseAdmin.rpc('find_chat_contact_sections', { org_id: orgId }),
    supabaseAdmin.from('widget_branding').select('whatsapp_number').eq('organization_id', orgId).maybeSingle(),
  ]);
  for (const result of [knowledge, branding]) {
    if (result.status === 'rejected' || result.value.error) {
      console.warn('Could not load one of the chat contact sources.');
    }
  }
  return findContact(knowledge.value?.data || [], branding.value?.data?.whatsapp_number);
}

/*
  Transcript + usage persistence, deliberately fire-and-forget: this runs
  AFTER the reply is already on the wire (JSON path) or the stream ended
  (SSE path), so nobody ever waits on these two Supabase writes.
*/
function persistTurn({ orgId, sessionId, channel, userMessage, assistantMessage }) {
  Promise.allSettled([
    supabaseAdmin.from('chat_history').insert([
      { organization_id: orgId, session_id: sessionId, role: 'user', message: userMessage, channel },
      { organization_id: orgId, session_id: sessionId, role: 'assistant', message: assistantMessage, channel },
    ]),
    trackUsage(orgId, 'message'),
  ]).then((outcomes) => {
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') {
        console.error('Post-reply persistence failed:', outcome.reason?.message || outcome.reason);
      } else if (outcome.value?.error) {
        console.error('Post-reply persistence failed:', outcome.value.error.message);
      }
    }
  });
}

/**
 * POST /api/chat
 * Public endpoint used by the embeddable widget & test chat.
 * Body: { orgId, sessionId, message, channel? }
 */
router.post('/', async (req, res) => {
  try {
    const { orgId, sessionId, message, channel = 'web' } = req.body;
    if (!orgId || !sessionId || !message) {
      return res.status(400).json({ error: 'orgId, sessionId and message are required' });
    }

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    /*
      SSE opt-in, decided ONCE up here: the cache-hit branch below has its
      own streaming response path and runs BEFORE the LLM section, so the
      later `if (wantsStream)` block would otherwise hit the temporal dead
      zone (ReferenceError -> 500 on every cached answer).
    */
    const wantsStream =
      String(req.headers.accept || '').includes('text/event-stream') ||
      req.body.stream === true;

    /*
      Two-stage parallel fetch.

      STAGE 1 — org existence (+ its cache-busting `version` column) and this
      session's history, in parallel: both gate everything downstream. The
      expensive reads (usage count, retrieval) are NOT in this batch — on the
      hot path (a cached answer) they would be wasted round trips.

      STAGE 2 (miss path only) — org columns + settings + usage + retrieval,
      one batch: none of these queries depend on each other. This preserves
      the earlier optimization where six queries used to run sequentially.
    */
    let [versionRes, historyRes] = await Promise.all([
      supabaseAdmin
        .from('organizations')
        .select('id, version')
        .eq('id', orgId)
        .single(),

      supabaseAdmin
        .from('chat_history')
        .select('role, message')
        .eq('organization_id', orgId)
        .eq('session_id', sessionId)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    /*
      organizations.version may not exist yet on databases created before
      the answer cache shipped (the migration below is additive). Fall back
      to a version-less read so chat keeps working; the cache keys on v0.
    */
    if (versionRes.error && /version|column/i.test(versionRes.error.message || '')) {
      versionRes = await supabaseAdmin
        .from('organizations')
        .select('id')
        .eq('id', orgId)
        .single();
    }

    if (versionRes.error || !versionRes.data) {
      return res.status(404).json({ error: 'Business not found' });
    }

    const orgVersion = versionRes.data.version ?? 0;
    const priorMessages = (historyRes.data || [])
      .slice()
      .reverse()
      .map((h) => ({ role: h.role, content: h.message }));

    /* ---- Answer cache: a hit skips usage count, retrieval AND the LLM ---- */
    const cacheKey = `${orgId}::v${orgVersion}::${normalizeQuestion(message)}`;
    const cached = answerCache.get(cacheKey);

    // Skip the cache when there's prior conversation context — contextual
    // follow-up questions must go through the full LLM path so priorMessages
    // are actually considered. Otherwise the same question would get the same
    // cached answer regardless of what was already discussed.
    const hasConversationContext = priorMessages.length > 0;

    if (cached && cached.expires > Date.now() && !hasConversationContext) {
      /*
        Cache hit: quota was already counted when the answer was first
        generated. For streaming clients emit the whole reply as one delta
        so the widget's SSE loop completes normally; JSON clients keep the
        original contract.
      */
      persistTurn({ orgId, sessionId, channel, userMessage: message, assistantMessage: cached.reply });
      if (wantsStream) {
        res.status(200);
        res.set({
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        if (res.flushHeaders) res.flushHeaders();
        res.write(`data: ${JSON.stringify({ delta: cached.reply })}\n\n`);
        res.write(`data: ${JSON.stringify({ done: true, reply: cached.reply, sessionId, actions: cached.actions || [], sources: cached.sources || [], provider: cached.provider, cached: true })}\n\n`);
        return res.end();
      }
      return res.json({
        reply: cached.reply,
        actions: cached.actions,
        sources: cached.sources,
        provider: cached.provider,
        cached: true,
      });
    }
    if (cached) answerCache.delete(cacheKey);

    const [orgRes, settingsRes, usageRes, contextChunks] = await Promise.all([
      // Org + quota columns in one read (this was two separate queries).
      supabaseAdmin
        .from('organizations')
        .select('id, name, industry, monthly_message_quota')
        .eq('id', orgId)
        .single(),

      supabaseAdmin
        .from('settings')
        .select('*')
        .eq('organization_id', orgId)
        .maybeSingle(),

      supabaseAdmin
        .from('usage_events')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('event_type', 'message')
        .gte('created_at', monthStart.toISOString()),

      // A retrieval failure must never break the reply.
      retrieveContext(orgId, message).catch((err) => {
        console.warn('RAG lookup failed, answering without knowledge:', err.message);
        return [];
      }),
    ]);

    const org = orgRes.data;
    if (orgRes.error || !org) return res.status(404).json({ error: 'Business not found' });

    console.log(`[Chat] org=${orgId} query="${message}" chunks=${contextChunks.length} orgName=${org.name}`);

    const settings = settingsRes.data;

    // ---- Free-tier quota check (messages/month) ----
    const msgCount = usageRes.count || 0;
    const messageQuota = org.monthly_message_quota ?? config.freeTierQuotas.messagesPerMonth;

    if (msgCount >= messageQuota) {
      return res.status(429).json({
        error: 'This business has reached its monthly message limit. Please try again later.',
        quota_exceeded: true,
        limit: messageQuota,
      });
    }

    // ---- LLM turn with tools ----
    const messages = [
      { role: 'system', content: buildSystemPrompt(org, settings, contextChunks, channel) },
      ...priorMessages,
      { role: 'user', content: message },
    ];

    const executeTool = createToolExecutor(orgId, org, settings, { sessionId });

    /*
      STREAMING PATH (SSE).

      When the client opts in (Accept: text/event-stream or body.stream),
      tokens are pushed the moment Groq emits them — perceived latency drops
      to first-token time (~200-400ms) instead of waiting out the whole
      completion. Tool rounds still execute; they simply emit nothing until
      the final text starts flowing. X-Accel-Buffering: no keeps nginx from
      coalescing the deltas.
    */
    if (wantsStream) {
      let streamed = '';
      let emitted = false;
      let finalReply = '';
      let executedTools = [];
      let provider = 'groq';

      res.status(200);
      res.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      if (res.flushHeaders) res.flushHeaders();

      const emit = (delta) => {
        if (delta && res.socket && !res.socket.destroyed) {
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        }
      };

      try {
        const out = await runChatTurnStream({
          messages,
          tools: getToolSchemas(),
          executeTool,
          onDelta: (d) => {
            if (d) {
              streamed += d;
              if (emitted) {
                emit(d);
              } else if (!mayBeHandoff(streamed)) {
                emit(streamed);
                emitted = true;
              }
            }
          },
        });
        provider = out.provider;
        executedTools = out.toolCallsExecuted || [];
        finalReply = out.reply || streamed;
      } catch (llmErr) {
        console.error('Groq stream error:', llmErr.message);
        if (emitted) {
          finalReply = streamed; // tokens already on the wire stand as the reply
        } else {
          try {
            const retry = await runChatTurn({ messages, tools: getToolSchemas(), executeTool });
            finalReply = retry.reply;
            executedTools = retry.toolCallsExecuted;
            provider = retry.provider;
          } catch (finalErr) {
            console.error('Groq error:', finalErr.message);
            res.write(
              `data: ${JSON.stringify({
                done: true,
                reply: '',
                error: 'AI service temporarily unavailable. Please try again.',
                sessionId,
                actions: [],
                sources: [],
                provider: 'none',
              })}\n\n`
            );
            res.end();
            return;
          }
        }
      }

      const unanswered = needsHandoff(finalReply);
      const contact = unanswered ? await resolveHandoff(orgId) : null;
      if (unanswered) finalReply = HANDOFF_REPLY;
      if (!emitted) emit(finalReply);

      res.write(
        `data: ${JSON.stringify({
          done: true,
          reply: finalReply,
          sessionId,
          actions: executedTools,
          sources: contextChunks.map((c) => c.id),
          provider,
          ...(contact && { contact }),
        })}\n\n`
      );
      res.end();

      persistTurn({ orgId, sessionId, channel, userMessage: message, assistantMessage: finalReply });
      if (!unanswered && !executedTools.length && finalReply) {
        if (answerCache.size >= ANSWER_CACHE_MAX) answerCache.clear();
        answerCache.set(cacheKey, {
          reply: finalReply,
          actions: [],
          sources: contextChunks.map((c) => c.id),
          provider,
          expires: Date.now() + ANSWER_CACHE_TTL_MS,
          hits: 0,
        });
      }
      return;
    }

    /* ---- JSON path: multi-turn sessions + tool conversations ---- */
    let result;
    try {
      result = await runChatTurn({
        messages,
        tools: getToolSchemas(),
        executeTool,
      });
    } catch (llmErr) {
      console.error('Groq error:', llmErr.message);
      return res.status(502).json({ error: 'AI service temporarily unavailable. Please try again.' });
    }

    // Only pure-KB answers are cached (tool replies may be session-specific).
    const unanswered = needsHandoff(result.reply);
    const contact = unanswered ? await resolveHandoff(orgId) : null;
    const reply = unanswered ? HANDOFF_REPLY : result.reply;
    if (!unanswered && !result.toolCallsExecuted.length && reply) {
      if (answerCache.size >= ANSWER_CACHE_MAX) answerCache.clear();
      answerCache.set(cacheKey, {
        reply: result.reply,
        actions: result.toolCallsExecuted,
        sources: contextChunks.map((c) => c.id),
        provider: result.provider,
        expires: Date.now() + ANSWER_CACHE_TTL_MS,
        hits: 0,
      });
    }

    /*
      Reply first, persist after — persistTurn runs the transcript + usage
      writes in the background once the response is already on the wire.
    */
    res.json({
      reply,
      actions: result.toolCallsExecuted,
      sources: contextChunks.map((c) => c.id),
      provider: result.provider,
      ...(contact && { contact }),
    });

    console.log(`[Chat] Response: ${reply.substring(0, 200)}...`);
    persistTurn({ orgId, sessionId, channel, userMessage: message, assistantMessage: reply });
  } catch (err) {
    console.error('Chat route error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/chat/config/:orgId
 * Public bot configuration (bot name + welcome message) for the
 * embeddable widget and hosted bot page. Only exposes settings
 * that are safe to be public.
 */
router.get('/config/:orgId', async (req, res) => {
  try {
    const { orgId } = req.params;

    // Mutable per-tenant config: never let a browser/CDN cache serve a
    // stale copy after an admin edits the widget text.
    res.setHeader('Cache-Control', 'no-store');

    let { data: settings, error } = await supabaseAdmin
      .from('settings')
      .select('bot_name, welcome_message, send_button_text, input_placeholder')
      .eq('organization_id', orgId)
      .maybeSingle();

    /*
      Databases that have not run migration_v7 yet have no widget-text
      columns. Fall back to the pre-v7 select so the widget keeps
      working (with default composer text) until the migration runs.
    */
    if (error && /send_button_text|input_placeholder|column/i.test(error.message || '')) {
      ({ data: settings, error } = await supabaseAdmin
        .from('settings')
        .select('bot_name, welcome_message')
        .eq('organization_id', orgId)
        .maybeSingle());
    }

    if (error) throw error;

    res.json({
      botName: settings?.bot_name || null,
      welcomeMessage: settings?.welcome_message || null,
      sendButtonText: widgetTextOrDefault('send_button_text', settings?.send_button_text),
      inputPlaceholder: widgetTextOrDefault('input_placeholder', settings?.input_placeholder),
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load bot config' });
  }
});

/** POST /api/chat/clear-cache — clear the in-memory answer cache (dev/debug) */
router.post('/clear-cache', (req, res) => {
  const size = answerCache.size;
  answerCache.clear();
  res.json({ ok: true, cleared: size });
});

/** GET /api/chat/debug/:orgId — diagnostic: check retrieval pipeline (no auth required for dev) */
router.get('/debug/:orgId', async (req, res) => {
  try {
    const { orgId } = req.params;
    const testQuery = req.query.q || 'services';

    // Check org exists
    const { data: org, error: orgErr } = await supabaseAdmin
      .from('organizations')
      .select('id, name, version')
      .eq('id', orgId)
      .single();

    // Check documents
    const { data: docs, error: docsErr } = await supabaseAdmin
      .from('documents')
      .select('id, title, source_type, status')
      .eq('organization_id', orgId);

    // Check document_sections count
    const { count: sectionCount, error: secErr } = await supabaseAdmin
      .from('document_sections')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId);

    // Try retrieval
    const { retrieveContext } = require('../services/rag');
    const chunks = await retrieveContext(orgId, testQuery);

    res.json({
      org: org || orgErr?.message,
      documents: docs || docsErr?.message,
      sectionCount: sectionCount ?? secErr?.message,
      retrievalTest: {
        query: testQuery,
        chunksFound: chunks.length,
        chunks: chunks.map((c) => ({ id: c.id, content: (c.content || '').slice(0, 100) })),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
