
import TelegramBot from "node-telegram-bot-api";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const API_KEY = process.env.FREEFIRE_API_KEY;
const BASE_URL = process.env.API_BASE_URL || "https://freefireapi.cv";

if (!TOKEN || !API_KEY) {
  throw new Error("Missing TELEGRAM_BOT_TOKEN or FREEFIRE_API_KEY");
}

const bot = new TelegramBot(TOKEN, { polling: true });

const REGIONS = [
  "VN", "SG", "ID", "TH", "IND", "BD", "BR", "US"
];

const menu = {
  reply_markup: {
    inline_keyboard: [
      [
        { text: "👤 Thông tin UID", callback_data: "info" },
        { text: "💞 Dynamic Duo", callback_data: "duo" }
      ],
      [
        { text: "🚫 Ban Check", callback_data: "ban" },
        { text: "🏰 Guild", callback_data: "guild" }
      ],
      [
        { text: "📊 Thống kê", callback_data: "stats" },
        { text: "⭐ Level & EXP", callback_data: "level" }
      ],
      [
        { text: "👕 Outfit", callback_data: "outfit" },
        { text: "🎟 Pass History", callback_data: "pass" }
      ],
      [
        { text: "📋 Danh sách lệnh", callback_data: "help" }
      ]
    ]
  }
};

const pending = new Map();

function validUID(uid) {
  return /^\d{5,15}$/.test(uid);
}

async function api(path, params = {}) {
  const url = new URL(path, BASE_URL);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }

  url.searchParams.set("key", API_KEY);

  const response = await fetch(url, {
    method: "GET",
    signal: AbortSignal.timeout(25000)
  });

  const type = response.headers.get("content-type") || "";

  if (type.includes("image/")) {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return {
      image: Buffer.from(await response.arrayBuffer())
    };
  }

  const data = await response.json();

  if (!response.ok || data.success === false || data.error_code) {
    throw new Error(
      data.error || data.message || data.error_code ||
      `API HTTP ${response.status}`
    );
  }

  return { data };
}

function formatJSON(data) {
  let result = JSON.stringify(data, null, 2);
  if (result.length > 3500) {
    result = result.slice(0, 3500) + "\n...";
  }
  return "```json\n" + result + "\n```";
}

async function sendResult(chatId, result) {
  if (result.image) {
    await bot.sendPhoto(chatId, result.image);
  } else {
    await bot.sendMessage(
      chatId,
      formatJSON(result.data),
      { parse_mode: "Markdown" }
    );
  }
}

bot.onText(/^\/start$/, async (msg) => {
  await bot.sendMessage(
    msg.chat.id,
    "🐜 CONKIENBOT\n\nChào mừng bạn!\nChọn chức năng bên dưới:",
    menu
  );
});

bot.onText(/^\/help$/, async (msg) => {
  await bot.sendMessage(
    msg.chat.id,
    "/start - Menu chính\n" +
    "/info UID - Thông tin người chơi\n" +
    "/duo UID - Dynamic Duo\n" +
    "/ban UID - Ban Check\n" +
    "/level UID - Level và EXP\n" +
    "/stats UID - Thống kê\n" +
    "/outfit UID - Outfit\n" +
    "/pass UID - Pass History\n" +
    "/guild ID - Guild Info"
  );
});

async function lookup(chatId, type, value, region = "VN") {
  if (["info", "duo", "ban", "level", "stats", "outfit", "pass"]
      .includes(type) && !validUID(value)) {
    return bot.sendMessage(chatId, "❌ UID không hợp lệ.");
  }

  if (!REGIONS.includes(region)) {
    return bot.sendMessage(chatId, "❌ Region không hợp lệ.");
  }

  const routes = {
    info: ["/freefireinfo/bhau3", { uid: value, region }],
    duo: ["/dynamicduo/dynamicduo", { uid: value, region }],
    ban: ["/bancheck/bancheck", { uid: value, region }],
    level: ["/freefireinfo/levelinfo", { uid: value, region }],
    stats: ["/freefireinfo/stats", {
      uid: value,
      region,
      gamemode: "br",
      matchmode: "CAREER"
    }],
    outfit: ["/outfits/outfit", { uid: value, region }],
    pass: ["/passhistory/history", { uid: value, region }],
    guild: ["/guild/info", { clan_id: value }]
  };

  const route = routes[type];
  if (!route) return;

  await bot.sendMessage(chatId, "⏳ Đang truy vấn API...");

  try {
    const result = await api(route[0], route[1]);
    await sendResult(chatId, result);
  } catch (error) {
    await bot.sendMessage(
      chatId,
      "❌ API lỗi: " + String(error.message).slice(0, 700)
    );
  }
}

const commands = [
  "info", "duo", "ban", "level",
  "stats", "outfit", "pass", "guild"
];

for (const command of commands) {
  bot.onText(
    new RegExp(`^/${command}(?:@\\w+)?(?:\\s+(\\S+))?(?:\\s+(\\S+))?$`),
    async (msg, match) => {
      const value = match[1];
      const region = (match[2] || "VN").toUpperCase();

      if (!value) {
        return bot.sendMessage(
          msg.chat.id,
          `Cách dùng: /${command} UID`
        );
      }

      await lookup(msg.chat.id, command, value, region);
    }
  );
}

bot.on("callback_query", async (query) => {
  const chatId = query.message.chat.id;
  const type = query.data;

  await bot.answerCallbackQuery(query.id);

  if (type === "help") {
    return bot.sendMessage(chatId, "Gửi /help để xem các lệnh.");
  }

  if (!commands.includes(type)) return;

  pending.set(chatId, type);

  await bot.sendMessage(
    chatId,
    type === "guild"
      ? "🏰 Gửi Guild ID:"
      : "🔎 Gửi UID người chơi:"
  );
});

bot.on("message", async (msg) => {
  if (!msg.text || msg.text.startsWith("/")) return;

  const type = pending.get(msg.chat.id);
  if (!type) return;

  pending.delete(msg.chat.id);

  await lookup(msg.chat.id, type, msg.text.trim());
});

console.log("ConKienBot is running!");
