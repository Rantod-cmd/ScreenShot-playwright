import { NextResponse } from "next/server";
import { chromium, Cookie } from "playwright";
import path from "path";
import fs from "fs";

import cookies from "@/cookies/facebook.json";

export async function POST(req: Request) {
  const { pageUrl, limit = 3 } = await req.json();

  if (!pageUrl) {
    return NextResponse.json(
      { error: "pageUrl is required" },
      { status: 400 }
    );
  }

  const safeLimit = Math.max(1, Math.min(20, Number(limit) || 3));

  const browser = await chromium.launch({
    headless: true,
  });

  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });

  // ✅ Login cookies
  await context.addCookies(cookies as Cookie[]);

  const page = await context.newPage();

  const toDesktopUrl = (url: string) => {
    const normalized = url.startsWith("http") ? url : `https://${url}`;
    const parsed = new URL(normalized, "https://www.facebook.com");
    if (parsed.hostname === "facebook.com" || parsed.hostname === "m.facebook.com") {
      parsed.hostname = "www.facebook.com";
    }
    return parsed.toString();
  };

  const normalizePostUrl = (href: string) => {
    const url = new URL(href, "https://www.facebook.com");
    url.hash = "";

    if (url.pathname.includes("/story.php")) {
      const storyId = url.searchParams.get("story_fbid");
      const pageId = url.searchParams.get("id");
      if (storyId && pageId) {
        return `/story.php?story_fbid=${storyId}&id=${pageId}`;
      }
    }

    if (url.pathname.includes("/photo.php")) {
      const fbid = url.searchParams.get("fbid");
      const pageId = url.searchParams.get("id");
      if (fbid && pageId) {
        return `/photo.php?fbid=${fbid}&id=${pageId}`;
      }
    }

    return `${url.pathname}${url.search}`;
  };

  try {
    // ✅ Use desktop version
    const desktopUrl = toDesktopUrl(pageUrl);

    console.log("Opening page:", desktopUrl);

    await page.goto(desktopUrl, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });

    // ✅ Scroll load more posts
    for (let i = 0; i < safeLimit; i++) {
      await page.mouse.wheel(0, 2500);
      await page.waitForTimeout(1500);
    }

    // ✅ Extract post permalink links (mobile)
    const rawLinks = await page.$$eval(
      'a[href*="story.php"], a[href*="/posts/"], a[href*="/photos/"], a[href*="photo.php"], a[href*="/videos/"]',
      (links) =>
        links
          .map((a) => a.getAttribute("href"))
          .filter((href): href is string => Boolean(href))
    );

    const postLinks = Array.from(
      new Set(
        rawLinks
          .map((href) => toDesktopUrl(href))
          .map((href) => href.replace(/&?__cft__[^&]*/g, ""))
          .map((href) => href.replace(/&?__tn__[^&]*/g, ""))
          .map((href) => href.replace(/&?ref[^&]*/g, ""))
          .map((href) => normalizePostUrl(href))
      )
    );

    console.log("Found post links:", postLinks.length);

    if (postLinks.length === 0) {
      return NextResponse.json({
        success: false,
        error: "No post links found",
      });
    }

    // ✅ Output folder
    const folder = path.join(process.cwd(), "public", "fb_posts");

    if (!fs.existsSync(folder)) {
      fs.mkdirSync(folder, { recursive: true });
    }

    const files: string[] = [];
    const maxPosts = Math.min(safeLimit, postLinks.length);

    // ✅ Open each post permalink + screenshot
    for (let i = 0; i < maxPosts; i++) {
      const postUrl = postLinks[i].startsWith("http")
        ? postLinks[i]
        : `https://www.facebook.com${postLinks[i]}`;

      console.log("Opening post:", postUrl);

      await page.goto(postUrl, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });

      await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1000);

      // ✅ Capture only the post itself
      const post =
        (await page.$('div[role="article"]')) ?? (await page.$("article"));

      if (!post) continue;

      // ✅ Center the post in viewport before capture
      await post.scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        document.body.style.margin = "0";
      });
      await page.evaluate(() => {
        const el = document.querySelector('div[role="article"], article');
        if (el) {
          el.scrollIntoView({ block: "center", inline: "center" });
        }
      });
      await page.waitForTimeout(300);

      const fileName = `post-${Date.now()}-${i + 1}.png`;
      const filePath = path.join(folder, fileName);

      await post.screenshot({ path: filePath });

      files.push(`/fb_posts/${fileName}`);
    }

    return NextResponse.json({
      success: true,
      files,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message },
      { status: 500 }
    );
  } finally {
    await browser.close();
  }
}
