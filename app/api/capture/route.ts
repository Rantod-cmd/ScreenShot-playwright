import { NextResponse } from "next/server";
import { chromium } from "playwright";
import path from "path";
import fs from "fs";

export async function POST(req: Request) {
  try {
    const { pageUrl, limit = 3 } = await req.json();
    if (!pageUrl) return NextResponse.json({ error: "pageUrl is required" }, { status: 400 });

    const cookiesPath = path.join(process.cwd(), "cookies", "facebook.json");
    const statePath = path.join(process.cwd(), "cookies", "state.json");

    // Read cookies if they exist
    let cookies = [];
    if (fs.existsSync(cookiesPath)) {
      cookies = JSON.parse(fs.readFileSync(cookiesPath, "utf-8"));
    }

    const browser = await chromium.launch({
      headless: true, // Keep headless as requested
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1080 },
        deviceScaleFactor: 0.7,
        storageState: fs.existsSync(statePath) ? statePath : undefined,
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, Gecko) Chrome/121.0.0.0 Safari/537.36",
      });

      // Inject cookies if state doesn't exist
      if (!fs.existsSync(statePath) && cookies.length > 0) {
        const mappedCookies = cookies.map((c: any) => {
          let sameSite = c.sameSite;
          if (sameSite === "no_restriction") sameSite = "None";
          if (sameSite && !["Strict", "Lax", "None"].includes(sameSite)) {
            sameSite = "Lax";
          }
          return {
            ...c,
            expires: c.expirationDate || c.expiry || -1,
            sameSite: sameSite || "Lax"
          };
        });
        await context.addCookies(mappedCookies);
      }

      const page = await context.newPage();
      console.log(`Navigating to: ${pageUrl}...`);
      await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 60000 });

      // Hide global distractions
      await page.evaluate(() => {
        const globalToHide = [
          '[role="banner"]', '[role="navigation"]', '[role="complementary"]', '#pagelet_bluebar',
          'div[aria-label="Stories"]', 'ul.xuk3077', '[role="tablist"]', '.x1ve1bff.xvo6coq.x2lah0s'
        ];
        globalToHide.forEach(s => {
          document.querySelectorAll(s).forEach(el => (el as HTMLElement).style.display = 'none');
        });
      }).catch(() => { });

      // --- USER PROVIDED LOGIC + ROBUST SELECTORS ---
      const capturedFiles: string[] = [];
      const capturedKeys = new Set<string>();

      let safetyScroll = 0;
      const MAX_SAFETY_SCROLL = limit * 8; // Adjust based on limit

      while (capturedFiles.length < limit && safetyScroll < MAX_SAFETY_SCROLL) {
        console.log(`Cycle: ${capturedFiles.length}/${limit} (Scroll: ${safetyScroll})`);

        // --- POPUP KILLER ---
        await page.evaluate(() => {
          const annoyingSelectors = [
            'div[role="dialog"]',
            'div[aria-modal="true"]',
            'div[aria-label*="Login"]',
            'div[aria-label*="เข้าสู่ระบบ"]',
            'div[class*="contextualLayer"]'
          ];
          annoyingSelectors.forEach(sel => {
            document.querySelectorAll(sel).forEach(el => el.remove());
          });
        });

        const postHandle = await page.evaluateHandle(() => {
          // 1. Gather candidates (Standard + Heuristic for tricky pages)
          let articles = Array.from(document.querySelectorAll('[role="article"]'));
          const storyMessages = document.querySelectorAll('[data-ad-rendering-role="story_message"]');

          storyMessages.forEach(msg => {
            // Heuristic: Find common container (e.g. 7 levels up or look for Feed Unit)
            let curr = msg.parentElement;
            let found = false;
            for (let k = 0; k < 10; k++) {
              if (curr && curr.hasAttribute('aria-posinset')) {
                articles.push(curr);
                found = true;
                break;
              }
              curr = curr?.parentElement || null;
            }
            if (!found) {
              // Fallback depth
              let fallback = msg.parentElement;
              for (let k = 0; k < 6; k++) if (fallback) fallback = fallback.parentElement;
              if (fallback) articles.push(fallback);
            }
          });
          // Deduplicate
          articles = [...new Set(articles)];

          for (const el of articles) {
            const htmlEl = el as HTMLElement;

            // skip already captured
            if (htmlEl.dataset.captured === "true") continue;

            const rect = htmlEl.getBoundingClientRect();
            const partiallyVisible =
              rect.bottom > 80 &&
              rect.top < window.innerHeight - 80 &&
              rect.height > 250;

            if (!partiallyVisible) continue;

            // ---- stable key generation ----
            const key =
              htmlEl.getAttribute("aria-posinset") ||
              htmlEl.querySelector('a[href*="/posts/"]')?.getAttribute("href") ||
              htmlEl.innerText.slice(0, 120);

            if (!key) continue;

            // FIX: Do NOT truncate to 32 chars!
            htmlEl.dataset.captureKey = btoa(encodeURIComponent(key));
            return htmlEl;
          }

          return null;
        });

        const postElement = postHandle.asElement();

        if (!postElement) {
          // no post yet → scroll slowly
          console.log("No post found, scrolling...");
          await page.mouse.wheel(0, 400);
          await page.waitForTimeout(900);
          safetyScroll++;
          continue;
        }

        const postKey = await postElement.evaluate(el => el.dataset.captureKey!);
        if (capturedKeys.has(postKey)) {
          console.log(`Post ${postKey} already captured, skipping...`);
          await postElement.evaluate(el => {
            el.dataset.captured = "true";
          });
          continue;
        }

        console.log(`Capturing post: ${postKey}`);

        // ---- RE-QUERY ELEMENT (IMPORTANT FIX) ----
        const freshPost = await page.$(`[data-capture-key="${postKey}"]`);

        if (!freshPost) {
          console.log(`Post ${postKey} was detached, skipping...`);
          safetyScroll++;
          continue;
        }

        // bring to center
        await freshPost.scrollIntoViewIfNeeded();
        await page.waitForTimeout(500);

        // safety guard
        try {
          await freshPost.waitForElementState("stable", { timeout: 3000 });
        } catch (e) {
          console.log(`Post ${postKey} not stable, proceeding anyway...`);
        }

        // click See more / ดูเพิ่มเติม
        await freshPost.evaluate(el => {
          const btn = Array.from(el.querySelectorAll('div[role="button"]'))
            .find(b =>
              b.textContent?.includes("See more") ||
              b.textContent?.includes("ดูเพิ่มเติม")
            );
          if (btn) (btn as HTMLElement).click();
        });

        await page.waitForTimeout(700);

        // hide comments / reactions
        await freshPost.evaluate(el => {
          const hideSelectors = [
            '[aria-label*="Comment"]',
            '[aria-label*="แสดงความคิดเห็น"]',
            '[aria-label*="Reply"]',
            'ul',
            '.x1n2onr6.x1g0dm76' // Heuristic comment wrapper
          ];
          hideSelectors.forEach(s => {
            el.querySelectorAll(s).forEach(n => {
              (n as HTMLElement).style.display = "none";
            });
          });
        });

        // wait for images to load
        await freshPost.evaluate(async el => {
          const imgs = Array.from(el.querySelectorAll("img"));
          await Promise.all(
            imgs
              .filter(img => !img.complete)
              .map(
                img =>
                  new Promise(res => {
                    img.onload = img.onerror = res;
                  })
              )
          );
        });

        // screenshot
        const fileName = `post-${capturedFiles.length + 1}-${Date.now()}.png`;
        const filePath = path.join(process.cwd(), "public", fileName);

        await freshPost.screenshot({ path: filePath });

        capturedFiles.push(`/${fileName}`);
        capturedKeys.add(postKey);

        // mark as captured
        await freshPost.evaluate(el => {
          el.dataset.captured = "true";
        });

        // ---- scroll a bit to expose next post ----
        await page.mouse.wheel(0, 500);
        await page.waitForTimeout(800);
      }

      await browser.close();
      return NextResponse.json({ success: true, files: capturedFiles, count: capturedFiles.length });

    } catch (err: any) {
      console.error("Browser Error:", err);
      try {
        const page = (await browser.pages())[0];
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
