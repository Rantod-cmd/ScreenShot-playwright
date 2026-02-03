import { NextResponse } from "next/server";
import { chromium, Cookie } from "playwright";
import path from "path";

import cookies from "@/cookies/facebook.json";

export async function POST(req: Request) {
  const { pageUrl, limit } = await req.json();

  if (!pageUrl) {
    return NextResponse.json(
      { error: "pageUrl is required" },
      { status: 400 }
    );
  }

  const browser = await chromium.launch({
    headless: true,
  });

  // ✅ ใส่ userAgent ตรงนี้เท่านั้น
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36",
  });

  // ✅ Add cookies
  await context.addCookies(cookies as Cookie[]);

  const page = await context.newPage();

  try {
    // ✅ Use mobile version
    const mobileUrl = pageUrl.replace(
      "www.facebook.com",
      "m.facebook.com"
    );

    console.log("Opening:", mobileUrl);

    // ✅ FIX timeout + waitUntil
    await page.goto(mobileUrl, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });

    // ✅ Scroll load posts
    for (let i = 0; i < limit; i++) {
      await page.mouse.wheel(0, 2000);
      await page.waitForTimeout(1500);
    }

    // ✅ Screenshot
    const fileName = `fb-${Date.now()}.png`;
    const filePath = path.join(process.cwd(), "public", fileName);

    await page.screenshot({
      path: filePath,
      fullPage: true,
    });

    await browser.close();

    return NextResponse.json({
      success: true,
      file: `/${fileName}`,
    });
  } catch (err: any) {
    await browser.close();

    return NextResponse.json(
      { error: err.message },
      { status: 500 }
    );
  }
}
