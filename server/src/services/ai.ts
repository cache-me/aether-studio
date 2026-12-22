import crypto from "node:crypto";
import { env } from "../env.js";
import { q } from "../db.js";
import {
  displayTitle,
  FIELD_TYPES,
  plainText,
  type ContentType,
  type Field,
} from "../content.js";
import { camelCase, slugify } from "../util.js";

export interface RagCitation {
  entryId: string;
  typeId: string;
  typeName: string;
  title: string;
  status: string;
  snippet: string;
  score: number;
}

interface IndexedChunk {
  entryId: string;
  typeId: string;
  typeName: string;
  title: string;
  status: string;
  text: string;
  tokens: string[];
}

const STOPWORDS = new Set([
  "the",
  "is",
  "at",
  "which",
  "on",
  "a",
  "an",
  "and",
  "or",
  "for",
  "to",
  "of",
  "in",
  "with",
  "by",
  "as",
  "be",
  "are",
  "was",
  "were",
  "it",
  "this",
  "that",
  "from",
  "how",
  "what",
  "why",
  "who",
  "when",
  "where",
  "can",
  "do",
  "does",
  "about",
  "into",
  "our",
  "your",
  "we",
  "they",
  "kya",
  "hai",
  "hain",
  "ke",
  "ki",
  "ka",
  "ko",
  "me",
  "se",
  "par",
  "aur",
  "ya",
  "jo",
]);

function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

function entryToText(data: Record<string, any>, fields: Field[]): string {
  const parts: string[] = [];
  for (const f of fields) {
    const v = data?.[f.apiId];
    if (v == null || v === "") continue;
    if (f.type === "richtext") {
      const t = plainText(v);
      if (t) parts.push(`${f.name}: ${t}`);
    } else if (
      typeof v === "string" ||
      typeof v === "number" ||
      typeof v === "boolean"
    ) {
      parts.push(`${f.name}: ${String(v)}`);
    }
  }
  return parts.join("\n");
}

