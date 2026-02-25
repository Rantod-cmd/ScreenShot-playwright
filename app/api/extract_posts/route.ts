import { NextResponse } from "next/server";
import { chromium } from "playwright";
import path from "path";
import fs from "fs";
import { syncStateFromFacebookCookies } from "@/lib/cookies-to-state";
import { extractFacebookPosts, extractFacebookComments, ExtractedPost } from "@/lib/facebook-extract";
import { BrowserContext, Page } from "playwright";

function buildCandidateUrls(inputUrl: string): string[] {
    const urls = new Set<string>();
    urls.add(inputUrl);
    urls.add(inputUrl.replace("://web.facebook.com/", "://www.facebook.com/"));
    urls.add(inputUrl.replace("://web.facebook.com/", "://m.facebook.com/"));
    urls.add(inputUrl.replace("://www.facebook.com/", "://m.facebook.com/"));
    urls.add(inputUrl.replace("://m.facebook.com/", "://www.facebook.com/"));
    return Array.from(urls).filter(u => /^https?:\/\/(www|web|m)\.facebook\.com\//.test(u));
}

async function detectPageState(page: Page, pageTitle: string, currentUrl: string) {
    const bodyText = await page.evaluate(() => (document.body?.innerText || "").slice(0, 5000));
    const looksLikeLoginPage =
        /login|log in|เข้าสู่ระบบ/i.test(pageTitle) ||
        /login|checkpoint|recover/i.test(currentUrl);
    const looksLikeErrorPage =
        /error/i.test(pageTitle) ||
        /something went wrong|มีบางอย่างผิดพลาด|เกิดข้อผิดพลาด|temporarily blocked|try again later/i.test(bodyText);
    return { bodyText, looksLikeLoginPage, looksLikeErrorPage };
}

async function navigateAndExtract(
    context: BrowserContext,
    candidateUrls: string[],
    limit: number,
    debugDir: string,
    label: string
): Promise<{
    posts: ExtractedPost[];
    pageTitle: string;
    currentUrl: string;
    effectiveDebugFile: string;
    attemptLogs: string[];
    lastDomStats: {
        articleCount: number;
        feedUnitCount: number;
        storyMessageCount: number;
    };
    lastHtml: string;
}> {
    const page = await context.newPage();
    const attemptLogs: string[] = [];
    let posts: ExtractedPost[] = [];
    let pageTitle = "";
    let currentUrl = "";
    let effectiveDebugFile = "";
    let lastDomStats = { articleCount: 0, feedUnitCount: 0, storyMessageCount: 0 };
    let lastHtml = "";

    page.on('console', msg => {
        const text = msg.text();
        if (text.includes("warning") || text.includes("Mixed Content") || text.includes("deprecated")) return;
        console.log(`[BROWSER:${label}] ${text}`);
    });

    for (let i = 0; i < candidateUrls.length; i++) {
        const targetUrl = candidateUrls[i];
        attemptLogs.push(`[${label}] Try ${i + 1}: ${targetUrl}`);
        console.log(`[EXTRACT API] [${label}] Navigating to: ${targetUrl}`);

        try {
            await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 120000 });
            await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => { });
            await page.mouse.wheel(0, 1200);
            await page.waitForTimeout(2000);
            await page.waitForTimeout(8000);
        } catch {
            attemptLogs.push(`[${label}] Navigation failed: ${targetUrl}`);
            continue;
        }

        const debugFile = `debug-${label}-${Date.now()}.png`;
        await page.screenshot({ path: path.join(debugDir, debugFile), fullPage: false });
        pageTitle = await page.title();
        currentUrl = page.url();
        effectiveDebugFile = debugFile;

        const state = await detectPageState(page, pageTitle, currentUrl);
        lastDomStats = await page.evaluate(() => ({
            articleCount: document.querySelectorAll('[role="article"]').length,
            feedUnitCount: document.querySelectorAll('div[data-pagelet^="FeedUnit"], div[data-pagelet*="FeedUnit_"]').length,
            storyMessageCount: document.querySelectorAll('[data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"]').length,
        }));
        lastHtml = (await page.content()).slice(0, 50000);
        attemptLogs.push(`[${label}] Title="${pageTitle}" URL="${currentUrl}"`);
        if (state.looksLikeErrorPage) {
            attemptLogs.push(`[${label}] Error page detected, retry next URL`);
            continue;
        }
        if (state.looksLikeLoginPage) {
            attemptLogs.push(`[${label}] Login/checkpoint page detected, retry next URL`);
            continue;
        }

        posts = await extractFacebookPosts(page, limit);
        attemptLogs.push(`[${label}] Extracted posts: ${posts.length}`);
        if (posts.length > 0) break;
    }

    await page.close();
    return { posts, pageTitle, currentUrl, effectiveDebugFile, attemptLogs, lastDomStats, lastHtml };
}

