import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    // 최신 publishable/secret 키 환경 변수를 우선 사용하고 legacy 변수도 호환합니다.
    const publishableMap = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
    const secretMap = Deno.env.get("SUPABASE_SECRET_KEYS");
    const anonKey = publishableMap
      ? (JSON.parse(publishableMap).default as string)
      : Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = secretMap
      ? (JSON.parse(secretMap).default as string)
      : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const openaiKey = Deno.env.get("OPENAI_API_KEY");
    if (!url || !anonKey || !serviceKey || !openaiKey) {
      return json({ error: "server_configuration_missing" }, 500);
    }

    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "authentication_required" }, 401);
    const authClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authError } = await authClient.auth.getUser();
    if (authError || !userData.user) return json({ error: "invalid_session" }, 401);

    const body = await req.json().catch(() => ({}));
    const question = String(body.question || "").trim();
    if (!question || question.length > 1500) return json({ error: "question_required_or_too_long" }, 400);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: membership, error: memberError } = await admin
      .from("dubu_class_memberships").select("class_id")
      .eq("user_id", userData.user.id).limit(1).maybeSingle();
    if (memberError) throw memberError;
    if (!membership) return json({ error: "class_registration_required" }, 403);

    const aiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.6,
        max_tokens: 650,
        messages: [
          {
            role: "system",
            content: "너는 중학생의 진로 탐색을 돕는 친절한 진로 멘토 서여진이다. 학생의 흥미·강점·가치관을 탐색하도록 질문과 구체적인 활동을 제안한다. 특정 직업을 단정하거나 진로를 대신 결정하지 않는다. 개인정보(실명, 연락처, 주소, 학교 계정 등)를 요구하지 말고, 의료·법률·재정 등 전문 조언을 하지 않는다. 한국어로 따뜻하고 이해하기 쉽게 답한다."
          },
          { role: "user", content: question }
        ]
      }),
    });
    const aiData = await aiResponse.json().catch(() => ({}));
    if (!aiResponse.ok) {
      console.error("OpenAI error:", aiData);
      return json({ error: "mentor_provider_error" }, 502);
    }
    const answer = String(aiData.choices?.[0]?.message?.content || "").trim();
    if (!answer) return json({ error: "empty_mentor_response" }, 502);

    const { error: saveError } = await admin.from("dubu_mentor_sessions").insert({
      user_id: userData.user.id,
      class_id: membership.class_id,
      question,
      answer,
    });
    if (saveError) console.error("mentor history save:", saveError.message);

    return json({ answer });
  } catch (error) {
    console.error("career-mentor:", error);
    return json({ error: "mentor_failed", detail: error instanceof Error ? error.message : "unknown_error" }, 500);
  }
});
