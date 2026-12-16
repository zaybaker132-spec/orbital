import { Router } from "express";
import * as z from "zod/v4";
import { db } from "../db/client.js";
import { ah, actor, idParam, notFound, parse, HttpError } from "../lib/http.js";
import { cleanRule, MAX_RULES, RULE_MAX } from "../engines/answerStyle.js";

/** How the signed-in person likes answers: what Orbital learned, and what they wrote themselves. Personal, in every workspace. */
export const answerStyle = Router();

const shape = (p: any) => ({ id: p.id, rule: p.rule, topic: p.topic, example: p.example, origin: p.origin, timesSeen: p.times_seen, active: p.active, createdAt: p.created_at, updatedAt: p.updated_at });

answerStyle.get("/answer-preferences", ah(async (req, res) => {
  const rows = (await db().query("SELECT * FROM answer_preferences WHERE user_id=$1 ORDER BY active DESC, times_seen DESC, updated_at DESC", [actor(req)])).rows;
  const on = (await db().query<{ off: boolean }>("SELECT (settings->>'learnAnswerStyle') = 'false' AS off FROM user_preferences WHERE user_id=$1", [actor(req)])).rows[0];
  res.json({ learning: !on?.off, max: MAX_RULES, preferences: rows.map(shape) });
}));

const RuleIn = z.string().trim().min(3).max(RULE_MAX).transform(cleanRule);
const TopicIn = z.string().trim().max(40).transform(cleanRule);

answerStyle.post("/answer-preferences", ah(async (req, res) => {
  const b = parse(z.object({ rule: RuleIn, topic: TopicIn.default("") }), req.body);
  const n = (await db().query<{ n: number }>("SELECT count(*)::int AS n FROM answer_preferences WHERE user_id=$1", [actor(req)])).rows[0].n;
  if (n >= MAX_RULES) throw new HttpError(400, `You can keep up to ${MAX_RULES}. Delete one you don't need first.`, "too_many");
  const r = await db().query("INSERT INTO answer_preferences(user_id, rule, topic, origin) VALUES ($1,$2,$3,'added') RETURNING *", [actor(req), b.rule, b.topic]);
  res.status(201).json(shape(r.rows[0]));
}));

answerStyle.patch("/answer-preferences/:id", ah(async (req, res) => {
  const b = parse(z.object({ rule: RuleIn.optional(), topic: TopicIn.optional(), active: z.boolean().optional() }), req.body);
  const r = await db().query(
    `UPDATE answer_preferences SET rule=COALESCE($3, rule), topic=COALESCE($4, topic), active=COALESCE($5, active),
       origin = CASE WHEN $3::text IS NOT NULL THEN 'added' ELSE origin END, updated_at=now()
     WHERE id=$1 AND user_id=$2 RETURNING *`,
    [idParam(req), actor(req), b.rule ?? null, b.topic ?? null, b.active ?? null],
  );
  if (!r.rows[0]) throw notFound("Preference");
  res.json(shape(r.rows[0]));
}));

answerStyle.delete("/answer-preferences/:id", ah(async (req, res) => {
  const r = await db().query("DELETE FROM answer_preferences WHERE id=$1 AND user_id=$2 RETURNING id", [idParam(req), actor(req)]);
  if (!r.rows.length) throw notFound("Preference");
  res.status(204).end();
}));

answerStyle.delete("/answer-preferences", ah(async (req, res) => {
  const r = await db().query("DELETE FROM answer_preferences WHERE user_id=$1 RETURNING id", [actor(req)]);
  res.json({ deleted: r.rows.length });
}));
