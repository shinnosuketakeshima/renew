import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildSearchQueries, buildSystemPrompt, isYoungestQuestion, participantSchoolStage } from "./query-utils.ts";

interface LLMProvider {
  chat(systemPrompt: string, userMessage: string): Promise<string>;
}

interface TaikenResult {
  taiken_number: number;
  title: string;
  body: string;
  country: string;
  age: number | null;
  year: number | null;
  url: string;
  similarity: number;
}

// Gemini Provider
class GeminiProvider implements LLMProvider {
  private apiKey: string;
  private model: string = "gemini-2.5-flash-lite";

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async chat(systemPrompt: string, userMessage: string): Promise<string> {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { text: systemPrompt },
                { text: userMessage },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 800,
          },
        }),
      },
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Gemini API error: ${error}`);
    }

    const json = await response.json();
    return json.candidates[0].content.parts[0].text;
  }
}

// DeepSeek Provider (for future use)
class DeepSeekProvider implements LLMProvider {
  private apiKey: string;
  private model: string = "deepseek-chat";

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async chat(systemPrompt: string, userMessage: string): Promise<string> {
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userMessage },
        ],
        temperature: 0.7,
        max_tokens: 800,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`DeepSeek API error: ${error}`);
    }

    const json = await response.json();
    return json.choices[0].message.content;
  }
}

function createLLMProvider(): LLMProvider {
  const providerName = Deno.env.get("LLM_PROVIDER") || "gemini";

  if (providerName === "gemini") {
    const apiKey = Deno.env.get("GOOGLE_API_KEY");
    if (!apiKey) throw new Error("Missing GOOGLE_API_KEY");
    return new GeminiProvider(apiKey);
  }

  if (providerName === "deepseek") {
    const apiKey = Deno.env.get("DEEPSEEK_API_KEY");
    if (!apiKey) throw new Error("Missing DEEPSEEK_API_KEY");
    return new DeepSeekProvider(apiKey);
  }

  throw new Error(`Unknown LLM provider: ${providerName}`);
}

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !supabaseServiceKey) {
  throw new Error("Missing required env: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
}
const supabase = createClient(supabaseUrl, supabaseServiceKey);

async function embedText(text: string): Promise<number[]> {
  const apiKey = Deno.env.get("GOOGLE_API_KEY");
  if (!apiKey) throw new Error("Missing GOOGLE_API_KEY");

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "models/gemini-embedding-001",
        content: { parts: [{ text }] },
        taskType: "RETRIEVAL_QUERY",
        outputDimensionality: 1536,
      }),
    },
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Embedding API error: ${error}`);
  }

  const json = await response.json();
  return json.embedding.values;
}

async function searchTaiken(
  embedding: number[],
  matchCount: number = 5,
  threshold: number = 0.55,
): Promise<TaikenResult[]> {
  const { data, error } = await supabase.rpc(
    "match_taiken_experiences",
    {
      query_embedding: embedding,
      match_count: matchCount,
      match_threshold: threshold,
    },
  );

  if (error) throw new Error(`Search error: ${error.message}`);
  return (data || []) as TaikenResult[];
}

/** Search with multiple query variants and merge by best similarity per article */
async function searchTaikenMulti(
  queries: string[],
  matchCount: number = 5,
  threshold: number = 0.55,
): Promise<TaikenResult[]> {
  const seen = new Map<number, TaikenResult>();

  for (const query of queries) {
    const embedding = await embedText(query);
    const results = await searchTaiken(embedding, matchCount, threshold);

    for (const result of results) {
      const existing = seen.get(result.taiken_number);
      if (!existing || result.similarity > existing.similarity) {
        seen.set(result.taiken_number, result);
      }
    }
  }

  return [...seen.values()]
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, matchCount);
}

/** Youngest participants by school stage (中学生 before 高校生). Vector search misses this. */
async function fetchYoungestExperiences(): Promise<TaikenResult[]> {
  const { data, error } = await supabase
    .from("taiken_experiences")
    .select("taiken_number,title,body,country,age,year,url")
    .or("body.ilike.%中学生%,body.ilike.%高校生%,body.ilike.%小学生%,body.ilike.%大学生%");

  if (error) throw new Error(`Youngest search error: ${error.message}`);

  const ranked = (data || [])
    .map((row) => {
      const stage = participantSchoolStage(`${row.title}\n${row.body}`);
      return stage === null ? null : { row, stage };
    })
    .filter((item): item is { row: NonNullable<typeof data>[number]; stage: number } => item !== null);

  if (ranked.length === 0) return [];

  const youngestStage = Math.min(...ranked.map((item) => item.stage));
  return ranked
    .filter((item) => item.stage === youngestStage)
    .sort((a, b) => b.row.taiken_number - a.row.taiken_number)
    .map((item) => ({
      taiken_number: item.row.taiken_number,
      title: item.row.title,
      body: item.row.body,
      country: item.row.country,
      age: item.row.age,
      year: item.row.year,
      url: item.row.url,
      similarity: 1,
    }));
}

const ALLOWED_ORIGINS = [
  "https://be-intl.com",
  "https://www.be-intl.com",
  "http://localhost:8765",
  "http://localhost:3000",
];

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin",
  };
}

