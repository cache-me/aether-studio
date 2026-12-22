import { Router } from "express";
import { z } from "zod";
import { loadProject, requireAuth, requireRole } from "../auth.js";
import { ah } from "../util.js";
import { env } from "../env.js";
import {
  askProjectRag,
  assistEditor,
  generateSchemaFromPrompt,
  indexProjectChunks,
} from "../services/ai.js";

export const aiRouter = Router({ mergeParams: true });
aiRouter.use(requireAuth, loadProject);

aiRouter.get(
  "/status",
  ah(async (req, res) => {
    const { chunks, entryCount } = await indexProjectChunks(
      req.project!.id,
      false,
    );
    res.json({
      configured: Boolean(env.anthropicApiKey),
      provider: env.anthropicApiKey ? "claude" : "local-rag",
      model: env.anthropicApiKey ? env.claudeModel : "local-rag-bm25",
      indexedEntries: entryCount,
      totalChunks: chunks.length,
    });
  }),
);

aiRouter.post(
  "/ask",
  ah(async (req, res) => {
    const { question, publishedOnly } = z
      .object({
        question: z.string().min(2).max(1000),
        publishedOnly: z.boolean().optional(),
      })
      .parse(req.body);

    const result = await askProjectRag({
      projectId: req.project!.id,
      question,
      publishedOnly: Boolean(publishedOnly),
    });
    res.json(result);
  }),
);

aiRouter.post(
  "/assist",
  requireRole("editor"),
  ah(async (req, res) => {
    const { action, title, text } = z
      .object({
        action: z.enum(["continue", "improve", "summarize", "seo"]),
        title: z.string().max(300).default(""),
        text: z.string().max(15000).default(""),
      })
      .parse(req.body);

    const result = await assistEditor({
      projectId: req.project!.id,
      action,
      title,
      text,
    });
    res.json(result);
  }),
);

aiRouter.post(
  "/schema",
  requireRole("admin"),
  ah(async (req, res) => {
    const { prompt } = z
      .object({ prompt: z.string().min(4).max(800) })
      .parse(req.body);
    const result = await generateSchemaFromPrompt({ prompt });
    res.json(result);
  }),
);