function chunkText(text: string, maxLen = 480): string[] {
  const paragraphs = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let buf = "";
  for (const p of paragraphs) {
    if ((buf + "\n" + p).length > maxLen && buf) {
      chunks.push(buf.trim());
      buf = p;
    } else {
      buf = buf ? `${buf}\n${p}` : p;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks.length ? chunks : [text.slice(0, maxLen)];
}

export async function indexProjectChunks(
  projectId: string,
  publishedOnly = false,
): Promise<{ chunks: IndexedChunk[]; entryCount: number }> {
  const types = await q<ContentType>(
    `select * from content_types where project_id=$1`,
    [projectId],
  );
  const typeMap = new Map(types.map((t) => [t.id, t]));
  const entries = await q<{
    id: string;
    type_id: string;
    status: string;
    data: Record<string, any>;
    published_data: Record<string, any> | null;
  }>(
    publishedOnly
      ? `select id, type_id, status, data, published_data from entries where project_id=$1 and status in ('published','changed') and published_data is not null`
      : `select id, type_id, status, data, published_data from entries where project_id=$1 order by updated_at desc`,
    [projectId],
  );

  const chunks: IndexedChunk[] = [];
  for (const e of entries) {
    const t = typeMap.get(e.type_id);
    if (!t) continue;
    const payload = publishedOnly ? (e.published_data ?? e.data) : e.data;
    const title = displayTitle(t, payload);
    const full = entryToText(payload, t.fields);
    if (!full.trim()) continue;
    for (const c of chunkText(full)) {
      chunks.push({
        entryId: e.id,
        typeId: t.id,
        typeName: t.name,
        title,
        status: e.status,
        text: c,
        tokens: tokenize(`${title} ${t.name} ${c}`),
      });
    }
  }
  return { chunks, entryCount: entries.length };
}

export function retrieveChunks(
  chunks: IndexedChunk[],
  query: string,
  topK = 5,
): RagCitation[] {
  if (!chunks.length) return [];
  const qTokens = tokenize(query);
  const df = new Map<string, number>();
  for (const c of chunks) {
    const seen = new Set(c.tokens);
    for (const tok of seen) df.set(tok, (df.get(tok) ?? 0) + 1);
  }
  const N = chunks.length;

  const scored = chunks.map((c) => {
    let score = 0;
    const tf = new Map<string, number>();
    for (const tok of c.tokens) tf.set(tok, (tf.get(tok) ?? 0) + 1);
    const titleLower = c.title.toLowerCase();
    for (const qt of qTokens) {
      const freq = tf.get(qt) ?? 0;
      if (freq > 0) {
        const idf = Math.log(1 + (N + 1) / ((df.get(qt) ?? 1) + 0.5));
        score += (1 + Math.log(freq)) * idf;
      }
      if (titleLower.includes(qt)) score += 2.2;
    }
    if (qTokens.length === 0) score = 0.5;
    return { chunk: c, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const picked = scored.filter((s) => s.score > 0).slice(0, topK);
  const final = picked.length
    ? picked
    : scored.slice(0, Math.min(3, scored.length));

  return final.map(({ chunk, score }) => ({
    entryId: chunk.entryId,
    typeId: chunk.typeId,
    typeName: chunk.typeName,
    title: chunk.title,
    status: chunk.status,
    snippet:
      chunk.text.length > 260 ? chunk.text.slice(0, 257) + "..." : chunk.text,
    score: Math.round(score * 100) / 100,
  }));
}

async function callClaude(
  system: string,
  userPrompt: string,
  maxTokens = 900,
): Promise<{
  text: string;
  provider: "claude" | "local-rag";
  model: string;
} | null> {
  if (!env.anthropicApiKey) return null;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.anthropicApiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: env.claudeModel,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });
    if (!res.ok) {
      console.warn(
        "Claude API non-OK:",
        res.status,
        await res.text().catch(() => ""),
      );
      return null;
    }
    const json: any = await res.json();
    const text = (json?.content ?? [])
      .filter((b: any) => b.type === "text")
      .map((b: any) => b.text)
      .join("\n")
      .trim();
    if (!text) return null;
    return { text, provider: "claude", model: env.claudeModel };
  } catch (err) {
    console.warn(
      "Claude API error, falling back to local RAG:",
      (err as Error).message,
    );
    return null;
  }
}

export async function askProjectRag(opts: {
  projectId: string;
  question: string;
  publishedOnly?: boolean;
}) {
  const { chunks, entryCount } = await indexProjectChunks(
    opts.projectId,
    !!opts.publishedOnly,
  );
  const citations = retrieveChunks(chunks, opts.question, 5);

  const contextBlock = citations.length
    ? citations
        .map(
          (c, i) =>
            `[${i + 1}] (${c.typeName}) "${c.title}" [${c.status}]:\n${c.snippet}`,
        )
        .join("\n\n")
    : "No entries found in this project yet.";

  const system =
    "You are Aether AI Copilot, a helpful assistant embedded in Aether Studio CMS. " +
    "Answer the user question strictly grounded in the retrieved project content below. " +
    "Cite sources inline like [1], [2]. Keep answers clear, concise, and actionable.";

  const prompt = `Project content context:\n${contextBlock}\n\nUser question: ${opts.question}`;
  const claude = await callClaude(system, prompt, 800);

  if (claude) {
    return {
      answer: claude.text,
      citations,
      provider: claude.provider,
      model: claude.model,
      indexedEntries: entryCount,
    };
  }

  // Smart local RAG synthesis fallback when ANTHROPIC_API_KEY is not configured
  const answer = citations.length
    ? `Based on ${citations.length} relevant ${citations.length === 1 ? "entry" : "entries"} in your project:\n\n` +
      citations
        .slice(0, 3)
        .map(
          (c, i) => `• **${c.title}** (${c.typeName}) [${i + 1}]: ${c.snippet}`,
        )
        .join("\n\n") +
      `\n\n_Tip: Add \`ANTHROPIC_API_KEY\` in \`server/.env\` to enable full Claude (${env.claudeModel}) generative answers._`
    : "No matching content found in this project yet. Create or publish a few entries and ask again!";

  return {
    answer,
    citations,
    provider: "local-rag" as const,
    model: "local-rag-bm25",
    indexedEntries: entryCount,
  };
}

export async function assistEditor(opts: {
  projectId: string;
  action: "continue" | "improve" | "summarize" | "seo";
  title: string;
  text: string;
}) {
  const { chunks } = await indexProjectChunks(opts.projectId, false);
  const related = retrieveChunks(
    chunks,
    `${opts.title} ${opts.text.slice(0, 200)}`,
    3,
  );
  const brandContext = related
    .map((r, i) => `[${i + 1}] ${r.title}: ${r.snippet}`)
    .join("\n");

  const instructions: Record<typeof opts.action, string> = {
    continue:
      "Write 1–2 concise, publication-ready continuation paragraphs matching the tone and style of the draft and project context. Return ONLY the new paragraphs.",
    improve:
      "Rewrite the draft to be clearer, sharper, and more engaging while preserving meaning. Return ONLY the improved text.",
    summarize:
      "Write a crisp 2-sentence executive summary of the draft. Return ONLY the summary.",
    seo: 'Return a JSON object with keys "excerpt" (max 160 chars) and "seoDescription" (max 155 chars, keyword-rich for Google). Return ONLY valid JSON.',
  };

  const system = `You are Claude inside Aether Studio's collaborative CMS editor. Match the brand voice from the project's RAG context.\n\nProject context:\n${brandContext}`;
  const prompt = `Title: ${opts.title || "Untitled"}\nDraft:\n${opts.text || "(empty)"}\n\nTask: ${instructions[opts.action]}`;

  const claude = await callClaude(system, prompt, 600);

  if (opts.action === "seo") {
    if (claude) {
      try {
        const cleaned = claude.text.replace(/^```json\s*|\s*```$/g, "").trim();
        const parsed = JSON.parse(cleaned);
        return {
          seo: {
            excerpt: String(parsed.excerpt ?? "").slice(0, 180),
            seoDescription: String(parsed.seoDescription ?? "").slice(0, 160),
          },
          provider: claude.provider,
          model: claude.model,
        };
      } catch {
        // fall through to local extractor
      }
    }
    const clean = (opts.text || opts.title || "Aether Studio article")
      .replace(/\s+/g, " ")
      .trim();
    const excerpt = clean.length > 155 ? clean.slice(0, 152) + "..." : clean;
    const seoDescription =
      `${opts.title ? opts.title + " — " : ""}${excerpt}`.slice(0, 155);
    return {
      seo: { excerpt, seoDescription },
      provider: "local-rag" as const,
      model: "local-rag-bm25",
    };
  }

  if (claude) {
    return {
      result: claude.text,
      provider: claude.provider,
      model: claude.model,
    };
  }

  // Local RAG fallback for continue / improve / summarize
  const clean = opts.text.replace(/\s+/g, " ").trim();
  let result = "";
  if (opts.action === "summarize") {
    const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
    result =
      sentences.slice(0, 2).join(" ") ||
      `Summary of "${opts.title}": ${clean.slice(0, 160)}`;
  } else if (opts.action === "improve") {
    result = clean
      ? `${clean}\n\n(Refined for clarity — connect ANTHROPIC_API_KEY to use Claude for full tone rewriting.)`
      : `Start drafting "${opts.title || "your entry"}" with a clear opening hook and structured takeaways.`;
  } else {
    const refNote = related[0]
      ? ` Building on our earlier piece "${related[0].title}",`
      : "";
    result = `${refNote} teams using Aether Studio can collaborate in real time without merge conflicts, preview changes live before shipping, and deliver structured content through GraphQL and a typed SDK.`;
  }
  return {
    result: result.trim(),
    provider: "local-rag" as const,
    model: "local-rag-bm25",
  };
}

const RESERVED_FIELD_IDS = new Set(["id", "type", "status"]);

/** Shapes AI output so it passes the same validation as the Schema Builder (field ids, camelCase API IDs, select options). */
function normalizeSchema(s: {
  name: string;
  api_id: string;
  icon: string;
  description: string;
  fields: { apiId?: string; name: string; type: string; required?: boolean; options?: unknown }[];
}) {
  const seen = new Set<string>();
  const fields = s.fields
    .filter((f) => f.type !== "reference")
    .map((f) => {
      let apiId = camelCase(String(f.apiId || f.name));
      if (RESERVED_FIELD_IDS.has(apiId)) apiId = `${apiId}Value`;
      while (seen.has(apiId)) apiId = `${apiId}2`;
      seen.add(apiId);
      const options =
        f.type === "select"
          ? Array.isArray(f.options) && f.options.length
            ? f.options.map(String).slice(0, 20)
            : ["Standard", "Featured"]
          : undefined;
      return {
        id: crypto.randomUUID(),
        name: String(f.name).slice(0, 80),
        apiId,
        type: f.type,
        required: Boolean(f.required),
        helpText: "",
        ...(options ? { options } : {}),
      };
    });
  return {
    name: String(s.name).slice(0, 60),
    api_id: camelCase(s.api_id || s.name),
    icon: String(s.icon || "✦").slice(0, 8),
    description: String(s.description).slice(0, 200),
    display_field: fields.find((f) => ["text", "slug", "longtext"].includes(f.type))?.apiId ?? null,
    fields,
  };
}

export async function generateSchemaFromPrompt(opts: { prompt: string }) {
  const draft = await draftSchemaFromPrompt(opts);
  return { ...draft, schema: normalizeSchema(draft.schema) };
}

async function draftSchemaFromPrompt(opts: { prompt: string }) {
  const system =
    `You are Aether Studio's AI Schema Architect. Convert a natural language description into a CMS content type JSON object.\n` +
    `Allowed field types: ${FIELD_TYPES.join(", ")}.\n` +
    `Return ONLY valid JSON with shape:\n` +
    `{"name":"Case Study","api_id":"case_study","icon":"◈","description":"...","display_field":"title","fields":[{"apiId":"title","name":"Title","type":"text","required":true,"unique":false}]}`;

  const claude = await callClaude(system, opts.prompt, 700);
  if (claude) {
    try {
      const cleaned = claude.text.replace(/^```json\s*|\s*```$/g, "").trim();
      const parsed = JSON.parse(cleaned);
      if (
        parsed?.name &&
        Array.isArray(parsed?.fields) &&
        parsed.fields.length
      ) {
        const validTypes = new Set<string>(FIELD_TYPES);
        const fields = parsed.fields
          .filter((f: any) => f?.name && validTypes.has(f?.type))
          .map((f: any) => ({
            apiId: slugify(f.apiId || f.name).replace(/-/g, "_"),
            name: String(f.name),
            type: f.type,
            required: Boolean(f.required),
            unique: Boolean(f.unique),
          }));
        if (fields.length) {
          return {
            schema: {
              name: String(parsed.name),
              api_id: slugify(parsed.api_id || parsed.name).replace(/-/g, "_"),
              icon: String(parsed.icon || "◈").slice(0, 4),
              description: String(parsed.description || opts.prompt).slice(
                0,
                200,
              ),
              display_field: fields[0].apiId,
              fields,
            },
            provider: claude.provider,
            model: claude.model,
          };
        }
      }
    } catch {
      // fall through to smart local parser
    }
  }

  // Deterministic local prompt-to-schema generator
  const lower = opts.prompt.toLowerCase();
  const nameMatch = opts.prompt.match(
    /(?:create|build|add|make)\s+(?:a|an)?\s*([A-Z][a-zA-Z0-9 ]{2,24}?)(?:\s+content\s+type|\s+model|\s+with|\s*$)/i,
  );
  const rawName = (nameMatch?.[1] || "Custom Model").trim();
  const name = rawName.replace(/\b\w/g, (c) => c.toUpperCase());
  const api_id = slugify(name).replace(/-/g, "_");

  const fields: Array<{
    apiId: string;
    name: string;
    type: (typeof FIELD_TYPES)[number];
    required: boolean;
    unique: boolean;
  }> = [
    {
      apiId: "title",
      name: "Title",
      type: "text",
      required: true,
      unique: false,
    },
    { apiId: "slug", name: "Slug", type: "slug", required: true, unique: true },
  ];
  if (/summary|excerpt|subtitle|description/.test(lower))
    fields.push({
      apiId: "summary",
      name: "Summary",
      type: "longtext",
      required: false,
      unique: false,
    });
  if (/body|content|article|story|details|notes/.test(lower))
    fields.push({
      apiId: "body",
      name: "Body",
      type: "richtext",
      required: false,
      unique: false,
    });
  if (/price|cost|amount|metric|score|rating|count|number/.test(lower))
    fields.push({
      apiId: "price",
      name: "Price / Metric",
      type: "number",
      required: false,
      unique: false,
    });
  if (/image|photo|cover|hero|gallery|banner|avatar|media/.test(lower))
    fields.push({
      apiId: "cover_image",
      name: "Cover Image",
      type: "media",
      required: false,
      unique: false,
    });
  if (/date|launch|published|schedule|deadline/.test(lower))
    fields.push({
      apiId: "launch_date",
      name: "Launch Date",
      type: "date",
      required: false,
      unique: false,
    });
  if (/featured|active|enabled|public|flag/.test(lower))
    fields.push({
      apiId: "featured",
      name: "Featured",
      type: "boolean",
      required: false,
      unique: false,
    });
  if (/status|category|tier|plan|tag|type/.test(lower))
    fields.push({
      apiId: "status_label",
      name: "Category",
      type: "select",
      required: false,
      unique: false,
    });
  if (fields.length === 2) {
    fields.push({
      apiId: "body",
      name: "Body",
      type: "richtext",
      required: false,
      unique: false,
    });
  }

  return {
    schema: {
      name,
      api_id,
      icon: "✦",
      description: opts.prompt.slice(0, 180),
      display_field: "title",
      fields,
    },
    provider: "local-rag" as const,
    model: "local-schema-parser",
  };
}
