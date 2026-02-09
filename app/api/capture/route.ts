import { NextResponse } from "next/server";
import { chromium, Cookie, Page } from "playwright";
import path from "path";
import fs from "fs";

import cookies from "@/cookies/facebook.json";

/* ================= helpers ================= */

function normalizeFacebookUrl(url: string) {
  if (!url.startsWith("http")) {
    url = "https://" + url;
  }

  const u = new URL(url);

  // 🔥 บังคับใช้ mbasic (เสถียรสุด)
  u.hostname = "mbasic.facebook.com";

  return u.toString();
}

async function safeGoto(page: Page, url: string, retries = 2) {
  for (let i = 0; i <= retries; i++) {
    try {
      await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      return;
    } catch (err) {
      if (i === retries) throw err;
      console.warn("Retrying page.goto...", i + 1);
      await page.waitForTimeout(2000);
    }
  }
}

/* ================= API ================= */

export async function POST(req: Request) {
  const { pageUrl, limit = 3 } = await req.json();

  if (!pageUrl) {
    return NextResponse.json(
      { error: "pageUrl is required" },
      { status: 400 }
    );
  }

  const browser = await chromium.launch({
    headless: true,
  });

  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile Safari/604.1",
    viewport: { width: 390, height: 844 },
  });

  // ✅ login Facebook ด้วย cookie
  await context.addCookies(cookies as Cookie[]);

  const page = await context.newPage();

  try {
    const url = normalizeFacebookUrl(pageUrl);

    console.log("Opening page:", url);

    await safeGoto(page, url);

    console.log("Final URL:", page.url());

    // 🔍 debug: เปิดดูได้ว่า login ผ่านไหม
    await page.screenshot({
      path: "debug-page.png",
      fullPage: true,
    });

    const folder = path.join(process.cwd(), "public", "fb_posts");
    if (!fs.existsSync(folder)) {
      fs.mkdirSync(folder, { recursive: true });
    }

    const files: string[] = [];
    let captured = 0;
    let scrollRound = 0;

    while (captured < limit && scrollRound < limit * 4) {
      // 🔥 mbasic post selector
      const posts = await page.$$("div[data-ft]");

      for (const post of posts) {
        if (captured >= limit) break;

        const fileName = `post-${Date.now()}-${captured + 1}.png`;
        const filePath = path.join(folder, fileName);

        await post.screenshot({ path: filePath });

        files.push(`/fb_posts/${fileName}`);
        captured++;

        await page.waitForTimeout(500);
      }

      // scroll โหลดโพสต์เพิ่ม
      await page.evaluate(() => {
        window.scrollBy(0, document.body.scrollHeight);
      });

      await page.waitForTimeout(2000);
      scrollRound++;
    }

    await browser.close();

    return NextResponse.json({
      success: true,
      count: files.length,
      files,
    });
  } catch (err: any) {
    await browser.close();
    console.error(err);

    return NextResponse.json(
      { error: err.message },
      { status: 500 }
    );
  }
}
