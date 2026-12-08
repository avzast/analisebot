// Использование:
//   BOT_TOKEN=... WEBHOOK_SECRET=... node scripts/set-webhook.mjs https://analisebot.<subdomain>.workers.dev
const [baseUrl] = process.argv.slice(2);
const { BOT_TOKEN, WEBHOOK_SECRET } = process.env;

if (!baseUrl || !BOT_TOKEN || !WEBHOOK_SECRET) {
  console.error("Нужны: аргумент с URL воркера и переменные BOT_TOKEN, WEBHOOK_SECRET");
  process.exit(1);
}

const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    url: `${baseUrl.replace(/\/$/, "")}/webhook`,
    secret_token: WEBHOOK_SECRET,
    allowed_updates: ["message"],
  }),
});
console.log(await res.json());
