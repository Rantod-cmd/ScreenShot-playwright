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

        // --- Auto-sync: facebook.json → state.json ---
        syncStateFromFacebookCookies(cookiesPath, statePath);

        const browser = await chromium.launch({
            headless: true,
            args: ["--no-sandbox", "--disable-setuid-sandbox"],
        });

        try {
            const context = await browser.newContext({
                viewport: { width: 1440, height: 1080 },
                deviceScaleFactor: 2.0, // High Resolution
                storageState: statePath,
                userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, Gecko) Chrome/121.0.0.0 Safari/537.36",
            });

            const page = await context.newPage();

            page.on('console', msg => {
                const text = msg.text();
                if (text.includes("warning") || text.includes("Mixed Content") || text.includes("feature is deprecated")) return;
                console.log(`[BROWSER-FEED] ${text}`);
            });

            console.log(`Navigating to Feed: ${pageUrl}...`);
            await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 120000 });
            await page.waitForTimeout(14000);

            // --- Use Shared logic to get Posts ---
            const { captureFacebookPosts, captureFacebookComments } = require("@/lib/facebook-logic");
            const posts = await captureFacebookPosts(page, limit);
            const capturedFiles: string[] = [];
            const structuredResults: any[] = [];

            // --- Orchestrate interleaved Post + Comment Capture ---
            for (let i = 0; i < posts.length; i++) {
                const post = posts[i];
                console.log(`[ORCHESTRATOR] Processing Post ${i + 1}/${posts.length}`);

                // 1. Add Post Screenshot
                capturedFiles.push(post.screenshotPath);
                const postDetail = {
                    postScreenshot: post.screenshotPath,
                    permalink: post.permalink,
                    comments: [] as string[]
                };

                // 2. Capture Comments if permalink exists
                if (post.permalink && post.permalink !== "#") {
                    console.log(`[ORCHESTRATOR] Capturing comments for Post ${i + 1}: ${post.permalink}`);
                    const detailPage = await context.newPage();
                    try {
                        await detailPage.goto(post.permalink, { waitUntil: "domcontentloaded", timeout: 120000 });
                        await detailPage.waitForTimeout(10000);

                        const commentScreenshots = await captureFacebookComments(detailPage, 20);
                        if (commentScreenshots.length > 0) {
                            capturedFiles.push(...commentScreenshots); // Add to flat list
                            postDetail.comments = commentScreenshots; // Add to structured list
                            console.log(`[ORCHESTRATOR] Captured ${commentScreenshots.length} comments for Post ${i + 1}`);
                        } else {
                            console.log(`[ORCHESTRATOR] Post ${i + 1} has no comments or they were hidden.`);
                        }
                    } catch (e) {
                        console.error(`[ORCHESTRATOR] Failed comments for post ${i + 1}:`, e);
                    } finally {
                        await detailPage.close();
                    }
                }
                structuredResults.push(postDetail);
            }

            await browser.close();
            return NextResponse.json({
                success: true,
                files: capturedFiles,
                structuredResults,
                postCount: posts.length
            });

        } catch (err: any) {
            console.error("Context Error:", err);
            await browser.close();
            return NextResponse.json({ error: err.message }, { status: 500 });
        }
    } catch (err: any) {
        console.error("API Error:", err);
        return NextResponse.json({ error: err.message }, { status: 500 });
    }
}