const MAX_REQUEST_BYTES = 8192;
const MAX_QUESTION_LENGTH = 1000;

serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const headers = corsHeaders(origin);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }

  const reject = (status: number, error: string, extraHeaders = {}) =>
    new Response(JSON.stringify({ error }), {
      status,
      headers: { "Content-Type": "application/json", ...headers, ...extraHeaders },
    });

  if (req.method !== "POST") {
    return reject(405, "Method not allowed", { Allow: "POST, OPTIONS" });
  }
  if (!req.body) return reject(400, "Missing request body");

  let rawQuestion: unknown;
  try {
    const reader = req.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0;
    let json = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return reject(413, "質問が長すぎます。");
      }
      json += decoder.decode(value, { stream: true });
    }
    rawQuestion = JSON.parse(json + decoder.decode())?.question;
  } catch {
    return reject(400, "質問の形式が正しくありません。");
  }

  if (typeof rawQuestion !== "string" || !rawQuestion.trim() || rawQuestion.length > MAX_QUESTION_LENGTH) {
    return reject(400, "質問を1～1000文字で入力してください。");
  }
  const question = rawQuestion.trim();

  try {
    const ipAddress = (req.headers.get("cf-connecting-ip") ||
      req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
      "unknown").slice(0, 64);
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ipAddress));
    const clientKey = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const { data: allowed, error: limitError } = await supabase.rpc("reserve_taiken_chat_request", {
      p_client_key: clientKey,
    });
    if (limitError) {
      console.error("[chat_rate_limit]", limitError.code);
      return reject(503, "時間をおいて再度お試しください。");
    }
    if (allowed !== true) {
      return reject(429, "送信回数の上限に達しました。時間をおいて再度お試しください。", {
        "Retry-After": "60",
      });
    }
    const searchQueries = buildSearchQueries(question);

    // 1. Multi-query vector search (synonym-expanded)
    let results = await searchTaikenMulti(searchQueries, 5, 0.55);

    // 2. Retry with lower threshold if no matches
    if (results.length === 0) {
      const primaryEmbedding = await embedText(question);
      results = await searchTaiken(primaryEmbedding, 5, 0.4);
    }

    const pinnedYoungest = new Set<number>();
    if (isYoungestQuestion(question)) {
      try {
        const youngest = await fetchYoungestExperiences();
        if (youngest.length > 0) {
          for (const row of youngest) pinnedYoungest.add(row.taiken_number);
          results = [
            ...youngest,
            ...results.filter((row) => !pinnedYoungest.has(row.taiken_number)),
          ].slice(0, 5);
        }
      } catch (err) {
        console.error("[youngest_lookup]", err instanceof Error ? err.message : "unknown");
      }
    }

    // 3. Build context (always proceed to LLM — site knowledge fills gaps)
    const context = results.length > 0
      ? results
        .map((r) => {
          const marker = pinnedYoungest.has(r.taiken_number) ? "【最年少の参加者】" : "";
          return `${marker}【${r.title}】\n年: ${r.year ?? "不明"}, 国: ${r.country}, 年齢: ${r.age ?? "不明"}歳\n\n${r.body.substring(0, 500)}...`;
        })
        .join("\n\n---\n\n")
      : "（該当する体験記事は見つかりませんでした。サイト基本情報を参考に回答してください。）";

    // 4. Generate response
    const llm = createLLMProvider();
    const systemPrompt = buildSystemPrompt();
    const youngestNote = pinnedYoungest.size > 0
      ? "この質問は体験記の中で最年少の参加者を尋ねています。【最年少の参加者】と記した記事の人を最年少として紹介してください。中学生は高校生より年下です。\n\n"
      : "";
    const userMessage = `質問: ${question}\n\n${youngestNote}体験記事コンテキスト:\n${context}`;

    const answer = await llm.chat(systemPrompt, userMessage);

    const sources = results.map((r) => ({
      title: r.title,
      number: r.taiken_number,
      url: `/taiken${r.taiken_number}.html`,
      excerpt: r.body.substring(0, 200),
      country: r.country,
      age: r.age,
      year: r.year,
      similarity: r.similarity,
    }));

    // Record the conversation before the Edge Function returns.
    const userAgent = (req.headers.get("user-agent") || "unknown").slice(0, 512);
    const taikenNumbers = results.map((r) => r.taiken_number);

    const { error: logError } = await supabase
      .from("chat_conversations")
      .insert({
        question,
        answer,
        sources,
        matched_taiken_numbers: taikenNumbers,
        ip_address: ipAddress,
        user_agent: userAgent,
      });
    if (logError) console.error("[chat_log_error]", logError.code);

    return new Response(
      JSON.stringify({ answer, sources }),
      { headers: { "Content-Type": "application/json", ...headers } },
    );
  } catch (error) {
    console.error("Function error:", error instanceof Error ? error.message : "unknown");
    return new Response(
      JSON.stringify({ error: "サーバーエラーが発生しました。しばらくしてからお試しください。" }),
      { status: 500, headers: { "Content-Type": "application/json", ...headers } },
    );
  }
});
