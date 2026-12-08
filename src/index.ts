// Самая дешёвая модель картинок в Workers AI (~80 нейронов на картинку при 8 шагах)
const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const IMAGE_STEPS = 8;

export interface Env {
  AI: Ai;
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number };
    from?: { id: number; first_name?: string };
    text?: string;
  };
}

async function tg(env: Env, method: string, body: unknown): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    console.error(`Telegram ${method} failed: ${res.status} ${await res.text()}`);
  }
}

// Flux лучше понимает английский: русские запросы переводим (~1 нейрон).
// Если перевод не удался — используем исходный текст.
async function toEnglish(env: Env, text: string): Promise<string> {
  if (!/[а-яё]/i.test(text)) return text;
  try {
    const r = (await env.AI.run("@cf/meta/m2m100-1.2b", {
      text,
      source_lang: "ru",
      target_lang: "en",
    })) as { translated_text?: string };
    return r.translated_text?.trim() || text;
  } catch (e) {
    console.error("translation failed", e);
    return text;
  }
}

async function handleUpdate(env: Env, update: TelegramUpdate): Promise<void> {
  const msg = update.message;
  if (!msg?.text) return;

  const chatId = msg.chat.id;
  const text = msg.text.trim();

  if (text === "/start") {
    await tg(env, "sendMessage", {
      chat_id: chatId,
      text: "Привет! Напиши, что нарисовать, и я сгенерирую картинку. Можно писать по-русски или по-английски.",
    });
    return;
  }

  // На любой другой текст — генерируем картинку
  await tg(env, "sendChatAction", { chat_id: chatId, action: "upload_photo" });
  try {
    const prompt = await toEnglish(env, text);
    const result = (await env.AI.run(IMAGE_MODEL, {
      prompt: prompt.slice(0, 2048),
      steps: IMAGE_STEPS,
    })) as { image?: string };
    if (!result.image) throw new Error("пустой ответ модели");

    const bytes = Uint8Array.from(atob(result.image), (c) => c.charCodeAt(0));
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("reply_parameters", JSON.stringify({ message_id: msg.message_id }));
    form.set("photo", new Blob([bytes], { type: "image/jpeg" }), "image.jpg");

    const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendPhoto`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) throw new Error(`sendPhoto: ${res.status} ${await res.text()}`);
  } catch (e) {
    console.error("image generation failed", e);
    await tg(env, "sendMessage", {
      chat_id: chatId,
      text: "Не удалось сгенерировать картинку. Возможно, закончился дневной лимит Workers AI. Попробуй позже.",
    });
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/") {
      return new Response("analisebot is running");
    }

    if (request.method === "POST" && url.pathname === "/webhook") {
      // Telegram присылает секрет в этом заголовке, если он задан в setWebhook
      if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET) {
        return new Response("Forbidden", { status: 403 });
      }
      const update = (await request.json()) as TelegramUpdate;
      // Отвечаем Telegram сразу, обработку делаем в фоне
      ctx.waitUntil(handleUpdate(env, update).catch((e) => console.error(e)));
      return new Response("ok");
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