export async function POST(req: Request) {
    try {
        const { pageUrl, limit = 3 } = await req.json();
        if (!pageUrl) return NextResponse.json({ error: "pageUrl is required" }, { status: 400 });

        const cookiesPath = path.join(process.cwd(), "cookies", "facebook.json");
        const statePath = path.join(process.cwd(), "cookies", "state.json");

        // Auto-sync: แปลง facebook.json → state.json
        syncStateFromFacebookCookies(cookiesPath, statePath);

        const browser = await chromium.launch({
            headless: true,
            args: [
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-blink-features=AutomationControlled",
            ],
        });

        try {
            const candidateUrls = buildCandidateUrls(pageUrl);
            const context = await browser.newContext({
                viewport: { width: 1440, height: 1080 },
                deviceScaleFactor: 2.0,
                storageState: statePath,
                locale: "th-TH",
                userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, Gecko) Chrome/121.0.0.0 Safari/537.36",
                extraHTTPHeaders: {
                    "Accept-Language": "th-TH,th;q=0.9,en-US;q=0.8,en;q=0.7",
                },
            });
            await context.addInitScript(() => {
                Object.defineProperty(navigator, "webdriver", { get: () => undefined });
            });

            const debugDir = path.join(process.cwd(), "public", "debug");
            if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });

            // Try with cookies first
            let { posts, pageTitle, currentUrl, effectiveDebugFile, attemptLogs, lastDomStats, lastHtml } =
                await navigateAndExtract(context, candidateUrls, limit, debugDir, "with-cookies");

            // If still empty, retry as public context (no storage state)
            if (posts.length === 0) {
                const publicContext = await browser.newContext({
                    viewport: { width: 1440, height: 1080 },
                    deviceScaleFactor: 2.0,
                    locale: "th-TH",
                    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, Gecko) Chrome/121.0.0.0 Safari/537.36",
                    extraHTTPHeaders: {
                        "Accept-Language": "th-TH,th;q=0.9,en-US;q=0.8,en;q=0.7",
                    },
                });
                await publicContext.addInitScript(() => {
                    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
                });
                const publicResult = await navigateAndExtract(publicContext, candidateUrls, limit, debugDir, "public");
                await publicContext.close();
                if (publicResult.posts.length > 0) {
                    posts = publicResult.posts;
                    pageTitle = publicResult.pageTitle;
                    currentUrl = publicResult.currentUrl;
                    effectiveDebugFile = publicResult.effectiveDebugFile;
                    lastDomStats = publicResult.lastDomStats;
                    lastHtml = publicResult.lastHtml;
                } else {
                    lastDomStats = publicResult.lastDomStats;
                    lastHtml = publicResult.lastHtml;
                }
                attemptLogs = attemptLogs.concat(publicResult.attemptLogs);
            }

            if (posts.length === 0) {
                const htmlFile = `failure-diagnostics-${Date.now()}.html`;
                const htmlPath = path.join(process.cwd(), "public", htmlFile);
                fs.writeFileSync(htmlPath, lastHtml || "", "utf-8");

                const looksLikeLoginPage =
                    /login|log in|เข้าสู่ระบบ/i.test(pageTitle) ||
                    /login|checkpoint|recover/i.test(currentUrl);

                await browser.close();
                return NextResponse.json(
                    {
                        error: looksLikeLoginPage
                            ? "Facebook redirect ไปหน้า login/checkpoint (cookies อาจหมดอายุ)"
                            : "ไม่พบโพสต์ใน DOM จาก selector ปัจจุบัน (ลองเปลี่ยนเป็น www.facebook.com)",
                        debug: {
                            pageTitle,
                            currentUrl,
                            screenshot: `/debug/${effectiveDebugFile}`,
                            domStats: lastDomStats,
                            attempts: attemptLogs,
                            htmlSnippet: `/${htmlFile}`,
                        },
                    },
                    { status: 422 }
                );
            }

            console.log(`[EXTRACT API] Extracted ${posts.length} posts. Now fetching comments...`);

            // Step 2: For each post with a permalink, open it and extract comments
            for (let i = 0; i < posts.length; i++) {
                const post = posts[i];
                console.log(`[EXTRACT API] Post ${i + 1} permalink: "${post.permalink}"`);
                if (post.permalink && post.permalink !== "#" && post.permalink !== "") {
                    // Strip comment_id and tracking params so we land at the top of the post
                    let cleanPermalink = post.permalink;
                    try {
                        const u = new URL(post.permalink);
                        const keepParams = ["story_fbid", "fbid", "id"];
                        const clean = new URLSearchParams();
                        for (const k of keepParams) { const v = u.searchParams.get(k); if (v) clean.set(k, v); }
                        u.search = clean.toString();
                        u.hash = "";
                        cleanPermalink = u.toString();
                    } catch { /* keep original */ }
                    console.log(`[EXTRACT API] Fetching comments for Post ${i + 1}: ${cleanPermalink}`);
                    const detailPage = await context.newPage();
                    try {
                        await detailPage.goto(cleanPermalink, { waitUntil: "domcontentloaded", timeout: 120000 });
                        await detailPage.waitForTimeout(10000);

                        const comments = await extractFacebookComments(detailPage);
                        post.comments = comments;
                        console.log(`[EXTRACT API] Post ${i + 1}: ${comments.length} comments extracted`);
                    } catch (e) {
                        console.error(`[EXTRACT API] Failed to get comments for post ${i + 1}:`, e);
                    } finally {
                        await detailPage.close();
                    }
                } else {
                    console.warn(`[EXTRACT API] Post ${i + 1} has no valid permalink — skipping comments`);
                }
            }

            await browser.close();

            // Save full extraction result as JSON
            const jsonDir = path.join(process.cwd(), "public", "extracted");
            if (!fs.existsSync(jsonDir)) fs.mkdirSync(jsonDir, { recursive: true });
            const jsonFileName = `extract-${Date.now()}.json`;
            const jsonPayload = {
                extractedAt: new Date().toISOString(),
                pageUrl,
                totalPosts: posts.length,
                totalComments: posts.reduce((sum, p) => sum + p.comments.length, 0),
                posts,
            };
            fs.writeFileSync(path.join(jsonDir, jsonFileName), JSON.stringify(jsonPayload, null, 2), "utf-8");
            console.log(`[EXTRACT API] JSON saved: /extracted/${jsonFileName}`);

            return NextResponse.json({
                success: true,
                posts,
                totalPosts: posts.length,
                totalComments: posts.reduce((sum, p) => sum + p.comments.length, 0),
                jsonFile: `/extracted/${jsonFileName}`,
                debug: {
                    pageTitle,
                    currentUrl,
                    screenshot: `/debug/${effectiveDebugFile}`,
                },
            });

        } catch (err: unknown) {
            console.error("Browser Error:", err);
            await browser.close();
            const message = err instanceof Error ? err.message : "Unknown browser error";
            return NextResponse.json({ error: message }, { status: 500 });
        }
    } catch (err: unknown) {
        console.error("API Error:", err);
        const message = err instanceof Error ? err.message : "Unknown API error";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
