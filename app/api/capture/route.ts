import { NextResponse } from "next/server";
import { chromium } from "playwright";
import path from "path";
import fs from "fs";
import { syncStateFromFacebookCookies } from "@/lib/cookies-to-state";

export async function POST(req: Request) {
  try {
    const { pageUrl, limit = 3 } = await req.json();
    if (!pageUrl) return NextResponse.json({ error: "pageUrl is required" }, { status: 400 });

    const cookiesPath = path.join(process.cwd(), "cookies", "facebook.json");
    const statePath = path.join(process.cwd(), "cookies", "state.json");

    // --- Auto-sync: แปลง facebook.json → state.json ทุกครั้ง ---
    syncStateFromFacebookCookies(cookiesPath, statePath);

    const browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1080 },
        deviceScaleFactor: 2.0,
        storageState: statePath,
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, Gecko) Chrome/121.0.0.0 Safari/537.36",
      });

      const page = await context.newPage();
      console.log(`Navigating to: ${pageUrl}...`);
      await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 120000 });
      await page.waitForTimeout(10000);

      // --- Use Shared Logic ---
      const { captureFacebookPosts } = require("@/lib/facebook-logic");
      const results = await captureFacebookPosts(page, limit);
      const capturedFiles = results.map((r: any) => r.screenshotPath);

      await browser.close();
      return NextResponse.json({ success: true, files: capturedFiles, count: capturedFiles.length });

      await browser.close();
      return NextResponse.json({ success: true, files: capturedFiles, count: capturedFiles.length });

    } catch (err: any) {
      console.error("Browser Error:", err);
      try {
        const page = browser.contexts()[0]?.pages()[0];
        if (page) await page.screenshot({ path: "public/error-debug.png" });
      } catch (e) { }
      await browser.close();
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
  } catch (err: any) {
    console.error("API Error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
