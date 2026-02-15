import { NextResponse } from "next/server";
import { chromium } from "playwright";
import path from "path";
import fs from "fs";

export async function POST(req: Request) {
    try {
        const { pageUrl, limit = 5 } = await req.json();
        if (!pageUrl) return NextResponse.json({ error: "pageUrl is required" }, { status: 400 });

        const cookiesPath = path.join(process.cwd(), "cookies", "facebook.json");
        const statePath = path.join(process.cwd(), "cookies", "state.json");

        let cookies: any[] = [];
        if (fs.existsSync(cookiesPath)) {
            cookies = JSON.parse(fs.readFileSync(cookiesPath, "utf-8"));
        }

        const browser = await chromium.launch({
            headless: true,
            args: ["--no-sandbox", "--disable-setuid-sandbox"],
        });

        try {
            const context = await browser.newContext({
                viewport: { width: 1440, height: 1080 },
                deviceScaleFactor: 0.7,
                storageState: fs.existsSync(statePath) ? statePath : undefined,
                userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, Gecko) Chrome/121.0.0.0 Safari/537.36",
            });

            // --- Inject cookies properly for Playwright ---
            if (!fs.existsSync(statePath) && cookies.length > 0) {
                const mappedCookies = cookies.map((c: any) => {
                    // Map sameSite from EditThisCookie format to Playwright format
                    let sameSite: "Strict" | "Lax" | "None" = "Lax";
                    if (c.sameSite === "no_restriction" || c.sameSite === "None") {
                        sameSite = "None";
                    } else if (c.sameSite === "strict" || c.sameSite === "Strict") {
                        sameSite = "Strict";
                    } else if (c.sameSite === "lax" || c.sameSite === "Lax") {
                        sameSite = "Lax";
                    }

                    // Build clean Playwright-compatible cookie object
                    // ONLY include fields Playwright expects: name, value, domain, path, expires, httpOnly, secure, sameSite
                    return {
                        name: c.name,
                        value: c.value,
                        domain: c.domain,
                        path: c.path || "/",
                        expires: c.expirationDate || c.expires || c.expiry || -1,
                        httpOnly: !!c.httpOnly,
                        secure: !!c.secure,
                        sameSite: sameSite,
                    };
                });

                console.log(`[DEBUG] Loading ${mappedCookies.length} cookies...`);
                await context.addCookies(mappedCookies);

                // Verify cookies loaded by navigating to facebook first
                const testPage = await context.newPage();
                await testPage.goto("https://www.facebook.com/", { waitUntil: "domcontentloaded", timeout: 30000 });
                await testPage.waitForTimeout(3000);

                // Save state.json for future use (so we don't need to re-map cookies)
                await context.storageState({ path: statePath });
                console.log(`[DEBUG] Saved storage state to ${statePath}`);
                await testPage.close();
            }

            const page = await context.newPage();

            // Redirect browser console to terminal
            page.on('console', msg => {
                console.log(`[BROWSER] ${msg.text()}`);
            });

            console.log(`Navigating to: ${pageUrl}...`);
            await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
            await page.waitForTimeout(7000); // Wait for page + comments to load

            // Check if we're actually logged in
            const loginStatus = await page.evaluate(() => {
                const hasLoginBar = document.querySelector('input[name="email"]') !== null ||
                    document.querySelector('button[name="login"]') !== null;
                const hasLoggedInNav = document.querySelector('[aria-label="Facebook"]') !== null &&
                    document.querySelector('[aria-label="โปรไฟล์ของคุณ"], [aria-label="Your profile"]') !== null;
                return { hasLoginBar, hasLoggedInNav };
            });

            if (loginStatus.hasLoginBar) {
                console.warn("[WARNING] Detected Login bar! Cookies may be expired or invalid.");
            }
            if (loginStatus.hasLoggedInNav) {
                console.log("[INFO] Successfully authenticated with Facebook!");
            }

            // Preliminary scroll to trigger lazy-loaded comments
            console.log("Preliminary scroll to trigger comments...");
            await page.mouse.wheel(0, 1000);
            await page.waitForTimeout(2000);
            await page.mouse.wheel(0, 500);
            await page.waitForTimeout(2000);

            // Try to expand all comments: click "View more comments" / "ดูความคิดเห็นเพิ่มเติม"
            await page.evaluate(() => {
                const expandPatterns = [
                    "View more comments", "ดูความคิดเห็นเพิ่มเติม",
                    "View all", "ดูคอมเมนต์ทั้งหมด",
                    "ดูความคิดเห็น", "View comments",
                    "แสดงความคิดเห็น",
                ];
                const elements = Array.from(document.querySelectorAll('span, div[role="button"]'));
                for (const el of elements) {
                    const txt = el.textContent || "";
                    if (expandPatterns.some(p => txt.includes(p))) {
                        console.log(`[BROWSER DEBUG] Clicking expand: "${txt.substring(0, 50)}"`);
                        (el as HTMLElement).click();
                    }
                }
            });
            await page.waitForTimeout(3000);

            // Initial debug screenshot
            await page.screenshot({ path: path.join(process.cwd(), "public", "initial-debug.png"), fullPage: true });
            console.log(`[DEBUG] Saved initial-debug.png`);

            // Debug: count articles
            const articleCount = await page.evaluate(() => {
                const articles = document.querySelectorAll('[role="article"]');
                console.log(`[BROWSER DEBUG] Total role="article" elements: ${articles.length}`);
                articles.forEach((el, i) => {
                    const label = el.getAttribute('aria-label') || '';
                    console.log(`[BROWSER DEBUG]   #${i}: aria-label="${label.substring(0, 60)}"`);
                });
                return articles.length;
            });
            console.log(`[DEBUG] Found ${articleCount} article elements on page`);

            // Hide global distractions (banner, nav) but NOT the content
            await page.evaluate(() => {
                const globalToHide = [
                    '[role="banner"]', '[role="navigation"]', '[role="complementary"]',
                    '#pagelet_bluebar', 'div[aria-label="Stories"]'
                ];
                globalToHide.forEach(s => {
                    document.querySelectorAll(s).forEach(el => (el as HTMLElement).style.display = 'none');
                });
            }).catch(() => { });

            const capturedFiles: string[] = [];
            const capturedKeys = new Set<string>();
            let safetyScroll = 0;
            const MAX_SAFETY_SCROLL = limit * 20;
            let firstPostSkipped = false;

            while (capturedFiles.length < limit && safetyScroll < MAX_SAFETY_SCROLL) {
                console.log(`Cycle: ${capturedFiles.length}/${limit} (Scroll: ${safetyScroll})`);

                // Kill popups
                await page.evaluate(() => {
                    const annoyingSelectors = [
                        'div[role="dialog"]',
                        'div[aria-modal="true"]',
                        'div[aria-label*="Login"]',
                        'div[aria-label*="เข้าสู่ระบบ"]',
                        'div[class*="contextualLayer"]',
                    ];
                    annoyingSelectors.forEach(sel => {
                        document.querySelectorAll(sel).forEach(el => {
                            if (el.textContent?.includes("Login") || el.textContent?.includes("เข้าสู่ระบบ") || el.textContent?.includes("Sign Up")) {
                                el.remove();
                            }
                        });
                    });
                });

                // Try expanding more comments each cycle
                await page.evaluate(() => {
                    const expandPatterns = [
                        "View more comments", "ดูความคิดเห็นเพิ่มเติม",
                        "View all", "ดูคอมเมนต์ทั้งหมด",
                        "replies", "การตอบกลับ",
                    ];
                    const elements = Array.from(document.querySelectorAll('span, div[role="button"]'));
                    for (const el of elements) {
                        const txt = el.textContent || "";
                        if (expandPatterns.some(p => txt.includes(p))) {
                            (el as HTMLElement).click();
                        }
                    }
                });
                await page.waitForTimeout(1500);

                // --- Find next comment using role="article" with aria-label containing "ความคิดเห็น" or "Comment" ---
                const commentHandle = await page.evaluateHandle(() => {
                    const allArticles = Array.from(document.querySelectorAll('[role="article"]'));
                    console.log(`[BROWSER DEBUG] Scanning ${allArticles.length} elements with role="article"...`);

                    for (let i = 0; i < allArticles.length; i++) {
                        const article = allArticles[i] as HTMLElement;
                        const ariaLabel = article.getAttribute('aria-label') || '';
                        const text = article.innerText || '';

                        // Match comments by aria-label pattern: "ความคิดเห็นจาก..." or "Comment by..."
                        const isComment =
                            ariaLabel.includes('ความคิดเห็น') ||
                            ariaLabel.includes('Comment') ||
                            ariaLabel.includes('Reply') ||
                            ariaLabel.includes('ตอบกลับ');

                        if (!isComment) {
                            // Skip the main post (which also has role="article" but different aria-label)
                            continue;
                        }

                        if (article.dataset.captured === "true") continue;

                        const rect = article.getBoundingClientRect();
                        const isVisible = rect.height > 20 && rect.top < window.innerHeight && rect.bottom > 60;
                        if (!isVisible) continue;

                        const key = ariaLabel || text.substring(0, 100);
                        if (!key || key.length < 3) continue;

                        console.log(`[BROWSER DEBUG] Found comment #${i}: "${ariaLabel.substring(0, 60)}"`);
                        article.dataset.captureKey = btoa(encodeURI(key.substring(0, 200) + "_id" + i));
                        return article;
                    }
                    return null;
                });

                const commentElement = commentHandle.asElement();

                if (!commentElement) {
                    console.log("No visible comment found, scrolling...");
                    await page.mouse.wheel(0, 500);
                    await page.waitForTimeout(1000);
                    safetyScroll++;
                    if (!firstPostSkipped) firstPostSkipped = true;
                    continue;
                }

                const commentKey = await commentElement.evaluate(el => el.dataset.captureKey!);
                if (capturedKeys.has(commentKey)) {
                    await commentElement.evaluate(el => el.dataset.captured = "true");
                    continue;
                }

                console.log(`Capturing comment cycle ${capturedFiles.length + 1}...`);
                await commentElement.scrollIntoViewIfNeeded();
                await page.waitForTimeout(500);

                // Re-query to avoid detachment
                const freshEl = await page.$(`[data-capture-key="${commentKey}"]`);
                if (!freshEl) {
                    safetyScroll++;
                    continue;
                }

                // Click "See more" / "ดูเพิ่มเติม" within the comment
                await freshEl.evaluate(el => {
                    const seeMore = Array.from(el.querySelectorAll('div[role="button"]'))
                        .find(b => b.textContent?.includes("See more") || b.textContent?.includes("ดูเพิ่มเติม"));
                    if (seeMore) (seeMore as HTMLElement).click();
                });
                await page.waitForTimeout(500);

                // Screenshot
                const fileName = `comment-${capturedFiles.length + 1}-${Date.now()}.png`;
                const filePath = path.join(process.cwd(), "public", fileName);

                await freshEl.screenshot({ path: filePath });

                capturedFiles.push(`/${fileName}`);
                capturedKeys.add(commentKey);
                await freshEl.evaluate(el => el.dataset.captured = "true");

                // Small scroll move
                await page.mouse.wheel(0, 300);
                await page.waitForTimeout(700);
                if (!firstPostSkipped) firstPostSkipped = true;
            }

            await browser.close();
            return NextResponse.json({ success: true, files: capturedFiles, count: capturedFiles.length });

        } catch (err: any) {
            console.error("Browser Error:", err);
            try {
                const contexts = browser.contexts();
                const pages = contexts.length > 0 ? contexts[0].pages() : [];
                if (pages.length > 0) await pages[0].screenshot({ path: "public/error-debug.png" });
            } catch (e) { }
            await browser.close();
            return NextResponse.json({ error: err.message }, { status: 500 });
        }
    } catch (err: any) {
        console.error("API Error:", err);
        return NextResponse.json({ error: err.message }, { status: 500 });
    }
}
