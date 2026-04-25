const path = require("path");
const express = require("express");
const axios = require("axios");
const cheerio = require("cheerio");

const app = express();
const PORT = process.env.PORT || 3000;
const SOURCE_URL = "https://www.yalla-shota.com/matches-today/";
const TRANSLATE_URL = "https://translate.googleapis.com/translate_a/single";
const translationCache = new Map();

app.use("/css", express.static(path.join(__dirname, "css")));
app.use("/js", express.static(path.join(__dirname, "js")));

function toAbsoluteUrl(href, base) {
  if (!href) return null;
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}

function pickIframeUrlFromPage(html, pageUrl) {
  const $ = cheerio.load(html);

  const iframeCandidates = [];
  $("iframe[src], iframe[data-src], [data-iframe]").each((_, el) => {
    const src =
      $(el).attr("src") || $(el).attr("data-src") || $(el).attr("data-iframe");
    if (!src) return;
    iframeCandidates.push(src);
  });

  const preferred = iframeCandidates.find((src) =>
    /player|embed|live|stream|watch|m3u8|kora|yalla|match/i.test(src)
  );

  const iframeSrc = preferred || iframeCandidates[0];

  return toAbsoluteUrl(iframeSrc, pageUrl);
}

function isLiveStatus(statusText) {
  if (!statusText) return false;
  const normalized = statusText.replace(/\s+/g, " ").trim().toLowerCase();
  return (
    normalized.includes("live") ||
    normalized.includes("جارية") ||
    normalized.includes("جاري")
  );
}

function hasArabic(text) {
  return /[\u0600-\u06FF]/.test(text || "");
}

async function translateArabicToEnglish(text) {
  if (!text) return text;
  if (!hasArabic(text)) return text;
  if (translationCache.has(text)) return translationCache.get(text);

  try {
    const response = await axios.get(TRANSLATE_URL, {
      timeout: 15000,
      params: {
        client: "gtx",
        sl: "ar",
        tl: "en",
        dt: "t",
        q: text,
      },
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      },
    });

    const translated = Array.isArray(response.data?.[0])
      ? response.data[0].map((part) => part?.[0] || "").join("").trim()
      : text;

    const finalText = translated || text;
    translationCache.set(text, finalText);
    return finalText;
  } catch {
    return text;
  }
}

async function scrapeMatches() {
  const response = await axios.get(SOURCE_URL, {
    timeout: 20000,
    headers: {
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      "accept-language": "ar,en;q=0.9",
    },
  });

  const $ = cheerio.load(response.data);
  const seenMatchLinks = new Set();
  const candidates = [];

  $(".match-container").each((_, card) => {
    const rightTeam = $(card).find(".right-team .team-name").text().trim();
    const leftTeam = $(card).find(".left-team .team-name").text().trim();
    const time = $(card).find(".match-time").text().trim();
    const status = $(card).find(".date").first().text().trim();
    const channel = $(card).find(".match-info li span").eq(0).text().trim();
    const league = $(card).find(".match-info li span").eq(2).text().trim();
    const pageUrl = toAbsoluteUrl($(card).find("a[href]").first().attr("href"), SOURCE_URL);

    if (!pageUrl || seenMatchLinks.has(pageUrl)) return;
    seenMatchLinks.add(pageUrl);

    const title =
      rightTeam && leftTeam ? `${rightTeam} vs ${leftTeam}` : rightTeam || leftTeam || "Match";

    candidates.push({
      title,
      pageUrl,
      time,
      status,
      isLive: isLiveStatus(status),
      channel,
      league,
    });
  });

  const settled = await Promise.allSettled(
    candidates.map(async (match) => {
      const translatedTitle = await translateArabicToEnglish(match.title);
      let iframeUrl = null;
      if (match.isLive) {
        const page = await axios.get(match.pageUrl, {
          timeout: 20000,
          headers: {
            "user-agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "accept-language": "ar,en;q=0.9",
            referer: SOURCE_URL,
          },
        });

        iframeUrl = pickIframeUrlFromPage(page.data, match.pageUrl);
      }

      return {
        ...match,
        title: translatedTitle,
        titleAr: match.title,
        iframeUrl,
      };
    })
  );

  const allMatches = settled
    .filter((r) => r.status === "fulfilled" && r.value)
    .map((r) => r.value);

  return allMatches;
}

app.get("/api/matches", async (_req, res) => {
  try {
    const matches = await scrapeMatches();
    res.json({
      source: SOURCE_URL,
      count: matches.length,
      matches,
    });
  } catch (error) {
    res.status(500).json({
      error: "Failed to scrape matches.",
      details: error.message,
    });
  }
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`App running at http://localhost:${PORT}`);
  });
}

module.exports = {
  app,
  scrapeMatches,
};
